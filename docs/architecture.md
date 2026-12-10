# Architecture

## Request flow

1. A request arrives from Siri, the voice client, or the dashboard (`POST /api/command`, Bearer key).
2. `CommandService` strips the wake word, records the request, and streams progress over Socket.IO.
3. `Agent.handle(session)` takes one turn at a time for each session, using a per-session lock. Each turn:
   1. If the session has a pending confirmation, the turn resolves it first. A spoken yes or no, or `confirm: true/false`, becomes `tool_result`s.
   2. Otherwise it builds the user message. That is a `<context>` block (local time, source, focused window, battery, relevant memories) followed by the text.
   3. It loops, calling `client.beta.messages.create` and handling the stop reason:
      - `tool_use`: validate the input with zod and check the risk. Run the safe tools. If any call is risky, pause and ask the user.
      - `pause_turn`: send the conversation back so server-side web search can continue.
      - `refusal`, `max_tokens` and `model_context_window_exceeded`: give a graceful reply, or rotate the session.
      - `end_turn`: speak the text.
4. History and the audit log are written to SQLite, and `command:completed` is broadcast.

## Claude request

| Setting | Value |
|---|---|
| model | `claude-opus-5-5` |
| thinking | adaptive (the default) |
| `output_config.effort` | from `.env` |
| `max_tokens` | 16000 |
| `cache_control` | top-level ephemeral; the system prompt and tool list are byte-identical on every request |
| tools | 60+ client tools (JSON Schema generated from zod) plus `web_search_20260318` |
| server-side fallback | `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta, turned on by `CLAUDE_FALLBACKS` |

Per-turn data goes in the user message, never in the system prompt, so caching keeps working.

## Claude Code backend (`agent/claude-code.ts`, `api/mcp.ts`)

With `CLAUDE_BACKEND=claude-code`, or with `auto` and no API key set, every turn runs `claude -p --output-format json`. The run uses `--restricted --tools WebSearch --strict-mcp-config --permission-mode dontAsk`, and a custom system prompt (the JARVIS persona). API credentials are removed from its environment, so it uses the signed-in Claude subscription. Turns continue the same conversation with `--resume <session_id>`.

- Tools come from a stateless MCP endpoint at `POST /mcp/<token>` on the JARVIS server. The token is random, created for each run, and valid only while that run is active. The request must also carry `SIRI_API_KEY`.
- Tool calls run in-process through the same registry, audit log and live progress events as the API backend.
- A risky call blocks inside the MCP request. Calls arriving within 400 ms are batched into one question, and the HTTP request returns `awaiting_confirmation`. The user's next message resolves the blocked calls: run them, or return "declined" to Claude. Then the original run continues. `MCP_TOOL_TIMEOUT` is set beyond the confirmation timeout.
- Failures are classified as sign-in, plan limit, credits-only model, missing session (retried once with a fresh session) and crash. For the first two, simple commands fall back to the offline rules.

## Commands in a visible terminal (`desktop/terminal.ts`)

With `COMMAND_WINDOW=terminal` (the default), `run_command` writes the command and a small wrapper to a private folder in `$XDG_RUNTIME_DIR`, and opens it in a new terminal window. The wrapper runs the command under `script(1)`: the command gets a real terminal (colours, progress bars, password prompts) while its output is logged. The tool waits up to `timeout_seconds` for the exit code, then gives Claude the cleaned log. The window then drops into your shell and stays open. A command that is still running when the wait ends keeps running in its window, and Claude gets the output so far. `sudo` is allowed here, since you type the password yourself, and it always asks for approval first.

## Reliability

These rules are covered by tests:

- History is append-only, and every `tool_use` is answered by a `tool_result`. This includes declined, expired, invalid and unknown tool calls; the test fake checks the API's conversation rules on every request.
- If a request fails mid-turn, the history stays valid. A dangling user message is dropped, or the turn is closed when tools already ran.
- A 400 leads to one attempt to repair the conversation, then a fresh start with a short recap.
- Network, authentication, rate-limit and 5xx errors fall back to offline quick rules when they match, and otherwise give a clear spoken explanation.
- Each turn is capped at 14 model calls and 5 `pause_turn` continuations.
- Every tool runs through an injectable `Exec` with timeouts and output caps. The Wayland, Hyprland and D-Bus environment is rediscovered on each call, so the service survives logouts.
- Long jobs (package installs and updates) run in the background and notify you when they finish.
- Power actions are delayed 4 seconds so Siri gets the reply first.

## Data (SQLite, `data/jarvis.db`)

| Table | Holds |
|---|---|
| `history` | requests and replies (last 5,000) |
| `audit_log` | every tool call (last 20,000) |
| `memories` | memories, with an FTS5 index |
| `reminders` | reminders; missed ones fire late with a note |
| `routines` | routines; presets are seeded once and can be deleted |
| `settings` | internal settings |

## Voice client (`packages/voice/jarvis_voice.py`)

1. `pw-record` delivers 16 kHz audio in 80 ms chunks to openWakeWord ("hey jarvis", ONNX).
2. After the wake word, Silero VAD records until about 0.9 seconds of silence.
3. faster-whisper `small.en` (int8, CPU) transcribes, with an energy gate and hallucination filters.
4. The text goes to `POST /api/command`, with source and session both set to `voice`.
5. Kokoro TTS (`bm_george`, int8) speaks the reply sentence by sentence through `pw-play`. While it speaks it keeps listening: saying "Hey Jarvis", or just starting to talk (about 0.3 s of speech clearly louder than its own echo, `BARGE_IN=true`), stops it and records what you're saying.
6. A follow-up window opens without the wake word: 6 seconds, or 12 seconds after a question.
7. Announcements from the server (reminders and alerts) arrive over Socket.IO and are spoken aloud.

## Desktop buddy (`packages/widget/jarvis_widget.py`)

A GTK4 layer-shell overlay, run with the system Python. It binds a Unix datagram socket at `$XDG_RUNTIME_DIR/jarvis/widget.sock`, and the voice client sends it fire-and-forget JSON (`WidgetLink`; nothing happens if the buddy isn't running):

- `{"t":"state"}`: every HUD state change (idle, listening, thinking, speaking, muted).
- `{"t":"lvl","src":"mic"|"tts","b":[9 bands]}`: equalizer levels. Mic levels come from each 80 ms chunk while listening. JARVIS's levels are computed per sentence when it is synthesized and replayed on a timeline that matches pw-play, so the bars follow the actual audio. Barge-in clears the timeline at once.
- `{"t":"cmd","ev":"started"|"tool"|"action"|"completed"}`: forwarded from the server's Socket.IO events, so Siri and dashboard commands show up too. `command:tool` is emitted just before each tool runs (`onToolStart` in both brains).

The robot is drawn on a 24×18 canvas and scaled up with nearest-neighbour filtering. The input region covers only the robot and its bubble, and keyboard mode is NONE, so it never takes focus.

## Background helpers
- **One-off Claude Code jobs** (`agent/claude-task.ts`): research and lecture summaries run as separate `claude -p --restricted` processes on the subscription.
  - Research may use only WebSearch and WebFetch; summaries get no tools.
  - JARVIS writes the files itself, and `jobs.track` announces when they finish.
- **Activity journal** (`services/activity.ts`, migration 3):
  - Samples the focused window every 30 s while you're present, merges samples into spans, and tags projects by terminal folder or title.
  - Private windows are never logged. Entries are pruned after 30 days.
- **Phone endpoints** (`api/phone.ts`): `/api/share` (a raw body of up to 200 MB, with safe file names), `/api/status` and `/api/screenshot`. All need the API key.

