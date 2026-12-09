"""Downloads every model the voice front end needs into ./models (idempotent)."""

from __future__ import annotations

import os
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
MODELS = HERE / "models"
KOKORO_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
KOKORO_FILES = ["kokoro-v1.0.onnx", "voices-v1.0.bin"]  # full precision: much more natural than int8, same speed


def fetch(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        print(f"  ok  {dest.name}")
        return
    print(f"  get {dest.name} …", flush=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    urllib.request.urlretrieve(url, tmp)
    tmp.rename(dest)


def main() -> int:
    whisper_model = os.environ.get("WHISPER_MODEL", "small.en")
    MODELS.mkdir(exist_ok=True)

    print("Wake word (openWakeWord: hey_jarvis + feature/VAD models)")
    from openwakeword.utils import download_models

    download_models(["hey_jarvis_v0.1"], target_directory=str(MODELS / "oww"))

    print("Text to speech (Kokoro, int8)")
    for name in KOKORO_FILES:
        fetch(f"{KOKORO_BASE}/{name}", MODELS / name)

    print(f"Speech to text (faster-whisper {whisper_model}, int8)")
    from faster_whisper import WhisperModel

    WhisperModel(whisper_model, device="cpu", compute_type="int8", download_root=str(MODELS / "whisper"))
    print("All models ready.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
