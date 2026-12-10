import type { FastifyInstance } from 'fastify';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { decrypt, encrypt, randomToken, sha256 } from '../lib/crypto.js';
import { HttpError, emailSchema, parse } from '../lib/http.js';
import { sendPasswordReset } from '../lib/mailer.js';
import { DUMMY_HASH, hashPassword, passwordProblem, verifyPassword } from '../lib/password.js';
import { checkTotp, newTotpSecret, totpUri } from '../lib/totp.js';
import {
  CSRF_COOKIE,
  endSession,
  pendingSessionOf,
  requireAuth,
  revokeUserSessions,
  setCsrfCookie,
  startSession,
} from '../plugins/auth.js';
import { permissionsOf, ROLE_LABELS } from '../rbac.js';

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;
const RESET_MS = 60 * 60_000;
const GENERIC_LOGIN_ERROR = 'Invalid email or password, or the account is temporarily locked.';

const loginBody = z.object({ email: emailSchema, password: z.string().min(1).max(256) });
const codeBody = z.object({ code: z.string().trim().min(6).max(12) });
const forgotBody = z.object({ email: emailSchema });
const resetBody = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(256) });
const changeBody = z.object({ currentPassword: z.string().min(1).max(256), newPassword: z.string().min(1).max(256) });
const passwordOnly = z.object({ password: z.string().min(1).max(256) });
const enableBody = z.object({ code: z.string().trim().length(6) });
const disableBody = z.object({ password: z.string().min(1).max(256), code: z.string().trim().min(6).max(12) });

const publicUser = (u: { id: string; email: string; name: string; role: 'super_admin' | 'librarian' | 'content_editor'; twoFactorEnabled: boolean }) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  roleLabel: ROLE_LABELS[u.role],
  twoFactorEnabled: u.twoFactorEnabled,
  permissions: permissionsOf(u.role),
  appEnv: config.APP_ENV, // so the admin can show a STAGING banner
});

const recoveryCode = () => {
  const raw = randomToken(6).replace(/[^a-z0-9]/gi, '').toLowerCase().padEnd(8, 'x').slice(0, 8);
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
};

export async function createResetToken(userId: string) {
  const token = randomToken(32);
  // only the newest link works
  await db.delete(schema.passwordResets).where(eq(schema.passwordResets.userId, userId));
  await db.insert(schema.passwordResets).values({ userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_MS) });
  return token;
}

export async function authRoutes(app: FastifyInstance) {
  // The token the browser must echo back in X-CSRF-Token on every state-changing request
  app.get('/csrf', async (req, reply) => {
    let token = req.csrfToken ?? req.cookies[CSRF_COOKIE];
    if (!token) {
      token = randomToken(24);
      setCsrfCookie(reply, token);
    }
    reply.header('Cache-Control', 'no-store');
    return { csrfToken: token };
  });

  app.get('/me', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!req.admin) return reply.code(401).send({ error: 'unauthenticated', message: 'Please sign in.' });
    if (req.admin.pending) return { status: 'two_factor_required' };
    return { status: 'ok', user: publicUser(req.admin), csrfToken: req.csrfToken };
  });

  app.post('/login', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = parse(loginBody, req.body);
    if (req.sessionId) await endSession(req, reply); // never reuse a session across a login
    const [user] = await db.select().from(schema.users).where(eq(schema.users.email, body.email)).limit(1);
    const now = new Date();

    // always do one password hash's worth of work so timing doesn't reveal whether the email exists
    const locked = Boolean(user?.lockedUntil && user.lockedUntil > now);
    const ok = await verifyPassword(user?.passwordHash ?? DUMMY_HASH, body.password);
    if (!user || user.status !== 'active' || locked || !ok) {
      if (user && user.status === 'active' && !locked) {
        const failed = user.failedLogins + 1;
        await db
          .update(schema.users)
          .set({ failedLogins: failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MS) : null })
          .where(eq(schema.users.id, user.id));
        await audit(req, { action: 'login_failed', summary: `Failed sign-in for ${user.email}`, entityType: 'user', entityId: user.id, userId: null });
      }
      return reply.code(401).send({ error: 'invalid_credentials', message: GENERIC_LOGIN_ERROR });
    }

    await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, user.id));

    if (user.twoFactorEnabled) {
      const pending = await startSession(req, reply, user.id, 'pending_2fa');
      return { status: 'two_factor_required', csrfToken: pending.csrf };
    }
    const { csrf } = await startSession(req, reply, user.id, 'active');
    await db.update(schema.users).set({ lastLoginAt: now }).where(eq(schema.users.id, user.id));
    await audit(req, { action: 'login', summary: `${user.name} signed in`, entityType: 'user', entityId: user.id, userId: user.id });
    return { status: 'ok', user: publicUser(user), csrfToken: csrf };
  });

  app.post('/2fa/verify', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = parse(codeBody, req.body);
    const pending = await pendingSessionOf(req);
    if (!pending || !req.admin) return reply.code(401).send({ error: 'unauthenticated', message: 'Your sign-in expired. Start again.' });
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, pending.userId)).limit(1);
    if (!user || !user.twoFactorSecret) return reply.code(401).send({ error: 'unauthenticated', message: 'Your sign-in expired. Start again.' });

    let valid = false;
    const secret = decrypt(user.twoFactorSecret);
    const step = checkTotp(secret, body.code, user.twoFactorLastStep);
    if (step !== null) {
      valid = true;
      await db.update(schema.users).set({ twoFactorLastStep: step }).where(eq(schema.users.id, user.id));
    } else if (/^[a-z0-9]{4}-?[a-z0-9]{4}$/i.test(body.code)) {
      const hash = sha256(body.code.toLowerCase().replace('-', ''));
      const [rc] = await db
        .select()
        .from(schema.recoveryCodes)
        .where(and(eq(schema.recoveryCodes.userId, user.id), eq(schema.recoveryCodes.codeHash, hash), isNull(schema.recoveryCodes.usedAt)))
        .limit(1);
      if (rc) {
        valid = true;
        await db.update(schema.recoveryCodes).set({ usedAt: new Date() }).where(eq(schema.recoveryCodes.id, rc.id));
        await audit(req, { action: 'recovery_code_used', summary: `${user.name} used a recovery code`, entityType: 'user', entityId: user.id, userId: user.id });
      }
    }

    if (!valid) {
      const attempts = pending.twoFactorAttempts + 1;
      if (attempts >= 5) {
        await endSession(req, reply);
        return reply.code(401).send({ error: 'too_many_attempts', message: 'Too many wrong codes. Sign in again.' });
      }
      await db.update(schema.sessions).set({ twoFactorAttempts: attempts }).where(eq(schema.sessions.id, pending.id));
      return reply.code(401).send({ error: 'invalid_code', message: 'That code is not valid.' });
    }

    await endSession(req, reply); // replace the pending session with a fresh full one
    const { csrf } = await startSession(req, reply, user.id, 'active');
    await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
    await audit(req, { action: 'login', summary: `${user.name} signed in (two-factor)`, entityType: 'user', entityId: user.id, userId: user.id });
    return { status: 'ok', user: publicUser(user), csrfToken: csrf };
  });

  app.post('/logout', async (req, reply) => {
    if (req.admin && !req.admin.pending) await audit(req, { action: 'logout', summary: `${req.admin.name} signed out`, entityType: 'user', entityId: req.admin.id });
    await endSession(req, reply);
    return { ok: true };
  });

  // ---- forgot / reset password ----
  app.post('/forgot-password', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (req) => {
    const { email } = parse(forgotBody, req.body);
    // Same answer whether or not the account exists; the work happens after we reply
    setImmediate(async () => {
      try {
        const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
        if (!user || user.status !== 'active') return;
        const token = await createResetToken(user.id);
        await sendPasswordReset(user.email, user.name, `${config.APP_URL}/admin/reset-password?token=${encodeURIComponent(token)}`, app.log);
        await audit(req, { action: 'password_reset_requested', summary: `Password reset requested for ${user.email}`, entityType: 'user', entityId: user.id, userId: user.id });
      } catch (err) {
        app.log.error({ err }, 'forgot-password failed');
      }
    });
    return { ok: true, message: 'If that email belongs to an administrator, a reset link is on its way.' };
  });

  app.post('/reset-password', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = parse(resetBody, req.body);
    const [row] = await db
      .select()
      .from(schema.passwordResets)
      .where(and(eq(schema.passwordResets.tokenHash, sha256(body.token)), isNull(schema.passwordResets.usedAt), gt(schema.passwordResets.expiresAt, new Date())))
      .limit(1);
    if (!row) return reply.code(400).send({ error: 'invalid_token', message: 'This reset link is invalid or has expired. Request a new one.' });
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, row.userId)).limit(1);
    if (!user || user.status !== 'active') return reply.code(400).send({ error: 'invalid_token', message: 'This reset link is invalid or has expired. Request a new one.' });
    const problem = passwordProblem(body.password, user.email);
    if (problem) throw new HttpError(400, 'weak_password', problem, { password: problem });

    await db.update(schema.users).set({ passwordHash: await hashPassword(body.password), failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, user.id));
    await db.update(schema.passwordResets).set({ usedAt: new Date() }).where(eq(schema.passwordResets.id, row.id));
    await revokeUserSessions(user.id);
    await audit(req, { action: 'password_reset', summary: `${user.name} reset their password`, entityType: 'user', entityId: user.id, userId: user.id });
    return { ok: true };
  });

  // ---- signed-in account security ----
  app.post('/change-password', { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = parse(changeBody, req.body);
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, req.admin!.id)).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, body.currentPassword))) {
      return reply.code(400).send({ error: 'wrong_password', message: 'Your current password is not right.', fields: { currentPassword: 'Not right.' } });
    }
    const problem = passwordProblem(body.newPassword, user.email);
    if (problem) throw new HttpError(400, 'weak_password', problem, { newPassword: problem });
    await db.update(schema.users).set({ passwordHash: await hashPassword(body.newPassword) }).where(eq(schema.users.id, user.id));
    await revokeUserSessions(user.id, req.sessionId); // sign out every other device
    await audit(req, { action: 'password_changed', summary: `${user.name} changed their password`, entityType: 'user', entityId: user.id });
    return { ok: true };
  });

  app.post('/2fa/setup', { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = parse(passwordOnly, req.body);
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, req.admin!.id)).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, body.password))) {
      return reply.code(400).send({ error: 'wrong_password', message: 'Your password is not right.', fields: { password: 'Not right.' } });
    }
    if (user.twoFactorEnabled) throw new HttpError(409, 'already_enabled', 'Two-factor authentication is already on.');
    const secret = newTotpSecret();
    await db.update(schema.users).set({ twoFactorSecret: encrypt(secret), twoFactorLastStep: null }).where(eq(schema.users.id, user.id));
    return { secret, otpauthUri: totpUri(secret, user.email) };
  });

  app.post('/2fa/enable', { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = parse(enableBody, req.body);
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, req.admin!.id)).limit(1);
    if (!user?.twoFactorSecret || user.twoFactorEnabled) throw new HttpError(409, 'not_pending', 'Start the setup again.');
    const step = checkTotp(decrypt(user.twoFactorSecret), body.code, null);
    if (step === null) return reply.code(400).send({ error: 'invalid_code', message: 'That code is not valid. Check your app and try again.', fields: { code: 'Not valid.' } });

    const codes = Array.from({ length: 10 }, recoveryCode);
    await db.delete(schema.recoveryCodes).where(eq(schema.recoveryCodes.userId, user.id));
    for (const c of codes) await db.insert(schema.recoveryCodes).values({ userId: user.id, codeHash: sha256(c.replace('-', '')) });
    await db.update(schema.users).set({ twoFactorEnabled: true, twoFactorLastStep: step }).where(eq(schema.users.id, user.id));
    await audit(req, { action: '2fa_enabled', summary: `${user.name} turned on two-factor authentication`, entityType: 'user', entityId: user.id });
    return { ok: true, recoveryCodes: codes }; // shown once; only hashes are kept
  });

  app.post('/2fa/disable', { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = parse(disableBody, req.body);
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, req.admin!.id)).limit(1);
    if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) throw new HttpError(409, 'not_enabled', 'Two-factor authentication is not on.');
    if (!(await verifyPassword(user.passwordHash, body.password))) {
      return reply.code(400).send({ error: 'wrong_password', message: 'Your password is not right.', fields: { password: 'Not right.' } });
    }
    if (checkTotp(decrypt(user.twoFactorSecret), body.code, user.twoFactorLastStep) === null) {
      return reply.code(400).send({ error: 'invalid_code', message: 'That code is not valid.', fields: { code: 'Not valid.' } });
    }
    await db.update(schema.users).set({ twoFactorEnabled: false, twoFactorSecret: null, twoFactorLastStep: null }).where(eq(schema.users.id, user.id));
    await db.delete(schema.recoveryCodes).where(eq(schema.recoveryCodes.userId, user.id));
    await audit(req, { action: '2fa_disabled', summary: `${user.name} turned off two-factor authentication`, entityType: 'user', entityId: user.id });
    return { ok: true };
  });
}
