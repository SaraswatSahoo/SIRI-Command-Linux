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

JARVIS uses the standard Anthropic credential chain. Either:

- run `ant auth login` once (the browser sign-in; no key to copy), or
- add `ANTHROPIC_API_KEY=sk-ant-...` to `.env`.

Then run `systemctl --user restart jarvis`. Without credentials, JARVIS still handles simple commands offline ("volume 30", "lock the screen", "what time is it") and tells you it can't reach Claude for everything else.

### Optional: passwordless package installs

`sudo bash scripts/setup-sudoers.sh` lets JARVIS run `pacman` without your password. It still asks you to confirm every install, removal and update.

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
