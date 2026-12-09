import type { FastifyInstance } from 'fastify';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { ROLES } from '../db/schema.js';
import { audit } from '../lib/audit.js';
import { randomToken } from '../lib/crypto.js';
import { HttpError, emailSchema, idSchema, parse } from '../lib/http.js';
import { sendPasswordReset } from '../lib/mailer.js';
import { hashPassword } from '../lib/password.js';
import { requirePermission, revokeUserSessions } from '../plugins/auth.js';
import { createResetToken } from './auth.js';

const { users, recoveryCodes } = schema;

const createBody = z.object({ name: z.string().trim().min(1, 'Name is required.').max(120), email: emailSchema, role: z.enum(ROLES) });
const updateBody = z.object({ name: z.string().trim().min(1).max(120), role: z.enum(ROLES), status: z.enum(['active', 'disabled']) }).partial();
const idParam = z.object({ id: idSchema });

const dto = (u: typeof users.$inferSelect) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  status: u.status,
  twoFactorEnabled: u.twoFactorEnabled,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
});

const activeSuperAdmins = async (excludeId?: string) => {
  const [row] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(users)
    .where(and(eq(users.role, 'super_admin'), eq(users.status, 'active'), excludeId ? ne(users.id, excludeId) : undefined));
  return row?.n ?? 0;
};

async function invite(user: typeof users.$inferSelect, log: FastifyInstance['log']) {
  const token = await createResetToken(user.id);
  await sendPasswordReset(user.email, user.name, `${config.APP_URL}/admin/reset-password?token=${encodeURIComponent(token)}`, log);
}

/** Super Admin only: manage the people who can sign in to the admin area */
export async function userRoutes(app: FastifyInstance) {
  const guard = requirePermission('users:manage');

  app.get('/', { preHandler: guard }, async () => {
    const rows = await db.select().from(users).orderBy(asc(users.name));
    return { items: rows.map(dto) };
  });

  // New accounts get an unusable random password and an email link to choose their own
  app.post('/', { preHandler: guard }, async (req, reply) => {
    const body = parse(createBody, req.body);
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
    if (existing) throw new HttpError(409, 'duplicate', 'An account with that email already exists.', { email: 'Already in use.' });
    const [created] = await db.insert(users).values({ ...body, passwordHash: await hashPassword(randomToken(32)) }).$returningId();
    const [user] = await db.select().from(users).where(eq(users.id, created!.id)).limit(1);
    await invite(user!, req.log);
    await audit(req, { action: 'user_created', summary: `Invited ${body.name} as ${body.role.replace('_', ' ')}`, entityType: 'user', entityId: created!.id });
    return reply.code(201).send(dto(user!));
  });

  app.patch('/:id', { preHandler: guard }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const body = parse(updateBody, req.body);
    const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!user) return reply.code(404).send({ error: 'not_found', message: 'User not found.' });
    const demoting = body.role !== undefined && body.role !== 'super_admin';
    const disabling = body.status === 'disabled';
    if (user.role === 'super_admin' && user.status === 'active' && (demoting || disabling) && (await activeSuperAdmins(id)) === 0) {
      throw new HttpError(409, 'last_super_admin', 'There must always be one active Super Admin.');
    }
    if (id === req.admin!.id && (demoting || disabling)) throw new HttpError(409, 'self_change', 'You cannot lock yourself out. Ask another Super Admin.');
    await db.update(users).set(body).where(eq(users.id, id));
    if (disabling || (body.role && body.role !== user.role)) await revokeUserSessions(id); // new rights apply on the next sign-in
    await audit(req, { action: 'user_updated', summary: `Updated ${user.name}: ${Object.keys(body).join(', ')}`, entityType: 'user', entityId: id });
    const [fresh] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return dto(fresh!);
  });

  app.post('/:id/reset-2fa', { preHandler: guard }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!user) return reply.code(404).send({ error: 'not_found', message: 'User not found.' });
    await db.update(users).set({ twoFactorEnabled: false, twoFactorSecret: null, twoFactorLastStep: null }).where(eq(users.id, id));
    await db.delete(recoveryCodes).where(eq(recoveryCodes.userId, id));
    await revokeUserSessions(id);
    await audit(req, { action: '2fa_reset', summary: `Reset two-factor authentication for ${user.name}`, entityType: 'user', entityId: id });
    return { ok: true };
  });

  app.post('/:id/send-reset', { preHandler: guard }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!user || user.status !== 'active') return reply.code(404).send({ error: 'not_found', message: 'User not found.' });
    await invite(user, req.log);
    await audit(req, { action: 'password_reset_sent', summary: `Sent a password link to ${user.name}`, entityType: 'user', entityId: id });
    return { ok: true };
  });
}
