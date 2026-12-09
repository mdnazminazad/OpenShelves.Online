import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { db, pool } from './client.js';

const folder = fileURLToPath(new URL('../../migrations', import.meta.url));

await migrate(db, { migrationsFolder: folder });
console.log('Migrations applied.');
await pool.end();
