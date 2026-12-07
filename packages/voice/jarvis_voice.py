"""
JARVIS voice front end.

  "Hey Jarvis" (openWakeWord) -> record until you stop talking (Silero VAD)
  -> transcribe (faster-whisper, CPU int8) -> POST /api/command
  -> speak the reply (Kokoro TTS via PipeWire), interruptible by saying "Hey Jarvis" again
  -> keep listening a few seconds for a follow-up, no wake word needed.

Reminders and alerts pushed by the server are spoken aloud too.
Audio goes through PipeWire's pw-record / pw-play, so no PortAudio is needed.
"""

from __future__ import annotations

import argparse
import logging
import os
import queue
import re
import signal
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
MODELS = HERE / "models"
RATE = 16_000
CHUNK = 1280  # 80 ms, what openWakeWord expects

log = logging.getLogger("jarvis-voice")


# --------------------------------------------------------------------------- config


def load_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "'\"":
            val = val[1:-1]
        values[key.strip()] = val
    return values


@dataclass
class Config:
    url: str
    api_key: str
    wake_threshold: float
    whisper_model: str
    voice: str
    speed: float
    followup_seconds: float
    listen_seconds: float
    end_silence: float

    @staticmethod
    def load() -> "Config":
        env = {**load_env_file(REPO / ".env"), **os.environ}
        port = env.get("SERVER_PORT", "7341")
        return Config(
            url=env.get("JARVIS_URL", f"http://127.0.0.1:{port}").rstrip("/"),
            api_key=env.get("SIRI_API_KEY", ""),
            wake_threshold=float(env.get("WAKE_THRESHOLD", "0.5")),
            whisper_model=env.get("WHISPER_MODEL", "small.en"),
            voice=env.get("TTS_VOICE", "bm_george"),
            speed=float(env.get("TTS_SPEED", "1.05")),
            followup_seconds=float(env.get("FOLLOWUP_SECONDS", "6")),
            listen_seconds=float(env.get("LISTEN_SECONDS", "7")),
            end_silence=float(env.get("END_SILENCE_SECONDS", "0.9")),
        )


# --------------------------------------------------------------------------- audio I/O


class Microphone:
    """Streams 16 kHz mono int16 chunks from PipeWire. Restarts the recorder if it dies."""

    def __init__(self) -> None:
        self.q: queue.Queue[np.ndarray] = queue.Queue(maxsize=200)
        self._stop = threading.Event()
        self._proc: subprocess.Popen[bytes] | None = None
        self._thread = threading.Thread(target=self._run, name="mic", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._proc:
            self._proc.terminate()

    def _run(self) -> None:
        backoff = 1.0
        while not self._stop.is_set():
            try:
                self._proc = subprocess.Popen(
                    ["pw-record", "--raw", "--rate", str(RATE), "--channels", "1", "--format", "s16", "-"],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL,
                )
            except FileNotFoundError:
                log.error("pw-record not found (install pipewire)")
                return
            assert self._proc.stdout
            nbytes = CHUNK * 2
            while not self._stop.is_set():
                data = self._proc.stdout.read(nbytes)
                if not data or len(data) < nbytes:
                    break
                backoff = 1.0
                chunk = np.frombuffer(data, dtype=np.int16)
                try:
                    self.q.put_nowait(chunk)
                except queue.Full:  # consumer is busy (e.g. transcribing): drop the oldest audio
                    try:
                        self.q.get_nowait()
                    except queue.Empty:
                        pass
                    self.q.put_nowait(chunk)
            self._proc.kill()
            if not self._stop.is_set():
                log.warning("Microphone stream ended; restarting in %.0fs", backoff)
                time.sleep(backoff)
                backoff = min(backoff * 2, 30)

    def read(self, timeout: float = 1.0) -> np.ndarray | None:
        try:
            return self.q.get(timeout=timeout)
        except queue.Empty:
            return None

    def drain(self) -> None:
        while not self.q.empty():
            try:
                self.q.get_nowait()
            except queue.Empty:
                break


def play_pcm(samples: np.ndarray, rate: int) -> None:
    """Blocking playback of float32 mono samples."""
    p = subprocess.Popen(
        ["pw-play", "--raw", "--rate", str(rate), "--channels", "1", "--format", "f32", "-"],
        stdin=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    assert p.stdin
    try:
        p.stdin.write(samples.astype(np.float32).tobytes())
        p.stdin.close()
    except BrokenPipeError:
        pass
    p.wait(timeout=30)


def chime(kind: str = "wake") -> None:
    rate = 24_000
    tones = {"wake": [(660, 0.07), (990, 0.09)], "done": [(880, 0.06), (660, 0.08)], "error": [(330, 0.15)]}[kind]
    parts = []
    for freq, dur in tones:
        t = np.linspace(0, dur, int(rate * dur), endpoint=False)
        env = np.minimum(1, np.minimum(t, dur - t) * 60)
        parts.append(0.18 * np.sin(2 * np.pi * freq * t) * env)
    try:
        play_pcm(np.concatenate(parts), rate)
    except Exception:  # a missing chime must never break the assistant
        pass


# --------------------------------------------------------------------------- speech


class Speaker:
    """Kokoro TTS. Speaks sentence by sentence so the first words start quickly; stop() interrupts."""

    def __init__(self, voice: str, speed: float) -> None:
        from kokoro_onnx import Kokoro

        self.tts = Kokoro(str(MODELS / "kokoro-v1.0.int8.onnx"), str(MODELS / "voices-v1.0.bin"))
        voices = self.tts.get_voices()
        self.voice = voice if voice in voices else "bm_george"
        if voice not in voices:
            log.warning("Voice %s not found; using %s. Available: %s", voice, self.voice, ", ".join(voices))
        self.lang = "en-gb" if self.voice.startswith("b") else "en-us"
        self.speed = speed
        self._proc: subprocess.Popen[bytes] | None = None
        self._interrupted = threading.Event()
        self._thread: threading.Thread | None = None

    @property
    def speaking(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def say(self, text: str) -> None:
        """Starts speaking in the background."""
        self.stop()
        self._interrupted.clear()
        self._thread = threading.Thread(target=self._speak, args=(text,), name="tts", daemon=True)
        self._thread.start()

    def wait(self) -> None:
        if self._thread:
            self._thread.join()

    def stop(self) -> None:
        self._interrupted.set()
        if self._proc and self._proc.poll() is None:
            self._proc.kill()
        if self._thread and self._thread is not threading.current_thread():
            self._thread.join(timeout=2)

    def _speak(self, text: str) -> None:
        sentences = [s for s in re.split(r"(?<=[.!?;:])\s+|\n+", clean_for_speech(text)) if s.strip()]
        if not sentences:
            return
        rate = 24_000
        try:
            self._proc = subprocess.Popen(
                ["pw-play", "--raw", "--rate", str(rate), "--channels", "1", "--format", "f32", "-"],
                stdin=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
            assert self._proc.stdin
            for sentence in sentences:
                if self._interrupted.is_set():
                    break
                samples, sr = self.tts.create(sentence, voice=self.voice, speed=self.speed, lang=self.lang)
                if sr != rate:  # Kokoro is 24 kHz; guard anyway
                    samples = np.interp(np.linspace(0, len(samples), int(len(samples) * rate / sr)), np.arange(len(samples)), samples)
                if self._interrupted.is_set():
                    break
                self._proc.stdin.write(samples.astype(np.float32).tobytes())
                self._proc.stdin.flush()
            self._proc.stdin.close()
            while self._proc.poll() is None and not self._interrupted.is_set():
                time.sleep(0.05)
        except (BrokenPipeError, OSError):
            pass
        except Exception:
            log.exception("Speech failed")
        finally:
            if self._proc and self._proc.poll() is None:
                self._proc.kill()


def clean_for_speech(text: str) -> str:
    text = re.sub(r"https?://\S+", "a link", text)
    text = re.sub(r"[*_`#>|]", "", text)
    text = text.replace("°C", " degrees").replace("%", " percent")
    return re.sub(r"\s+", " ", text).strip()


# Whisper invents these on silence / noise.
HALLUCINATIONS = {
    "", "you", "thank you", "thanks for watching", "thank you for watching", "bye", "the end", "so", "okay", "uh", "um", "hmm",
}


class Transcriber:
    def __init__(self, model: str) -> None:
        from faster_whisper import WhisperModel

        threads = max(2, (os.cpu_count() or 4) - 1)
        root = MODELS / "whisper"
        try:  # use the downloaded copy without touching the network (works offline at boot)
            self.model = WhisperModel(model, device="cpu", compute_type="int8", cpu_threads=threads, download_root=str(root), local_files_only=True)
        except Exception:
            self.model = WhisperModel(model, device="cpu", compute_type="int8", cpu_threads=threads, download_root=str(root))
        self.english_only = model.endswith(".en")

    def __call__(self, audio: np.ndarray) -> str:
        samples = audio.astype(np.float32) / 32768.0
        # Too quiet to be speech: Whisper would only invent something.
        if samples.size == 0 or float(np.sqrt(np.mean(samples**2))) < 0.004:
            return ""
        # No initial_prompt on purpose: Whisper tends to repeat the prompt on silence or noise.
        segments, _ = self.model.transcribe(
            samples,
            language="en" if self.english_only else None,
            beam_size=3,
            vad_filter=False,
            condition_on_previous_text=False,
        )
        text = " ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.6 and s.avg_logprob > -1.2).strip()
        return "" if text.lower().strip(" .,!?") in HALLUCINATIONS else text


# --------------------------------------------------------------------------- server


class Server:
    def __init__(self, cfg: Config) -> None:
        import httpx

        self.cfg = cfg
        self.http = httpx.Client(base_url=cfg.url, timeout=httpx.Timeout(240, connect=5), headers={"Authorization": f"Bearer {cfg.api_key}"})

    def ask(self, text: str) -> dict:
        import httpx

        try:
            r = self.http.post("/api/command", json={"command": text, "source": "voice", "sessionId": "voice"})
        except httpx.HTTPError:
            return {"reply": "I can't reach my server right now. Is the JARVIS service running?", "awaitingConfirmation": False, "status": "error"}
        if r.status_code == 401:
            return {"reply": "My access key was rejected. Check SIRI_API_KEY in the dot env file.", "awaitingConfirmation": False, "status": "error"}
        if r.status_code >= 400:
            return {"reply": "The server had a problem with that request.", "awaitingConfirmation": False, "status": "error"}
        return r.json()

    def healthy(self) -> bool:
        try:
            return self.http.get("/api/health", timeout=3).status_code == 200
        except Exception:
            return False

    def listen_for_announcements(self, on_text) -> None:
        """Connects in the background; python-socketio reconnects by itself."""
        import socketio

        sio = socketio.Client(reconnection=True, reconnection_delay_max=30, logger=False, engineio_logger=False)

        @sio.on("assistant:announce")
        def _announce(data):  # noqa: ANN001
            text = (data or {}).get("text")
            if text:
                on_text(text)

        def run() -> None:
            while True:
                try:
                    sio.connect(self.cfg.url, auth={"token": self.cfg.api_key}, transports=["websocket"], wait_timeout=10)
                    sio.wait()
                except Exception as e:  # server down or restarting
                    log.debug("Announcement socket: %s", e)
                time.sleep(10)

        threading.Thread(target=run, name="announce", daemon=True).start()


# --------------------------------------------------------------------------- assistant loop


class Assistant:
    def __init__(self, cfg: Config) -> None:
        from openwakeword.model import Model
        from openwakeword.vad import VAD

        oww = MODELS / "oww"
        self.cfg = cfg
        log.info("Loading wake word, speech and voice models…")
        self.wake = Model(
            wakeword_models=[str(oww / "hey_jarvis_v0.1.onnx")],
            inference_framework="onnx",
            melspec_model_path=str(oww / "melspectrogram.onnx"),
            embedding_model_path=str(oww / "embedding_model.onnx"),
        )
        self.vad = VAD(model_path=str(oww / "silero_vad.onnx"))
        self.stt = Transcriber(cfg.whisper_model)
        self.speaker = Speaker(cfg.voice, cfg.speed)
        self.server = Server(cfg)
        self.mic = Microphone()
        self.announcements: queue.Queue[str] = queue.Queue()
        self.running = True

    # -- wake word ---------------------------------------------------------

    def heard_wake_word(self, chunk: np.ndarray) -> bool:
        scores = self.wake.predict(chunk)
        return max(scores.values(), default=0.0) >= self.cfg.wake_threshold

    def reset_wake(self) -> None:
        self.wake.reset()
        # Flush the model's internal audio buffer so the same "Jarvis" can't fire twice.
        for _ in range(12):
            self.wake.predict(np.zeros(CHUNK, dtype=np.int16))

    # -- listening ---------------------------------------------------------

    def record_utterance(self, start_timeout: float) -> np.ndarray | None:
        """Waits up to start_timeout for speech, then records until a pause. None if nobody spoke."""
        self.vad.reset_states()
        pre_roll: list[np.ndarray] = []
        audio: list[np.ndarray] = []
        started = False
        silence = 0.0
        waited = 0.0
        chunk_s = CHUNK / RATE
        while self.running:
            chunk = self.mic.read(timeout=1.0)
            if chunk is None:
                continue
            prob = float(self.vad.predict(chunk, frame_size=640))
            if not started:
                pre_roll = (pre_roll + [chunk])[-4:]  # keep ~0.3 s before speech starts
                waited += chunk_s
                if prob > 0.5:
                    started = True
                    audio = pre_roll
                elif waited > start_timeout:
                    return None
                continue
            audio.append(chunk)
            silence = silence + chunk_s if prob < 0.35 else 0.0
            if silence >= self.cfg.end_silence or len(audio) * chunk_s > 25:
                break
        return np.concatenate(audio) if audio else None

    # -- one exchange ---------------------------------------------------------

    def converse(self, start_timeout: float) -> None:
        """Listen, ask, answer; then keep the conversation open for follow-ups."""
        while self.running:
            audio = self.record_utterance(start_timeout)
            if audio is None:
                return
            t0 = time.monotonic()
            text = self.stt(audio)
            log.info("Heard (%.1fs): %r", time.monotonic() - t0, text)
            if not text:
                return
            if re.fullmatch(r"(never ?mind|cancel|stop|nothing|forget it|that'?s all)[.!]?", text.strip().lower()):
                chime("done")
                return
            res = self.server.ask(text)
            reply = res.get("reply") or res.get("voiceResponse") or "Done."
            log.info("Reply (%.1fs): %s", time.monotonic() - t0, reply)
            if not self.speak_interruptibly(reply):
                # Interrupted by "Hey Jarvis": listen to the new request right away.
                chime("wake")
                start_timeout = self.cfg.listen_seconds
                continue
            # Follow-up window (longer when JARVIS asked a yes/no question).
            start_timeout = self.cfg.followup_seconds * (2 if res.get("awaitingConfirmation") or reply.rstrip().endswith("?") else 1)

    def speak_interruptibly(self, text: str) -> bool:
        """Speaks text. Returns False if the user interrupted with the wake word."""
        self.speaker.say(text)
        self.reset_wake()
        while self.speaker.speaking:
            chunk = self.mic.read(timeout=0.2)
            if chunk is not None and self.heard_wake_word(chunk):
                self.speaker.stop()
                self.reset_wake()
                self.mic.drain()
                return False
        # Don't let the tail of our own voice count as the user's follow-up.
        time.sleep(0.15)
        self.mic.drain()
        return True

    # -- main loop -------------------------------------------------------------

    def run(self) -> None:
        self.mic.start()
        self.server.listen_for_announcements(self.announcements.put)
        if not self.server.healthy():
            log.warning("JARVIS server is not reachable at %s yet; will keep trying on each request.", self.cfg.url)
        log.info("Ready. Say “Hey Jarvis”.")
        while self.running:
            try:
                text = self.announcements.get_nowait()
                log.info("Announcement: %s", text)
                chime("done")
                if self.speak_interruptibly(text):
                    continue
                chime("wake")
                self.converse(self.cfg.listen_seconds)
                continue
            except queue.Empty:
                pass
            chunk = self.mic.read(timeout=0.5)
            if chunk is None:
                continue
            if self.heard_wake_word(chunk):
                log.info("Wake word")
                self.mic.drain()
                chime("wake")
                self.reset_wake()
                self.converse(self.cfg.listen_seconds)
                self.reset_wake()
                self.mic.drain()

    def shutdown(self) -> None:
        self.running = False
        self.speaker.stop()
        self.mic.stop()


# --------------------------------------------------------------------------- CLI


def check(cfg: Config) -> int:
    """Self-test: models present, audio tools present, server reachable, key accepted."""
    ok = True
    for name in ["oww/hey_jarvis_v0.1.onnx", "oww/melspectrogram.onnx", "oww/embedding_model.onnx", "oww/silero_vad.onnx", "kokoro-v1.0.int8.onnx", "voices-v1.0.bin"]:
        present = (MODELS / name).exists()
        ok &= present
        print(f"{'ok ' if present else 'MISSING'}  model {name}")
    for tool in ["pw-record", "pw-play"]:
        present = subprocess.run(["which", tool], capture_output=True).returncode == 0
        ok &= present
        print(f"{'ok ' if present else 'MISSING'}  {tool}")
    if not cfg.api_key:
        print("MISSING  SIRI_API_KEY (in .env)")
        ok = False
    server = Server(cfg)
    healthy = server.healthy()
    print(f"{'ok ' if healthy else 'DOWN'}  server {cfg.url}")
    if healthy and cfg.api_key:
        r = server.http.get("/api/settings")
        print(f"{'ok ' if r.status_code == 200 else 'BAD'}  access key ({r.status_code})")
        ok &= r.status_code == 200
    return 0 if ok and healthy else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="JARVIS voice front end")
    parser.add_argument("--check", action="store_true", help="verify models, audio tools and server, then exit")
    parser.add_argument("--say", metavar="TEXT", help="speak TEXT with the configured voice and exit")
    parser.add_argument("--ask", metavar="TEXT", help="send TEXT to JARVIS, speak the reply and exit")
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    for noisy in ("httpx", "httpcore", "socketio", "engineio", "faster_whisper", "phonemizer"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    cfg = Config.load()

    if args.check:
        return check(cfg)
    if args.say or args.ask:
        speaker = Speaker(cfg.voice, cfg.speed)
        text = args.say or Server(cfg).ask(args.ask).get("reply", "")
        print(text)
        speaker.say(text)
        speaker.wait()
        return 0
    if not cfg.api_key:
        log.error("SIRI_API_KEY is not set (run `pnpm setup` in the project to create .env).")
        return 1

    assistant = Assistant(cfg)

    def stop(*_: object) -> None:
        assistant.shutdown()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        assistant.run()
    finally:
        assistant.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
