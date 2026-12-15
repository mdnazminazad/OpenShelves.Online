import { buildApp } from './app.js';
import { config } from './config.js';
import { db, pool, schema } from './db/client.js';
import { lt } from 'drizzle-orm';
import { startDocumentWorker } from './lib/documentQueue.js';
import { startComicWorker } from './lib/comicQueue.js';
import { logError, pruneErrorLog } from './lib/errorLog.js';

import { runMigrations } from './db/migrations.js';
import { ensureFirstAdmin } from './lib/bootstrap.js';

const app = await buildApp();

// hosting without a terminal: set the schema up and create the first admin when the server starts
if (config.AUTO_MIGRATE) {
  const { authorSlugs } = await runMigrations();
  app.log.info(`Migrations applied${authorSlugs ? ` (gave ${authorSlugs} author(s) a URL slug)` : ''}.`);
}
await ensureFirstAdmin(app.log);

// Sweep expired sessions and used/expired reset tokens every hour
// reads uploaded book PDFs in the background (see lib/documentQueue.ts)
const stopDocumentWorker = startDocumentWorker(app.log);
const stopComicWorker = startComicWorker(app.log);
const stopWorker = () => {
  stopDocumentWorker();
  stopComicWorker();
};

const sweep = setInterval(async () => {
  try {
    await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
    await db.delete(schema.passwordResets).where(lt(schema.passwordResets.expiresAt, new Date()));
    await pruneErrorLog();
  } catch (err) {
    app.log.error({ err }, 'cleanup failed');
  }
}, 3_600_000);
sweep.unref();

// a crash is written to the error log before the process exits
process.on('uncaughtException', async (err) => {
  app.log.fatal({ err }, 'uncaught exception');
  await logError(err, { statusCode: 500 });
  process.exit(1);
});
process.on('unhandledRejection', (err) => {
  app.log.error({ err }, 'unhandled rejection');
  void logError(err, { statusCode: 500 });
});

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received, shutting down`);
  clearInterval(sweep);
  stopWorker();
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ port: config.PORT, host: config.HOST });
