"""
JARVIS voice front end.

  "Hey Jarvis" (openWakeWord) -> record until you stop talking (Silero VAD)
  -> transcribe (faster-whisper, CPU int8) -> POST /api/command
  -> speak the reply (Kokoro TTS via PipeWire); start talking (or say "Hey Jarvis") to interrupt
  -> keep listening a few seconds for a follow-up, no wake word needed.

Reminders and alerts pushed by the server are spoken aloud too.
Audio goes through PipeWire's pw-record / pw-play, so no PortAudio is needed.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import queue
import re
import shutil
import signal
import socket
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

RUNTIME = Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}") / "jarvis"
CONTROL_SOCKET = RUNTIME / "voice.sock"
WAYBAR_FILE = RUNTIME / "waybar.json"
SETTINGS_FILE = Path.home() / ".config" / "jarvis" / "voice.json"
WIDGET_SOCKET = RUNTIME / "widget.sock"


def load_settings() -> dict:
    try:
        return json.loads(SETTINGS_FILE.read_text())
    except Exception:
        return {}


def save_settings(**changes: object) -> None:
    data = {**load_settings(), **changes}
    SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
    SETTINGS_FILE.write_text(json.dumps(data, indent=2))


# --------------------------------------------------------------------------- desktop buddy feed

EQ_BANDS = 9


def band_levels(samples: np.ndarray, rate: int) -> list[float]:
    """Nine log-spaced loudness bands (0..1) for the desktop buddy's equalizer."""
    x = samples.astype(np.float32)
    if x.dtype != np.float32 or (len(x) and np.abs(x).max() > 2.0):
        x = x / 32768.0
    if len(x) < 64:
        return [0.0] * EQ_BANDS
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x)))) / len(x)
    freqs = np.fft.rfftfreq(len(x), 1 / rate)
    edges = np.geomspace(90, min(7000, rate / 2 - 1), EQ_BANDS + 1)
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        band = spec[(freqs >= lo) & (freqs < hi)]
        energy = float(np.sqrt(np.mean(band**2))) if band.size else 0.0
        db = 20 * np.log10(energy + 1e-9)
        out.append(round(float(np.clip((db + 78) / 48, 0.0, 1.0)), 3))
    return out


class WidgetLink:
    """Fire-and-forget JSON datagrams to the desktop buddy (packages/widget). Silent if it isn't running."""

    def __init__(self, path: Path = WIDGET_SOCKET) -> None:
        self.path = str(path)
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        self.sock.setblocking(False)
        self._timeline: list[tuple[float, list[float]]] = []
        self._timeline_end = 0.0
        self._paused_at = 0.0
        self._lock = threading.Lock()
        self._wake = threading.Event()
        threading.Thread(target=self._play_timeline, name="widget-levels", daemon=True).start()

    def send(self, msg: dict) -> None:
        try:
            self.sock.sendto(json.dumps(msg, ensure_ascii=False).encode()[:8000], self.path)
        except OSError:
            pass

    def mic(self, chunk: np.ndarray) -> None:
        self.send({"t": "lvl", "src": "mic", "b": band_levels(chunk, RATE)})

    def speech(self, samples: np.ndarray, rate: int, latency: float = 0.08) -> None:
        """Queues JARVIS's audio as level frames timed to when pw-play will actually play them."""
        frame = rate // 30
        frames = [band_levels(samples[i : i + frame], rate) for i in range(0, len(samples) - frame + 1, frame)]
        with self._lock:
            start = max(time.monotonic() + latency, self._timeline_end)
            self._timeline.extend((start + i / 30, f) for i, f in enumerate(frames))
            self._timeline_end = start + len(frames) / 30
        self._wake.set()

    def pause_speech(self) -> None:
        with self._lock:
            self._paused_at = time.monotonic()
        self.send({"t": "lvl", "src": "tts", "b": [0.0] * EQ_BANDS})

    def resume_speech(self) -> None:
        with self._lock:
            if self._paused_at:
                gap = time.monotonic() - self._paused_at
                self._timeline = [(t + gap, f) for t, f in self._timeline]
                self._timeline_end += gap
            self._paused_at = 0.0
        self._wake.set()

    def stop_speech(self) -> None:
        with self._lock:
            self._paused_at = 0.0
            self._timeline.clear()
            self._timeline_end = 0.0
        self.send({"t": "lvl", "src": "tts", "b": [0.0] * EQ_BANDS})

    def _play_timeline(self) -> None:
        while True:
            self._wake.wait()
            now = time.monotonic()
            due = None
            with self._lock:
                while not self._paused_at and self._timeline and self._timeline[0][0] <= now:
                    due = self._timeline.pop(0)[1]
                if not self._timeline:
                    self._wake.clear()
            if due is not None:
                self.send({"t": "lvl", "src": "tts", "b": due})
            time.sleep(1 / 60)


WIDGET = WidgetLink()


class Hud:
    """Publishes the assistant's state for a Waybar custom module (return-type json) and wakes Waybar."""

    ICONS = {"idle": "󰍬", "listening": "󰑊", "thinking": "󰔟", "speaking": "󰕾", "muted": "󰍭"}
    LABELS = {"idle": "Say \u201cHey Jarvis\u201d", "listening": "Listening\u2026", "thinking": "Thinking\u2026", "speaking": "Speaking", "muted": "Microphone muted"}

    def __init__(self, signal_number: int) -> None:
        self.signal_number = signal_number
        # Only poke Waybar if its config has our module (an unhandled real-time signal would kill it).
        self.waybar_has_module = self._waybar_configured()
        self.state = ""
        self.heard = ""
        self.said = ""
        RUNTIME.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _waybar_configured() -> bool:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "waybar"
        try:
            return any("custom/jarvis" in f.read_text(errors="ignore") for f in base.rglob("*") if f.is_file() and f.stat().st_size < 1_000_000)
        except Exception:
            return False

    def set(self, state: str, heard: str | None = None, said: str | None = None) -> None:
        if heard is not None:
            self.heard = heard
        if said is not None:
            self.said = said
        if state == self.state and heard is None and said is None:
            return
        self.state = state
        WIDGET.send({"t": "state", "state": state, "heard": self.heard[:160], "said": self.said[:240]})
        tip = [f"JARVIS: {self.LABELS.get(state, state)}"]
        if self.heard:
            tip.append(f"You: {self.heard[:120]}")
        if self.said:
            tip.append(f"JARVIS: {self.said[:200]}")
        data = {"text": self.ICONS.get(state, "󰍬"), "alt": state, "class": state, "tooltip": "\n".join(tip)}
        try:
            tmp = WAYBAR_FILE.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False))
            tmp.replace(WAYBAR_FILE)
            if self.waybar_has_module:
                    subprocess.run(["pkill", f"-RTMIN+{self.signal_number}", "-x", "waybar"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
        except Exception:
            pass


def send_control(command: str) -> str:
    """Sends one command to the running voice client (used by the CLI flags and the server)."""
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
        sock.settimeout(5)
        sock.connect(str(CONTROL_SOCKET))
        sock.sendall(command.encode() + b"\n")
        return sock.recv(4096).decode().strip()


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
    barge_in: bool
    waybar_signal: int
    pause_media: bool

    @staticmethod
    def load() -> "Config":
        env = {**load_env_file(REPO / ".env"), **os.environ}
        port = env.get("SERVER_PORT", "7341")
        return Config(
            url=env.get("JARVIS_URL", f"http://127.0.0.1:{port}").rstrip("/"),
            api_key=env.get("SIRI_API_KEY", ""),
            wake_threshold=float(env.get("WAKE_THRESHOLD", "0.5")),
            whisper_model=env.get("WHISPER_MODEL", "small.en"),
            voice=env.get("TTS_VOICE", "am_michael"),
            speed=float(env.get("TTS_SPEED", "1.0")),
            followup_seconds=float(env.get("FOLLOWUP_SECONDS", "6")),
            listen_seconds=float(env.get("LISTEN_SECONDS", "7")),
            end_silence=float(env.get("END_SILENCE_SECONDS", "0.9")),
            barge_in=env.get("BARGE_IN", "true").strip().lower() not in ("false", "0", "no", "off"),
            waybar_signal=int(env.get("WAYBAR_SIGNAL", "8")),
            pause_media=env.get("PAUSE_MEDIA", "true").strip().lower() not in ("false", "0", "no", "off"),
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

        # The full-precision model sounds far more natural than the int8 one, at the same speed on a laptop CPU.
        model = MODELS / "kokoro-v1.0.onnx"
        if not model.exists():
            model = MODELS / "kokoro-v1.0.int8.onnx"
        log.info("Voice model: %s", model.name)
        self.tts = Kokoro(str(model), str(MODELS / "voices-v1.0.bin"))
        voices = self.tts.get_voices()
        self.voice = voice if voice in voices else "bm_george"
        if voice not in voices:
            log.warning("Voice %s not found; using %s. Available: %s", voice, self.voice, ", ".join(voices))
        self.lang = "en-gb" if self.voice.startswith("b") else "en-us"
        self.speed = speed
        self._proc: subprocess.Popen[bytes] | None = None
        self._interrupted = threading.Event()
        self._thread: threading.Thread | None = None

    def set_voice(self, voice: str) -> bool:
        if voice not in self.tts.get_voices():
            return False
        self.voice = voice
        self.lang = "en-gb" if voice.startswith("b") else "en-us"
        return True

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

    def pause(self) -> None:
        """Freezes playback instantly (the audio already sent waits in pw-play)."""
        if self._proc and self._proc.poll() is None:
            try:
                os.kill(self._proc.pid, signal.SIGSTOP)
                WIDGET.pause_speech()
            except OSError:
                pass

    def resume(self) -> None:
        if self._proc and self._proc.poll() is None:
            try:
                os.kill(self._proc.pid, signal.SIGCONT)
                WIDGET.resume_speech()
            except OSError:
                pass

    def stop(self) -> None:
        self._interrupted.set()
        WIDGET.stop_speech()
        if self._proc and self._proc.poll() is None:
            self._proc.kill()
        if self._thread and self._thread is not threading.current_thread():
            self._thread.join(timeout=2)

    def _speak(self, text: str) -> None:
        sentences = speech_chunks(clean_for_speech(text))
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
                hour = time.localtime().tm_hour
                if hour >= 23 or hour < 6:
                    samples = samples * 0.7  # softer at night
                WIDGET.speech(np.asarray(samples, dtype=np.float32), rate)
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


def speech_chunks(text: str) -> list[str]:
    """Splits a reply into growing chunks: a short first one (speech starts fast), then longer
    ones. Each chunk is synthesized while the previous one plays, so there are no gaps, and
    whole phrases get natural rhythm (one sentence at a time sounds choppy and robotic)."""
    parts = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", text) if s.strip()]
    limits = [40, 120, 240]  # characters; the last limit repeats
    chunks: list[str] = []
    current = ""
    for part in parts:
        limit = limits[min(len(chunks), len(limits) - 1)]
        if current and len(current) + len(part) + 1 > limit and len(current) >= limit // 3:
            chunks.append(current)
            current = part
        else:
            current = f"{current} {part}".strip()
    if current:
        chunks.append(current)
    return chunks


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

    def cancel(self) -> None:
        """Stops the request JARVIS is working on for the voice session."""
        try:
            self.http.post("/api/sessions/voice/reset", timeout=5)
        except Exception:
            pass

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
                WIDGET.send({"t": "announce", "kind": (data or {}).get("kind"), "text": str(text)[:200]})
                on_text(text)

        # Live command progress for the desktop buddy (covers Siri and the dashboard too).
        @sio.on("command:started")
        def _started(data):  # noqa: ANN001
            d = data or {}
            WIDGET.send({"t": "cmd", "ev": "started", "source": d.get("source"), "text": str(d.get("command") or "")[:160]})

        @sio.on("command:tool")
        def _tool(data):  # noqa: ANN001
            WIDGET.send({"t": "cmd", "ev": "tool", "tool": (data or {}).get("tool")})

        @sio.on("command:action")
        def _action(data):  # noqa: ANN001
            a = (data or {}).get("action") or {}
            WIDGET.send({"t": "cmd", "ev": "action", "tool": a.get("tool"), "ok": a.get("ok"), "summary": str(a.get("summary") or "")[:160]})

        @sio.on("command:completed")
        def _completed(data):  # noqa: ANN001
            d = data or {}
            WIDGET.send({"t": "cmd", "ev": "completed", "status": d.get("status"), "source": d.get("source") or d.get("sessionId"), "reply": str(d.get("reply") or "")[:240]})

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


STOP_PHRASES = re.compile(
    r"(?:(?:hey )?jarvis,? )?(?:please )?"
    r"(never ?mind|cancel|stop( it| that| talking| speaking)?|be quiet|quiet( please)?|shut up|enough|nothing|forget it|that'?s (all|enough|fine)|"
    r"mute( yourself| it)?|silence|hush|shh+|shush|wait|"
    r"ok(ay)?,? thanks?( you)?|thanks?( you)?|no thanks?( you)?)[.!]?"
)


CANCEL_PHRASES = re.compile(
    r"(?:(?:hey )?jarvis,? )?(stop|stop it|stop that|cancel|cancel that|never ?mind|forget it|abort|wait,? stop|no,? stop|"
    r"mute|mute yourself|quiet|be quiet|shut up|silence|hush|shush)[.!]?"
)


MEDIA_REQUEST = re.compile(r"\b(pause|play|playing|resume|unpause|music|song|songs|video|youtube|spotify|track|playlist|podcast)\b")


class MediaPauser:
    """Pauses whatever is playing (any MPRIS player: browser videos, Spotify, mpv…) while you talk
    to JARVIS, and resumes exactly those players afterwards unless you asked about media."""

    def __init__(self, enabled: bool) -> None:
        self.enabled = enabled and bool(shutil.which("playerctl"))
        self.paused: list[str] = []
        self._lock = threading.Lock()

    @staticmethod
    def _run(*args: str) -> str:
        try:
            return subprocess.run(["playerctl", *args], capture_output=True, text=True, timeout=2).stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            return ""

    def pause_all(self) -> None:
        if not self.enabled:
            return
        with self._lock:
            for player in self._run("-l").splitlines():
                if player and self._run("-p", player, "status") == "Playing":
                    self._run("-p", player, "pause")
                    if player not in self.paused:
                        self.paused.append(player)
        if self.paused:
            log.info("Paused media: %s", ", ".join(self.paused))

    def keep_paused(self) -> None:
        """The user asked about media themselves: leave the players as JARVIS leaves them."""
        with self._lock:
            self.paused = []

    def resume(self) -> None:
        with self._lock:
            players, self.paused = self.paused, []
            for player in players:
                if self._run("-p", player, "status") == "Paused":  # untouched since we paused it
                    self._run("-p", player, "play")
        if players:
            log.info("Resumed media: %s", ", ".join(players))


class BargeInDetector:
    """Notices the user starting to talk over JARVIS, as fast as possible.

    Step 1 (suspect): one 80 ms chunk that Silero VAD calls speech and that is clearly louder
    than what the mic hears of JARVIS's own voice. Playback is frozen right away.
    Step 2 (confirm): with JARVIS silent there is no echo, so plain VAD decides. Two more speech
    chunks within ~0.4 s confirm it's the user; otherwise playback resumes where it froze.
    """

    MIN_LEVEL = 0.010  # RMS of quiet speech at a laptop mic
    ECHO_MARGIN = 1.5
    WARMUP_CHUNKS = 4  # ~0.3 s to learn the echo level
    CONFIRM_CHUNKS = 2
    CONFIRM_WINDOW = 5  # chunks (~0.4 s)

    def __init__(self) -> None:
        self.levels: list[float] = []  # mic levels while JARVIS is audibly talking
        self.pre: list[np.ndarray] = []
        self.suspected: list[np.ndarray] | None = None
        self.confirmed = 0

    def suspect(self, chunk: np.ndarray, prob: float) -> bool:
        level = float(np.sqrt(np.mean((chunk.astype(np.float32) / 32768.0) ** 2)))
        history = self.levels
        self.levels = (self.levels + [level])[-40:]
        if len(history) < self.WARMUP_CHUNKS:
            self.pre = (self.pre + [chunk])[-3:]
            return False
        background = float(np.percentile(history, 90))
        if prob > 0.5 and level > max(self.MIN_LEVEL, background * self.ECHO_MARGIN):
            self.levels = history  # don't let the user's voice raise the echo estimate
            self.suspected = self.pre + [chunk]
            self.confirmed = 0
            return True
        self.pre = (self.pre + [chunk])[-3:]
        return False

    def confirm(self, chunk: np.ndarray, prob: float) -> bool | None:
        """While frozen: True = it's the user, False = false alarm (resume), None = keep waiting."""
        assert self.suspected is not None
        self.suspected.append(chunk)
        if prob > 0.5:
            self.confirmed += 1
            if self.confirmed >= self.CONFIRM_CHUNKS:
                return True
        if len(self.suspected) - len(self.pre) - 1 >= self.CONFIRM_WINDOW:
            self.suspected = None
            return False
        return None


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
        settings = load_settings()
        if settings.get("voice"):
            self.speaker.set_voice(str(settings["voice"]))
        if settings.get("speed"):
            self.speaker.speed = float(settings["speed"])
        self.muted = bool(settings.get("muted", False))
        self.listen_now = threading.Event()
        self.hud = Hud(cfg.waybar_signal)
        self.media = MediaPauser(cfg.pause_media)

    # -- control socket (push-to-talk, mute, voice changes) -----------------

    def control(self, command: str) -> str:
        cmd, _, arg = command.strip().partition(" ")
        cmd = cmd.lower()
        if cmd == "listen":
            if self.muted:
                self.muted = False
                save_settings(muted=False)
            self.listen_now.set()
            self.speaker.stop()
            return "ok listening"
        if cmd in ("mute", "unmute", "toggle-mute"):
            self.muted = (not self.muted) if cmd == "toggle-mute" else cmd == "mute"
            save_settings(muted=self.muted)
            self.hud.set("muted" if self.muted else "idle")
            return "ok muted" if self.muted else "ok unmuted"
        if cmd == "stop":
            self.speaker.stop()
            return "ok stopped"
        if cmd == "voices":
            return "ok " + ",".join(sorted(self.speaker.tts.get_voices()))
        if cmd == "voice":
            if not self.speaker.set_voice(arg.strip()):
                return "error unknown voice"
            save_settings(voice=arg.strip())
            return f"ok voice {arg.strip()}"
        if cmd == "speed":
            try:
                speed = min(1.6, max(0.6, float(arg)))
            except ValueError:
                return "error bad speed"
            self.speaker.speed = speed
            save_settings(speed=speed)
            return f"ok speed {speed}"
        if cmd == "status":
            return f"ok {self.hud.state} voice={self.speaker.voice} speed={self.speaker.speed} muted={self.muted}"
        return "error unknown command"

    def serve_control(self) -> None:
        RUNTIME.mkdir(parents=True, exist_ok=True)
        try:
            CONTROL_SOCKET.unlink()
        except FileNotFoundError:
            pass
        srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        srv.bind(str(CONTROL_SOCKET))
        os.chmod(CONTROL_SOCKET, 0o600)
        srv.listen(4)

        def loop() -> None:
            while self.running:
                try:
                    conn, _ = srv.accept()
                except OSError:
                    return
                with conn:
                    try:
                        conn.settimeout(3)
                        line = conn.recv(1024).decode(errors="replace").strip()
                        conn.sendall((self.control(line) + "\n").encode())
                    except Exception as e:
                        log.debug("Control connection: %s", e)

        threading.Thread(target=loop, name="control", daemon=True).start()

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

    def record_utterance(self, start_timeout: float, already: list[np.ndarray] | None = None) -> np.ndarray | None:
        """Waits up to start_timeout for speech, then records until a pause. None if nobody spoke.
        `already` is speech captured while interrupting JARVIS: recording continues from it."""
        self.vad.reset_states()
        self.hud.set("listening")
        pre_roll: list[np.ndarray] = []
        audio: list[np.ndarray] = list(already or [])
        started = bool(audio)
        silence = 0.0
        waited = 0.0
        chunk_s = CHUNK / RATE
        while self.running:
            chunk = self.mic.read(timeout=1.0)
            if chunk is None:
                continue
            WIDGET.mic(chunk)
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

    def converse(self, start_timeout: float, already: list[np.ndarray] | None = None) -> None:
        """Pauses any playing media for the whole conversation, then resumes it."""
        self.media.pause_all()
        try:
            self._converse(start_timeout, already)
        finally:
            self.media.resume()

    def _converse(self, start_timeout: float, already: list[np.ndarray] | None = None) -> None:
        """Listen, ask, answer; then keep the conversation open for follow-ups."""
        while self.running:
            audio = self.record_utterance(start_timeout, already)
            already = None
            if audio is None:
                return
            t0 = time.monotonic()
            text = self.stt(audio)
            log.info("Heard (%.1fs): %r", time.monotonic() - t0, text)
            if not text:
                return
            if STOP_PHRASES.fullmatch(text.strip().lower()):
                chime("done")
                return
            if MEDIA_REQUEST.search(text.lower()):
                self.media.keep_paused()
            self.hud.set("thinking", heard=text)
            res = self.ask_interruptibly(text)
            if res is None:  # cancelled by "stop"
                WIDGET.send({"t": "cancelled"})
                chime("done")
                return
            if res.get("listen"):  # cancelled by "Hey Jarvis": take the new request
                chime("wake")
                start_timeout = self.cfg.listen_seconds
                continue
            reply = res.get("reply") or res.get("voiceResponse") or "Done."
            log.info("Reply (%.1fs): %s", time.monotonic() - t0, reply)
            interruption = self.speak_interruptibly(reply)
            if interruption is not None:
                # The user cut in: listen to them right away (continuing what they already said).
                already = interruption
                start_timeout = self.cfg.listen_seconds
                continue
            # Follow-up window (longer when JARVIS asked a yes/no question).
            start_timeout = self.cfg.followup_seconds * (2 if res.get("awaitingConfirmation") or reply.rstrip().endswith("?") else 1)

    def ask_interruptibly(self, text: str) -> dict | None:
        """Asks the server while still listening: "stop" cancels (None), "Hey Jarvis" cancels and listens again."""
        result: dict = {}
        worker = threading.Thread(target=lambda: result.update(self.server.ask(text)), name="ask", daemon=True)
        worker.start()
        self.reset_wake()
        self.vad.reset_states()
        speech: list[np.ndarray] = []
        silence = 0.0
        chunk_s = CHUNK / RATE
        while worker.is_alive() and self.running:
            chunk = self.mic.read(timeout=0.2)
            if chunk is None:
                continue
            if self.heard_wake_word(chunk):
                log.info("Cancelled by the wake word")
                self.server.cancel()
                worker.join(timeout=10)
                self.reset_wake()
                self.mic.drain()
                return {"listen": True}
            prob = float(self.vad.predict(chunk, frame_size=640))
            if prob > 0.5:
                speech.append(chunk)
                silence = 0.0
            elif speech:
                speech.append(chunk)
                silence += chunk_s
                if silence >= 0.6:
                    if len(speech) * chunk_s <= 2.5:  # short phrase: maybe "stop"
                        said = self.stt(np.concatenate(speech))
                        if said and CANCEL_PHRASES.fullmatch(said.strip().lower()):
                            log.info("Cancelled: %r", said)
                            self.server.cancel()
                            worker.join(timeout=10)
                            return None
                    speech, silence = [], 0.0
        worker.join()
        return result

    def speak_interruptibly(self, text: str) -> list[np.ndarray] | None:
        """Speaks text, listening the whole time. Returns None if it finished, or the audio the
        user has said so far if they interrupted (empty after "Hey Jarvis")."""
        self.mic.drain()
        self.hud.set("speaking", said=text)
        self.speaker.say(text)
        self.reset_wake()
        self.vad.reset_states()
        barge = BargeInDetector()
        while self.speaker.speaking:
            chunk = self.mic.read(timeout=0.2)
            if chunk is None:
                continue
            if self.heard_wake_word(chunk):
                self.speaker.stop()
                self.reset_wake()
                self.mic.drain()
                chime("wake")
                return []
            if not self.cfg.barge_in:
                continue
            prob = float(self.vad.predict(chunk, frame_size=640))
            if barge.suspected is None:
                if barge.suspect(chunk, prob):
                    self.speaker.pause()  # silence now; decide in a moment
                continue
            verdict = barge.confirm(chunk, prob)
            if verdict is True:
                speech = barge.suspected or []
                self.speaker.stop()
                self.reset_wake()
                log.info("Interrupted by the user")
                return speech
            if verdict is False:
                self.speaker.resume()
        # Don't let the tail of our own voice count as the user's follow-up.
        time.sleep(0.15)
        self.mic.drain()
        return None

    # -- main loop -------------------------------------------------------------

    def run(self) -> None:
        self.mic.start()
        self.serve_control()
        self.server.listen_for_announcements(self.announcements.put)
        if not self.server.healthy():
            log.warning("JARVIS server is not reachable at %s yet; will keep trying on each request.", self.cfg.url)
        log.info("Ready. Say “Hey Jarvis”.")
        while self.running:
            self.hud.set("muted" if self.muted else "idle")
            if self.listen_now.is_set():  # push-to-talk
                self.listen_now.clear()
                self.mic.drain()
                chime("wake")
                self.converse(self.cfg.listen_seconds)
                self.reset_wake()
                self.mic.drain()
                continue
            try:
                text = self.announcements.get_nowait()
                log.info("Announcement: %s", text)
                chime("done")
                interruption = self.speak_interruptibly(text)
                if interruption is None:
                    continue
                self.converse(self.cfg.listen_seconds, interruption)
                continue
            except queue.Empty:
                pass
            chunk = self.mic.read(timeout=0.5)
            if chunk is None or self.muted:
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
        try:
            CONTROL_SOCKET.unlink()
        except FileNotFoundError:
            pass
        self.speaker.stop()
        self.mic.stop()


# --------------------------------------------------------------------------- CLI


def check(cfg: Config) -> int:
    """Self-test: models present, audio tools present, server reachable, key accepted."""
    ok = True
    for name in ["oww/hey_jarvis_v0.1.onnx", "oww/melspectrogram.onnx", "oww/embedding_model.onnx", "oww/silero_vad.onnx", "voices-v1.0.bin"]:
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
    parser.add_argument("--listen", action="store_true", help="push-to-talk: make the running client listen now (bind this to a key)")
    parser.add_argument("--toggle-mute", action="store_true", help="mute/unmute the microphone of the running client")
    parser.add_argument("--stop", action="store_true", help="stop speaking")
    parser.add_argument("--control", metavar="CMD", help="send a raw control command (voices, voice NAME, speed X, status)")
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    for noisy in ("httpx", "httpcore", "socketio", "engineio", "faster_whisper", "phonemizer"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    # Kokoro's phonemizer warns "words count mismatch" on most sentences; it's harmless.
    logging.getLogger("phonemizer").setLevel(logging.ERROR)
    remote = "listen" if args.listen else "toggle-mute" if args.toggle_mute else "stop" if args.stop else args.control
    if remote:
        try:
            print(send_control(remote))
            return 0
        except OSError as e:
            print(f"JARVIS voice client is not running ({e})", file=sys.stderr)
            return 1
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
