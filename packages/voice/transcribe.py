"""
Transcribes a recording for JARVIS's lecture/meeting notes, on the CPU with faster-whisper.

  transcribe.py <audio file> <transcript.txt> [model]

Writes "[mm:ss] text" lines and prints progress ("progress 42") to stderr.
Runs at low priority so the laptop stays responsive.
"""

from __future__ import annotations

import os
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

MODELS = Path(__file__).resolve().parent / "models"


def load_audio(path: str) -> np.ndarray:
    """16 kHz mono float32. Reads JARVIS's own WAV recordings directly; anything else goes through ffmpeg
    (faster-whisper's built-in decoder needs a PyAV version that isn't always installed)."""
    try:
        with wave.open(path, "rb") as w:
            if w.getframerate() == 16000 and w.getnchannels() == 1 and w.getsampwidth() == 2:
                return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    except (wave.Error, EOFError, OSError):
        pass
    raw = subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def main() -> int:
    if len(sys.argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    audio, out = sys.argv[1], Path(sys.argv[2])
    model_name = sys.argv[3] if len(sys.argv) > 3 else "small.en"
    try:
        os.nice(10)
    except OSError:
        pass
    from faster_whisper import WhisperModel

    threads = max(2, (os.cpu_count() or 4) // 2)  # leave half the CPU for everything else
    root = MODELS / "whisper"
    try:
        model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=threads, download_root=str(root), local_files_only=True)
    except Exception:
        model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=threads, download_root=str(root))
    segments, info = model.transcribe(
        load_audio(audio),
        language="en" if model_name.endswith(".en") else None,
        vad_filter=True,  # skip silences
        beam_size=1,
    )
    total = max(1.0, float(info.duration))
    last = -1
    tmp = out.with_suffix(".part")
    with tmp.open("w") as f:
        for seg in segments:
            m, s = divmod(int(seg.start), 60)
            f.write(f"[{m:02d}:{s:02d}] {seg.text.strip()}\n")
            pct = min(100, int(seg.end / total * 100))
            if pct != last:
                last = pct
                print(f"progress {pct}", file=sys.stderr, flush=True)
    tmp.replace(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
