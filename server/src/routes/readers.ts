import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { randomToken } from '../lib/crypto.js';
import { HttpError, emailSchema, parse } from '../lib/http.js';
import { DUMMY_HASH, hashPassword, passwordProblem, verifyPassword } from '../lib/password.js';
import { CSRF_COOKIE, endReaderSession, setCsrfCookie, startReaderSession } from '../plugins/auth.js';

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;
const GENERIC_LOGIN_ERROR = 'Invalid email or password, or the account is temporarily locked.';

const registerBody = z.object({ name: z.string().trim().min(1, 'Enter your name.').max(120), email: emailSchema, password: z.string().min(1).max(256) });
const loginBody = z.object({ email: emailSchema, password: z.string().min(1).max(256) });

const publicReader = (r: { id: string; email: string; name: string }) => ({ id: r.id, email: r.email, name: r.name });

/** Visitor accounts for the public site (reading comics that need an account, saved progress and bookmarks). Separate from staff. */
export async function readerRoutes(app: FastifyInstance) {
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  /** who am I, plus the token every state-changing request must echo back (also works for signed-out visitors) */
  app.get('/me', async (req, reply) => {
    let csrfToken = req.readerCsrf ?? req.cookies[CSRF_COOKIE];
    if (!csrfToken) {
      csrfToken = randomToken(24);
      setCsrfCookie(reply, csrfToken);
    }
    return { user: req.reader ? publicReader(req.reader) : null, csrfToken };
  });

  app.post('/register', { config: { rateLimit: { max: 8, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = parse(registerBody, req.body);
    const problem = passwordProblem(body.password, body.email);
    if (problem) throw new HttpError(400, 'invalid_input', problem, { password: problem });
    const [taken] = await db.select({ id: schema.readers.id }).from(schema.readers).where(eq(schema.readers.email, body.email)).limit(1);
    if (taken) throw new HttpError(409, 'email_taken', 'An account with that email already exists. Sign in instead.', { email: 'Already registered.' });
    if (req.readerSessionId) await endReaderSession(req, reply);
    const id = crypto.randomUUID();
    await db.insert(schema.readers).values({ id, email: body.email, name: body.name, passwordHash: await hashPassword(body.password), lastLoginAt: new Date() });
    const { csrf } = await startReaderSession(req, reply, id);
    return reply.code(201).send({ user: publicReader({ id, email: body.email, name: body.name }), csrfToken: csrf });
  });

  app.post('/login', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = parse(loginBody, req.body);
    if (req.readerSessionId) await endReaderSession(req, reply);
    const [reader] = await db.select().from(schema.readers).where(eq(schema.readers.email, body.email)).limit(1);
    const locked = Boolean(reader?.lockedUntil && reader.lockedUntil > new Date());
    // one password hash's worth of work whether or not the email exists, so timing reveals nothing
    const ok = await verifyPassword(reader?.passwordHash ?? DUMMY_HASH, body.password);
    if (!reader || reader.status !== 'active' || locked || !ok) {
      if (reader && reader.status === 'active' && !locked) {
        const failed = reader.failedLogins + 1;
        await db.update(schema.readers).set({ failedLogins: failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MS) : null }).where(eq(schema.readers.id, reader.id));
      }
      return reply.code(401).send({ error: 'invalid_credentials', message: GENERIC_LOGIN_ERROR });
    }
    await db.update(schema.readers).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(schema.readers.id, reader.id));
    const { csrf } = await startReaderSession(req, reply, reader.id);
    return { user: publicReader(reader), csrfToken: csrf };
  });

  app.post('/logout', async (req, reply) => {
    await endReaderSession(req, reply);
    return { ok: true };
  });
}
