import { pool } from '../db/client.js';
import { runBackup } from '../lib/backup.js';

/**
 * npm run backup
 * Writes a gzipped SQL dump of the database and mirrors the uploaded files into BACKUP_DIR
 * (default ./backups). Run it on a schedule: see DEPLOYMENT.md. Old dumps beyond BACKUP_KEEP are removed.
 */
const started = Date.now();
const r = await runBackup();
const rows = Object.values(r.tables).reduce((a, b) => a + b, 0);
console.log(`Database: ${Object.keys(r.tables).length} tables, ${rows} rows -> ${r.dbFile}`);
console.log(`Media: ${r.media.total} files (${r.media.copied} new or changed) -> ${r.dir}/media`);
if (r.removed.length) console.log(`Removed ${r.removed.length} old dump(s).`);
console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
await pool.end();
