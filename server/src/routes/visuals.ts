import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { HttpError, idSchema, parse } from '../lib/http.js';
import { defaultConfig, parseStoredConfig, visualConfigSchema, type VisualConfig } from '../lib/visuals.js';
import { getDraftRow, liveVisuals, saveDraft } from '../lib/visualStore.js';
import { requirePermission } from '../plugins/auth.js';
import { uploadAsset } from '../lib/assetUpload.js';
import { can } from '../rbac.js';

const { visualVersions, users } = schema;

const publishBody = z.object({
  publishAt: z.string().datetime({ offset: true }).optional(),
  note: z.string().trim().max(200).optional(),
});

/** Admin side of Homepage Visuals: a draft you edit and preview, and publishing now or on a date */
export async function visualRoutes(app: FastifyInstance) {
  const edit = requirePermission('visuals:edit');
  const publish = requirePermission('visuals:publish');

  async function publishConfig(req: Parameters<typeof audit>[0], cfg: VisualConfig, at: Date, note: string | null) {
    const future = at.getTime() > Date.now() + 30_000;
    if (future && at.getTime() > Date.now() + 366 * 86_400_000) throw new HttpError(400, 'invalid_input', 'Schedule changes up to a year ahead.', { publishAt: 'Too far ahead.' });
    await db.insert(visualVersions).values({ state: future ? 'scheduled' : 'published', payload: cfg, publishAt: future ? at : new Date(), note, createdBy: req.admin!.id });
    await audit(req, {
      action: future ? 'visuals_scheduled' : 'visuals_published',
      summary: future ? `Scheduled homepage visuals for ${at.toISOString()}` : 'Published homepage visuals',
      entityType: 'visuals',
    });
    return future;
  }

  app.get('/', { preHandler: edit }, async () => {
    const [live, draftRow] = await Promise.all([liveVisuals(), getDraftRow()]);
    const draft = draftRow ? await parseStoredConfig(draftRow.payload) : live.config;
    const history = await db
      .select({ id: visualVersions.id, state: visualVersions.state, publishAt: visualVersions.publishAt, note: visualVersions.note, createdAt: visualVersions.createdAt, by: users.name })
      .from(visualVersions)
      .leftJoin(users, eq(users.id, visualVersions.createdBy))
      .where(inArray(visualVersions.state, ['published', 'scheduled']))
      .orderBy(desc(visualVersions.publishAt))
      .limit(25);
    const now = Date.now();
    return {
      draft,
      hasDraft: Boolean(draftRow),
      draftSavedAt: draftRow?.createdAt ?? null,
      live: { config: live.config, version: live.version, publishedAt: live.publishedAt },
      unpublishedChanges: JSON.stringify(draft) !== JSON.stringify(live.config),
      scheduled: history.filter((h) => h.state === 'scheduled' && h.publishAt && h.publishAt.getTime() > now),
      history: history.filter((h) => !(h.state === 'scheduled' && h.publishAt && h.publishAt.getTime() > now)),
    };
  });

  // the preview iframe loads this to show the draft on the real homepage
  app.get('/draft', { preHandler: edit }, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const row = await getDraftRow();
    return { config: row ? await parseStoredConfig(row.payload) : (await liveVisuals()).config };
  });

  app.put('/draft', { preHandler: edit }, async (req) => {
    const { config: cfg } = parse(z.object({ config: visualConfigSchema }), req.body);
    await saveDraft(cfg, req.admin!.id);
    await audit(req, { action: 'visuals_draft_saved', summary: `Saved the homepage visuals draft (${cfg.objects.length} objects)`, entityType: 'visuals' });
    return { ok: true };
  });

  app.post('/publish', { preHandler: publish }, async (req) => {
    const body = parse(publishBody, req.body ?? {});
    const row = await getDraftRow();
    if (!row) throw new HttpError(409, 'no_draft', 'Save a draft first.');
    const cfg = await parseStoredConfig(row.payload);
    const at = body.publishAt ? new Date(body.publishAt) : new Date();
    const scheduled = await publishConfig(req, cfg, at, body.note ?? null);
    return { ok: true, scheduled, publishAt: scheduled ? at : null };
  });

  /** Puts the shipped design back in the draft, and optionally on the live site straight away */
  app.post('/reset', { preHandler: edit }, async (req) => {
    const { publish: andPublish } = parse(z.object({ publish: z.boolean().default(false) }), req.body ?? {});
    const cfg = await defaultConfig();
    if (andPublish && !can(req.admin!.role, 'visuals:publish')) throw new HttpError(403, 'forbidden', 'You do not have permission to publish.');
    await saveDraft(cfg, req.admin!.id);
    await audit(req, { action: 'visuals_reset', summary: 'Reset homepage visuals to the default design', entityType: 'visuals' });
    if (andPublish) await publishConfig(req, cfg, new Date(), 'Reset to default design');
    return { ok: true, published: andPublish, config: cfg };
  });

  app.post('/restore/:id', { preHandler: edit }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [row] = await db.select().from(visualVersions).where(and(eq(visualVersions.id, id), inArray(visualVersions.state, ['published', 'scheduled']))).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Version not found.' });
    const cfg = await parseStoredConfig(row.payload);
    await saveDraft(cfg, req.admin!.id);
    await audit(req, { action: 'visuals_restored', summary: 'Loaded an earlier homepage design into the draft', entityType: 'visuals' });
    return { ok: true, config: cfg };
  });

  app.delete('/scheduled/:id', { preHandler: publish }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [row] = await db.select({ id: visualVersions.id }).from(visualVersions).where(and(eq(visualVersions.id, id), eq(visualVersions.state, 'scheduled'), gt(visualVersions.publishAt, new Date()))).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'That scheduled change has already gone live or was cancelled.' });
    await db.delete(visualVersions).where(eq(visualVersions.id, id));
    await audit(req, { action: 'visuals_unscheduled', summary: 'Cancelled a scheduled homepage change', entityType: 'visuals' });
    return { ok: true };
  });

  /** Upload a PNG, JPEG, WebP, AVIF or plain SVG to use on an object. Stored like covers: re-encoded to WebP. */
  app.post('/assets', { preHandler: edit, bodyLimit: config.maxUploadBytes + 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, (req, reply) => uploadAsset(req, reply, 'Homepage decoration'));
}
