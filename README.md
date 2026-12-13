# ASTRA backend

Backend API for ASTRA, an astrology consultation platform: a modular monolith built with Node.js, Express 5, PostgreSQL and Prisma. Backend only.

- Architecture and roadmap: [ARCHITECTURE.md](ARCHITECTURE.md), changed by the ADRs in [docs/architecture/decisions/](docs/architecture/decisions/)
- Requirements: [docs/requirements/](docs/requirements/)
- Module ownership and dependency rules: [docs/architecture/MODULES.md](docs/architecture/MODULES.md)
- API conventions: [docs/api/CONVENTIONS.md](docs/api/CONVENTIONS.md)
- Testing: [docs/testing.md](docs/testing.md)
- Database: [docs/database/](docs/database/) (ER diagram, data dictionary, indexes, retention)

## Requirements

- Node.js 22.12 or later (developed on 24). `.env` is loaded with `process.loadEnvFile`, so there is no dotenv.
- PostgreSQL 14 or later. Neon in production. Any local server for development.

## Setup

```bash
npm install
cp .env.example .env      # then fill in values; never commit .env, never paste keys into chat
npm run db:migrate        # apply migrations (uses DIRECT_URL, else DATABASE_URL)
npm run dev               # node --watch src/server.js
```

At startup, the app validates every environment variable (`src/config/env.js`). If any are missing or invalid, it exits with code 1 and lists their names. It never prints the values.

## Scripts

| Script | What it does |
| --- | --- |
| `npm start` | Runs the HTTP server |
| `npm run dev` | Runs the HTTP server, restarting on file changes |
| `npm test` | Runs all tests. Set `TEST_DATABASE_URL` to include the DB tests. |
| `npm run db:generate` | Generates the Prisma client into `src/generated/prisma` (gitignored). Also runs on `npm install`. |
| `npm run db:migrate` | Applies pending migrations (`prisma migrate deploy`). Safe for any environment. |
| `npm run db:migrate:dev` | Creates a new migration. Local only; use `--create-only` when raw SQL must be added. |
| `npm run db:status` | Shows which migrations are applied. |

## Endpoints so far

- `GET /health`: liveness. Never touches the database.
- `GET /ready`: readiness. Returns 503 when the database is unreachable.
- `/api/v1/*`: business routes. Phase 3 adds the routes below. Tokens travel in JSON bodies and the `Authorization: Bearer` header, never in cookies or URLs (ADR 0008; detail in docs/security/).

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `POST /api/v1/auth/google/start` | none (20/min per IP) | Starts Google login: returns `authorizationUrl` and a `binding` value the frontend keeps in session storage |
| `POST /api/v1/auth/google/callback` | none (10/min per IP) | Takes `code`, `state` and `binding`; checks state, PKCE, nonce and binding; returns tokens in the JSON body |
| `POST /api/v1/auth/refresh` | refresh token in the body (30/min per IP) | Rotates the refresh token; reuse revokes the session |
| `POST /api/v1/auth/logout` | bearer | Revokes the current session |
| `POST /api/v1/auth/logout-all` | bearer | Revokes every session of the user |
| `GET /api/v1/auth/sessions` | bearer | Lists the user's own active sessions |
| `DELETE /api/v1/auth/sessions/:id` | bearer | Revokes one of the user's own sessions (another user's id gives 404) |
| `GET /api/v1/users/me` | bearer | Own profile |
| `PATCH /api/v1/users/me` | bearer | Updates own display name, phone or time zone |

Google login needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_OAUTH_REDIRECT_URI`. Without them the two Google endpoints answer 503 `AUTH_NOT_CONFIGURED`; everything else still works.

## Dependencies and why

| Package | Why |
| --- | --- |
| `express` (5) | HTTP framework from the fixed stack. v5 forwards async errors to the error handler. |
| `pino`, `pino-http` | Structured JSON logs with redaction of secrets (ARCHITECTURE.md §10) |
| `zod` | Validation of environment variables at startup, and of requests later |
| `helmet` | Standard security headers |
| `cors` | Allow-list of frontend origins |
| `pg` | Postgres pool for the readiness ping, and the driver under the Prisma adapter |
| `@prisma/client`, `@prisma/adapter-pg` (7.10.1, pinned) | Prisma client from the fixed stack; Prisma 7 needs a driver adapter (ADR 0007) |
| `prisma` (dev, 7.10.1, pinned) | Schema and migrations CLI. `npm audit` reports a high-severity advisory in its transitive `effect` dependency. The app never loads `effect` at runtime; see docs/requirements/PHASE-2-COMPLETION.md. |
| `supertest` (dev) | HTTP tests without opening a port |

New dependencies must be justified here before they are added (CLAUDE.md).
