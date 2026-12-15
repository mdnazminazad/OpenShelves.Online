import { pool } from '../db/client.js';
import { latestDump, restoreDatabase, restoreMedia } from '../lib/backup.js';
import { config } from '../config.js';
import path from 'node:path';

/**
 * npm run restore -- [dump.sql.gz] --yes [--media]
 * REPLACES everything in the database with a backup. Without a file name, the newest dump in BACKUP_DIR is used.
 * It refuses to run without --yes. After it, run `npm run db:migrate` in case the backup is from an older version.
 */
const args = process.argv.slice(2);
const yes = args.includes('--yes');
const media = args.includes('--media');
const file = args.find((a) => !a.startsWith('--')) ?? (await latestDump());
if (!file) {
  console.error('No backup found. Pass the path to a openshelves-*.sql.gz file.');
  process.exit(1);
}
const target = new URL(config.DATABASE_URL.replace(/^mysql:/, 'http:'));
console.log(`Restoring ${file}\n       into database "${target.pathname.slice(1)}" on ${target.hostname}`);
if (!yes) {
  console.error('\nThis ERASES the current contents of that database and replaces them with the backup.\nRun again with --yes to go ahead.');
  process.exit(1);
}
await restoreDatabase(path.resolve(file));
console.log('Database restored.');
if (media) {
  const n = await restoreMedia(path.join(path.dirname(path.dirname(path.resolve(file))), 'media'));
  console.log(`Media restored: ${n} files.`);
}
await pool.end();
