# API reference

Every endpoint except `/api/health` needs `Authorization: Bearer <SIRI_API_KEY>` (or `X-API-Key: <key>`). JSON in, JSON out. Types are in `packages/shared/src/index.ts`.

| Method and path | Purpose |
|---|---|
| `GET /api/health` | Public. `{status, version, assistant, llm: {model, configured, problem}, uptimeSeconds}` |
| `POST /api/command` | `{command \| text, sessionId?, source?: siri\|voice\|dashboard\|api, confirm?: boolean}` returns a `CommandResponse`. A plain-text body is accepted too. |
| `POST /api/sessions/:id/reset` | Forget the conversation context for a session |
| `GET /api/sessions/:id/pending` | The pending confirmation, if any |
| `GET /api/history?limit&offset` | Past requests |
| `POST /api/history/:id/replay` | Run a past request again |
| `GET /api/audit?limit` | Every tool call |
| `GET /api/tools` | Abilities, each with risk `safe`, `confirm` or `depends` |
| `GET /api/jobs` | Background jobs (installs, updates) |
| `GET/POST /api/routines` | List routines, or create/replace one: `{name, description, triggers[], steps: [{tool, input, delayMs?}]}` |
| `POST /api/routines/:id/run` | Run now (a dashboard click counts as approval) |
| `DELETE /api/routines/:id` | Delete a routine |
| `GET /api/memories?q` | List or search memories |
| `POST /api/memories` | Add one: `{content, category}` |
| `PUT /api/memories/:id` | Edit one: `{content}` |
| `DELETE /api/memories/:id` | Delete one |
| `GET /api/reminders` | `{upcoming, recent}` |
| `POST /api/reminders/:id/cancel` | Cancel a reminder |
| `GET /api/system/metrics` | CPU, memory, disk, temperature, battery, uptime |
| `GET /api/settings` | Effective configuration (never includes secrets) |

## Socket.IO

Connect with `io(url, { auth: { token: SIRI_API_KEY } })`. Events:

| Event | Payload |
|---|---|
| `command:started` | `{id, sessionId, command, source}` |
| `command:action` | `{id, action}`, for each tool as it finishes |
| `command:completed` | a `CommandResponse` |
| `assistant:announce` | `{id, text, kind: reminder\|alert\|job\|info}` |
| `metrics:update` | `SystemMetrics`, every 3 seconds while a client is connected |

## Confirmation flow

```
POST {command:"shut down", sessionId:"s"}  → {status:"awaiting_confirmation", reply:"Just to confirm, should I shut down the computer?", confirmation:{actions:[…], expiresAt}}
POST {command:"yes", sessionId:"s"}        → {status:"success", reply:"Shutting down in a few seconds."}
   (or {confirm:true} / {confirm:false} with no command)
```

Anything other than a clear yes counts as "no" for the risky action, and the reply is passed on to Claude. A confirmation expires after `CONFIRM_TIMEOUT_SECONDS`.
