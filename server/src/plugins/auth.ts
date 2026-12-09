import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import type { Role } from '../db/schema.js';
import { randomToken, safeEqual, sha256 } from '../lib/crypto.js';
import { can, type Permission } from '../rbac.js';

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  twoFactorEnabled: boolean;
  /** true while only the password has been checked and the second factor is still due */
  pending: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    admin: AdminUser | null;
    sessionId: string | null;
    csrfToken: string | null;
  }
}

export const SESSION_COOKIE = `${config.cookiePrefix}booknest_sid`;
export const CSRF_COOKIE = `${config.cookiePrefix}booknest_csrf`;
const PENDING_MS = 5 * 60_000;
const TOUCH_EVERY_MS = 60_000;
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const cookieBase = () => ({
  httpOnly: true,
  secure: config.isProd,
  sameSite: 'lax' as const,
  path: '/',
  ...(config.COOKIE_DOMAIN ? { domain: config.COOKIE_DOMAIN } : {}),
});

export function setCsrfCookie(reply: FastifyReply, token: string) {
  reply.setCookie(CSRF_COOKIE, token, { ...cookieBase(), maxAge: Math.floor(config.absoluteMs / 1000) });
}

/** Creates a session row and sets its cookie. A fresh token is issued at every login (no session fixation). */
export async function startSession(req: FastifyRequest, reply: FastifyReply, userId: string, stage: 'pending_2fa' | 'active') {
  const token = randomToken(32);
  const csrf = randomToken(24);
  const now = Date.now();
  const lifetime = stage === 'pending_2fa' ? PENDING_MS : config.absoluteMs;
  await db.insert(schema.sessions).values({
    id: sha256(token),
    userId,
    stage,
    csrfToken: csrf,
    ip: req.ip,
    userAgent: (req.headers['user-agent'] ?? '').slice(0, 255),
    expiresAt: new Date(now + lifetime),
  });
  reply.setCookie(SESSION_COOKIE, token, { ...cookieBase(), maxAge: Math.floor(lifetime / 1000) });
  setCsrfCookie(reply, csrf);
  return { sessionId: sha256(token), csrf };
}

export async function endSession(req: FastifyRequest, reply: FastifyReply) {
  if (req.sessionId) await db.delete(schema.sessions).where(eq(schema.sessions.id, req.sessionId));
  const { maxAge: _maxAge, ...opts } = { ...cookieBase(), maxAge: 0 };
  reply.clearCookie(SESSION_COOKIE, opts);
  reply.clearCookie(CSRF_COOKIE, opts);
  req.admin = null;
  req.sessionId = null;
}

export async function revokeUserSessions(userId: string, exceptSessionId?: string | null) {
  const rows = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.userId, userId));
  for (const row of rows) {
    if (row.id !== exceptSessionId) await db.delete(schema.sessions).where(eq(schema.sessions.id, row.id));
  }
}

export function registerAuth(app: FastifyInstance) {
  app.decorateRequest('admin', null);
  app.decorateRequest('sessionId', null);
  app.decorateRequest('csrfToken', null);

  // 1. who is calling: resolve the session cookie
  app.addHook('onRequest', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    const id = sha256(token);
    const [row] = await db
      .select({ session: schema.sessions, user: schema.users })
      .from(schema.sessions)
      .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
      .where(eq(schema.sessions.id, id))
      .limit(1);
    const now = Date.now();
    const expired =
      !row ||
      row.session.expiresAt.getTime() <= now ||
      now - row.session.lastSeenAt.getTime() > config.idleMs ||
      row.user.status !== 'active';
    if (!row || expired) {
      if (row) await db.delete(schema.sessions).where(eq(schema.sessions.id, id));
      reply.clearCookie(SESSION_COOKIE, cookieBase());
      return;
    }
    if (now - row.session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
      await db.update(schema.sessions).set({ lastSeenAt: new Date(now) }).where(eq(schema.sessions.id, id));
    }
    req.sessionId = id;
    req.csrfToken = row.session.csrfToken;
    req.admin = {
      id: row.user.id,
      email: row.user.email,
      name: row.user.name,
      role: row.user.role,
      twoFactorEnabled: row.user.twoFactorEnabled,
      pending: row.session.stage === 'pending_2fa',
    };
  });

  // 2. CSRF: every state-changing request needs a matching token header and a trusted Origin
  app.addHook('preHandler', async (req, reply) => {
    if (!UNSAFE.has(req.method)) return;
    const origin = req.headers.origin ?? safeOrigin(req.headers.referer);
    if (!origin || !config.allowedOrigins.includes(origin)) {
      return reply.code(403).send({ error: 'forbidden_origin', message: 'Request origin not allowed.' });
    }
    const header = req.headers['x-csrf-token'];
    const expected = req.csrfToken ?? req.cookies[CSRF_COOKIE];
    if (typeof header !== 'string' || !expected || !safeEqual(header, expected)) {
      return reply.code(403).send({ error: 'invalid_csrf', message: 'Your session expired. Reload the page and try again.' });
    }
  });
}

const safeOrigin = (url: string | undefined) => {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
};

/** route guard: a fully signed-in administrator */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  if (!req.admin || req.admin.pending) return reply.code(401).send({ error: 'unauthenticated', message: 'Please sign in.' });
}

/** route guard: signed in and allowed to do `permission` */
export const requirePermission = (permission: Permission) => async (req: FastifyRequest, reply: FastifyReply) => {
  if (!req.admin || req.admin.pending) return reply.code(401).send({ error: 'unauthenticated', message: 'Please sign in.' });
  if (!can(req.admin.role, permission)) return reply.code(403).send({ error: 'forbidden', message: 'You do not have permission to do that.' });
};

/** one active session for the pending second step */
export async function pendingSessionOf(req: FastifyRequest) {
  if (!req.sessionId || !req.admin?.pending) return null;
  const [row] = await db
    .select()
    .from(schema.sessions)
    .where(and(eq(schema.sessions.id, req.sessionId), eq(schema.sessions.stage, 'pending_2fa')))
    .limit(1);
  return row ?? null;
}
