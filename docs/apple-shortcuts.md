# Talking to JARVIS from your iPhone (Siri)

You'll build one Shortcut called **Jarvis**. After that, "Hey Siri, Jarvis" asks what you want, sends it to your laptop, and reads the answer aloud. When JARVIS needs your approval (for example "Should I shut down?"), it asks you right away and waits for your answer.

## 1. Make the laptop reachable

Use **Tailscale**. It's free, it encrypts traffic end to end, and it works from anywhere:

```bash
sudo systemctl enable --now tailscaled
sudo tailscale up            # log in in the browser
tailscale ip -4              # e.g. 100.101.102.103
```

Install Tailscale on the iPhone and log in with the same account. Your JARVIS URL is `http://100.101.102.103:7341/api/command`. The dashboard's Settings page shows a QR code for the address you used to open it.

> Don't use it on an open or shared Wi-Fi without Tailscale. Plain HTTP on such networks exposes your access key to anyone nearby.

## 2. Build the Shortcut

In **Shortcuts**, tap **+**, name the shortcut **Jarvis**, and add these actions in order:

1. **Dictate Text**. Set *Stop Listening* to "After Pause".
2. **Get Contents of URL**
   - URL: `http://<laptop>:7341/api/command`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer <your SIRI_API_KEY>`
   - Request Body: **JSON**
     - `command` (Text) = *Dictated Text*
     - `source` (Text) = `siri`
     - `sessionId` (Text) = `siri`
3. **Get Dictionary Value**: key `reply` from *Contents of URL*.
4. **Speak Text**: *Dictionary Value*.
5. **Get Dictionary Value**: key `status` from *Contents of URL*.
6. **If** *Dictionary Value* **is** `awaiting_confirmation`:
   - **Dictate Text**
   - **Get Contents of URL**: the same settings as step 2, with the new *Dictated Text* as `command`.
   - **Get Dictionary Value** `reply`, then **Speak Text**.
7. **End If**.

Tip: for a conversation that continues, wrap steps 1–4 in **Repeat 3 times** and stop when the dictated text is empty.

## 3. Use it

- "Hey Siri, Jarvis" … "what's my battery at?"
- "Hey Siri, Jarvis" … "lock my laptop"
- "Hey Siri, Jarvis" … "shut down", then "Should I shut down the computer?", then "yes".

Because `sessionId` is `siri`, JARVIS keeps the context between requests for 30 minutes. So "open Spotify", then "now play something chill" works.

## 4. More Shortcuts

**Send to Laptop** (share sheet): in the Shortcut's settings, turn on **Show in Share Sheet** and accept URLs, text, images and files.
1. **Get Contents of URL**: POST `http://<laptop>:7341/api/share`, header `Authorization` = `Bearer <your SIRI_API_KEY>`.
   - For links and text: Request Body **JSON** with `url` (or `text`) = *Shortcut Input*.
   - For photos and files: Request Body **File** = *Shortcut Input*, and add the header `X-Filename` = *Shortcut Input → Name*.
   - Optional header `X-Note`, e.g. "summarise this", makes JARVIS act on what you shared.
2. **Show Notification** with the `reply` from *Contents of URL*.

Links open in the laptop's browser, text lands on the laptop's clipboard, and files are saved to `~/Downloads/From iPhone`.

**Laptop status**: **Get Contents of URL** GET `http://<laptop>:7341/api/status` (same header), then **Get Dictionary Value** `reply`, then **Speak Text** or **Show Result**. For example: "Battery 82%. On screen: VS Code. Running: your research on X."

**What's on my laptop?**: **Get Contents of URL** GET `http://<laptop>:7341/api/screenshot` (same header), then **Quick Look**. This returns an error while the laptop is locked.

## Response format

```json
{
  "status": "success",            // or "error" or "awaiting_confirmation"
  "reply": "Volume's at 40.",     // speak this
  "awaitingConfirmation": false,  // true means ask the user and send their answer back
  "actions": [{ "tool": "set_volume", "ok": true, "summary": "Volume is now 40%." }],
  "handledBy": "claude"           // "offline" when Claude was unreachable and a quick rule answered
}
```

Plain-text bodies work too, for example `curl -H "Authorization: Bearer $KEY" -d "volume 30" http://…/api/command`.
