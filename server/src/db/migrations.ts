import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { ensureAuthorSlugs } from '../lib/slugs.js';
import { db, pool } from './client.js';

const folder = fileURLToPath(new URL('../../migrations', import.meta.url));

/**
 * Applies pending migrations. A MySQL lock makes it safe when the host starts two copies of the server at once
 * (the second one waits, then finds nothing left to do).
 */
export async function runMigrations(): Promise<{ authorSlugs: number }> {
  const lock = await pool.getConnection();
  try {
    const [rows] = await lock.query<import('mysql2').RowDataPacket[]>("SELECT GET_LOCK('openshelves_migrate', 120) AS got");
    if (rows[0]?.got !== 1) throw new Error('Could not get the migration lock (another start-up is migrating); try again.');
    await migrate(db, { migrationsFolder: folder });
    const authorSlugs = await ensureAuthorSlugs(); // authors that pre-date slugs
    return { authorSlugs };
  } finally {
    await lock.query("SELECT RELEASE_LOCK('openshelves_migrate')").catch(() => undefined);
    lock.release();
  }
}
