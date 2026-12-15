import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { pool } from '../db/client.js';
import { renderSitemap, loadSitemapEntries } from '../lib/sitemap.js';

/**
 * Writes ../public/sitemap.xml from the database (published books and comics, their categories, authors and series), so it
 * ships with the next deploy. Run it before deploying:  npm run sitemap
 *
 * The addresses in the file are the live site's, never this computer's: pass --base=https://your-domain to change them
 * (default https://openshelves.online).
 */
const baseArg = process.argv.find((a) => a.startsWith('--base='))?.slice(7);
const site = (baseArg ?? process.env.PUBLIC_SITE_URL ?? 'https://openshelves.online').replace(/\/$/, '');
const here = config.APP_URL.replace(/\/$/, '');

const entries = (await loadSitemapEntries()).map((e) => ({
  ...e,
  loc: e.loc.replace(here, site),
  images: e.images?.map((i) => ({ ...i, loc: i.loc.replace(here, site) })),
}));
const target = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/sitemap.xml');
await writeFile(target, renderSitemap(entries), 'utf8');
console.log(`Wrote ${target}: ${entries.length} URLs for ${site}`);
await pool.end();
