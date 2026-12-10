import { count } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { hashPassword, passwordProblem } from './password.js';

type Log = { info: (msg: string) => void; warn: (msg: string) => void };

/**
 * Hosting without a terminal cannot run `admin:create`, so the first Super Admin can come from
 * INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_NAME / INITIAL_ADMIN_PASSWORD. It only ever runs while the users table is empty,
 * so leaving the variables in place later does nothing (but remove them anyway: they hold a password).
 */
export async function ensureFirstAdmin(log: Log): Promise<boolean> {
  const email = config.INITIAL_ADMIN_EMAIL.trim().toLowerCase();
  if (!email || !config.INITIAL_ADMIN_PASSWORD) return false;
  const [row] = await db.select({ n: count() }).from(schema.users);
  if ((row?.n ?? 0) > 0) return false;
  const problem = passwordProblem(config.INITIAL_ADMIN_PASSWORD, email);
  if (problem) {
    log.warn(`INITIAL_ADMIN_PASSWORD was not used: ${problem}`);
    return false;
  }
  await db.insert(schema.users).values({
    email,
    name: config.INITIAL_ADMIN_NAME.trim() || 'Admin',
    role: 'super_admin',
    passwordHash: await hashPassword(config.INITIAL_ADMIN_PASSWORD),
  });
  log.info(`First Super Admin created: ${email}. Sign in, then delete the INITIAL_ADMIN_* settings.`);
  return true;
}
