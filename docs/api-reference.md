# SIRI Command — API Reference

## Base URL
```
http://localhost:3000/api
```

## Authentication
All endpoints require a Bearer token:
```
Authorization: Bearer <SIRI_API_KEY>
```

The health endpoint (`/api/health`) does not require authentication.

---

## Endpoints

### POST /api/command
**The primary endpoint.** Send a natural language command for execution.

**Request:**
```json
{
  "command": "open YouTube",
  "source": "siri",
  "targetOS": "auto",
  "deviceId": "optional-device-id",
  "context": {
    "previousCommands": ["open VS Code"],
    "workflowId": "optional-workflow-id"
  }
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| command | string | Yes | Natural language command |
| source | string | Yes | Source: `siri`, `dashboard`, `api`, `workflow`, `macro` |
| targetOS | string | No | Target: `auto` (default), `windows`, `linux` |
| deviceId | string | No | Target specific device |
| context | object | No | Additional context for AI |

**Response:**
```json
{
  "id": "cmd_abc123",
  "status": "success",
  "voiceResponse": "Opening YouTube",
  "result": {
    "success": true,
    "data": { "url": "https://youtube.com" },
    "logs": ["Detected browser: google-chrome", "Navigating to YouTube"]
  },
  "executionTimeMs": 1523,
  "timestamp": "2026-08-02T11:00:00.000Z"
}
```

---

### GET /api/health
Health check endpoint (no authentication required).

**Response:**
```json
{
  "status": "healthy",
  "version": "1.0.0",
  "uptime": 3600,
  "os": "linux",
  "plugins": {
    "loaded": 8,
    "healthy": 8
  }
}
```

---

### GET /api/devices
List connected devices.

**Response:**
```json
{
  "devices": [
    {
      "id": "dev_abc123",
      "name": "Arch Workstation",
      "hostname": "archlinux",
      "os": "linux",
      "osVersion": "6.10.0-arch1-1",
      "desktopEnvironment": "hyprland",
      "architecture": "x86_64",
      "isLocal": true,
      "ipAddress": "192.168.1.100",
      "status": "online",
      "lastSeen": "2026-08-02T11:00:00.000Z",
      "capabilities": ["browser", "linux", "dev-tools", "media", "package-manager"]
    }
  ]
}
```

---

### GET /api/history
Get command history with pagination and filters.

**Query Parameters:**
| Parameter | Type | Default | Description |
|---|---|---|---|
| page | number | 1 | Page number |
| limit | number | 20 | Items per page |
| status | string | | Filter by status |
| source | string | | Filter by source |
| search | string | | Search in command text |
| from | string | | Start date (ISO) |
| to | string | | End date (ISO) |

**Response:**
```json
{
  "items": [...],
  "total": 150,
  "page": 1,
  "limit": 20,
  "totalPages": 8
}
```

---

### GET /api/history/:id
Get details of a specific command.

### POST /api/history/:id/replay
Replay a previous command.

---

### GET /api/plugins
List all plugins.

**Response:**
```json
{
  "plugins": [
    {
      "id": "browser",
      "name": "Browser Automation",
      "version": "1.0.0",
      "description": "Control Chrome/Brave browser",
      "supportedOS": ["linux", "windows"],
      "category": "browser",
      "enabled": true,
      "capabilities": [
        {
          "name": "browser_navigate",
          "description": "Navigate to a website",
          "keywords": ["open", "go to", "navigate", "browse"],
          "parameters": [
            { "name": "url", "type": "string", "description": "URL or site name", "required": true }
          ]
        }
      ],
      "health": { "healthy": true, "message": "Connected to Chrome" }
    }
  ]
}
```

---

### POST /api/plugins/:name/toggle
Enable or disable a plugin.

**Request:**
```json
{
  "enabled": false
}
```

---

### GET /api/workflows
List all workflows.

### POST /api/workflows
Create a new workflow.

**Request:**
```json
{
  "name": "Coding Mode",
  "description": "Set up development environment",
  "triggers": ["i'm going to code", "coding mode", "start coding"],
  "steps": [
    { "plugin": "linux", "action": "linux_launch_app", "params": { "app": "code" } },
    { "plugin": "browser", "action": "browser_navigate", "params": { "url": "https://github.com" } },
    { "plugin": "dev-tools", "action": "dev_open_terminal", "params": {} }
  ]
}
```

### PUT /api/workflows/:id
Update a workflow.

### DELETE /api/workflows/:id
Delete a workflow.

---

### GET /api/system/info
Get system information.

### GET /api/system/metrics
Get current system metrics (CPU, RAM, disk, battery, network, temperature).

---

### GET /api/settings
Get application settings.

### PUT /api/settings
Update application settings.

---

## WebSocket Events

Connect to `ws://localhost:3000` with Socket.IO.

### Authentication
```javascript
const socket = io('http://localhost:3000', {
  auth: { token: 'YOUR_API_KEY' }
});
```

### Server → Client Events

| Event | Data | Description |
|---|---|---|
| `command:started` | `{ id, command }` | Command execution started |
| `command:progress` | `{ id, message, percent }` | Execution progress |
| `command:completed` | `{ id, result }` | Command completed |
| `command:error` | `{ id, error }` | Command failed |
| `metrics:update` | `SystemMetrics` | System metrics update |
| `device:status` | `{ deviceId, status }` | Device status change |
| `notification` | `{ title, message, type }` | Server notification |
| `log:entry` | `{ level, message, timestamp }` | Log entry |

### Client → Server Events

| Event | Data | Description |
|---|---|---|
| `command:send` | `{ command, targetOS }` | Send command via WebSocket |
| `command:cancel` | `{ id }` | Cancel running command |
| `metrics:subscribe` | `{ interval }` | Subscribe to metrics updates |
| `metrics:unsubscribe` | `{}` | Unsubscribe from metrics |

---

## Error Responses

All errors follow this format:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid command format",
    "details": [...]
  }
}
```

| HTTP Code | Error Code | Description |
|---|---|---|
| 400 | VALIDATION_ERROR | Invalid request body |
| 401 | AUTHENTICATION_ERROR | Missing or invalid token |
| 404 | NOT_FOUND | Resource not found |
| 429 | RATE_LIMIT_ERROR | Too many requests |
| 500 | INTERNAL_ERROR | Server error |
| 503 | PLUGIN_ERROR | Plugin execution failed |
