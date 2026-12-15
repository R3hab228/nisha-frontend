"""Окно в стиле Win95/сайта: navy-заголовок .EXE, зелёный моно-текст, анимации. tkinter из стандартной библиотеки."""
from __future__ import annotations

import queue
import tkinter as tk

from .core import Notice

NAVY, NAVY_HI = "#000080", "#1084d0"
GREEN, YELLOW, BG, GRAY = "#00ff00", "#ffff00", "#050505", "#c0c0c0"
FONT = ("Courier New", 11, "bold")
W, H = 360, 150
SLIDE_MS, FRAME_MS, TYPE_MS = 380, 16, 28


class Popup:
    def __init__(self, root: tk.Tk, notice: Notice, seconds: float, on_close):
        self.root, self.notice, self.on_close = root, notice, on_close
        self.total_ms = int(seconds * 1000)
        self.closed = False
        self.top = tk.Toplevel(root)
        t = self.top
        t.overrideredirect(True)
        try:
            t.attributes("-topmost", True)
        except tk.TclError:
            pass
        sw, sh = t.winfo_screenwidth(), t.winfo_screenheight()
        self.x_end, self.y = sw - W - 16, sh - H - 64
        self.x_start = sw + 4
        t.geometry(f"{W}x{H}+{self.x_start}+{self.y}")
        t.configure(bg=GRAY, highlightthickness=0)

        frame = tk.Frame(t, bg=BG, highlightbackground="#808080", highlightthickness=2, bd=0)
        frame.pack(fill="both", expand=True, padx=2, pady=2)
        self.bar = tk.Frame(frame, bg=NAVY)
        self.bar.pack(fill="x")
        tk.Label(self.bar, text=f" {notice.title}", bg=NAVY, fg="white", font=FONT, anchor="w").pack(side="left")
        x = tk.Label(self.bar, text=" X ", bg=GRAY, fg="black", font=FONT, relief="raised", bd=2, cursor="hand2")
        x.pack(side="right", padx=2, pady=2)
        x.bind("<Button-1>", lambda e: self.close())

        head = tk.Frame(frame, bg=BG)
        head.pack(fill="x", padx=10, pady=(6, 0))
        self.badge = tk.Label(head, text="★ NEW ★", bg=BG, fg=YELLOW, font=FONT, anchor="w")
        self.badge.pack(side="left")
        if notice.stamp:
            self.clock = tk.Label(head, text=f"[ {notice.stamp} ]", bg=BG, fg=GREEN, font=FONT)
            self.clock.pack(side="right")
            self.clock.bind("<Button-1>", lambda e: self.close())
        head.bind("<Button-1>", lambda e: self.close())
        self.text = tk.Label(frame, text="", bg=BG, fg=GREEN, font=FONT, anchor="nw", justify="left")
        self.text.pack(fill="both", expand=True, padx=10)
        self.progress = tk.Canvas(frame, height=12, bg=BG, highlightthickness=0)
        self.progress.pack(fill="x", padx=10, pady=(0, 8))
        for w in (frame, self.text, self.badge, self.progress):
            w.bind("<Button-1>", lambda e: self.close())

        self.full = "\n".join(notice.lines)
        self.typed = 0
        self.elapsed = 0
        self._slide(0)

    # --- анимации ---
    def _slide(self, ms: int):
        if self.closed:
            return
        p = min(1.0, ms / SLIDE_MS)
        eased = 1 - (1 - p) ** 3
        self.top.geometry(f"+{int(self.x_start + (self.x_end - self.x_start) * eased)}+{self.y}")
        if p < 1.0:
            self.top.after(FRAME_MS, self._slide, ms + FRAME_MS)
        else:
            self._tick_type()
            self._tick_blink(0)
            self._tick_progress()

    def _tick_type(self):
        if self.closed:
            return
        self.typed = min(len(self.full), self.typed + 1)
        cursor = "█" if (self.typed < len(self.full) or (self.elapsed // 400) % 2 == 0) else " "
        self.text.config(text=self.full[: self.typed] + cursor)
        self.top.after(TYPE_MS if self.typed < len(self.full) else 120, self._tick_type)

    def _tick_blink(self, n: int):
        if self.closed or n > 9:
            self.bar.config(bg=NAVY)
            for child in self.bar.winfo_children()[:1]:
                child.config(bg=NAVY)
            self.badge.config(fg=YELLOW)
            return
        color = NAVY_HI if n % 2 == 0 else NAVY
        self.bar.config(bg=color)
        for child in self.bar.winfo_children()[:1]:
            child.config(bg=color)
        self.badge.config(fg=YELLOW if n % 2 == 0 else BG)
        self.top.after(140, self._tick_blink, n + 1)

    def _tick_progress(self):
        if self.closed:
            return
        self.elapsed += 100
        self.progress.delete("all")
        width = max(1, self.progress.winfo_width())
        blocks = 24
        left = max(0.0, 1 - self.elapsed / self.total_ms)
        n = int(blocks * left + 0.999)
        bw = width / blocks
        for i in range(n):
            self.progress.create_rectangle(i * bw + 1, 1, (i + 1) * bw - 2, 11, fill=GREEN, outline="")
        if self.elapsed >= self.total_ms:
            self.close()
        else:
            self.top.after(100, self._tick_progress)

    def close(self):
        if self.closed:
            return
        self.closed = True
        self._slide_out(0)

    def _slide_out(self, ms: int):
        p = min(1.0, ms / 260)
        try:
            self.top.geometry(f"+{int(self.x_end + (self.x_start - self.x_end) * p ** 2)}+{self.y}")
        except tk.TclError:
            p = 1.0
        if p < 1.0:
            self.top.after(FRAME_MS, self._slide_out, ms + FRAME_MS)
        else:
            try:
                self.top.destroy()
            except tk.TclError:
                pass
            self.on_close()


class Notifier:
    """Главный поток: очередь уведомлений, по одному окну за раз; сеть работает в другом потоке."""

    def __init__(self, display_seconds: float, play_sound):
        self.root = tk.Tk()
        self.root.withdraw()
        self.seconds, self.play_sound = display_seconds, play_sound
        self.q: "queue.Queue[Notice]" = queue.Queue()
        self.active: Popup | None = None
        self.root.after(200, self._pump)

    def push(self, notice: Notice):  # потокобезопасно
        self.q.put(notice)

    def _pump(self):
        if self.active is None:
            try:
                notice = self.q.get_nowait()
            except queue.Empty:
                notice = None
            if notice is not None:
                if not self.play_sound():
                    try:
                        self.root.bell()
                    except tk.TclError:
                        pass
                self.active = Popup(self.root, notice, self.seconds, self._done)
        self.root.after(200, self._pump)

    def _done(self):
        self.active = None

    def run(self):
        self.root.mainloop()
