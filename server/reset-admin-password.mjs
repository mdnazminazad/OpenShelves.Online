// Prints the SQL that sets (or creates) an admin's password and clears a sign-in lock, for hosting without a terminal.
// Run it on your computer, then paste the output into phpMyAdmin > your database > SQL.
//   node reset-admin-password.mjs [email]
// It connects to nothing and saves nothing.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import argon2 from 'argon2';

const email = (process.argv[2] ?? 'admin@openshelves.online').trim().toLowerCase();
if (!/^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(email)) {
  console.error('That does not look like an email address.');
  process.exit(1);
}

// hide what is typed; the prompt goes to stderr so stdout holds only the SQL
let muted = false;
const output = new Writable({
  write(chunk, encoding, done) {
    if (!muted) process.stderr.write(chunk, encoding);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });
const password = await new Promise((resolve) => {
  rl.question('New password (12+ characters, hidden): ', resolve);
  muted = true;
});
rl.close();
process.stderr.write('\n');

if (password.length < 12 || password.length > 128) {
  console.error('Use 12 to 128 characters.');
  process.exit(1);
}

// same settings as src/lib/password.ts
const hash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });

// One statement for both cases: it creates the Super Admin if there is no account with this email yet, and otherwise
// sets the new password, clears the sign-in lock and re-activates the account (its role and two-step setup are kept).
console.log(
  `INSERT INTO users (id, email, name, password_hash, role, status, failed_logins, two_factor_enabled, created_at, updated_at) ` +
    `VALUES (UUID(), '${email}', 'Admin', '${hash}', 'super_admin', 'active', 0, 0, NOW(), NOW()) ` +
    `ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash), failed_logins=0, locked_until=NULL, status='active', updated_at=NOW();`,
);
