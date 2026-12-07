#!/usr/bin/env bash
# OPTIONAL: lets JARVIS install, remove and update packages without a password.
#
#   sudo bash scripts/setup-sudoers.sh          # enable
#   sudo bash scripts/setup-sudoers.sh --remove # disable again
#
# Read this first. Passwordless pacman is effectively passwordless root: whoever
# can make your user run pacman can take over the machine. JARVIS still asks you
# to confirm every install/remove/update, and its API requires your SIRI_API_KEY,
# but if you'd rather type your password for those, don't run this script.
# Everything else in JARVIS works without it.
set -euo pipefail

FILE=/etc/sudoers.d/90-jarvis-pacman

[ "$(id -u)" -eq 0 ] || {
  echo "Run with sudo: sudo bash $0" >&2
  exit 1
}

if [ "${1:-}" = "--remove" ]; then
  rm -f "$FILE" /etc/sudoers.d/siri-command
  echo "Removed passwordless pacman for JARVIS."
  exit 0
fi

USER_NAME="${SUDO_USER:-}"
[ -n "$USER_NAME" ] && [ "$USER_NAME" != root ] || {
  echo "Run this from your normal account via sudo." >&2
  exit 1
}

# The old SIRI Command rules (pacman -S *, systemctl *, docker *) were far too broad.
rm -f /etc/sudoers.d/siri-command

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
cat >"$TMP" <<EOF
# Written by JARVIS scripts/setup-sudoers.sh. Remove with: sudo bash scripts/setup-sudoers.sh --remove
${USER_NAME} ALL=(root) NOPASSWD: /usr/bin/pacman
EOF
visudo -cf "$TMP" >/dev/null
install -m 0440 -o root -g root "$TMP" "$FILE"
echo "Done: ${USER_NAME} can run pacman without a password (used by JARVIS for confirmed installs and updates)."
echo "Undo any time: sudo bash scripts/setup-sudoers.sh --remove"
