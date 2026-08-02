# SIRI Command — Installation Guide

## Table of Contents
- [Requirements](#requirements)
- [Arch Linux Installation](#arch-linux-installation)
- [Windows Installation](#windows-installation)
- [Configuration](#configuration)
- [Starting the Server](#starting-the-server)
- [Setting Up Apple Shortcuts](#setting-up-apple-shortcuts)

---

## Requirements

### Common
- **Node.js** 22.0.0 or later
- **pnpm** 9.0.0 or later
- **Git**
- **Google Chrome** or **Brave** browser

### Arch Linux
- Hyprland (recommended), GNOME, KDE, Sway, i3, or XFCE
- PipeWire + WirePlumber (for audio control)
- `pacman` (comes with Arch)
- An AUR helper (`yay` or `paru`) — installed automatically

### Windows
- Windows 10/11
- PowerShell 5.1 or later (included with Windows)

---

## Arch Linux Installation

### Quick Setup (Recommended)

```bash
# Clone the repository
git clone https://github.com/yourusername/siri-command.git
cd siri-command

# Run the automated setup script
chmod +x scripts/setup-arch.sh
./scripts/setup-arch.sh
```

The setup script will:
1. Install all system dependencies via pacman
2. Install pnpm if not present
3. Install yay (AUR helper) if not present
4. Check for Chrome/Brave and install if needed
5. Detect your desktop environment
6. Install Node.js dependencies
7. Build the shared types package
8. Create `.env` from template

### Manual Setup

If you prefer manual installation:

```bash
# Install system dependencies
sudo pacman -S --needed nodejs npm git base-devel python python-pip \
  tesseract tesseract-data-eng wl-clipboard grim slurp brightnessctl \
  playerctl libnotify jq ripgrep fd fzf tmux wget curl unzip

# Install pnpm
sudo npm install -g pnpm@latest

# Install AUR helper (if not present)
git clone https://aur.archlinux.org/yay-bin.git /tmp/yay-bin
cd /tmp/yay-bin && makepkg -si --noconfirm
cd - && rm -rf /tmp/yay-bin

# Clone project
git clone https://github.com/yourusername/siri-command.git
cd siri-command

# Install dependencies
pnpm install

# Build shared types
pnpm --filter @siri-command/shared run build

# Configure environment
cp .env.example .env
# Edit .env with your API keys
```

### Sudoers Configuration

Some automation commands (shutdown, package install, etc.) require elevated privileges:

```bash
sudo bash scripts/setup-sudoers.sh
```

This creates `/etc/sudoers.d/siri-command` with passwordless sudo for specific commands only.

### Systemd Service (Optional)

To run SIRI Command as a system service:

```bash
# Create service file
cat > ~/.config/systemd/user/siri-command.service << 'EOF'
[Unit]
Description=SIRI Command Automation Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/path/to/siri-command
ExecStart=/usr/bin/pnpm dev:server
Restart=on-failure
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=default.target
EOF

# Enable and start
systemctl --user daemon-reload
systemctl --user enable siri-command
systemctl --user start siri-command

# Check status
systemctl --user status siri-command
```

---

## Windows Installation

### Quick Setup

```powershell
# Clone the repository
git clone https://github.com/yourusername/siri-command.git
cd siri-command

# Run setup script (as Administrator)
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
.\scripts\setup-windows.ps1
```

### Manual Setup

1. Install [Node.js 22+](https://nodejs.org)
2. Install pnpm: `npm install -g pnpm@latest`
3. Install [Git](https://git-scm.com)
4. Install [Google Chrome](https://google.com/chrome)
5. Clone and setup:

```powershell
git clone https://github.com/yourusername/siri-command.git
cd siri-command
pnpm install
pnpm --filter @siri-command/shared run build
copy .env.example .env
# Edit .env with your API keys
```

### Firewall

Allow inbound connections on port 3000:

```powershell
New-NetFirewallRule -DisplayName "SIRI Command Server" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

---

## Configuration

Edit the `.env` file with your settings:

```bash
# Required: API key for authentication
SIRI_API_KEY=your-secure-api-key-here
# Generate one: openssl rand -hex 32

# Required: AI provider
AI_PROVIDER=gemini
GEMINI_API_KEY=your-gemini-api-key

# Optional: Additional AI providers
OPENAI_API_KEY=your-openai-api-key
OLLAMA_HOST=http://localhost:11434
```

### Getting a Gemini API Key

1. Go to [Google AI Studio](https://aistudio.google.com)
2. Click "Get API Key"
3. Create a new API key
4. Copy it to `GEMINI_API_KEY` in `.env`

---

## Starting the Server

### Development Mode

```bash
# Start both server and dashboard
pnpm dev

# Or start individually
pnpm dev:server      # API server on port 3000
pnpm dev:dashboard   # Dashboard on port 5173
```

### Production Mode

```bash
pnpm build
pnpm start
```

### Verify It's Working

```bash
# Health check
curl http://localhost:3000/api/health

# Test a command
curl -X POST http://localhost:3000/api/command \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"command": "what time is it", "source": "api"}'
```

---

## Setting Up Apple Shortcuts

See the detailed guide: [Apple Shortcuts Setup](apple-shortcuts.md)

Quick summary:
1. Open Shortcuts app on iPhone
2. Create new shortcut with 5 actions:
   - Dictate Text
   - URL (`http://<server-ip>:3000/api/command`)
   - Get Contents of URL (POST with auth header + JSON body)
   - Get Dictionary Value (key: `voiceResponse`)
   - Speak Text
3. Name it something short like "Desktop"
4. Say "Hey Siri, Desktop" → speak your command

---

## Tailscale Setup (Remote Access)

For accessing your desktop from anywhere:

1. Install Tailscale on your desktop: `sudo pacman -S tailscale`
2. Install Tailscale on your iPhone from the App Store
3. Sign in on both devices with the same account
4. Use your Tailscale IP in the Apple Shortcut instead of local IP
5. Set `TAILSCALE_ENABLED=true` in `.env`

```bash
# Get your Tailscale IP
tailscale ip -4

# Enable and start Tailscale
sudo systemctl enable --now tailscaled
tailscale up
```
