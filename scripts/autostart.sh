#!/usr/bin/env bash
# SIRI Command Autostart Script for Arch Linux / Hyprland

export PATH="/home/saraswat/.nvm/versions/node/v22.12.0/bin:/usr/local/bin:/usr/bin:$PATH"
export NODE_ENV=development

PROJECT_DIR="/home/saraswat/SIRI_Command"
cd "$PROJECT_DIR" || exit 1

# Start SIRI Command background server & dashboard
pnpm dev > /home/saraswat/SIRI_Command/logs/autostart.log 2>&1 &
