# SIRI Command — Architecture

## System Overview

SIRI Command is an AI-powered cross-platform desktop automation system that enables natural language control of Windows and Linux desktops via Apple Siri.

```
┌──────────────┐     ┌──────────────────┐     ┌─────────────────────────────────┐
│   iPhone     │     │   Network Layer  │     │   SIRI Command Server           │
│              │     │                  │     │                                 │
│  ┌────────┐  │     │  ┌────────────┐  │     │  ┌──────┐   ┌───────────────┐  │
│  │  Siri  │──┼─────┼─►│ Tailscale/ │──┼─────┼─►│ API  │──►│   AI Engine   │  │
│  │  Apple │  │     │  │ Local WiFi │  │     │  │ Gate │   │ Gemini/OpenAI │  │
│  │Shortcut│◄─┼─────┼──│            │◄─┼─────┼──│ way  │◄──│   /Ollama     │  │
│  └────────┘  │     │  └────────────┘  │     │  └──────┘   └───────┬───────┘  │
└──────────────┘     └──────────────────┘     │                     │          │
                                               │              ┌─────▼─────┐    │
┌──────────────┐                               │              │  Plugin    │    │
│  Dashboard   │◄──── WebSocket ──────────────┼──────────────│  Manager   │    │
│  (React)     │                               │              └─────┬─────┘    │
└──────────────┘                               │                    │          │
                                               │  ┌────────────────┬┴──────┐   │
                                               │  ▼                ▼       ▼   │
                                               │ ┌────┐  ┌──────┐ ┌─────┐     │
                                               │ │Brws│  │Linux │ │Dev  │ ... │
                                               │ │    │  │Hypr  │ │Tool │     │
                                               │ └────┘  └──────┘ └─────┘     │
                                               └─────────────────────────────────┘
```

## Data Flow

### Command Processing Pipeline

```
1. User speaks to Siri
   │
2. Apple Shortcut sends POST /api/command
   │  { "command": "open YouTube", "source": "siri" }
   │
3. API Gateway
   │  ├── Authentication (Bearer token)
   │  ├── Rate limiting
   │  ├── Input validation (Zod)
   │  └── Logging
   │
4. Command Service
   │  ├── Create history entry (status: pending)
   │  ├── Emit WebSocket: command:started
   │  └── Forward to AI Engine
   │
5. AI Engine
   │  ├── Build system prompt (capabilities, OS, context)
   │  ├── Send to LLM provider (Gemini/OpenAI/Ollama)
   │  ├── Parse structured JSON response
   │  └── Return AIIntentResponse
   │
6. Plugin Router
   │  ├── Map intent.category → Plugin
   │  ├── Validate parameters
   │  └── Execute plugin action(s)
   │
7. Plugin Execution
   │  ├── Browser: Playwright CDP
   │  ├── Linux: hyprctl, wpctl, playerctl, etc.
   │  ├── Windows: PowerShell
   │  └── Dev Tools: git, docker, etc.
   │
8. Response
   │  ├── Update history (status: success/error)
   │  ├── Emit WebSocket: command:completed
   │  └── Return { voiceResponse: "Opening YouTube" }
   │
9. Siri speaks response to user
```

## Plugin Architecture

Each plugin is a self-contained module that:
1. Declares its **metadata** (name, version, supported OS)
2. Registers **capabilities** (actions it can perform, with descriptions and parameter schemas)
3. Implements an **execute** method that handles actions
4. Provides a **healthCheck** for monitoring

```typescript
interface IPlugin {
  metadata: PluginMetadata;
  capabilities: PluginCapability[];
  initialize(context: PluginContext): Promise<void>;
  execute(action: string, params: Record<string, unknown>): Promise<ExecutionResult>;
  healthCheck(): Promise<PluginHealthStatus>;
  shutdown(): Promise<void>;
}
```

The AI Engine uses plugin capabilities to understand what actions are available, automatically routing natural language to the correct plugin.

## Security Model

```
                    ┌─────────────────┐
                    │  Request Entry   │
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  CORS Check     │ ← Configurable origins
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  Rate Limiter   │ ← 60 req/min default
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  Auth Middleware │ ← Bearer token (timing-safe)
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  Input Valid.   │ ← Zod schema validation
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  Audit Logger   │ ← IP, user agent, command
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  Execute        │
                    └─────────────────┘
```

## Database Schema

SQLite database with the following tables:

- **command_history**: Full command execution log
- **devices**: Registered device information
- **workflows**: User-defined automation workflows
- **plugin_config**: Plugin enable/disable and settings
- **settings**: Key-value application settings
- **audit_log**: Security audit trail

## Technology Stack

| Component | Technology |
|---|---|
| Runtime | Node.js 22+ |
| Language | TypeScript 5.6+ (strict) |
| API | Express.js 5 |
| Real-time | Socket.IO 4 |
| AI | Gemini / OpenAI / Ollama |
| Browser Auto | Playwright (CDP) |
| Frontend | React 19 + Tailwind CSS 4 |
| Database | SQLite (better-sqlite3) |
| Logging | Pino |
| Testing | Vitest |
| Package Mgr | pnpm 9 |
