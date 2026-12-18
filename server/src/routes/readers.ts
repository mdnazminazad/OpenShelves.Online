import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { SHELF_STATUSES, SUBSCRIPTION_STATUSES } from '../db/schema.js';
import { mediaUrl } from '../lib/books.js';
import { randomToken } from '../lib/crypto.js';
import { HttpError, emailSchema, parse } from '../lib/http.js';
import { DUMMY_HASH, hashPassword, passwordProblem, verifyPassword } from '../lib/password.js';
import { CSRF_COOKIE, endReaderSession, setCsrfCookie, startReaderSession } from '../plugins/auth.js';

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;
const GENERIC_LOGIN_ERROR = 'Invalid email or password, or the account is temporarily locked.';

const registerBody = z.object({ name: z.string().trim().min(1, 'Enter your name.').max(120), email: emailSchema, password: z.string().min(1).max(256) });
const loginBody = z.object({ email: emailSchema, password: z.string().min(1).max(256) });
const shelfBody = z.object({ status: z.enum(SHELF_STATUSES) });
const subscriptionBody = z.object({
  planId: z.string().trim().min(1).max(40),
  billingCycle: z.enum(['monthly', 'annual']),
  genres: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
  readingGoal: z.string().trim().max(60).optional().default(''),
  selectedBookIds: z.array(z.string().trim().min(1).max(64)).max(20).optional().default([]),
  shippingAddress: z.object({
    fullName: z.string().trim().min(1).max(160),
    street: z.string().trim().min(1).max(240),
    city: z.string().trim().min(1).max(120),
    country: z.string().trim().min(1).max(120),
    postalCode: z.string().trim().min(1).max(40),
  }),
});
const subPatchBody = z.object({ status: z.enum(SUBSCRIPTION_STATUSES) });

const publicReader = (r: { id: string; email: string; name: string }) => ({ id: r.id, email: r.email, name: r.name });

function requireReader(req: FastifyRequest) {
  if (!req.reader) throw new HttpError(401, 'login_required', 'Sign in to manage your shelf.');
  return req.reader;
}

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

  app.get('/shelf', async (req) => {
    const reader = requireReader(req);
    const rows = await db
      .select({
        bookId: schema.books.id,
        slug: schema.books.slug,
        title: schema.books.title,
        status: schema.readerShelf.status,
        updatedAt: schema.readerShelf.updatedAt,
        coverMediaId: schema.books.coverMediaId,
      })
      .from(schema.readerShelf)
      .innerJoin(schema.books, eq(schema.books.id, schema.readerShelf.bookId))
      .where(and(eq(schema.readerShelf.readerId, reader.id), isNull(schema.books.deletedAt), inArray(schema.books.status, ['published', 'coming_soon'])))
      .orderBy(desc(schema.readerShelf.updatedAt));

    const bookIds = rows.map((r) => r.bookId);
    const authorMap = new Map<string, string[]>();
    if (bookIds.length > 0) {
      const ba = await db
        .select({ bookId: schema.bookAuthors.bookId, name: schema.authors.name })
        .from(schema.bookAuthors)
        .innerJoin(schema.authors, eq(schema.authors.id, schema.bookAuthors.authorId))
        .where(inArray(schema.bookAuthors.bookId, bookIds));
      for (const a of ba) {
        if (!authorMap.has(a.bookId)) authorMap.set(a.bookId, []);
        authorMap.get(a.bookId)!.push(a.name);
      }
    }

    const [sub] = await db
      .select()
      .from(schema.readerSubscriptions)
      .where(eq(schema.readerSubscriptions.readerId, reader.id))
      .orderBy(desc(schema.readerSubscriptions.createdAt))
      .limit(1);

    return {
      shelf: rows.map((r) => ({
        bookId: r.bookId,
        slug: r.slug,
        title: r.title,
        status: r.status,
        updatedAt: r.updatedAt,
        thumbUrl: mediaUrl(r.coverMediaId, 'thumb'),
        authors: authorMap.get(r.bookId) ?? [],
      })),
      subscription: sub ?? null,
    };
  });

  app.put('/shelf/:bookId', async (req) => {
    const reader = requireReader(req);
    const { bookId } = req.params as { bookId: string };
    const body = parse(shelfBody, req.body);
    const [book] = await db
      .select({ id: schema.books.id })
      .from(schema.books)
      .where(and(eq(schema.books.id, bookId), isNull(schema.books.deletedAt), inArray(schema.books.status, ['published', 'coming_soon'])))
      .limit(1);
    if (!book) throw new HttpError(404, 'not_found', 'Book not found.');
    await db
      .insert(schema.readerShelf)
      .values({ readerId: reader.id, bookId: book.id, status: body.status })
      .onDuplicateKeyUpdate({ set: { status: body.status, updatedAt: new Date() } });
    return { ok: true, bookId: book.id, status: body.status };
  });

  app.delete('/shelf/:bookId', async (req) => {
    const reader = requireReader(req);
    const { bookId } = req.params as { bookId: string };
    await db.delete(schema.readerShelf).where(and(eq(schema.readerShelf.readerId, reader.id), eq(schema.readerShelf.bookId, bookId)));
    return { ok: true };
  });

  app.post('/subscriptions', async (req, reply) => {
    const reader = requireReader(req);
    const body = parse(subscriptionBody, req.body);
    const nextDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]!;
    const id = crypto.randomUUID();
    await db.insert(schema.readerSubscriptions).values({
      id,
      readerId: reader.id,
      planId: body.planId,
      billingCycle: body.billingCycle,
      status: 'active',
      genres: body.genres,
      readingGoal: body.readingGoal || null,
      selectedBookIds: body.selectedBookIds,
      shippingName: body.shippingAddress.fullName,
      shippingStreet: body.shippingAddress.street,
      shippingCity: body.shippingAddress.city,
      shippingCountry: body.shippingAddress.country,
      shippingPostalCode: body.shippingAddress.postalCode,
      nextShipmentDate: nextDate,
    });

    if (body.selectedBookIds.length > 0) {
      const validBooks = await db
        .select({ id: schema.books.id })
        .from(schema.books)
        .where(and(inArray(schema.books.id, body.selectedBookIds), isNull(schema.books.deletedAt), inArray(schema.books.status, ['published', 'coming_soon'])));
      for (const b of validBooks) {
        await db
          .insert(schema.readerShelf)
          .values({ readerId: reader.id, bookId: b.id, status: 'want_to_read' })
          .onDuplicateKeyUpdate({ set: { updatedAt: new Date() } });
      }
    }

    const [created] = await db.select().from(schema.readerSubscriptions).where(eq(schema.readerSubscriptions.id, id)).limit(1);
    return reply.code(201).send({ subscription: created });
  });

  app.patch('/subscriptions/:id', async (req) => {
    const reader = requireReader(req);
    const { id } = req.params as { id: string };
    const body = parse(subPatchBody, req.body);
    const [existing] = await db
      .select({ id: schema.readerSubscriptions.id })
      .from(schema.readerSubscriptions)
      .where(and(eq(schema.readerSubscriptions.id, id), eq(schema.readerSubscriptions.readerId, reader.id)))
      .limit(1);
    if (!existing) throw new HttpError(404, 'not_found', 'Subscription not found.');
    await db
      .update(schema.readerSubscriptions)
      .set({ status: body.status, updatedAt: new Date() })
      .where(and(eq(schema.readerSubscriptions.id, id), eq(schema.readerSubscriptions.readerId, reader.id)));
    const [updated] = await db.select().from(schema.readerSubscriptions).where(eq(schema.readerSubscriptions.id, id)).limit(1);
    return { subscription: updated };
  });
}
