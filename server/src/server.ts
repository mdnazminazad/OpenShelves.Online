import { buildApp } from './app.js';
import { config } from './config.js';
import { db, pool, schema } from './db/client.js';
import { lt } from 'drizzle-orm';

const app = await buildApp();

// Sweep expired sessions and used/expired reset tokens every hour
const sweep = setInterval(async () => {
  try {
    await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
    await db.delete(schema.passwordResets).where(lt(schema.passwordResets.expiresAt, new Date()));
  } catch (err) {
    app.log.error({ err }, 'cleanup failed');
  }
}, 3_600_000);
sweep.unref();

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received, shutting down`);
  clearInterval(sweep);
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ port: config.PORT, host: config.HOST });
