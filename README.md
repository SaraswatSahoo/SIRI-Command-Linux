# 🎙️ SIRI Command

> **AI-Powered Cross-Platform Desktop Automation via Siri**

Control your Windows laptop and Arch Linux workstation entirely from your iPhone using natural language voice commands through Siri and Apple Shortcuts.

---

## ✨ Features

### 🗣️ Natural Language Control
- **Single intelligent endpoint** — `POST /api/command` understands any natural language request
- **Multi-provider AI** — Google Gemini, OpenAI, or Ollama (local) for intent processing
- **Contextual understanding** — "I'm going to code" launches your full dev environment

### 🌐 Browser Automation
- Control Chrome/Brave via Playwright CDP
- **Reuse existing tabs** — intelligently finds and focuses open tabs
- YouTube controls (play, pause, search, skip)
- Google search, GitHub navigation, and 30+ popular sites
- Any website via natural language

### 🐧 Arch Linux (Hyprland-First)
- **First-class Hyprland support** with hyprctl IPC
- Window management, workspace switching, app launching
- Volume (wpctl), brightness (brightnessctl), media (playerctl)
- Screenshots (grim + slurp), clipboard (wl-clipboard)
- Power management (loginctl, systemctl)
- Network (nmcli), Bluetooth (bluetoothctl)
- Desktop notifications (notify-send)
- Also supports GNOME, KDE, Sway, i3, XFCE

### 🖥️ Windows Automation
- Application management via PowerShell
- Media controls, volume, brightness
- Night Light, Focus Assist
- Shutdown, restart, sleep, lock, sign out
- Window management

### 🛠️ Developer Tools
- **Git** — clone, commit, push, pull, branch, status
- **Docker** — containers, compose, images, logs
- **Project scaffolding** — React, Next.js, Vite, Express, Python, Rust, Go, Flutter
- **tmux** — session management
- **Terminal** — open in specific directories
- Dev servers, testing, linting, formatting

### 📦 Intelligent Package Management
- **Auto-resolves best install method**: pacman → AUR → Flatpak → npm → pip → cargo
- Installs AUR helper (yay/paru) if needed
- Verifies installation and launches GUI apps
- Search, install, uninstall, update via natural language

### 🔄 Workflow Automation
- Define custom multi-step workflows
- Preset workflows: "coding mode", "interview prep", "deploy"
- Macro recording — record and replay command sequences
- Contextual triggers from natural language

### 📊 Real-Time Dashboard
- Beautiful glassmorphism UI with React + Tailwind CSS
- Live system metrics (CPU, RAM, disk, network, temperature)
- Command history with search, filter, and replay
- Plugin management with health monitoring
- Workflow editor
- Settings and Apple Shortcut setup

### 🔒 Security
- Bearer token authentication
- Rate limiting (60 req/min)
- CORS protection
- Helmet.js security headers
- Input validation (Zod)
- Audit logging
- Timing-safe token comparison

---

## 🚀 Quick Start

### Prerequisites
- **Node.js** 22+ and **pnpm** 9+
- **Google Chrome** or **Brave** browser
- An AI API key (Gemini recommended — [get free key](https://aistudio.google.com))

### Install

```bash
# Clone
git clone https://github.com/yourusername/siri-command.git
cd siri-command

# Arch Linux
chmod +x scripts/setup-arch.sh && ./scripts/setup-arch.sh

# Windows (PowerShell as Admin)
.\scripts\setup-windows.ps1
```

### Configure

```bash
cp .env.example .env
# Edit .env:
#   SIRI_API_KEY=<generate with: openssl rand -hex 32>
#   AI_PROVIDER=gemini
#   GEMINI_API_KEY=<your key>
```

### Run

```bash
# Start everything
pnpm dev

# Or individually
pnpm dev:server      # API on http://localhost:3000
pnpm dev:dashboard   # UI on http://localhost:5173
```

### Setup Siri

See [Apple Shortcuts Guide](docs/apple-shortcuts.md) — it's just 5 actions in the Shortcuts app.

---

## 🗂️ Project Structure

```
SIRI_Command/
├── packages/
│   ├── shared/          # Shared types & constants
│   ├── server/          # Express.js API server
│   │   └── src/
│   │       ├── ai/         # AI engine (Gemini/OpenAI/Ollama)
│   │       ├── api/        # Routes & middleware
│   │       ├── config/     # Configuration
│   │       ├── core/       # Interfaces & errors
│   │       ├── database/   # SQLite
│   │       ├── plugins/    # All automation plugins
│   │       │   ├── browser/
│   │       │   ├── linux/
│   │       │   ├── windows/
│   │       │   ├── dev-tools/
│   │       │   ├── package-manager/
│   │       │   ├── media/
│   │       │   ├── workflows/
│   │       │   └── file-manager/
│   │       ├── services/   # Business logic
│   │       └── utils/      # Logger, shell, platform
│   └── dashboard/       # React dashboard
├── scripts/             # Setup scripts
├── docs/                # Documentation
└── shortcuts/           # Apple Shortcut files
```

## 🧩 Plugin Architecture

Every feature is an independent plugin:

| Plugin | Capabilities | OS |
|---|---|---|
| Browser | Navigate, search, YouTube, tabs | All |
| Linux | Hyprland, audio, display, power, network | Linux |
| Windows | PowerShell, media, system, display | Windows |
| Dev Tools | Git, Docker, K8s, tmux, projects | All |
| Package Manager | pacman, AUR, Flatpak, npm, pip | Linux |
| Media | playerctl, Spotify, global controls | All |
| Workflows | Custom sequences, presets, macros | All |
| File Manager | Clipboard sync, file transfer, OCR | All |

Create custom plugins with the [Plugin SDK](docs/plugin-development.md).

---

## 📡 API

Primary endpoint:
```bash
curl -X POST http://localhost:3000/api/command \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"command": "open YouTube and play lo-fi music", "source": "api"}'
```

Response:
```json
{
  "id": "cmd_abc123",
  "status": "success",
  "voiceResponse": "Playing lo-fi music on YouTube",
  "executionTimeMs": 2150
}
```

Full [API Reference](docs/api-reference.md).

---

## 🏗️ Tech Stack

| | Technology |
|---|---|
| **Runtime** | Node.js 22, TypeScript 5.6 |
| **API** | Express.js 5, Socket.IO 4 |
| **AI** | Gemini / OpenAI / Ollama |
| **Browser** | Playwright (CDP) |
| **Frontend** | React 19, Tailwind CSS 4, Zustand, Recharts |
| **Database** | SQLite (better-sqlite3) |
| **Logging** | Pino |
| **Testing** | Vitest |
| **Package Mgr** | pnpm workspaces |

---

## 📖 Documentation

- [Architecture](docs/architecture.md)
- [Installation Guide](docs/installation.md)
- [Apple Shortcuts Setup](docs/apple-shortcuts.md)
- [API Reference](docs/api-reference.md)
- [Plugin Development](docs/plugin-development.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Contributing](docs/contributing.md)

---

## 📝 License

MIT
