import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { ListObjectsV2Command, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import mysql from 'mysql2/promise';
import { config } from '../config.js';

/**
 * Backups without any extra tools: the database is written as a plain, gzipped SQL file by this
 * program (no mysqldump needed on the server), and uploaded files are mirrored into a folder.
 * Restoring is the reverse. Both work against local-disk and S3/R2 storage.
 */

const connect = (database?: string) =>
  mysql.createConnection({ uri: database ?? config.DATABASE_URL, multipleStatements: true, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, charset: 'utf8mb4' });

const BATCH = 200;
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

/** Writes every table (structure and rows) as SQL to `file` (gzipped). Returns the table and row counts. */
export async function dumpDatabase(file: string, url?: string) {
  const conn = await connect(url);
  const out = createGzip({ level: 9 });
  const sink = pipeline(out, createWriteStream(file));
  const write = (s: string) => (out.write(s) ? Promise.resolve() : new Promise<void>((r) => out.once('drain', () => r())));
  const counts: Record<string, number> = {};
  try {
    await write(`-- OpenShelves backup, ${new Date().toISOString()}\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\nSET UNIQUE_CHECKS=0;\nSET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n\n`);
    const [tables] = (await conn.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name")) as unknown as [Array<{ t: string }>];
    for (const { t } of tables) {
      const [[create]] = (await conn.query(`SHOW CREATE TABLE \`${t}\``)) as unknown as [Array<Record<string, string>>];
      await write(`DROP TABLE IF EXISTS \`${t}\`;\n${create!['Create Table']};\n\n`);
      const [rows] = (await conn.query(`SELECT * FROM \`${t}\``)) as unknown as [Array<Record<string, unknown>>];
      // JSON columns come back already parsed (even a bare true or a string), so they must be written back as JSON text
      const [jsonCols] = (await conn.query("SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND data_type = 'json'", [t])) as unknown as [Array<{ c: string }>];
      const asJson = new Set(jsonCols.map((x) => x.c));
      counts[t] = rows.length;
      for (let i = 0; i < rows.length; i += BATCH) {
        const part = rows.slice(i, i + BATCH);
        const cols = Object.keys(part[0]!);
        const values = part.map((r) => `(${cols.map((c) => (asJson.has(c) && r[c] !== null ? conn.escape(JSON.stringify(r[c])) : literal(conn, r[c]))).join(',')})`).join(',\n');
        await write(`INSERT INTO \`${t}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES\n${values};\n`);
      }
      await write('\n');
    }
    await write('SET FOREIGN_KEY_CHECKS=1;\nSET UNIQUE_CHECKS=1;\n');
  } finally {
    out.end();
    await sink;
    await conn.end();
  }
  return counts;
}

function literal(conn: mysql.Connection, v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (Buffer.isBuffer(v)) return `X'${v.toString('hex')}'`;
  if (typeof v === 'object') return conn.escape(JSON.stringify(v)); // JSON columns come back parsed
  return conn.escape(v);
}

/** Replaces the database's contents with a dump made by dumpDatabase. Destructive: the caller must have confirmed. */
export async function restoreDatabase(file: string, url?: string) {
  const sql = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    createReadStream(file).pipe(createGunzip()).on('data', (d: Buffer) => chunks.push(d)).on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))).on('error', reject);
  });
  if (!sql.startsWith('-- OpenShelves backup')) throw new Error('That file is not an OpenShelves backup.');
  const conn = await connect(url);
  try {
    await conn.query(sql);
  } finally {
    await conn.end();
  }
}

/** copies a file only if it's new or changed size: backups of a large media library stay quick */
async function mirrorFile(src: string, dest: string) {
  try {
    if ((await stat(dest)).size === (await stat(src)).size) return false;
  } catch {
    /* not there yet */
  }
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(src, dest);
  return true;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

/** Mirrors every uploaded file (covers, sample chapters, audio) into `dest`. Returns how many were copied or already there. */
export async function backupMedia(dest: string) {
  let copied = 0;
  let total = 0;
  if (config.STORAGE_DRIVER === 'local') {
    const root = path.resolve(config.UPLOAD_DIR);
    for (const f of await walk(root)) {
      total++;
      if (await mirrorFile(f, path.join(dest, path.relative(root, f)))) copied++;
    }
  } else {
    const s3 = new S3Client({ region: config.S3_REGION, endpoint: config.S3_ENDPOINT || undefined, forcePathStyle: Boolean(config.S3_ENDPOINT), credentials: { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY } });
    let token: string | undefined;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: config.S3_BUCKET, ContinuationToken: token }));
      for (const obj of page.Contents ?? []) {
        if (!obj.Key || obj.Key.includes('..')) continue;
        total++;
        const target = path.join(dest, obj.Key);
        try {
          if ((await stat(target)).size === obj.Size) continue;
        } catch {
          /* missing */
        }
        const res = await s3.send(new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: obj.Key }));
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, Buffer.from(await res.Body!.transformToByteArray()));
        copied++;
      }
      token = page.NextContinuationToken;
    } while (token);
  }
  return { copied, total };
}

/** Puts mirrored files back into local storage (for S3, copy the folder to the bucket with your provider's tool) */
export async function restoreMedia(from: string) {
  if (config.STORAGE_DRIVER !== 'local') throw new Error('Media restore writes to local disk. For S3/R2, upload the folder to the bucket with your provider\'s tool (for example `aws s3 sync`).');
  const root = path.resolve(config.UPLOAD_DIR);
  let n = 0;
  for (const f of await walk(from)) {
    const dest = path.join(root, path.relative(from, f));
    if (!path.resolve(dest).startsWith(root + path.sep)) continue;
    await mirrorFile(f, dest);
    n++;
  }
  return n;
}

export interface BackupResult {
  dir: string;
  dbFile: string;
  tables: Record<string, number>;
  media: { copied: number; total: number };
  removed: string[];
}

/** One backup: a timestamped database dump, plus the up-to-date mirror of the media. Old dumps beyond `keep` are deleted. */
export async function runBackup(opts: { dir?: string; keep?: number; url?: string } = {}): Promise<BackupResult> {
  const dir = path.resolve(opts.dir ?? config.BACKUP_DIR);
  const keep = opts.keep ?? config.BACKUP_KEEP;
  await mkdir(path.join(dir, 'database'), { recursive: true });
  const dbFile = path.join(dir, 'database', `openshelves-${stamp()}.sql.gz`);
  const tables = await dumpDatabase(dbFile, opts.url);
  const media = await backupMedia(path.join(dir, 'media'));
  const dumps = (await readdir(path.join(dir, 'database'))).filter((f) => /^openshelves-.*\.sql\.gz$/.test(f)).sort();
  const removed = dumps.slice(0, Math.max(0, dumps.length - keep));
  for (const f of removed) await rm(path.join(dir, 'database', f));
  await writeFile(path.join(dir, 'LAST_BACKUP.txt'), `${new Date().toISOString()}\n${path.basename(dbFile)}\n`);
  return { dir, dbFile, tables, media, removed };
}

export const latestDump = async (dir = config.BACKUP_DIR) => {
  const d = path.join(path.resolve(dir), 'database');
  const files = (await readdir(d).catch(() => [])).filter((f) => /^openshelves-.*\.sql\.gz$/.test(f)).sort();
  return files.length ? path.join(d, files.at(-1)!) : null;
};

