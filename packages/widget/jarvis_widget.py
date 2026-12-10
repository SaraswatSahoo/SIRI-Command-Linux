#!/usr/bin/env python3
"""
JARVIS desktop buddy: a tiny pixel robot in a screen corner that shows what JARVIS is doing.

  listening  -> cyan equalizer that moves with your voice
  thinking   -> a bubble with playful status words, or what it is actually doing ("Typing…")
  speaking   -> amber equalizer that moves with JARVIS's voice
  done/error -> a happy hop or a sad shake, then it fades away

It only appears while JARVIS is active. Click it to talk (or to stop it talking),
right-click to mute, double-click to dismiss.

Runs on the system Python (GTK4 + gtk4-layer-shell). gtk4-layer-shell must be loaded before
libwayland, so start it with LD_PRELOAD=/usr/lib/libgtk4-layer-shell.so (the service does this).
Live data arrives as JSON datagrams on $XDG_RUNTIME_DIR/jarvis/widget.sock from the voice client.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import socket
import sys
import threading
import time
from pathlib import Path

import cairo
import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
gi.require_version("Gtk4LayerShell", "1.0")
from gi.repository import Gdk, GLib, Gtk  # noqa: E402
from gi.repository import Gtk4LayerShell as LayerShell  # noqa: E402

RUNTIME = Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}") / "jarvis"
WIDGET_SOCKET = RUNTIME / "widget.sock"
CONTROL_SOCKET = RUNTIME / "voice.sock"
SETTINGS_FILE = Path.home() / ".config" / "jarvis" / "widget.json"

DEFAULTS = {"corner": "bottom-right", "size": 0.6, "margin": 12, "linger": 3.0, "peek": False}
RECORDING_FLAG = RUNTIME / "recording"

BANDS = 9
WIDTH, HEIGHT = 270, 178  # layout size at size 1.0 (logical px)

# ---- palette ----------------------------------------------------------------------------

def rgb(h: str, a: float = 1.0) -> tuple[float, float, float, float]:
    h = h.lstrip("#")
    return (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255, a)


OUT = rgb("#0a0d16")
BODY = rgb("#2c3654")
BODY_L = rgb("#46557f")
BODY_D = rgb("#1d2540")
SCREEN = rgb("#070b16")
STALK = rgb("#7a86a8")
FEET = rgb("#151b2e")
CHEEK = rgb("#ff7aa8")

GLOW = {
    "sleep": rgb("#6f7a96"),
    "idle": rgb("#9fd8ff"),
    "listening": rgb("#3ee8ff"),
    "thinking": rgb("#b48cff"),
    "speaking": rgb("#ffb02e"),
    "done": rgb("#5dff9a"),
    "error": rgb("#ff5d6c"),
    "muted": rgb("#7b8299"),
}
MIC_COLOR = rgb("#3ee8ff")
TTS_COLOR = rgb("#ffb02e")

THINKING_WORDS = [
    "Pondering", "Tinkering", "Noodling", "Conjuring", "Percolating", "Scheming", "Whirring",
    "Calibrating", "Brewing", "Untangling", "Beep-booping", "Rummaging", "Cogitating", "Finagling",
    "Mulling", "Fiddling", "Computing", "Wrangling bits", "Consulting the circuits", "Thinking",
]

TOOL_WORDS = {
    "type_text": "Typing", "press_keys": "Pressing keys", "copy_selection": "Copying", "paste_clipboard": "Pasting",
    "launch_app": "Opening an app", "close_window": "Closing a window", "focus_window": "Switching windows",
    "move_window": "Shuffling windows", "list_windows": "Peeking at windows", "run_command": "Running a command",
    "set_volume": "Turning knobs", "media_control": "Poking the music", "set_brightness": "Adjusting the lights",
    "look_at_screen": "Looking at the screen", "computer_look": "Looking at the screen", "click": "Clicking",
    "scroll": "Scrolling", "drag": "Dragging", "browser_open": "Browsing", "browser_read": "Reading the page",
    "browser_click": "Clicking around", "browser_type": "Filling things in", "browser_tabs": "Juggling tabs",
    "browser_screenshot": "Snapping the page", "disk_report": "Measuring the disk", "clean_up": "Tidying up",
    "start_coding_session": "Summoning a coder", "list_projects": "Finding projects", "remember": "Memorizing",
    "recall": "Remembering", "set_reminder": "Setting a reminder", "system_status": "Checking vitals",
    "ring_phone": "Ringing your phone", "send_to_phone": "Beaming to your phone", "phone_status": "Pinging your phone",
    "screen_to_phone": "Beaming the screen", "whats_running": "Taking a look around", "recent_activity": "Checking the log",
    "save_schedule": "Penciling it in", "list_schedules": "Checking the calendar", "power_action": "Flipping switches",
    "lock_screen": "Locking up", "notify": "Sending a note", "run_routine": "Running a routine",
    "voice_settings": "Tuning my voice", "read_text_file": "Reading", "write_text_file": "Writing",
    "find_files": "Searching files", "web_search": "Searching the web",
    "bluetooth": "Fiddling with Bluetooth", "cancel_reminder": "Cancelling a reminder", "check_updates": "Checking for updates",
    "delete_routine": "Deleting a routine", "docker_control": "Herding containers", "docker_list": "Counting containers",
    "do_not_disturb": "Hushing notifications", "forget": "Forgetting", "get_audio_status": "Listening to the speakers",
    "get_brightness": "Checking the lights", "get_system_status": "Checking vitals", "git_pull": "Pulling code",
    "git_status": "Checking git", "ha_call_service": "Talking to the house", "ha_find_entities": "Looking around the house",
    "ha_get_state": "Checking the house", "install_package": "Installing", "list_apps": "Looking through apps",
    "list_directory": "Peeking in a folder", "list_jobs": "Checking jobs", "list_reminders": "Checking reminders",
    "list_routines": "Checking routines", "media_status": "Checking the music", "move_window_to_workspace": "Moving a window",
    "night_light": "Warming the screen", "open_in_editor": "Opening the editor", "open_path": "Opening a file",
    "open_terminal": "Opening a terminal", "open_url": "Opening a link", "play_on_youtube": "Finding it on YouTube",
    "read_clipboard": "Reading the clipboard", "remove_package": "Uninstalling", "save_routine": "Saving a routine",
    "search_in_browser": "Searching", "search_packages": "Searching packages", "send_notification": "Sending a note",
    "set_audio_output": "Switching speakers", "set_mute": "Muting", "set_wifi": "Flipping Wi-Fi",
    "switch_workspace": "Switching workspace", "take_screenshot": "Snapping a screenshot", "toggle_schedule": "Updating a schedule",
    "update_memory": "Updating my notes", "update_system": "Updating the system", "wifi_connect": "Joining Wi-Fi",
    "wifi_status": "Checking Wi-Fi", "window_layout": "Arranging windows", "write_clipboard": "Copying",
}


def tool_word(tool: str) -> str:
    if tool in TOOL_WORDS:
        return TOOL_WORDS[tool]
    if tool.startswith("browser_"):
        return "Browsing"
    if tool.startswith("ha_"):
        return "Talking to the house"
    return tool.replace("_", " ").capitalize() if tool else "Working"


def load_settings() -> dict:
    s = dict(DEFAULTS)
    try:
        s.update(json.loads(SETTINGS_FILE.read_text()))
    except (OSError, ValueError):
        pass
    return s


def save_settings(**changes: object) -> None:
    current: dict = {}
    try:
        current = json.loads(SETTINGS_FILE.read_text())
    except (OSError, ValueError):
        pass
    current.update(changes)
    SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
    SETTINGS_FILE.write_text(json.dumps(current, indent=1))


def battery_percent() -> int | None:
    for bat in sorted(Path("/sys/class/power_supply").glob("BAT*")):
        try:
            return int((bat / "capacity").read_text().strip())
        except (OSError, ValueError):
            continue
    return None


def cursor_and_monitor() -> tuple[tuple[int, int], tuple[int, int, int, int]] | None:
    """Global cursor position and the (x, y, w, h) of the monitor it is on, in logical pixels."""
    import subprocess

    try:
        pos = subprocess.run(["hyprctl", "cursorpos"], capture_output=True, text=True, timeout=1).stdout.strip()
        x, y = (int(float(v)) for v in pos.split(","))
        mons = json.loads(subprocess.run(["hyprctl", "-j", "monitors"], capture_output=True, text=True, timeout=1).stdout)
    except Exception:
        return None
    for m in mons:
        w, h = round(m["width"] / m["scale"]), round(m["height"] / m["scale"])
        if m["x"] <= x < m["x"] + w and m["y"] <= y < m["y"] + h:
            return (x, y), (m["x"], m["y"], w, h)
    return None


def is_night(now: float | None = None) -> bool:
    hour = time.localtime(now).tm_hour
    return hour >= 23 or hour < 6


def send_control(command: str) -> None:
    """Tells the voice client to listen, stop or (un)mute. Runs off the UI thread."""

    def go() -> None:
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
                sock.settimeout(3)
                sock.connect(str(CONTROL_SOCKET))
                sock.sendall(command.encode() + b"\n")
                sock.recv(256)
        except OSError:
            pass

    threading.Thread(target=go, daemon=True).start()


def ease_out_back(x: float) -> float:
    c1, c3 = 1.70158, 2.70158
    return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2


# ---- the character (drawn on a tiny pixel canvas, then scaled up without smoothing) -----

SPRITE_W, SPRITE_H = 24, 18


def draw_sprite(look: tuple[int, int], eyes: str, mouth: str, mouth_open: int, glow, arms: str, cheeks: bool, blink_dim: bool) -> cairo.ImageSurface:
    """Draws the robot at 1 px per pixel; the caller scales it up with nearest-neighbour filtering."""
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, SPRITE_W, SPRITE_H)
    c = cairo.Context(surf)

    def r(x: int, y: int, w: int, h: int, col) -> None:
        c.set_source_rgba(*col)
        c.rectangle(x, y, w, h)
        c.fill()

    # antenna
    r(11, 2, 2, 1, STALK)
    r(10, 0, 4, 2, glow)
    r(11, 0, 1, 1, rgb("#ffffff", 0.75))
    # arms (behind the body)
    left_y, right = 9, (20, 9)
    if arms == "wave1":
        right = (20, 6)
    elif arms == "wave2":
        right = (21, 5)
    elif arms == "up":
        left_y, right = 6, (20, 6)
    for ax, ay in ((2, left_y), right):
        r(ax, ay, 2, 3, BODY)
        r(ax, ay, 2, 1, BODY_L)
        r(ax, ay + 2, 2, 1, BODY_D)
    # body with rounded corners
    r(5, 3, 14, 1, OUT)
    r(4, 4, 1, 11, OUT)
    r(19, 4, 1, 11, OUT)
    r(5, 15, 14, 1, OUT)
    r(5, 4, 14, 11, BODY)
    r(5, 4, 14, 1, BODY_L)
    r(5, 5, 1, 7, BODY_L)
    r(5, 14, 14, 1, BODY_D)
    # face screen
    r(6, 6, 12, 7, SCREEN)
    for x, y in ((6, 6), (17, 6), (6, 12), (17, 12)):
        r(x, y, 1, 1, BODY)
    # feet
    r(7, 16, 3, 1, FEET)
    r(14, 16, 3, 1, FEET)

    dx = max(-1, min(1, look[0]))
    dy = max(-1, min(1, look[1]))
    eye = glow if not blink_dim else (glow[0], glow[1], glow[2], 0.55)
    for ex in (8, 14):
        x, y = ex + dx, 7 + dy
        if eyes in ("blink", "closed"):
            r(x, y + 1, 2, 1, eye)
        elif eyes == "wide":
            r(x, 6, 2, 3, eye)
        elif eyes == "happy":
            hx = 8 if ex == 8 else 14  # ^ shapes, mirrored around the face centre
            r(hx, 8, 1, 1, eye)
            r(hx + 1, 7, 1, 1, eye)
            r(hx + 2, 8, 1, 1, eye)
        elif eyes == "sad":
            if ex == 8:
                r(x, y, 1, 1, eye)
                r(x + 1, y + 1, 1, 1, eye)
            else:
                r(x + 1, y, 1, 1, eye)
                r(x, y + 1, 1, 1, eye)
        else:
            r(x, y, 2, 2, eye)
    m = (glow[0], glow[1], glow[2], 0.9)
    if mouth == "smile":
        r(10, 10, 1, 1, m)
        r(11, 11, 2, 1, m)
        r(13, 10, 1, 1, m)
    elif mouth == "talk":
        if mouth_open <= 0:
            r(11, 11, 2, 1, m)
        elif mouth_open == 1:
            r(11, 10, 2, 2, m)
        else:
            r(10, 10, 4, 2, m)
    elif mouth == "o":
        r(11, 10, 2, 2, m)
    elif mouth == "flat":
        r(10, 11, 4, 1, m)
    elif mouth == "zip":
        for i in range(6):
            r(9 + i, 11, 1, 1, m if i % 2 == 0 else rgb("#3a4058"))
    elif mouth == "wobble":
        r(10, 11, 1, 1, m)
        r(11, 10, 2, 1, m)
        r(13, 11, 1, 1, m)
    if cheeks:
        r(7, 11, 1, 1, CHEEK)
        r(16, 11, 1, 1, CHEEK)
    surf.flush()
    return surf


class Buddy:
    def __init__(self, app: Gtk.Application, settings: dict, demo: bool = False) -> None:
        self.settings = settings
        self.S = 5  # sprite pixel size in layout units
        # overall zoom: 1.0 = big, 0.6 = default; one sprite pixel becomes 5 * size screen pixels
        self.Z = max(0.3, min(1.5, float(settings.get("size", DEFAULTS["size"]))))
        self.W, self.H = round(WIDTH * self.Z), round(HEIGHT * self.Z)
        self.linger = float(settings.get("linger", 3.0))
        self.demo = demo

        # live state
        self.voice_state = "idle"
        self.voice_seen = False
        self.cmd_active = False
        self.cmd_started_at = 0.0
        self.tool_label = ""
        self.tool_until = 0.0
        self.mood = ""  # done | error | cancelled | giggle | muted | unmuted
        self.mood_until = 0.0
        self.mood_text = ""
        self.levels = {"mic": [0.0] * BANDS, "tts": [0.0] * BANDS}
        self.targets = {"mic": [0.0] * BANDS, "tts": [0.0] * BANDS}
        self.last_level_at = {"mic": 0.0, "tts": 0.0}

        # animation
        self.visible = False
        self.shown_at = 0.0
        self.last_active = 0.0
        self.alpha = 0.0
        self.word = random.choice(THINKING_WORDS)
        self.word_at = 0.0
        self.next_blink = time.monotonic() + 2
        self.blink_until = 0.0
        self.look = [0, 0]
        self.look_until = 0.0
        self.hover_x: float | None = None
        self.wave_until = 0.0
        self.hop_at = 0.0
        self.shake_at = 0.0
        self.spin_at = 0.0
        self.clicks: list[float] = []
        self.pending_click: int | None = None
        self.tick_id: int | None = None
        self.frame = 0
        self.heard = ""
        self.said = ""
        self.icon = ""  # reaction icon: bell | box | paper | sweat | bang | ""
        self.peek = bool(settings.get("peek", False))
        self.recording: str | None = None
        self.recording_since = 0.0
        self.drag: dict | None = None
        self.dragging = False

        win = Gtk.ApplicationWindow(application=app, title="JARVIS buddy")
        win.set_default_size(self.W, self.H)
        win.set_resizable(False)
        win.set_decorated(False)
        LayerShell.init_for_window(win)
        LayerShell.set_namespace(win, "jarvis-buddy")
        LayerShell.set_layer(win, LayerShell.Layer.OVERLAY)
        LayerShell.set_keyboard_mode(win, LayerShell.KeyboardMode.NONE)
        corner = str(settings.get("corner", "bottom-right"))
        margin = int(settings.get("margin", 18))
        self.corner = corner
        # Saved position after dragging: distance from the anchored edges.
        self.mx = int(settings.get("margin_x", margin))
        self.my = int(settings.get("margin_y", margin))
        for edge, on in (
            (LayerShell.Edge.BOTTOM, "bottom" in corner),
            (LayerShell.Edge.TOP, "top" in corner),
            (LayerShell.Edge.RIGHT, "right" in corner),
            (LayerShell.Edge.LEFT, "left" in corner),
        ):
            LayerShell.set_anchor(win, edge, on)
        self.apply_margins(win)

        css = Gtk.CssProvider()
        css.load_from_string("window, window.background { background: transparent; box-shadow: none; }")
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

        area = Gtk.DrawingArea()
        area.set_content_width(self.W)
        area.set_content_height(self.H)
        area.set_draw_func(self.draw)
        win.set_child(area)
        self.win, self.area = win, area

        click = Gtk.GestureClick()
        click.set_button(0)
        click.connect("pressed", self.on_click)
        area.add_controller(click)
        drag = Gtk.GestureDrag()
        drag.set_button(1)
        drag.connect("drag-begin", self.on_drag_begin)
        drag.connect("drag-update", self.on_drag_update)
        drag.connect("drag-end", self.on_drag_end)
        area.add_controller(drag)
        motion = Gtk.EventControllerMotion()
        motion.connect("enter", self.on_enter)
        motion.connect("motion", lambda _c, x, _y: setattr(self, "hover_x", x / self.Z))
        motion.connect("leave", self.on_leave)
        area.add_controller(motion)
        win.connect("realize", lambda *_: GLib.idle_add(self.set_input_region))

        self.open_socket()
        GLib.timeout_add_seconds(1, self.poll)
        if self.peek:
            GLib.idle_add(self.show_peek)
        if demo:
            self.run_demo()

    def apply_margins(self, win: Gtk.Window | None = None) -> None:
        win = win or self.win
        LayerShell.set_margin(win, LayerShell.Edge.RIGHT, self.mx if "right" in self.corner else 0)
        LayerShell.set_margin(win, LayerShell.Edge.LEFT, self.mx if "left" in self.corner else 0)
        LayerShell.set_margin(win, LayerShell.Edge.BOTTOM, self.my if "bottom" in self.corner else 0)
        LayerShell.set_margin(win, LayerShell.Edge.TOP, self.my if "top" in self.corner else 0)

    def show_peek(self) -> bool:
        self.force_show()
        return False

    def poll(self) -> bool:
        """Once a second, even while hidden: the REC indicator and peek mode."""
        try:
            title = RECORDING_FLAG.read_text().strip() or "Recording"
            if self.recording is None:
                self.recording_since = RECORDING_FLAG.stat().st_mtime
            self.recording = title
        except OSError:
            self.recording = None
        if self.recording or self.peek:
            self.force_show()
        return True

    def force_show(self) -> None:
        if not self.visible:
            self.visible = True
            self.shown_at = time.monotonic()
            self.alpha = 0.0
            self.win.set_visible(True)
            GLib.idle_add(self.set_input_region)
        if self.tick_id is None:
            self.tick_id = self.area.add_tick_callback(self.on_tick)

    # -- dragging --------------------------------------------------------------------

    def on_drag_begin(self, _g: Gtk.GestureDrag, _x: float, _y: float) -> None:
        where = cursor_and_monitor()
        self.drag = {"cursor": where[0], "mon": where[1], "mx": self.mx, "my": self.my} if where else None
        self.dragging = False

    def on_drag_update(self, _g: Gtk.GestureDrag, dx: float, dy: float) -> None:
        if not self.drag:
            return
        if not self.dragging and abs(dx) + abs(dy) < 6:
            return
        if not self.dragging:
            self.dragging = True
            self.cancel_pending_click()
        where = cursor_and_monitor()
        if not where:
            return
        (cx, cy), (_, _, mw, mh) = where[0], self.drag["mon"]
        sx, sy = self.drag["cursor"]
        ddx, ddy = cx - sx, cy - sy
        self.mx = int(self.drag["mx"] - ddx if "right" in self.corner else self.drag["mx"] + ddx)
        self.my = int(self.drag["my"] - ddy if "bottom" in self.corner else self.drag["my"] + ddy)
        self.mx = max(0, min(mw - self.W, self.mx))
        self.my = max(0, min(mh - self.H, self.my))
        self.apply_margins()
        self.last_active = time.monotonic()

    def on_drag_end(self, _g: Gtk.GestureDrag, _dx: float, _dy: float) -> None:
        if self.dragging:
            save_settings(margin_x=self.mx, margin_y=self.my)
            self.set_mood("done", "I like it here!", 1.4)
            GLib.timeout_add(300, lambda: setattr(self, "dragging", False) or False)
        self.drag = None

    # -- geometry ------------------------------------------------------------------

    @property
    def char_box(self) -> tuple[int, int, int, int]:
        w, h = SPRITE_W * self.S, SPRITE_H * self.S
        return (WIDTH - w) // 2, 26, w, h

    @property
    def slot_box(self) -> tuple[int, int, int, int]:
        _, cy, _, ch = self.char_box
        return 6, cy + ch + 8, WIDTH - 12, 34

    def set_input_region(self) -> bool:
        surface = self.win.get_surface()
        if surface is None:
            return False
        x, y, w, h = self.char_box
        sx, sy, sw, sh = self.slot_box
        z = self.Z
        rects = [(x, y - 20, w, h + 20), (sx + 50, sy, sw - 100, sh)]
        region = cairo.Region([cairo.RectangleInt(int(a * z), int(b * z), int(c * z) + 1, int(d * z) + 1) for a, b, c, d in rects])
        surface.set_input_region(region)
        return False

    # -- data in -------------------------------------------------------------------

    def open_socket(self) -> None:
        RUNTIME.mkdir(parents=True, exist_ok=True)
        try:
            WIDGET_SOCKET.unlink()
        except FileNotFoundError:
            pass
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        self.sock.bind(str(WIDGET_SOCKET))
        os.chmod(WIDGET_SOCKET, 0o600)
        self.sock.setblocking(False)
        try:
            gi.require_version("GLibUnix", "2.0")
            from gi.repository import GLibUnix

            GLibUnix.fd_add_full(GLib.PRIORITY_DEFAULT, self.sock.fileno(), GLib.IOCondition.IN, self.on_socket)
        except (ImportError, ValueError):
            GLib.unix_fd_add_full(GLib.PRIORITY_DEFAULT, self.sock.fileno(), GLib.IOCondition.IN, self.on_socket)

    def on_socket(self, *_: object) -> bool:
        while True:
            try:
                data = self.sock.recv(16384)
            except BlockingIOError:
                break
            except OSError:
                break
            try:
                self.handle(json.loads(data))
            except (ValueError, TypeError, KeyError):
                continue
        return True

    def handle(self, msg: dict) -> None:
        now = time.monotonic()
        t = msg.get("t")
        if t == "lvl":
            src = "tts" if msg.get("src") == "tts" else "mic"
            b = [float(v) for v in (msg.get("b") or [])][:BANDS]
            self.targets[src] = b + [0.0] * (BANDS - len(b))
            self.last_level_at[src] = now
            return
        if t == "announce":
            self.react(str(msg.get("kind") or "info"), str(msg.get("text") or ""))
            return
        if t == "state":
            if msg.get("heard"):
                self.heard = str(msg["heard"])
            if msg.get("said"):
                self.said = str(msg["said"])
            state = str(msg.get("state") or "idle")
            prev = self.voice_state
            self.voice_state = state
            if state == "thinking" and prev != "thinking":
                self.tool_label = ""
                self.word = random.choice(THINKING_WORDS)
                self.word_at = now
            if state == "muted" and prev != "muted" and self.voice_seen:
                self.set_mood("muted", "Shh… mic muted", 2.2)
            elif prev == "muted" and state == "idle" and self.voice_seen:
                self.set_mood("unmuted", "Mic on — say “Hey Jarvis”", 2.2)
            self.voice_seen = True
        elif t == "cancelled":
            self.set_mood("cancelled", "Okay, stopped", 1.6)
        elif t == "cmd":
            ev = msg.get("ev")
            if ev == "started":
                self.cmd_active = True
                self.cmd_started_at = now
                self.tool_label = ""
                self.mood = ""
                self.word = random.choice(THINKING_WORDS)
                self.word_at = now
            elif ev == "tool":
                self.tool_label = tool_word(str(msg.get("tool") or ""))
                self.tool_until = now + 30
            elif ev == "action":
                if msg.get("ok") is False:
                    self.tool_label = "Hmm, retrying"
                    self.tool_until = now + 3
            elif ev == "completed":
                self.cmd_active = False
                self.tool_label = ""
                status = msg.get("status")
                if status == "error":
                    self.set_mood("error", "That didn't work", 2.5)
                elif status == "awaiting_confirmation":
                    self.set_mood("done", "Waiting for your OK", 2.5)
                else:
                    self.set_mood("done", "Done!", 1.8)
        self.wake()

    def react(self, kind: str, text: str) -> None:
        """A short pop-in for things that happen on their own (reminders, finished jobs, alerts, shares)."""
        low = text.lower()
        short = text if len(text) <= 34 else text[:32].rstrip() + "…"
        if "battery" in low and ("low" in low or "percent" in low):
            self.icon = "sweat"
            self.set_mood("error", "Battery's getting low!", 4)
        elif any(w in low for w in ("fail", "crash", "error", "didn't")):
            self.icon = "bang"
            self.set_mood("error", short, 4)
        elif kind == "reminder":
            self.icon = "bell"
            self.set_mood("done", short, 4)
        elif "phone" in low:
            self.icon = "box"
            self.set_mood("done", "Got it from your phone!", 3.5)
        elif any(w in low for w in ("research", "notes", "report")):
            self.icon = "paper"
            self.set_mood("done", short, 4)
        elif kind == "job":
            self.icon = ""
            self.set_mood("done", short, 3.5)
        else:
            self.icon = "bang"
            self.set_mood("info", short, 3.5)

    def set_mood(self, mood: str, text: str, seconds: float) -> None:
        now = time.monotonic()
        self.mood, self.mood_text, self.mood_until = mood, text, now + seconds
        if mood == "done":
            self.hop_at = now
        elif mood in ("error", "cancelled"):
            self.shake_at = now
        self.wake()

    # -- visibility ----------------------------------------------------------------

    @property
    def active(self) -> bool:
        now = time.monotonic()
        if self.cmd_active and now - self.cmd_started_at > 300:
            self.cmd_active = False  # never got a "completed": don't stay up forever
        return (
            self.voice_state in ("listening", "thinking", "speaking")
            or self.cmd_active
            or now < self.mood_until
            or now < self.wave_until
            or now < self.spin_at + 1.0
            or self.hover_x is not None
            or self.dragging
            or self.recording is not None
        )

    def wake(self) -> None:
        if self.active:
            self.last_active = time.monotonic()
        if not self.visible and self.active:
            self.visible = True
            self.shown_at = time.monotonic()
            self.alpha = 0.0
            self.win.set_visible(True)
            GLib.idle_add(self.set_input_region)
            if self.tick_id is None:
                self.tick_id = self.area.add_tick_callback(self.on_tick)

    def hide_now(self) -> None:
        self.visible = False
        self.win.set_visible(False)
        if self.tick_id is not None:
            self.area.remove_tick_callback(self.tick_id)
            self.tick_id = None

    def on_tick(self, *_: object) -> bool:
        now = time.monotonic()
        if self.active:
            self.last_active = now
        idle_for = now - self.last_active
        self.frame += 1
        if idle_for > self.linger and self.peek:
            self.alpha = max(0.55, self.alpha - 1 / 18) if self.alpha > 0.55 else min(0.55, self.alpha + 1 / 18)
            if self.frame % 6:  # asleep: a few frames a second is plenty
                return True
        elif idle_for > self.linger:
            self.alpha = max(0.0, self.alpha - 1 / 18)
            if self.alpha <= 0.0:
                self.tick_id = None
                self.visible = False
                self.win.set_visible(False)
                return False
        else:
            self.alpha = min(1.0, self.alpha + 1 / 6)
        # smooth equalizer: fast attack, slower release; silence if packets stop coming
        for src in ("mic", "tts"):
            if now - self.last_level_at[src] > 0.25:
                self.targets[src] = [v * 0.8 for v in self.targets[src]]
            lv, tg = self.levels[src], self.targets[src]
            for i in range(BANDS):
                lv[i] = tg[i] if tg[i] > lv[i] else lv[i] * 0.82 + tg[i] * 0.18
        # blinking and glancing around
        if now >= self.next_blink:
            self.blink_until = now + 0.12
            self.next_blink = now + random.uniform(2.2, 5.0)
        if now >= self.look_until:
            self.look = [random.choice((-1, 0, 0, 1)), random.choice((0, 0, -1))]
            self.look_until = now + random.uniform(0.8, 2.2)
        if self.word_at and now - self.word_at > 2.2:
            self.word = random.choice([w for w in THINKING_WORDS if w != self.word])
            self.word_at = now
        self.area.queue_draw()
        return True

    # -- input -----------------------------------------------------------------------

    def on_click(self, gesture: Gtk.GestureClick, n_press: int, _x: float, _y: float) -> None:
        now = time.monotonic()
        button = gesture.get_current_button()
        self.clicks = [t for t in self.clicks if now - t < 1.6] + [now]
        if len(self.clicks) >= 4:
            self.clicks.clear()
            self.cancel_pending_click()
            self.spin_at = now
            self.set_mood("giggle", "Hehe, that tickles!", 1.6)
            return
        if button == 3:
            send_control("toggle-mute")
            return
        if button != 1:
            return
        if n_press >= 2:
            self.cancel_pending_click()
            self.mood_until = 0.0
            self.last_active = 0.0
            self.alpha = min(self.alpha, 0.6)
            if self.voice_state == "speaking":
                send_control("stop")
            return
        self.cancel_pending_click()
        self.pending_click = GLib.timeout_add(260, self.single_click)

    def cancel_pending_click(self) -> None:
        if self.pending_click is not None:
            GLib.source_remove(self.pending_click)
            self.pending_click = None

    def single_click(self) -> bool:
        self.pending_click = None
        if self.dragging:
            return False
        if self.voice_state == "speaking":
            send_control("stop")
            self.set_mood("cancelled", "Okay, I'll be quiet", 1.4)
        elif self.voice_state != "listening":
            send_control("listen")
        return False

    def on_enter(self, *_: object) -> None:
        self.wave_until = time.monotonic() + 1.2
        self.wake()

    def on_leave(self, *_: object) -> None:
        self.hover_x = None

    # -- drawing -----------------------------------------------------------------------

    def face_state(self) -> str:
        now = time.monotonic()
        if now < self.mood_until and self.mood in ("done", "error", "muted", "giggle", "cancelled", "info"):
            return {"cancelled": "idle", "giggle": "done", "info": "idle"}.get(self.mood, self.mood)
        if self.voice_state in ("listening", "thinking", "speaking", "muted"):
            return self.voice_state
        if self.cmd_active:
            return "thinking"
        if not self.active and now - self.last_active > self.linger and self.peek:
            return "sleep"
        return "idle"

    def slot_content(self) -> tuple[str, object]:
        now = time.monotonic()
        if self.voice_state == "speaking":
            return "eq", "tts"
        if self.voice_state == "listening":
            return "eq", "mic"
        if now < self.mood_until and self.mood_text:
            return "text", self.mood_text
        if self.voice_state == "thinking" or self.cmd_active:
            if self.tool_label and now < self.tool_until:
                return "busy", self.tool_label + "…"
            return "busy", self.word + "…"
        if self.recording:
            el = int(time.time() - self.recording_since)
            return "rec", f"REC {el // 60:02d}:{el % 60:02d} · {self.recording}"
        if self.hover_x is not None:
            cards = [time.strftime("%H:%M") + (f" · battery {battery_percent()}%" if battery_percent() is not None else "")]
            if self.heard:
                cards.append(f"You: {self.heard}")
            if self.said:
                cards.append(f"Me: {self.said}")
            return "text", cards[int(now / 2.2) % len(cards)]
        return "none", None

    def draw(self, _area: Gtk.DrawingArea, cr: cairo.Context, _w: int, _h: int) -> None:
        now = time.monotonic()
        if self.alpha <= 0:
            return
        cr.push_group()
        cr.scale(self.Z, self.Z)
        state = self.face_state()
        glow = GLOW.get(state, GLOW["idle"])

        # --- character transform
        cx, cy, cw, ch = self.char_box
        t_show = now - self.shown_at
        pop = ease_out_back(min(1.0, t_show / 0.38)) if t_show < 0.38 else 1.0
        bob_speed = {"listening": 3.2, "speaking": 2.6, "thinking": 1.6}.get(state, 1.1)
        y_off = math.sin(now * bob_speed * math.pi) * (2.5 if state != "thinking" else 1.5)
        x_off = 0.0
        sx, sy = 1.0, 1.0
        if state == "speaking":
            lvl = sum(self.levels["tts"]) / BANDS
            sy = 1.0 + lvl * 0.06
            sx = 1.0 - lvl * 0.03
        if now - self.hop_at < 0.7:
            p = (now - self.hop_at) / 0.7
            y_off -= abs(math.sin(p * math.pi * 2)) * 16 * (1 - p)
            if p < 0.12 or 0.45 < p < 0.55:
                sx, sy = 1.08, 0.92  # squash on landing
        if now - self.shake_at < 0.5:
            p = (now - self.shake_at) / 0.5
            x_off = math.sin(p * math.pi * 8) * 5 * (1 - p)
        if now - self.spin_at < 0.9:
            sx *= math.cos((now - self.spin_at) / 0.9 * math.pi * 2)
        sx *= pop
        sy *= pop

        # --- expression
        eyes, mouth, mouth_open, arms, cheeks = "normal", "smile", 0, "down", False
        look = list(self.look)
        if self.hover_x is not None:
            look = [(-1 if self.hover_x < cx + cw * 0.35 else 1 if self.hover_x > cx + cw * 0.65 else 0), 0]
        if state == "listening":
            eyes, mouth, look = "wide", "o", [look[0], -1]
        elif state == "thinking":
            phase = int(now / 0.45) % 4
            look = [(-1, 0, 1, 0)[phase], -1]
            mouth = "flat"
        elif state == "speaking":
            lvl = max(self.levels["tts"]) if self.levels["tts"] else 0
            mouth, mouth_open = "talk", (2 if lvl > 0.62 else 1 if lvl > 0.3 else 0)
            eyes = "normal"
        elif state == "done":
            eyes, mouth, cheeks = "happy", "smile", True
            arms = "up" if now - self.hop_at < 0.7 else "down"
        elif state == "error":
            eyes, mouth = "sad", "wobble"
        elif state == "muted":
            eyes, mouth = "closed", "zip"
        if state == "sleep":
            eyes, mouth, look = "closed", "flat", [0, 0]
        elif state == "idle" and is_night() and now - self.shown_at < 1.4:
            eyes, mouth = "closed", "o"  # a big night-time yawn
        elif state == "idle" and is_night():
            eyes = "blink"  # sleepy half-closed eyes
        if now < self.blink_until and eyes in ("normal", "wide"):
            eyes = "blink"
        if now < self.wave_until and state not in ("done",):
            arms = "wave1" if int(now * 6) % 2 == 0 else "wave2"
            if state == "idle":
                cheeks = True
        if self.mood == "giggle" and now < self.mood_until:
            eyes, mouth, cheeks = "happy", "talk", True
            mouth_open = 1 + int(now * 8) % 2

        sprite = draw_sprite(tuple(look), eyes, mouth, mouth_open, glow, arms, cheeks, state == "muted")

        # antenna glow halo (pulsing)
        pulse = 0.5 + 0.5 * math.sin(now * (6 if state == "thinking" else 3))
        if state == "thinking" and int(now * 3) % 2 == 0:
            pulse *= 0.4
        ax = cx + cw / 2 + x_off
        ay = cy + y_off + self.S
        halo = cairo.RadialGradient(ax, ay, 1, ax, ay, self.S * 4.5)
        halo.add_color_stop_rgba(0, glow[0], glow[1], glow[2], 0.45 * (0.5 + pulse / 2) if state != "idle" else 0.18)
        halo.add_color_stop_rgba(1, glow[0], glow[1], glow[2], 0)
        cr.set_source(halo)
        cr.arc(ax, ay, self.S * 4.5, 0, 2 * math.pi)
        cr.fill()

        # soft ground shadow
        cr.save()
        sh_w = cw * 0.42 * (1 - min(0.4, abs(min(0, y_off)) / 40))
        cr.translate(cx + cw / 2 + x_off, cy + ch + 2)
        cr.scale(1, 0.25)
        cr.arc(0, 0, sh_w, 0, 2 * math.pi)
        cr.set_source_rgba(0, 0, 0, 0.18)
        cr.fill()
        cr.restore()

        # the pixel robot itself
        cr.save()
        cr.translate(cx + cw / 2 + x_off, cy + ch + y_off)  # pivot: feet
        cr.scale(sx * self.S, sy * self.S)
        cr.translate(-SPRITE_W / 2, -SPRITE_H)
        pat = cairo.SurfacePattern(sprite)
        pat.set_filter(cairo.FILTER_NEAREST)
        cr.set_source(pat)
        cr.paint()
        cr.restore()

        # thinking puff and done sparkles
        if state == "thinking":
            for i in range(3):
                ph = (now * 1.2 + i / 3) % 1.0
                px = cx + cw * 0.80 + i * 7 + ph * 4
                py = cy + 14 - ph * 18
                cr.set_source_rgba(glow[0], glow[1], glow[2], 0.85 * (1 - ph))
                s = 3 + i * 1.5
                cr.rectangle(int(px), int(py), s, s)
                cr.fill()
        if state == "done" or (self.mood == "giggle" and now < self.mood_until):
            for i, (fx, fy) in enumerate(((0.05, 0.25), (0.95, 0.35), (0.12, 0.75), (0.9, 0.8))):
                tw = 0.5 + 0.5 * math.sin(now * 9 + i * 1.7)
                if tw < 0.25:
                    continue
                self.pixel_star(cr, cx + cw * fx, cy + ch * fy + y_off * 0.5, 3, (glow[0], glow[1], glow[2], tw))
        if state in ("muted", "sleep"):
            self.small_text(cr, "z", cx + cw * 0.85, cy + 12 + math.sin(now * 2) * 3, glow, 13)
            if state == "sleep":
                self.small_text(cr, "z", cx + cw * 0.95, cy + 2 + math.sin(now * 2 + 1) * 3, glow, 10)
        if self.icon and now < self.mood_until:
            self.draw_icon(cr, self.icon, cx + cw * 0.02, cy + 4 + math.sin(now * 6) * 2, now)
        if self.recording and int(now * 2) % 2 == 0:
            cr.set_source_rgba(1.0, 0.25, 0.3, 0.95)
            cr.arc(cx + cw * 0.92, cy + 8, 5, 0, 2 * math.pi)
            cr.fill()

        # --- slot below: equalizer or status bubble
        kind, val = self.slot_content()
        if kind == "eq":
            self.draw_eq(cr, str(val))
        elif kind in ("busy", "text"):
            self.draw_bubble(cr, str(val), busy=kind == "busy", color=glow)
        elif kind == "rec":
            self.draw_bubble(cr, str(val), busy=False, color=rgb("#ff4058"))

        cr.pop_group_to_source()
        cr.paint_with_alpha(self.alpha)

    def draw_icon(self, cr: cairo.Context, icon: str, x: float, y: float, now: float) -> None:
        """Tiny pixel props for reactions (3 px per pixel)."""
        p = 3
        art = {
            "bell": (["..y..", ".yyy.", ".yyy.", "yyyyy", "..o.."], {"y": "#ffd23e", "o": "#b88a1a"}),
            "box": (["bbbbb", "bkbkb", "bbbbb", "bbbbb"], {"b": "#c98b4a", "k": "#7a5128"}),
            "paper": (["wwww.", "wkkww", "wwwww", "wkkkw", "wwwww"], {"w": "#f2f4ff", "k": "#8890b0"}),
            "sweat": ([".c.", "ccc", "ccc", ".c."], {"c": "#6ec8ff"}),
            "bang": (["r", "r", "r", ".", "r"], {"r": "#ff5d6c"}),
        }.get(icon)
        if not art:
            return
        rows, pal = art
        if icon == "bell":
            x += math.sin(now * 18) * 2  # ringing
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch in pal:
                    cr.set_source_rgba(*rgb(pal[ch]))
                    cr.rectangle(int(x + i * p), int(y + j * p), p, p)
                    cr.fill()

    def pixel_star(self, cr: cairo.Context, x: float, y: float, s: int, col) -> None:
        cr.set_source_rgba(*col)
        x, y = int(x), int(y)
        cr.rectangle(x, y - s, s, s * 3)
        cr.rectangle(x - s, y, s * 3, s)
        cr.fill()

    def small_text(self, cr: cairo.Context, text: str, x: float, y: float, col, size: int) -> None:
        cr.select_font_face("JetBrainsMono Nerd Font", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        cr.set_font_size(size)
        cr.set_source_rgba(*col)
        cr.move_to(x, y)
        cr.show_text(text)

    def pill(self, cr: cairo.Context, x: float, y: float, w: float, h: float) -> None:
        rad = h / 2
        cr.new_sub_path()
        cr.arc(x + w - rad, y + rad, rad, -math.pi / 2, math.pi / 2)
        cr.arc(x + rad, y + rad, rad, math.pi / 2, 3 * math.pi / 2)
        cr.close_path()

    def draw_eq(self, cr: cairo.Context, src: str) -> None:
        sx, sy, sw, sh = self.slot_box
        col = TTS_COLOR if src == "tts" else MIC_COLOR
        bar_w, gap, block_h, block_gap, blocks = 10, 4, 3, 1, 7
        total = BANDS * bar_w + (BANDS - 1) * gap
        x0 = sx + (sw - total) / 2
        pw = total + 34
        self.pill(cr, sx + (sw - pw) / 2, sy, pw, sh)
        cr.set_source_rgba(0.04, 0.06, 0.11, 0.78)
        cr.fill_preserve()
        cr.set_source_rgba(col[0], col[1], col[2], 0.35)
        cr.set_line_width(1.2)
        cr.stroke()
        levels = self.levels[src]
        base_y = sy + sh - 6
        idle = 0.5 + 0.5 * math.sin(time.monotonic() * 4)
        for i in range(BANDS):
            # gentle visual gain toward the middle, so speech looks lively
            v = min(1.0, levels[i] * (1.15 + 0.25 * math.sin(math.pi * (i + 0.5) / BANDS)))
            n = max(1, round(v * blocks))
            bx = x0 + i * (bar_w + gap)
            for j in range(blocks):
                by = base_y - (j + 1) * (block_h + block_gap) + block_gap
                if j < n:
                    a = 0.55 + 0.45 * (j / blocks)
                    cr.set_source_rgba(col[0], col[1], col[2], a)
                else:
                    cr.set_source_rgba(col[0], col[1], col[2], 0.07 + (0.05 * idle if j == 0 else 0))
                cr.rectangle(int(bx), int(by), bar_w, block_h)
                cr.fill()
        # tiny source marker: a dot on the left
        mx = sx + (sw - pw) / 2 + 12
        cr.set_source_rgba(*col)
        cr.arc(mx, sy + sh / 2, 3, 0, 2 * math.pi)
        cr.fill()

    def draw_bubble(self, cr: cairo.Context, text: str, busy: bool, color) -> None:
        sx, sy, sw, sh = self.slot_box
        cr.select_font_face("JetBrainsMono Nerd Font", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        cr.set_font_size(13 * max(1.0, 0.82 / self.Z))  # stay readable when the buddy is small
        max_text = sw - 50
        while cr.text_extents(text).x_advance > max_text and len(text) > 4:
            text = text[:-2].rstrip() + "…"
        ext = cr.text_extents(text)
        spinner_w = 16 if busy else 0
        pw = ext.x_advance + 28 + spinner_w
        px = sx + (sw - pw) / 2
        self.pill(cr, px, sy, pw, sh)
        cr.set_source_rgba(0.04, 0.06, 0.11, 0.82)
        cr.fill_preserve()
        cr.set_source_rgba(color[0], color[1], color[2], 0.4)
        cr.set_line_width(1.2)
        cr.stroke()
        now = time.monotonic()
        tx = px + 14 + spinner_w
        ty = sy + sh / 2 + ext.height / 2 - 1
        if busy:
            # pixel spinner: one bright dot running round a 3x3 ring
            ring = [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (1, 2), (0, 2), (0, 1)]
            head = int(now * 12) % len(ring)
            for k, (gx, gy) in enumerate(ring):
                age = (head - k) % len(ring)
                a = max(0.12, 1 - age * 0.28)
                cr.set_source_rgba(color[0], color[1], color[2], a)
                cr.rectangle(px + 12 + gx * 4, sy + sh / 2 - 6 + gx * 0 + gy * 4, 3, 3)
                cr.fill()
        # word fade between changes
        fade = 1.0
        if busy and self.word_at:
            age = now - self.word_at
            fade = min(1.0, age / 0.25)
        cr.move_to(tx, ty)
        cr.text_path(text)
        if busy:
            # shimmer sweeping across the text
            span = ext.x_advance + 80
            pos = tx - 40 + (now * 120) % span
            grad = cairo.LinearGradient(pos - 40, 0, pos + 40, 0)
            base = (0.82, 0.84, 0.95, 0.75 * fade)
            grad.add_color_stop_rgba(0, *base)
            grad.add_color_stop_rgba(0.5, color[0], color[1], color[2], fade)
            grad.add_color_stop_rgba(1, *base)
            cr.set_source(grad)
        else:
            cr.set_source_rgba(0.92, 0.94, 1.0, 0.95)
        cr.fill()

    # -- demo (for screenshots and testing) --------------------------------------------------

    def run_demo(self) -> None:
        steps: list[tuple[float, dict]] = [
            (0.0, {"t": "state", "state": "listening"}),
            (0.1, {"t": "lvl_wave", "src": "mic"}),
            (2.6, {"t": "state", "state": "thinking", "heard": "open firefox"}),
            (2.7, {"t": "cmd", "ev": "started", "source": "voice"}),
            (5.0, {"t": "cmd", "ev": "tool", "tool": "launch_app"}),
            (6.5, {"t": "cmd", "ev": "completed", "status": "success"}),
            (6.6, {"t": "state", "state": "speaking"}),
            (6.7, {"t": "lvl_wave", "src": "tts"}),
            (9.5, {"t": "state", "state": "idle"}),
        ]
        start = time.monotonic()

        def step() -> bool:
            el = time.monotonic() - start
            while steps and steps[0][0] <= el:
                _, m = steps.pop(0)
                if m["t"] == "lvl_wave":
                    self._wave_src = m["src"]
                else:
                    self.handle(m)
            src = getattr(self, "_wave_src", None)
            if src and self.voice_state in ("listening", "speaking"):
                self.handle({"t": "lvl", "src": src, "b": [max(0.0, min(1.0, 0.5 + 0.45 * math.sin(el * 7 + i * 0.9) * random.random())) for i in range(BANDS)]})
            return bool(steps) or self.voice_state != "idle"

        GLib.timeout_add(33, step)


def main() -> int:
    parser = argparse.ArgumentParser(description="JARVIS desktop buddy")
    parser.add_argument("--demo", action="store_true", help="play a short demo of every state")
    args = parser.parse_args()
    if not LayerShell.is_supported():
        print("This compositor doesn't support wlr-layer-shell (or LD_PRELOAD=/usr/lib/libgtk4-layer-shell.so is missing).", file=sys.stderr)
    settings = load_settings()
    app = Gtk.Application(application_id="dev.jarvis.buddy")
    holder: dict[str, Buddy] = {}

    def activate(a: Gtk.Application) -> None:
        if "b" in holder:
            return
        holder["b"] = Buddy(a, settings, demo=args.demo)
        a.hold()  # stay alive while the window is hidden

    app.connect("activate", activate)
    return app.run([sys.argv[0]])


if __name__ == "__main__":
    sys.exit(main())
