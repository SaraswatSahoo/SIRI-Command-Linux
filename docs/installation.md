# Installation and configuration

## Requirements

You need:
- Arch Linux with Hyprland. Other Wayland desktops work, but the window tools need Hyprland.
- Node.js 22.13 or newer (`sudo pacman -S nodejs`).
- `uv`, for the voice client's Python 3.12 environment (`sudo pacman -S uv`).

The following desktop tools are optional. Each one enables some abilities, and `setup.sh` prints the exact `pacman` command for any that are missing:

| Tool | Package | Used for |
|---|---|---|
| wpctl, pw-record, pw-play | wireplumber, pipewire | volume, mic, voice audio |
| pactl | libpulse | switching audio outputs |
| playerctl | playerctl | media control |
| brightnessctl | brightnessctl | screen brightness |
| grim | grim | screenshots and "what's on my screen" |
| wl-copy, wl-paste | wl-clipboard | clipboard |
| notify-send | libnotify | desktop notifications |
| nmcli | networkmanager | Wi-Fi |
| bluetoothctl | bluez-utils | Bluetooth |
| hyprsunset | hyprsunset | night light |
| yay | (AUR) | AUR search and installs |

## Setup

```bash
bash scripts/setup.sh                # everything
bash scripts/setup.sh --no-voice     # server and dashboard only
bash scripts/setup.sh --no-service   # don't install systemd services
```

It is safe to run again. An existing `.env` is kept.

### Claude sign-in

JARVIS can think with either of two brains. `CLAUDE_BACKEND=auto` (the default) uses the API if an API key is set, and otherwise Claude Code.

**Your Claude subscription (Pro/Max), with no API key.** If Claude Code is installed and signed in with your Claude account (`claude auth status` shows `"authMethod": "claude.ai"`), JARVIS uses it automatically. Each request runs `claude -p` in a locked-down mode:
- only JARVIS's own tools (served to it over a local MCP endpoint) and web search are available
- no shell, file or code tools
- none of your Claude Code settings, hooks or plugins
- risky actions still wait for your yes

Requests count toward your plan's usage limits. The default model is `sonnet` (`CLAUDE_CODE_MODEL`), because some models need extra usage credits on some plans. If Claude Code says its sign-in is expiring or has ended, run `claude auth login` (or `/login` inside `claude`) before continuing. Otherwise it can switch to a Console sign-in and bill that organization. Check that your plan's terms allow this kind of personal automation.

**The Anthropic API (pay as you go).** Set `CLAUDE_BACKEND=api`, then either:

- run `ant auth login` once (the browser sign-in; no key to copy), or
- add `ANTHROPIC_API_KEY=sk-ant-...` to `.env`.

The API backend uses `claude-opus-5-5` with server-side fallback enabled (`CLAUDE_FALLBACKS=true`): if the main model declines a request, a fallback model may answer.

Then run `systemctl --user restart jarvis`, and check the brain in use with `curl localhost:7341/api/health`. Without credentials, JARVIS still handles simple commands offline ("volume 30", "lock the screen", "what time is it") and tells you it can't reach Claude for everything else.

### Optional: passwordless package installs

`sudo bash scripts/setup-sudoers.sh` lets JARVIS run `pacman` without your password. Removals still ask for your confirmation. Installs and updates do too if you set `CONFIRM_LEVEL=standard`.

Passwordless pacman is effectively root access, so leave this off if you'd rather type your password. Remove it with `sudo bash scripts/setup-sudoers.sh --remove`.

## Configuration (`.env`)

Every setting is documented in `.env.example`. The important ones:

| Setting | Default | Meaning |
|---|---|---|
| `SIRI_API_KEY` | (generated) | access key for Siri, the dashboard and voice |
| `CLAUDE_MODEL` | `claude-opus-5-5` | the model |
| `CLAUDE_EFFORT` | `medium` | `low` is fastest, `max` is most thorough |
| `CLAUDE_FALLBACKS` | `true` | server-side fallback when the primary model declines a request |
| `CLAUDE_WEB_SEARCH` | `true` | web search for current information |
| `QUICK_COMMANDS` | `offline` | keyword shortcuts: only when offline, always, or never |
| `HOST` / `SERVER_PORT` | `0.0.0.0` / `7341` | where the server listens |
| `USER_NAME` | (blank) | how JARVIS addresses you |
| `NTFY_URL` | (blank) | push reminders to your phone via ntfy |
| `HASS_URL` / `HASS_TOKEN` | (blank) | Home Assistant |
| `WAKE_THRESHOLD` | `0.5` | lower means the wake word triggers more easily |
| `WHISPER_MODEL` | `small.en` | `base.en` is faster, `medium.en` is more accurate |
| `TTS_VOICE` | `bm_george` | Kokoro voice (British male); try `bm_lewis` or `am_michael` |

Restart after changing settings: `systemctl --user restart jarvis jarvis-voice`.

## Services

| Unit | Starts | Notes |
|---|---|---|
| `jarvis.service` | at boot (user lingering) | the server; Siri works even before you log in |
| `jarvis-voice.service` | with your Hyprland session | the wake word listener; needs the mic and speakers |

Each service restarts by itself if it crashes. Apps that JARVIS opens keep running across restarts.

## Uninstall

```bash
systemctl --user disable --now jarvis jarvis-voice
rm ~/.config/systemd/user/jarvis*.service
sudo bash scripts/setup-sudoers.sh --remove   # only if you enabled it
```


## Optional extras

- **Status icon in Waybar.** Add the block from `scripts/waybar-jarvis.jsonc` to your Waybar layout, along with `"custom/jarvis"` in a modules list. It shows idle, listening, thinking, speaking or muted. Left-click to talk, middle-click to mute, right-click to open the dashboard.
- **Things you can ask** (no setup needed):
  - **Work and screen:**
    - "What's this error?" reads the focused window and explains it, then fixes it.
    - "What did I work on yesterday?" and "How long was I on YouTube today?" use a private local journal kept for 30 days; turn it off with `ACTIVITY_JOURNAL=false`.
    - "Set up caliiber" opens the editor, a terminal and docker compose on an empty workspace. You can save your own setup.
  - **Research and notes:**
    - "Research X and leave me a report" runs in the background; reports go to `~/Documents/JARVIS/Research`.
    - "Take notes" or "record this lecture" records; "stop recording" transcribes on the laptop and writes notes in `~/Documents/JARVIS/Recordings`.
  - **Study:** "Summarise unit 3 PDF", "Quiz me on it", "Make flashcards".
  - **Clipboard and files:**
    - "What did I copy earlier?" and "Paste the link from before".
    - "Tidy my Downloads" sorts files into folders, can be undone, and only moves things to the Trash after you agree.
- **Buddy extras.**
  - Drag the buddy anywhere; it remembers the spot.
  - Hover over it for the time, battery and the last exchange.
  - It pops up for reminders, finished jobs, low battery and phone shares, shows a red REC dot while recording, and gets sleepy at night.
  - `"peek": true` in `widget.json` keeps a dozing buddy on screen all the time.
- **Desktop buddy.** A little pixel robot pops up in the bottom-right corner while JARVIS is active. It shows a cyan equalizer that follows your voice while JARVIS listens, a bubble with what it's doing ("Pondering…", "Typing…") while it works, and an amber equalizer while JARVIS speaks. Then it hops and fades away. Click it to talk (or to stop JARVIS talking), right-click to mute, double-click to dismiss. It also shows up for Siri and dashboard commands. Install it with:
  ```bash
  cp scripts/jarvis-widget.service ~/.config/systemd/user/
  systemctl --user enable --now jarvis-widget
  ```
  It uses the system Python with `gtk4-layer-shell` and `python-gobject` (`sudo pacman -S gtk4-layer-shell python-gobject`). Settings go in `~/.config/jarvis/widget.json`: `{"corner": "bottom-right", "size": 0.6, "margin": 12, "linger": 3}` (`size` 1.0 is the large version). Run `python3 packages/widget/jarvis_widget.py --demo` with `LD_PRELOAD=/usr/lib/libgtk4-layer-shell.so` to watch every state.
- **Push-to-talk key.** Paste `scripts/hyprland-jarvis.lua` into your Hyprland config: SUPER+ALT+J to talk, SUPER+ALT+SHIFT+J to mute (SUPER+J is often taken).
- **Away detection.** `scripts/hypridle-jarvis.conf` tells JARVIS when you've been idle for 5 minutes. Without it, JARVIS only notices the lock screen. While you're away, alerts go to your phone, and you get a "welcome back" recap when you return.
- **Phone push (ntfy).** Set `NTFY_URL=https://ntfy.sh/<a long random topic>` and subscribe to that topic in the ntfy iPhone app. Alerts reach your phone while you're away, and "send my screen to my phone" works. ntfy.sh is a public relay; anyone who knows the topic name can read it, so use a long random one, or self-host ntfy.
- **Phone ↔ laptop (KDE Connect).** `sudo pacman -S kdeconnect`, install KDE Connect on the iPhone, and pair them on the same Wi-Fi. This enables "ring my phone", "send this file/link to my phone" and phone battery checks. On iOS, SMS and notification mirroring aren't possible.
- **JARVIS's browser.** The first time JARVIS uses the web, it opens its own Chrome window with a separate profile (`~/.local/share/jarvis/chrome`). Sign in there only to the sites you want JARVIS to use. Your everyday Chrome profile is never touched.
