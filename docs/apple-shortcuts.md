# SIRI Command — Apple Shortcuts Setup Guide

## Overview

Apple Shortcuts allows you to trigger SIRI Command with your voice. Say **"Hey Siri, \<your shortcut name\>"**, speak your command, and your desktop will execute it instantly.

## Prerequisites

1. SIRI Command server running on your desktop (Windows or Arch Linux)
2. iPhone and desktop on the same network (or connected via Tailscale)
3. Your server's IP address and API key from `.env`

## Finding Your Server IP

### Local Network
On your desktop, find your local IP:

**Arch Linux:**
```bash
ip addr show | grep "inet " | grep -v 127.0.0.1
# or
hostname -I
```

**Windows:**
```powershell
ipconfig | findstr "IPv4"
```

### Tailscale (Recommended for Remote Access)
```bash
tailscale ip -4
```

Your server URL will be: `http://<IP>:3000`

## Creating the Apple Shortcut

### Step 1: Open Shortcuts App
Open the **Shortcuts** app on your iPhone.

### Step 2: Create New Shortcut
Tap the **+** button to create a new shortcut.

### Step 3: Add Actions

Add these actions in order:

---

#### Action 1: Dictate Text
1. Search for **"Dictate Text"** in the action search
2. Add it
3. Settings:
   - **Stop Listening**: After Pause
   - **Language**: English (or your preferred language)

---

#### Action 2: URL
1. Search for **"URL"**
2. Add it
3. Enter: `http://<YOUR_SERVER_IP>:3000/api/command`
   - Replace `<YOUR_SERVER_IP>` with your actual server IP
   - Example: `http://192.168.1.100:3000/api/command`

---

#### Action 3: Get Contents of URL
1. Search for **"Get Contents of URL"**
2. Add it
3. Configure:
   - **Method**: POST
   - **Headers**:
     - `Authorization`: `Bearer <YOUR_API_KEY>`
     - `Content-Type`: `application/json`
   - **Request Body**: JSON
     - Key: `command` → Value: Select **"Dictated Text"** (from Action 1)
     - Key: `source` → Value: `siri` (type as text)

---

#### Action 4: Get Dictionary Value
1. Search for **"Get Dictionary Value"**
2. Add it
3. Get **Value** for key: `voiceResponse`
4. In: **Contents of URL** (from Action 3)

---

#### Action 5: Speak Text
1. Search for **"Speak Text"**
2. Add it
3. Set text to: **Dictionary Value** (from Action 4)

---

### Step 4: Name Your Shortcut
Tap the shortcut name at the top and rename it. Choose a name that's easy to say:
- **"Desktop"**
- **"Computer"**
- **"Control"**
- **"Command"**
- **"SIRI Command"**

### Step 5: Test It
1. Tap the **Play** button to test
2. Speak a command like "open YouTube"
3. Verify your desktop responds

## Usage Examples

Once set up, you can say:

| Voice Command | What Happens |
|---|---|
| "Hey Siri, Desktop" → "Open YouTube" | Opens YouTube in browser |
| "Hey Siri, Desktop" → "Play lo-fi music" | Plays lo-fi on YouTube |
| "Hey Siri, Desktop" → "Pause the video" | Pauses media playback |
| "Hey Siri, Desktop" → "Increase volume" | Raises system volume |
| "Hey Siri, Desktop" → "Open VS Code" | Launches VS Code |
| "Hey Siri, Desktop" → "Lock my laptop" | Locks the screen |
| "Hey Siri, Desktop" → "Search Google for React hooks" | Opens Google search |
| "Hey Siri, Desktop" → "Install Cursor" | Installs Cursor from AUR |
| "Hey Siri, Desktop" → "Start Docker" | Starts Docker service |
| "Hey Siri, Desktop" → "Create a new React project" | Scaffolds a React project |
| "Hey Siri, Desktop" → "I'm going to code" | Launches coding workflow |
| "Hey Siri, Desktop" → "Shutdown my laptop" | Shuts down the system |
| "Hey Siri, Desktop" → "Take a screenshot" | Captures screenshot |
| "Hey Siri, Desktop" → "Connect to WiFi" | Shows WiFi status |
| "Hey Siri, Desktop" → "Pull my latest repo" | Git pull in current dir |

## Troubleshooting

### "Could not connect to server"
1. Ensure the server is running: `pnpm dev:server`
2. Check the IP address is correct
3. Ensure both devices are on the same network
4. Check firewall allows port 3000

### "Unauthorized"
- Verify the API key in the Shortcut matches `SIRI_API_KEY` in `.env`

### "Command failed"
- Check server logs: the dashboard shows detailed execution logs
- Some commands require sudo setup: run `sudo bash scripts/setup-sudoers.sh`

### Siri Doesn't Recognize the Shortcut Name
- Try renaming the shortcut to a simpler name
- Ensure "Allow with Siri" is enabled in shortcut settings
- Go to **Settings > Siri & Search > Shortcuts** to verify

### Slow Response
- Ensure AI provider is configured (Gemini is fastest)
- For fastest response, use Ollama with a local model
- Check network latency between iPhone and desktop

## Advanced: Auto-Detect Target OS

If you have both Windows and Linux machines, add a **"Choose from Menu"** action before the URL action to select which machine to target:

1. Add **Choose from Menu** with options: "Linux", "Windows"
2. In each menu branch, set the URL to the appropriate server IP
3. This lets you say "Hey Siri, Desktop" → choose "Linux" → "open YouTube"

## Security Recommendations

1. **Use a strong API key**: Generate one with `openssl rand -hex 32`
2. **Use Tailscale**: Encrypts traffic and works from anywhere
3. **Don't expose port 3000 to the internet** without proper HTTPS and authentication
4. **Rotate API keys periodically** via the dashboard Settings page
