/**
 * Backup and restore round trip against a real MySQL database. Skipped unless TEST_DATABASE_URL is set.
 * It dumps the test database, damages it, restores the dump, and checks everything came back exactly.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;

describe.skipIf(!URL_)('backup and restore', () => {
  let dbm: typeof import('./db/client.js');
  let backup: typeof import('./lib/backup.js');
  let dir: string;
  const sfx = Date.now().toString(36);
  const tricky = `Quote ' and " and \ backslash, 100% _wild_ \n newline, emoji 📚✨, 日本語, <script>alert(1)</script>`;
  let bookId = '';

  beforeAll(async () => {
    process.env.UPLOAD_DIR = await mkdtemp(path.join(os.tmpdir(), 'bn-up-'));
    dbm = await import('./db/client.js');
    backup = await import('./lib/backup.js');
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(dbm.db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    dir = await mkdtemp(path.join(os.tmpdir(), 'bn-backup-'));
    const [b] = await dbm.db.insert(dbm.schema.books).values({ title: `Backup ${sfx}`, slug: `backup-${sfx}`, description: tricky, formats: ['physical', 'ebook'], rating: 4.25, status: 'published' }).$returningId();
    bookId = b!.id;
    await dbm.db.insert(dbm.schema.visualVersions).values({ state: 'draft', payload: { schemaVersion: 1, note: tricky, nested: { a: [1, 2, { b: null }] } } });
    // JSON columns holding a bare boolean or string, not just objects
    await dbm.db.insert(dbm.schema.settings).values({ key: 'softDelete', value: true }).onDuplicateKeyUpdate({ set: { value: true } });
    await mkdir(path.join(process.env.UPLOAD_DIR, 'covers'), { recursive: true });
    await writeFile(path.join(process.env.UPLOAD_DIR, 'covers', 'a.webp'), Buffer.from([0, 1, 2, 250, 251, 252]));
  });
  afterAll(async () => {
    await dbm.db.delete(dbm.schema.books).where(eq(dbm.schema.books.id, bookId));
    await dbm.db.delete(dbm.schema.visualVersions);
    await dbm.pool.end();
    await rm(dir, { recursive: true, force: true });
    await rm(process.env.UPLOAD_DIR!, { recursive: true, force: true });
  });

  it('writes a restorable backup, keeps only the newest dumps, and mirrors media', async () => {
    const first = await backup.runBackup({ dir, keep: 2 });
    expect(first.tables.books).toBeGreaterThanOrEqual(1);
    expect(first.media.total).toBe(1);
    expect(first.media.copied).toBe(1);
    expect((await backup.runBackup({ dir, keep: 2 })).media.copied).toBe(0); // unchanged files are not copied again
    await new Promise((r) => setTimeout(r, 20));
    const third = await backup.runBackup({ dir, keep: 2 });
    expect(third.removed).toHaveLength(1);
    expect(await backup.latestDump(dir)).toBe(third.dbFile);
    expect(await readFile(path.join(dir, 'media', 'covers', 'a.webp'))).toEqual(Buffer.from([0, 1, 2, 250, 251, 252]));
  });

  it('restores exactly what was backed up', async () => {
    const dump = (await backup.latestDump(dir))!;
    const before = {
      books: await dbm.db.select().from(dbm.schema.books),
      versions: await dbm.db.select().from(dbm.schema.visualVersions),
      users: await dbm.db.select().from(dbm.schema.users),
    };
    // damage the database after the backup
    await dbm.db.delete(dbm.schema.books).where(eq(dbm.schema.books.id, bookId));
    await dbm.db.delete(dbm.schema.visualVersions);
    await dbm.db.insert(dbm.schema.books).values({ title: `Added after the backup ${sfx}`, slug: `after-${sfx}` });
    await backup.restoreDatabase(dump);

    const after = {
      books: await dbm.db.select().from(dbm.schema.books),
      versions: await dbm.db.select().from(dbm.schema.visualVersions),
      users: await dbm.db.select().from(dbm.schema.users),
    };
    expect(after.books.find((b) => b.slug === `after-${sfx}`)).toBeUndefined(); // the later change is gone
    expect(after.books.map((b) => b.id).sort()).toEqual(before.books.map((b) => b.id).sort());
    const restored = after.books.find((b) => b.id === bookId)!;
    expect(restored.description).toBe(tricky); // quotes, backslashes, emoji, newlines survive
    expect(restored.formats).toEqual(['physical', 'ebook']);
    expect(restored.rating).toBe(4.25);
    expect(restored.createdAt.getTime()).toBe(before.books.find((b) => b.id === bookId)!.createdAt.getTime());
    expect(after.versions).toEqual(before.versions); // JSON payloads
    expect((await dbm.db.select().from(dbm.schema.settings)).find((s) => s.key === 'softDelete')?.value).toBe(true);
    expect(after.users).toEqual(before.users);
  }, 300_000); // restoring recreates every table, which is slow on a small local database

  it('refuses a file that is not an OpenShelves backup', async () => {
    const bogus = path.join(dir, 'bogus.sql.gz');
    const { gzipSync } = await import('node:zlib');
    await writeFile(bogus, gzipSync('DROP DATABASE openshelves;'));
    await expect(backup.restoreDatabase(bogus)).rejects.toThrow(/not an OpenShelves backup/);
  });
});
