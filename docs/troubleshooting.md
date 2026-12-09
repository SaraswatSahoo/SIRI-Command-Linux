# Troubleshooting

Start with the logs: `journalctl --user -u jarvis -u jarvis-voice -e`

| Symptom | Fix |
|---|---|
| Typing, key presses or window commands do nothing | JARVIS needs Hyprland (`hyprctl`) and `wl-clipboard`. It detects both the classic and the Lua (`hyprland.lua`, 0.56+) dispatch syntax. Text is typed by pasting it (your clipboard is put back afterwards), so the target app must accept pastes. |
| "Claude Code isn't signed in" | Run `claude auth login`, then `systemctl --user restart jarvis`. |
| "needs extra usage credits" | The Claude Code model isn't included in your plan. Set `CLAUDE_CODE_MODEL=sonnet` in `.env` and restart. |
| "hit the usage limit on your Claude plan" | Your subscription's limit is used up until it resets. Simple commands still work offline. |
| "I can't sign in to Claude" | Run `ant auth login`, or set `ANTHROPIC_API_KEY` in `.env`, then `systemctl --user restart jarvis`. |
| "My Claude account seems to be out of credit" | Add credit in the Claude Console. Simple commands keep working offline in the meantime. |
| Server won't start: "Invalid configuration" | The message names the bad setting in `.env`. `SIRI_API_KEY` must be at least 24 characters. |
| "Port 7341 is already in use" | Another copy is running (`systemctl --user status jarvis`), or change `SERVER_PORT`. |
| The dashboard says the key was rejected | Use the exact `SIRI_API_KEY` value from `.env`. |
| Siri says it can't connect | Check that Tailscale is connected on both devices, that the URL uses the laptop's Tailscale IP and port 7341, and that the header is exactly `Authorization: Bearer <key>`. |
| The wake word doesn't trigger | Run `packages/voice/.venv/bin/python packages/voice/jarvis_voice.py --check`. Make sure the right microphone is the default (`wpctl status`) and its volume isn't too low. Try `WAKE_THRESHOLD=0.35`. |
| The wake word triggers by itself | Raise `WAKE_THRESHOLD` (0.6–0.7). |
| Voice is slow to answer | Use `WHISPER_MODEL=base.en` or `CLAUDE_EFFORT=low`. Most of the delay is Claude thinking. |
| "Open X" picks the wrong app | Use the name shown in your app launcher, or ask "list apps matching X". |
| Volume, brightness or media do nothing | Install the tool listed in [installation.md](installation.md); `get_system_status` and the logs show which one is missing. |
| Installs say they need a password | That's by design. Install in a terminal, or opt in with `sudo bash scripts/setup-sudoers.sh`. |
| JARVIS forgot what we were talking about | Conversation context resets after 30 idle minutes (`SESSION_IDLE_MINUTES`). Long-term memories (Memory page) are kept. |
| Start a fresh conversation | Click "New chat" in the dashboard, or `POST /api/sessions/<id>/reset`. |

## Testing without speaking

```bash
cd packages/voice
.venv/bin/python jarvis_voice.py --say "Good evening. All systems nominal."   # test the voice
.venv/bin/python jarvis_voice.py --ask "what's my battery?"                   # round trip through the server
```
