// HTTP process entry point: load and validate config, connect, listen, shut down gracefully.
import { existsSync } from 'node:fs';
import { loadConfig, EnvValidationError } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createDatabase } from './database/pool.js';
import { createApp } from './app.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

// Local development reads ./.env; on Render the variables come from the dashboard.
// process.loadEnvFile never overrides variables that are already set.
if (existsSync('.env')) process.loadEnvFile('.env');

let config;
try {
  config = loadConfig(process.env);
} catch (err) {
  if (err instanceof EnvValidationError) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
  throw err;
}

const logger = createLogger({ level: config.logLevel });
const db = createDatabase({ url: config.database.url, poolMax: config.database.poolMax, logger });
const app = createApp({ config, logger, db });

const server = app.listen(config.port, () => {
  const { port } = server.address();
  logger.info({ port, nodeEnv: config.nodeEnv }, 'server listening');
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  const forceExit = setTimeout(() => {
    logger.error('graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  try {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    server.closeIdleConnections?.();
    await db.close();
    logger.info('shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'error during shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  process.exit(1);
});
