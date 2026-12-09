-- Optional push-to-talk key for JARVIS (Hyprland Lua config). Paste into ~/.config/hypr/hyprland.lua
-- (or a file it loads). SUPER+ALT+J starts listening without the wake word; SUPER+ALT+SHIFT+J mutes/unmutes.
hl.bind("SUPER + ALT + J", hl.dsp.exec_cmd("/home/saraswat/SIRI-Command-Linux/packages/voice/.venv/bin/python /home/saraswat/SIRI-Command-Linux/packages/voice/jarvis_voice.py --listen"))
hl.bind("SUPER + ALT + SHIFT + J", hl.dsp.exec_cmd("/home/saraswat/SIRI-Command-Linux/packages/voice/.venv/bin/python /home/saraswat/SIRI-Command-Linux/packages/voice/jarvis_voice.py --toggle-mute"))
