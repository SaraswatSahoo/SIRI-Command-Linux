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
5. Kokoro TTS (`bm_george`, int8) speaks the reply sentence by sentence through `pw-play`. The wake word stays active while it speaks, so you can interrupt.
6. A follow-up window opens without the wake word: 6 seconds, or 12 seconds after a question.
7. Announcements from the server (reminders and alerts) arrive over Socket.IO and are spoken aloud.
