import { buildApp } from './app.js';
import { config } from './config.js';
import { db, pool, schema } from './db/client.js';
import { lt } from 'drizzle-orm';
import { startDocumentWorker } from './lib/documentQueue.js';
import { logError, pruneErrorLog } from './lib/errorLog.js';

const app = await buildApp();

// Sweep expired sessions and used/expired reset tokens every hour
// reads uploaded book PDFs in the background (see lib/documentQueue.ts)
const stopWorker = startDocumentWorker(app.log);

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
