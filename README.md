# JARVIS for Arch Linux

A personal assistant for your Arch Linux laptop (Hyprland, Wayland). It is powered by Claude, and you can talk to it in three ways:

- **Voice on the laptop.** Say "Hey Jarvis", then talk. Reply naturally afterwards; you don't need the wake word again.
- **Siri on your iPhone.** "Hey Siri, Jarvis", then your request. Works from anywhere over Tailscale.
- **The web dashboard.** Chat, approve actions, and manage memory, routines and reminders.

It does things on your computer instead of explaining how. It holds a real conversation, notices how you're feeling, and remembers what matters to you.

```
 "Hey Jarvis" (openWakeWord) ─┐
 Siri Shortcut (HTTPS/Tailscale) ─┼─► JARVIS server ──► Claude (tool use, web search, adaptive thinking)
 Web dashboard ─────────────────┘   │                         │
                                    │   ◄── 60+ typed tools ──┘
                                    ├─ Hyprland / PipeWire / NetworkManager / pacman / files / browser
                                    ├─ Memory (SQLite FTS), reminders, routines, audit log
                                    └─ Proactive alerts → voice, desktop notification, phone push
```

## What it can do

| Area | Examples |
|---|---|
| Conversation | "I've had a rough day." "Tell me a joke." "Explain Rust lifetimes simply." |
| Apps and windows | "Open VS Code." "Close all Chrome windows." "Move Spotify to workspace 3." "What's on my screen?" |
| Sound and media | "Volume 40." "I can't hear anything." "Skip this song." "Play lofi on YouTube." |
| Display | "It's too bright." "Night light on." "Do not disturb." |
| System | "How's my laptop doing?" "Lock the screen." "Shut down" (asks first). "Any updates?" "Install htop" (asks first). |
| Network | "Which Wi-Fi am I on?" "Turn on Bluetooth." "Connect my headphones." |
| Files | "Find my resume." "What's in Downloads?" "Read my notes file." |
| Dev | "Git status of my project." "Pull the latest." "Open a terminal in ~/code/app." "Restart the db container." |
| Web | "What's the weather in Bangalore?" "Search GitHub for hyprland plugins." |
| Memory | "Remember that I take my coffee black." "What do you know about me?" "Forget that." |
| Reminders | "Remind me to stretch in 30 minutes." "Wake me at 7." |
| Routines | "I'm going to code" runs VS Code, a terminal and GitHub. "Good night" pauses media, dims the screen and turns on night light. You can create your own. |
| Smart home | Lights, switches and climate through Home Assistant (optional). |

## Safety

Actions that are destructive or hard to undo **always ask first**: shutdown or reboot, shell commands, installing or removing packages, overwriting files, and closing many windows. You answer by voice ("yes"/"no"), with Siri, or with the Approve and Cancel buttons in the dashboard.

- Every request needs your secret key. Comparison is constant-time, and both the HTTP API and the live WebSocket check it.
- File tools only work inside your home folder. Apps are launched by their desktop entry ID, never through a shell.
- Text from web pages, files and screenshots is treated as information, never as instructions.
- Every action is written to an audit log you can read in the dashboard.

## Install

```bash
bash scripts/setup.sh
# Brain: if Claude Code is signed in with your Claude subscription, JARVIS uses it automatically.
# For the pay-as-you-go API instead: CLAUDE_BACKEND=api in .env, then
ant auth login            # or set ANTHROPIC_API_KEY
systemctl --user restart jarvis
```

`setup.sh` does the following. It never uses sudo.
- checks your tools
- creates `.env` with a random access key
- builds the server and dashboard
- creates the voice environment and downloads its models (about 600 MB, kept inside `packages/voice/`)
- installs two systemd user services: `jarvis` (the server) and `jarvis-voice` (the wake word listener)

Then open **http://localhost:7341** and enter the `SIRI_API_KEY` from `.env`.

- iPhone setup: [docs/apple-shortcuts.md](docs/apple-shortcuts.md)
- Everything else: [docs/installation.md](docs/installation.md)
- If something doesn't work: [docs/troubleshooting.md](docs/troubleshooting.md)

## Day-to-day

```bash
systemctl --user status jarvis jarvis-voice     # running?
journalctl --user -u jarvis -u jarvis-voice -f  # live logs
systemctl --user restart jarvis                 # after editing .env
packages/voice/.venv/bin/python packages/voice/jarvis_voice.py --check   # voice self-test
```

## Development

```bash
npx pnpm@9 install
npx pnpm@9 test          # 100+ tests; fake shell and fake Claude, nothing touches your desktop
npx pnpm@9 typecheck
npx pnpm@9 dev           # server with reload + dashboard on :5173
```

The code is laid out as follows:
- `packages/server`: Express, Socket.IO and the Claude agent loop.
  - `src/tools`: one file per ability group.
  - `src/agent`: prompt, session loop, confirmations and offline rules.
- `packages/dashboard`: React and Tailwind.
- `packages/voice`: Python (openWakeWord, Silero VAD, faster-whisper, Kokoro).
- `packages/shared`: API types.

See [docs/architecture.md](docs/architecture.md) and [docs/api-reference.md](docs/api-reference.md).
