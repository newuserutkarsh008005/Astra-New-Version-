# ASTRA backend

Backend API for ASTRA, an astrology consultation platform: a modular monolith built with Node.js, Express 5, PostgreSQL and Prisma. Backend only.

- Architecture and roadmap: [ARCHITECTURE.md](ARCHITECTURE.md), changed by the ADRs in [docs/architecture/decisions/](docs/architecture/decisions/)
- Requirements: [docs/requirements/](docs/requirements/)
- Module ownership and dependency rules: [docs/architecture/MODULES.md](docs/architecture/MODULES.md)
- API conventions: [docs/api/CONVENTIONS.md](docs/api/CONVENTIONS.md)
- Testing: [docs/testing.md](docs/testing.md)

## Requirements

- Node.js 22.12 or later (developed on 24). `.env` is loaded with `process.loadEnvFile`, so there is no dotenv.
- PostgreSQL 14 or later. Neon in production. Any local server for development.

## Setup

```bash
npm install
cp .env.example .env      # then fill in values; never commit .env, never paste keys into chat
npm run dev               # node --watch src/server.js
```

At startup, the app validates every environment variable (`src/config/env.js`). If any are missing or invalid, it exits with code 1 and lists their names. It never prints the values.

## Scripts

| Script | What it does |
| --- | --- |
| `npm start` | Runs the HTTP server |
| `npm run dev` | Runs the HTTP server, restarting on file changes |
| `npm test` | Runs all tests. Set `TEST_DATABASE_URL` to include the DB tests. |

## Endpoints so far

- `GET /health`: liveness. Never touches the database.
- `GET /ready`: readiness. Returns 503 when the database is unreachable.
- `/api/v1/*`: business routes, from Phase 3 onwards.

## Dependencies and why

| Package | Why |
| --- | --- |
| `express` (5) | HTTP framework from the fixed stack. v5 forwards async errors to the error handler. |
| `pino`, `pino-http` | Structured JSON logs with redaction of secrets (ARCHITECTURE.md §10) |
| `zod` | Validation of environment variables at startup, and of requests later |
| `helmet` | Standard security headers |
| `cors` | Allow-list of frontend origins |
| `pg` | Postgres pool for the readiness ping. Used by the Prisma driver adapter from Phase 2. |
| `supertest` (dev) | HTTP tests without opening a port |

New dependencies must be justified here before they are added (CLAUDE.md).
