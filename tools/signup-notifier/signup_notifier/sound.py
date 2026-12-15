"""Звук: встроенный перезвон генерируется в WAV (без зависимостей) и играется системными средствами."""
from __future__ import annotations

import math
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

RATE = 22050


def generate_chime(path: Path) -> Path:
    """Восходящее арпеджио C5-E5-G5-C6 с затуханием, ~0.9 с."""
    notes = [(523.25, 0.00), (659.25, 0.12), (783.99, 0.24), (1046.5, 0.36)]
    total = 0.95
    n = int(RATE * total)
    samples = [0.0] * n
    for freq, start in notes:
        s0 = int(start * RATE)
        for i in range(s0, n):
            t = (i - s0) / RATE
            env = min(1.0, t / 0.005) * math.exp(-t * 5.5)
            samples[i] += 0.28 * env * (math.sin(2 * math.pi * freq * t) + 0.3 * math.sin(4 * math.pi * freq * t))
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, v)) * 32000)) for v in samples))
    return path


class Player:
    def __init__(self, custom: str = "", muted: bool = False, log=print):
        self.muted, self.log = muted, log
        self.path: Path | None = None
        if muted:
            return
        if custom:
            p = Path(custom).expanduser()
            if p.is_file():
                self.path = p
            else:
                log(f"SOUND_FILE не найден ({p}), используется встроенный звук")
        if self.path is None:
            try:
                self.path = generate_chime(Path(tempfile.gettempdir()) / "nisha-signup-chime.wav")
            except OSError as exc:
                log(f"Не удалось создать звук: {exc}")

    def play(self) -> bool:
        """Не блокирует. Возвращает False, если проиграть нечем (тогда окно вызовет bell)."""
        if self.muted or self.path is None:
            return False
        p = str(self.path)
        try:
            if sys.platform.startswith("win"):
                import winsound

                winsound.PlaySound(p, winsound.SND_FILENAME | winsound.SND_ASYNC)
                return True
            if sys.platform == "darwin":
                cmd = ["afplay", p]
            else:
                cmd = next(
                    ([c, *a, p] for c, a in (("paplay", []), ("pw-play", []), ("aplay", ["-q"]), ("ffplay", ["-nodisp", "-autoexit", "-loglevel", "quiet"])) if shutil.which(c)),
                    None,
                )
            if not cmd:
                return False
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except Exception as exc:  # звук не должен ронять программу
            self.log(f"Ошибка звука: {exc}")
            return False
