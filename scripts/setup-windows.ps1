# ============================================
# SIRI Command — Windows Setup Script
# ============================================
# Run in PowerShell as Administrator:
# Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
# .\scripts\setup-windows.ps1

$ErrorActionPreference = "Stop"

Write-Host "`n=== SIRI Command — Windows Setup ===" -ForegroundColor Cyan
Write-Host ""

# ============================================
# Check Node.js
# ============================================
Write-Host "[*] Checking Node.js..." -ForegroundColor Yellow

if (Get-Command node -ErrorAction SilentlyContinue) {
    $nodeVersion = node --version
    Write-Host "[✓] Node.js installed: $nodeVersion" -ForegroundColor Green
} else {
    Write-Host "[!] Node.js not found. Please install Node.js 22+ from https://nodejs.org" -ForegroundColor Red
    exit 1
}

# ============================================
# Check pnpm
# ============================================
Write-Host "[*] Checking pnpm..." -ForegroundColor Yellow

if (Get-Command pnpm -ErrorAction SilentlyContinue) {
    $pnpmVersion = pnpm --version
    Write-Host "[✓] pnpm installed: $pnpmVersion" -ForegroundColor Green
} else {
    Write-Host "[*] Installing pnpm..." -ForegroundColor Yellow
    npm install -g pnpm@latest
    Write-Host "[✓] pnpm installed" -ForegroundColor Green
}

# ============================================
# Check Git
# ============================================
Write-Host "[*] Checking Git..." -ForegroundColor Yellow

if (Get-Command git -ErrorAction SilentlyContinue) {
    $gitVersion = git --version
    Write-Host "[✓] Git installed: $gitVersion" -ForegroundColor Green
} else {
    Write-Host "[!] Git not found. Please install Git from https://git-scm.com" -ForegroundColor Red
}

# ============================================
# Check Browser
# ============================================
Write-Host "[*] Checking browser..." -ForegroundColor Yellow

$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$bravePath = "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"

if (Test-Path $chromePath) {
    Write-Host "[✓] Google Chrome found" -ForegroundColor Green
} elseif (Test-Path $bravePath) {
    Write-Host "[✓] Brave Browser found" -ForegroundColor Green
} else {
    Write-Host "[!] Neither Chrome nor Brave found. Please install Google Chrome." -ForegroundColor Red
}

# ============================================
# Setup project
# ============================================
Write-Host "`n[*] Setting up SIRI Command project..." -ForegroundColor Yellow

$projectDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $projectDir

# Copy .env if not exists
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "[✓] Created .env from .env.example" -ForegroundColor Green
    Write-Host "[!] Please update .env with your API keys" -ForegroundColor Yellow
} else {
    Write-Host "[✓] .env already exists" -ForegroundColor Green
}

# Install dependencies
Write-Host "[*] Installing dependencies..." -ForegroundColor Yellow
pnpm install
Write-Host "[✓] Dependencies installed" -ForegroundColor Green

# Build shared
Write-Host "[*] Building shared types..." -ForegroundColor Yellow
pnpm --filter "@siri-command/shared" run build
Write-Host "[✓] Shared types built" -ForegroundColor Green

# Create data directory
New-Item -ItemType Directory -Force -Path "data" | Out-Null
Write-Host "[✓] Data directory created" -ForegroundColor Green

# ============================================
# Firewall rule
# ============================================
Write-Host "`n[*] Checking firewall..." -ForegroundColor Yellow

$ruleName = "SIRI Command Server"
$existingRule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue

if (-not $existingRule) {
    Write-Host "[*] Creating firewall rule for port 3000..." -ForegroundColor Yellow
    try {
        New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow | Out-Null
        Write-Host "[✓] Firewall rule created" -ForegroundColor Green
    } catch {
        Write-Host "[!] Could not create firewall rule. Run as Administrator or add manually." -ForegroundColor Yellow
    }
} else {
    Write-Host "[✓] Firewall rule already exists" -ForegroundColor Green
}

# ============================================
# Summary
# ============================================
Write-Host "`n============================================" -ForegroundColor Green
Write-Host "  SIRI Command — Windows Setup Complete!" -ForegroundColor Green
Write-Host "============================================`n" -ForegroundColor Green
Write-Host "  Next steps:" -ForegroundColor Cyan
Write-Host "  1. Edit .env with your API keys (GEMINI_API_KEY, SIRI_API_KEY)"
Write-Host "  2. Start the server: pnpm dev:server"
Write-Host "  3. Start the dashboard: pnpm dev:dashboard"
Write-Host "  4. Set up Apple Shortcut (see docs/apple-shortcuts.md)"
Write-Host ""
Write-Host "  Server URL: http://localhost:3000" -ForegroundColor Cyan
Write-Host "  Dashboard URL: http://localhost:5173" -ForegroundColor Cyan
Write-Host ""
