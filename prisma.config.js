// Prisma CLI configuration (Prisma 7).
//
// Prisma 7 does not load `.env` by itself. Locally we load it with Node's
// built-in loader if the file exists; in CI and production the variables come
// from the environment. The app itself never reads this file: it builds its
// client from the validated config in src/config/env.js.
//
// Migrations use DIRECT_URL (a non-pooled connection, needed with Neon's
// pooler) and fall back to DATABASE_URL.
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL },
});
