#!/usr/bin/env bash
# ============================================
# SIRI Command — Arch Linux Setup Script
# ============================================
# Run: chmod +x scripts/setup-arch.sh && ./scripts/setup-arch.sh

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
PURPLE='\033[0;35m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color
BOLD='\033[1m'

log_info() { echo -e "${BLUE}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[✓]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[✗]${NC} $1"; }
log_step() { echo -e "\n${PURPLE}${BOLD}==>${NC} ${BOLD}$1${NC}"; }

# ============================================
# Check prerequisites
# ============================================
log_step "Checking prerequisites..."

# Check if running on Arch
if ! command -v pacman &> /dev/null; then
    log_error "This script is designed for Arch Linux. pacman not found."
    exit 1
fi
log_success "Arch Linux detected"

# Check if running as non-root
if [ "$EUID" -eq 0 ]; then
    log_error "Do not run this script as root. Run as your normal user."
    exit 1
fi
log_success "Running as non-root user: $(whoami)"

# ============================================
# Install system dependencies
# ============================================
log_step "Installing system dependencies..."

# Core packages
CORE_PACKAGES=(
    nodejs
    npm
    git
    base-devel
    python
    python-pip
    tesseract
    tesseract-data-eng
    wl-clipboard
    grim
    slurp
    brightnessctl
    playerctl
    libnotify
    jq
    ripgrep
    fd
    fzf
    tmux
    htop
    wget
    curl
    unzip
)

# Check which packages need installing
PACKAGES_TO_INSTALL=()
for pkg in "${CORE_PACKAGES[@]}"; do
    if ! pacman -Qi "$pkg" &> /dev/null; then
        PACKAGES_TO_INSTALL+=("$pkg")
    fi
done

if [ ${#PACKAGES_TO_INSTALL[@]} -gt 0 ]; then
    log_info "Installing: ${PACKAGES_TO_INSTALL[*]}"
    sudo pacman -S --needed --noconfirm "${PACKAGES_TO_INSTALL[@]}"
    log_success "System packages installed"
else
    log_success "All system packages already installed"
fi

# ============================================
# Install pnpm
# ============================================
log_step "Setting up pnpm..."

if ! command -v pnpm &> /dev/null; then
    log_info "Installing pnpm via npm..."
    sudo npm install -g pnpm@latest
    log_success "pnpm installed"
else
    log_success "pnpm already installed: $(pnpm --version)"
fi

# ============================================
# Install AUR helper (yay)
# ============================================
log_step "Checking AUR helper..."

if command -v yay &> /dev/null; then
    log_success "yay already installed: $(yay --version | head -1)"
elif command -v paru &> /dev/null; then
    log_success "paru already installed: $(paru --version | head -1)"
else
    log_info "Installing yay (AUR helper)..."
    TMPDIR=$(mktemp -d)
    git clone https://aur.archlinux.org/yay-bin.git "$TMPDIR/yay-bin"
    cd "$TMPDIR/yay-bin"
    makepkg -si --noconfirm
    cd -
    rm -rf "$TMPDIR"
    log_success "yay installed"
fi

# ============================================
# Install Google Chrome or Brave
# ============================================
log_step "Checking browser..."

if command -v google-chrome-stable &> /dev/null; then
    log_success "Google Chrome installed: $(google-chrome-stable --version)"
elif command -v brave &> /dev/null; then
    log_success "Brave Browser installed"
else
    log_info "No supported browser found. Installing Google Chrome from AUR..."
    if command -v yay &> /dev/null; then
        yay -S --noconfirm google-chrome
    elif command -v paru &> /dev/null; then
        paru -S --noconfirm google-chrome
    else
        log_error "No AUR helper available. Please install Google Chrome or Brave manually."
    fi
fi

# ============================================
# Check desktop environment
# ============================================
log_step "Detecting desktop environment..."

if [ -n "${HYPRLAND_INSTANCE_SIGNATURE:-}" ]; then
    log_success "Hyprland detected"
    # Check hyprctl
    if command -v hyprctl &> /dev/null; then
        log_success "hyprctl available"
    else
        log_warn "hyprctl not found in PATH"
    fi
elif [ -n "${SWAYSOCK:-}" ]; then
    log_success "Sway detected"
elif [ "${XDG_CURRENT_DESKTOP:-}" = "GNOME" ]; then
    log_success "GNOME detected"
elif [ "${XDG_CURRENT_DESKTOP:-}" = "KDE" ]; then
    log_success "KDE Plasma detected"
elif [ "${XDG_CURRENT_DESKTOP:-}" = "XFCE" ]; then
    log_success "XFCE detected"
else
    log_warn "Desktop environment not detected. XDG_CURRENT_DESKTOP=${XDG_CURRENT_DESKTOP:-not set}"
fi

# Check display server
if [ "${XDG_SESSION_TYPE:-}" = "wayland" ]; then
    log_success "Wayland session detected"
    # Install ydotool for Wayland input simulation
    if ! command -v ydotool &> /dev/null; then
        log_info "Installing ydotool for Wayland input simulation..."
        sudo pacman -S --needed --noconfirm ydotool
    fi
elif [ "${XDG_SESSION_TYPE:-}" = "x11" ]; then
    log_success "X11 session detected"
    # Install xdotool for X11 input simulation
    if ! command -v xdotool &> /dev/null; then
        log_info "Installing xdotool for X11 input simulation..."
        sudo pacman -S --needed --noconfirm xdotool
    fi
fi

# ============================================
# Check PipeWire/PulseAudio
# ============================================
log_step "Checking audio system..."

if command -v wpctl &> /dev/null; then
    log_success "WirePlumber (PipeWire) detected"
elif command -v pactl &> /dev/null; then
    log_success "PulseAudio detected"
else
    log_warn "No supported audio control system found"
fi

# ============================================
# Setup project
# ============================================
log_step "Setting up SIRI Command project..."

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

# Copy .env if not exists
if [ ! -f .env ]; then
    cp .env.example .env
    log_info "Created .env from .env.example — please update with your API keys"
else
    log_success ".env already exists"
fi

# Install dependencies
log_info "Installing Node.js dependencies..."
pnpm install
log_success "Dependencies installed"

# Build shared package
log_info "Building shared types..."
pnpm --filter @siri-command/shared run build
log_success "Shared types built"

# Create data directory
mkdir -p data
log_success "Data directory created"

# Create screenshots directory
mkdir -p ~/Pictures/Screenshots
log_success "Screenshots directory ready"

# ============================================
# Setup sudoers for automation
# ============================================
log_step "Sudoers configuration..."
log_warn "Some commands (shutdown, pacman, etc.) require sudo without password."
log_info "Run: sudo bash scripts/setup-sudoers.sh"
log_info "This will configure passwordless sudo for specific automation commands only."

# ============================================
# Summary
# ============================================
echo ""
echo -e "${GREEN}${BOLD}============================================${NC}"
echo -e "${GREEN}${BOLD}  SIRI Command — Setup Complete!${NC}"
echo -e "${GREEN}${BOLD}============================================${NC}"
echo ""
echo -e "  ${CYAN}Next steps:${NC}"
echo -e "  1. Edit ${YELLOW}.env${NC} with your API keys (GEMINI_API_KEY, SIRI_API_KEY)"
echo -e "  2. Run ${YELLOW}sudo bash scripts/setup-sudoers.sh${NC} for automation permissions"
echo -e "  3. Start the server: ${YELLOW}pnpm dev:server${NC}"
echo -e "  4. Start the dashboard: ${YELLOW}pnpm dev:dashboard${NC}"
echo -e "  5. Set up Apple Shortcut (see docs/apple-shortcuts.md)"
echo ""
echo -e "  ${CYAN}Server URL:${NC} http://localhost:3000"
echo -e "  ${CYAN}Dashboard URL:${NC} http://localhost:5173"
echo ""
echo -e "  ${CYAN}Test command:${NC}"
echo -e "  curl -X POST http://localhost:3000/api/command \\"
echo -e "    -H 'Authorization: Bearer YOUR_API_KEY' \\"
echo -e "    -H 'Content-Type: application/json' \\"
echo -e "    -d '{\"command\": \"open youtube\", \"source\": \"api\"}'"
echo ""
