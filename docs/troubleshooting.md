# SIRI Command — Troubleshooting Guide

## Common Issues

### Server Won't Start

#### "Cannot find module" errors
```bash
# Rebuild shared types
pnpm --filter @siri-command/shared run build

# Reinstall dependencies
pnpm install
```

#### Port 3000 already in use
```bash
# Find what's using port 3000
lsof -i :3000
# or
ss -tlnp | grep 3000

# Kill the process
kill -9 <PID>

# Or change the port in .env
SERVER_PORT=3001
```

#### Missing environment variables
```
Error: Invalid environment configuration
```
Ensure `.env` file exists and has required values:
```bash
cp .env.example .env
# Edit .env with your actual API keys
```

---

### AI Engine Issues

#### "AI provider not configured"
Set `AI_PROVIDER` and the corresponding API key in `.env`:
```bash
AI_PROVIDER=gemini
GEMINI_API_KEY=your-key-here
```

#### AI returns incorrect intent
- Check the server logs for the AI request/response
- The AI improves with more descriptive commands
- Try being more specific: "open YouTube in Chrome" instead of just "YouTube"

#### Ollama not connecting
```bash
# Verify Ollama is running
curl http://localhost:11434/api/tags

# Start Ollama
ollama serve

# Pull a model if needed
ollama pull llama3.2
```

---

### Browser Automation Issues

#### "Cannot connect to browser"
The browser needs to be running with remote debugging enabled:
```bash
# Launch Chrome with debugging
google-chrome-stable --remote-debugging-port=9222

# Or Brave
brave --remote-debugging-port=9222
```

The server will attempt to launch the browser automatically. If it fails:
1. Close all browser instances
2. Relaunch with the debugging flag
3. Try the command again

#### "No browser found"
Ensure Chrome or Brave is installed:
```bash
# Check
which google-chrome-stable
which brave

# Install Chrome (AUR)
yay -S google-chrome

# Or install Brave (AUR)
yay -S brave-bin
```

#### Tabs not being reused
- Tab reuse matches by URL domain
- If a site is open in a different profile/window, it may not be detected
- Try closing duplicate tabs

---

### Linux Automation Issues

#### "hyprctl: command not found"
Ensure you're running Hyprland and `hyprctl` is in your PATH:
```bash
echo $HYPRLAND_INSTANCE_SIGNATURE
which hyprctl
```

#### Volume control not working
```bash
# Check if WirePlumber is running
wpctl status

# If using PulseAudio instead
pactl info

# Test volume change
wpctl set-volume @DEFAULT_AUDIO_SINK@ 50%
```

#### Brightness control not working
```bash
# Check brightnessctl
brightnessctl info

# If permission denied, add user to video group
sudo usermod -aG video $USER
# Log out and back in
```

#### Screenshot fails
```bash
# Test grim
grim /tmp/test.png

# Test slurp
slurp  # Should let you select a region

# Ensure you're on Wayland
echo $XDG_SESSION_TYPE
```

#### Clipboard not working
```bash
# Test Wayland clipboard
echo "test" | wl-copy
wl-paste

# If on X11, install xclip
sudo pacman -S xclip
```

---

### Package Management Issues

#### "pacman: Permission denied"
Run the sudoers setup:
```bash
sudo bash scripts/setup-sudoers.sh
```

#### AUR packages fail to build
```bash
# Update keyring
sudo pacman -S archlinux-keyring

# Update system first
sudo pacman -Syu

# Try with a different AUR helper
paru -S package-name
```

---

### Apple Shortcut Issues

#### "Could not connect to the server"
1. Verify server is running: `curl http://YOUR_IP:3000/api/health`
2. Ensure iPhone and desktop are on the same network
3. Check firewall: `sudo ufw status` or `sudo iptables -L`
4. Try using the IP address instead of hostname

#### "The request timed out"
- The AI may be slow to respond on first request
- Try increasing timeout in Shortcuts settings
- Switch to a faster AI provider (Gemini Flash is fastest)

#### "Unauthorized" response
- Double-check the API key in the Shortcut matches `.env`
- Ensure the Authorization header format is: `Bearer YOUR_KEY`

#### Siri says "Something went wrong"
- Check the response format — Siri expects the `voiceResponse` key
- Verify the Shortcut flow: Dictate → URL → Get Contents → Get Value → Speak

---

### Performance Issues

#### Slow command execution
- Use Gemini Flash for fastest AI response
- For local-only: use Ollama with a quantized model
- Check system resources: `htop`
- Reduce logging level: `LOG_LEVEL=warn`

#### High memory usage
```bash
# Check Node.js memory
pnpm dev:server -- --max-old-space-size=512

# Check for memory leaks in plugins
# Monitor with: watch -n 1 'ps aux | grep node'
```

---

### Dashboard Issues

#### Dashboard not loading
```bash
# Rebuild
pnpm --filter @siri-command/dashboard run build

# Check Vite dev server
pnpm dev:dashboard

# Verify API proxy
curl http://localhost:5173/api/health
```

#### WebSocket not connecting
- Check that the server is running on port 3000
- Verify CORS settings in `.env` include the dashboard URL
- Check browser console for WebSocket errors

---

## Logs

### Server Logs
The server logs to stdout. In development, logs are pretty-printed.

```bash
# View logs
pnpm dev:server

# Increase verbosity
LOG_LEVEL=debug pnpm dev:server
```

### Dashboard Log Viewer
Access the built-in log viewer at `http://localhost:5173/logs`

---

## Getting Help

1. Check the [API Reference](api-reference.md) for endpoint details
2. Review the [Architecture](architecture.md) for system design
3. Look at plugin source code in `packages/server/src/plugins/`
4. Open an issue on GitHub with:
   - Your OS and desktop environment
   - Server logs (set `LOG_LEVEL=debug`)
   - The exact command that failed
   - Expected vs actual behavior
