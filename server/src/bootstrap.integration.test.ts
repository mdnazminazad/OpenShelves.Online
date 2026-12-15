/**
 * INITIAL_ADMIN_*: creates a Super Admin from settings when nobody has that email yet, and never changes an existing account.
 * Skipped unless TEST_DATABASE_URL is set (see integration.test.ts).
 */
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
const sfx = Date.now().toString(36);
const EMAIL = `boot-${sfx}@example.com`;
const PASS = 'correct horse battery staple';
process.env.INITIAL_ADMIN_EMAIL = EMAIL.toUpperCase(); // emails are matched case-insensitively
process.env.INITIAL_ADMIN_NAME = 'Boot Admin';
process.env.INITIAL_ADMIN_PASSWORD = PASS;

describe.skipIf(!URL_)('creating an admin from settings', () => {
  let dbm: typeof import('./db/client.js');
  let boot: typeof import('./lib/bootstrap.js');
  let pw: typeof import('./lib/password.js');
  const messages: string[] = [];
  const log = { info: (m: string) => messages.push(m), warn: (m: string) => messages.push(m) };

  beforeAll(async () => {
    dbm = await import('./db/client.js');
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(dbm.db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    boot = await import('./lib/bootstrap.js');
    pw = await import('./lib/password.js');
  });
  afterAll(async () => {
    await dbm?.db.delete(dbm.schema.users).where(eq(dbm.schema.users.email, EMAIL));
    await dbm?.pool.end();
  });

  const row = async () => (await dbm.db.select().from(dbm.schema.users).where(eq(dbm.schema.users.email, EMAIL)).limit(1))[0];

  it('creates a Super Admin whose password is the one in the settings, even when other users exist', async () => {
    const [others] = await dbm.db.select({ id: dbm.schema.users.id }).from(dbm.schema.users).limit(1);
    expect(await boot.ensureFirstAdmin(log)).toBe(true);
    const u = await row();
    expect(u).toMatchObject({ email: EMAIL, name: 'Boot Admin', role: 'super_admin', status: 'active' });
    expect(await pw.verifyPassword(u!.passwordHash, PASS)).toBe(true);
    expect(u!.passwordHash).not.toContain(PASS); // only a hash is stored
    expect(others === undefined || others.id !== u!.id).toBe(true);
    expect(messages.join(' ')).not.toContain(PASS); // the password is never logged
  });

  it('does nothing the second time, and never changes an existing account', async () => {
    const before = await row();
    await dbm.db.update(dbm.schema.users).set({ role: 'librarian', name: 'Changed' }).where(eq(dbm.schema.users.email, EMAIL));
    expect(await boot.ensureFirstAdmin(log)).toBe(false);
    const after = await row();
    expect(after).toMatchObject({ role: 'librarian', name: 'Changed' }); // not promoted back, not renamed
    expect(after!.passwordHash).toBe(before!.passwordHash); // not reset
  });
});
