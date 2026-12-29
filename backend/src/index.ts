import type { Server } from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './db/connect.js';
import { cache, initCache } from './lib/cache.js';
import { syncSystemRoles } from './modules/roles/roles.service.js';
import { startReminderScheduler } from './modules/tasks/reminders.js';

let server: Server | undefined;
let stopReminders: (() => void) | undefined;
let shuttingDown = false;

async function start() {
  await connectDatabase();
  await initCache(env.REDIS_URL);
  const synced = await syncSystemRoles();
  if (synced) logger.info({ roles: synced }, 'Updated built-in roles to the current permission set');
  server = createApp().listen(env.PORT, () => {
    logger.info(`RankOne API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });
  server.headersTimeout = 65_000;
  // Long enough for a 25 MB upload on a slow connection; headersTimeout still stops slow-header attacks.
  server.requestTimeout = 300_000;
  stopReminders = startReminderScheduler();
}

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down gracefully');
  const force = setTimeout(() => process.exit(1), 15_000).unref();
  stopReminders?.();
  try {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    await Promise.allSettled([disconnectDatabase(), cache().close()]);
    clearTimeout(force);
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'Unhandled promise rejection'));
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  void shutdown('uncaughtException');
});

start().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
