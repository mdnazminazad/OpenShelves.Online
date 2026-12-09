import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../db/client.js';
import { buildApp } from '../app.js';

/**
 * Writes ../public/sitemap.xml from the live database (published books, categories, tags, authors),
 * so it ships with the next deploy. Run it before deploying:  npm run sitemap
 */
const app = await buildApp();
const res = await app.inject({ method: 'GET', url: '/api/v1/sitemap.xml' });
if (res.statusCode !== 200) throw new Error(`Could not build the sitemap (HTTP ${res.statusCode}).`);
const target = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/sitemap.xml');
await writeFile(target, res.body, 'utf8');
console.log(`Wrote ${target} (${(res.body.match(/<url>/g) ?? []).length} URLs)`);
await app.close();
await pool.end();
