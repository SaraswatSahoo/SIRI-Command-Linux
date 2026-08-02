# SIRI Command — Contributing Guide

## Development Setup

### Prerequisites
- Node.js 22+
- pnpm 9+
- Git
- Arch Linux (recommended for full testing)

### Getting Started

```bash
# Clone the repository
git clone https://github.com/yourusername/siri-command.git
cd siri-command

# Install dependencies
pnpm install

# Build shared types
pnpm --filter @siri-command/shared run build

# Copy environment config
cp .env.example .env
# Edit .env with your API keys

# Start development servers
pnpm dev
```

### Project Structure

```
SIRI_Command/
├── packages/
│   ├── shared/       # Shared types & constants
│   ├── server/       # Express.js API server
│   └── dashboard/    # React dashboard
├── scripts/          # Setup scripts
├── docs/             # Documentation
└── shortcuts/        # Apple Shortcut definitions
```

## Code Style

### TypeScript
- Strict mode enabled (`strict: true`)
- Use `import type` for type-only imports
- Use `.js` extensions in relative imports
- No `any` types (use `unknown` instead)
- All functions should have JSDoc comments

### Formatting
```bash
# Format code
pnpm format

# Check formatting
pnpm format:check

# Lint
pnpm lint
```

### Naming Conventions
- **Files**: kebab-case (`my-plugin.ts`)
- **Classes**: PascalCase (`MyPlugin`)
- **Functions/variables**: camelCase (`myFunction`)
- **Constants**: UPPER_SNAKE_CASE (`MAX_RETRIES`)
- **Types/Interfaces**: PascalCase with prefix (`IPlugin`, `CommandRequest`)
- **Plugin actions**: snake_case (`browser_navigate`)

## Creating a Plugin

See the [Plugin Development Guide](plugin-development.md) for detailed instructions.

## Testing

```bash
# Run all tests
pnpm test

# Run unit tests only
pnpm --filter @siri-command/server run test

# Run with coverage
pnpm --filter @siri-command/server run test -- --coverage

# Run specific test file
pnpm --filter @siri-command/server run test -- path/to/test.test.ts
```

### Test Structure
```
packages/server/tests/
├── unit/           # Unit tests (isolated, mocked)
├── integration/    # Integration tests (real DB, mocked HTTP)
└── e2e/            # End-to-end tests (full stack)
```

## Pull Request Process

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Make your changes
4. Add/update tests
5. Run linting and tests: `pnpm lint && pnpm test`
6. Commit with clear messages
7. Push and create a Pull Request

### Commit Message Format
```
type(scope): description

- feat: New feature
- fix: Bug fix
- docs: Documentation
- style: Formatting
- refactor: Code restructuring
- test: Tests
- chore: Maintenance
```

Example: `feat(linux): add bluetooth device management`

## Architecture Principles

1. **SOLID** — Single responsibility, open/closed, etc.
2. **Clean Architecture** — Core domain has no framework dependencies
3. **Plugin-first** — Every feature is a plugin
4. **Security-conscious** — No shell injection, validate all inputs
5. **Cross-platform** — Support both Windows and Linux
6. **AI-agnostic** — Support multiple LLM providers

## License

MIT
