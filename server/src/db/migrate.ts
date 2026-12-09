import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { ensureAuthorSlugs } from '../lib/slugs.js';
import { db, pool } from './client.js';

const folder = fileURLToPath(new URL('../../migrations', import.meta.url));

await migrate(db, { migrationsFolder: folder });
const filled = await ensureAuthorSlugs(); // authors that pre-date slugs
console.log(`Migrations applied.${filled ? ` Gave ${filled} author(s) a URL slug.` : ''}`);
await pool.end();
