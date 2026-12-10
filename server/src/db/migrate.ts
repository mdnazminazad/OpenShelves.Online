import { pool } from './client.js';
import { runMigrations } from './migrations.js';

const { authorSlugs } = await runMigrations();
console.log(`Migrations applied.${authorSlugs ? ` Gave ${authorSlugs} author(s) a URL slug.` : ''}`);
await pool.end();
