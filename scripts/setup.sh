#!/usr/bin/env bash
# JARVIS setup for Arch Linux. Safe to re-run. Never uses sudo.
#
#   bash scripts/setup.sh            # everything (server, dashboard, voice, services)
#   bash scripts/setup.sh --no-voice # skip the voice client
#   bash scripts/setup.sh --no-service
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
VOICE=1
SERVICE=1
for arg in "$@"; do
  case "$arg" in
    --no-voice) VOICE=0 ;;
    --no-service) SERVICE=0 ;;
    -h | --help)
      sed -n '2,7p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

bold() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die() {
  printf '  \033[31m✗\033[0m %s\n' "$*" >&2
  exit 1
}

[ "$(id -u)" -ne 0 ] || die "Run this as your normal user, not root."
command -v pacman >/dev/null || die "This setup is for Arch Linux (pacman not found)."

bold "1/6  Checking prerequisites"
command -v node >/dev/null || die "Node.js is missing: sudo pacman -S nodejs"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
NODE_MINOR="$(node -p 'process.versions.node.split(".")[1]')"
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 13 ]; }; then
  die "Node.js $(node -v) is too old; need 22.13 or newer (built-in SQLite)."
fi
ok "Node.js $(node -v)"
PNPM=(npx -y pnpm@9.15.9)
command -v pnpm >/dev/null && [ "$(pnpm -v 2>/dev/null | cut -d. -f1)" = "9" ] && PNPM=(pnpm)
ok "pnpm via: ${PNPM[*]}"

# Desktop tools JARVIS can use. Missing ones only disable those abilities.
declare -A TOOLS=(
  [wpctl]=wireplumber [pactl]=libpulse [playerctl]=playerctl [brightnessctl]=brightnessctl
  [grim]=grim [wl-copy]=wl-clipboard [notify-send]=libnotify [nmcli]=networkmanager
  [bluetoothctl]=bluez-utils [xdg-open]=xdg-utils [gtk-launch]=gtk3 [hyprsunset]=hyprsunset
  [pw-record]=pipewire [git]=git
)
MISSING=()
for bin in "${!TOOLS[@]}"; do
  command -v "$bin" >/dev/null || MISSING+=("${TOOLS[$bin]}")
done
if [ ${#MISSING[@]} -gt 0 ]; then
  warn "Optional tools missing (those features will be unavailable). To add them:"
  printf '      sudo pacman -S --needed %s\n' "$(printf '%s\n' "${MISSING[@]}" | sort -u | tr '\n' ' ')"
else
  ok "All desktop tools present"
fi

bold "2/6  Configuration (.env)"
if [ ! -f .env ]; then
  cp .env.example .env
  KEY="$(openssl rand -hex 24 2>/dev/null || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  sed -i "s/^SIRI_API_KEY=.*/SIRI_API_KEY=${KEY}/" .env
  ok "Created .env with a new random SIRI_API_KEY"
else
  ok ".env already exists (kept)"
  grep -qE '^SIRI_API_KEY=.{24,}' .env || warn "SIRI_API_KEY in .env is missing or shorter than 24 characters"
fi
chmod 600 .env
mkdir -p data

bold "3/6  Installing and building (Node)"
"${PNPM[@]}" install --frozen-lockfile
"${PNPM[@]}" run build
ok "Server and dashboard built"

if [ "$VOICE" -eq 1 ]; then
  bold "4/6  Voice client (Python venv + models, ~600 MB, inside packages/voice)"
  if command -v uv >/dev/null; then
    (cd packages/voice && uv sync --python 3.12 && uv run --python 3.12 python download_models.py)
    ok "Voice client ready"
  else
    warn "uv not found, skipping voice. Install it (sudo pacman -S uv), then re-run this script."
    VOICE=0
  fi
else
  bold "4/6  Voice client skipped"
fi

UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
if [ "$SERVICE" -eq 1 ]; then
  bold "5/6  Background services (systemd --user)"
  mkdir -p "$UNIT_DIR"
  cat >"$UNIT_DIR/jarvis.service" <<EOF
[Unit]
Description=JARVIS assistant server
Documentation=file://$ROOT/README.md
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$ROOT
Environment=NODE_ENV=production
ExecStart=$(command -v node) $ROOT/packages/server/dist/index.js
Restart=on-failure
RestartSec=3
# Apps JARVIS opens must survive a server restart.
KillMode=process
TimeoutStopSec=10

[Install]
WantedBy=default.target
EOF
  ok "Installed jarvis.service"
  if [ "$VOICE" -eq 1 ]; then
    cat >"$UNIT_DIR/jarvis-voice.service" <<EOF
[Unit]
Description=JARVIS voice (wake word, speech)
After=graphical-session.target pipewire.service jarvis.service
Wants=jarvis.service
PartOf=graphical-session.target

[Service]
Type=simple
WorkingDirectory=$ROOT/packages/voice
ExecStart=$ROOT/packages/voice/.venv/bin/python $ROOT/packages/voice/jarvis_voice.py
Restart=on-failure
RestartSec=5
Nice=-2

[Install]
WantedBy=graphical-session.target
EOF
    ok "Installed jarvis-voice.service"
  fi
  systemctl --user daemon-reload
  systemctl --user enable --now jarvis.service
  systemctl --user restart jarvis.service
  [ "$VOICE" -eq 1 ] && systemctl --user enable --now jarvis-voice.service && systemctl --user restart jarvis-voice.service
  sleep 2
  if systemctl --user is-active --quiet jarvis.service; then ok "jarvis.service is running"; else warn "jarvis.service failed: journalctl --user -u jarvis -e"; fi
else
  bold "5/6  Services skipped (start manually with: pnpm start)"
fi

bold "6/6  Done"
PORT="$(grep -E '^SERVER_PORT=' .env | cut -d= -f2)"
PORT="${PORT:-7341}"
echo "  Dashboard:      http://localhost:${PORT}   (access key = SIRI_API_KEY in .env)"
if command -v tailscale >/dev/null && TS_IP="$(tailscale ip -4 2>/dev/null | head -1)" && [ -n "$TS_IP" ]; then
  echo "  From iPhone:    http://${TS_IP}:${PORT}/api/command   (via Tailscale)"
else
  LAN_IP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}')"
  [ -n "$LAN_IP" ] && echo "  From iPhone:    http://${LAN_IP}:${PORT}/api/command   (same Wi-Fi; Tailscale recommended)"
fi
echo
echo "  Next: sign in to Claude so JARVIS can think:"
echo "      ant auth login        # or add ANTHROPIC_API_KEY=... to .env"
echo "      systemctl --user restart jarvis"
echo "  Logs: journalctl --user -u jarvis -u jarvis-voice -f"
