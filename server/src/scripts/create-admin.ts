import { createInterface } from 'node:readline/promises';
import { eq } from 'drizzle-orm';
import { db, pool, schema } from '../db/client.js';
import { hashPassword, passwordProblem } from '../lib/password.js';

/**
 * Creates the first Super Admin. Usage:
 *   npm run admin:create -- you@example.com "Your Name"
 * The password is typed at the prompt (or read from ADMIN_PASSWORD for scripted setups); it is never stored in the shell history.
 */
const [email, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(' ').trim(); // tolerate shells that split a quoted name
if (!email || !name) {
  console.error('Usage: npm run admin:create -- <email> "<full name>"');
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const password = process.env.ADMIN_PASSWORD ?? (await rl.question('Password (12+ characters): '));
rl.close();

const problem = passwordProblem(password, email);
if (problem) {
  console.error(problem);
  process.exit(1);
}
const normalized = email.trim().toLowerCase();
const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, normalized)).limit(1);
if (existing) {
  console.error('An account with that email already exists.');
  process.exit(1);
}
await db.insert(schema.users).values({ email: normalized, name: name.trim(), role: 'super_admin', passwordHash: await hashPassword(password) });
console.log(`Super Admin created: ${normalized}`);
await pool.end();
