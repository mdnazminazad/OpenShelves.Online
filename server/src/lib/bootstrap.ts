import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { hashPassword, passwordProblem } from './password.js';

type Log = { info: (msg: string) => void; warn: (msg: string) => void };

/**
 * Lets you make a Super Admin from settings, for hosting without a terminal or when you would rather type the password
 * into .env than into a prompt: INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_NAME / INITIAL_ADMIN_PASSWORD.
 * The account is created only if nobody has that email yet. An existing account is never changed (no password reset,
 * no role change), so leaving the settings in place later does nothing; remove them anyway, because they hold a password.
 */
export async function ensureFirstAdmin(log: Log): Promise<boolean> {
  const email = config.INITIAL_ADMIN_EMAIL.trim().toLowerCase();
  if (!email || !config.INITIAL_ADMIN_PASSWORD) return false;
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (existing) return false;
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
  log.info(`Super Admin created: ${email}. Sign in, then delete the INITIAL_ADMIN_* settings.`);
  return true;
}