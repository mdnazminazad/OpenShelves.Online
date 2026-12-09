import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { uploadAsset } from '../lib/assetUpload.js';
import { resolveFeaturedBooks } from '../lib/featuredBooks.js';
import { EMPTY_HOMEPAGE, homepageSchema, parseStoredHomepage, type HomepageContent } from '../lib/homepage.js';
import { HttpError, idSchema, parse } from '../lib/http.js';
import { homepageStore } from '../lib/versionStore.js';
import { requirePermission } from '../plugins/auth.js';
import { can } from '../rbac.js';

const { homepageVersions: versions, users } = schema;

const publishBody = z.object({ publishAt: z.string().datetime({ offset: true }).optional(), note: z.string().trim().max(200).optional() });

/** What the public home page loads: the live content plus the books for its featured section */
export async function liveHomepage() {
  const row = await homepageStore().live();
  const content = row ? parseStoredHomepage(row.payload) : EMPTY_HOMEPAGE;
  return { content, featuredBooks: await resolveFeaturedBooks(content.featured), version: row?.id ?? 'default', publishedAt: row?.publishAt ?? null };
}

export async function publicHomepageRoutes(app: FastifyInstance) {
  app.get('/homepage', async (_req, reply) => {
    reply.header('Cache-Control', 'no-cache'); // revalidate every time: publishing and unpublishing show at once
    return liveHomepage();
  });
}

/** Admin side of the Homepage editor: a draft you edit and preview, and publishing now, on a date, or reverting */
export async function homepageAdminRoutes(app: FastifyInstance) {
  const edit = requirePermission('homepage:edit');
  const publish = requirePermission('homepage:publish');
  const store = homepageStore();

  async function publishContent(req: Parameters<typeof audit>[0], content: HomepageContent, at: Date, note: string | null, summary?: string) {
    const future = at.getTime() > Date.now() + 30_000;
    if (future && at.getTime() > Date.now() + 366 * 86_400_000) throw new HttpError(400, 'invalid_input', 'Schedule changes up to a year ahead.', { publishAt: 'Too far ahead.' });
    await db.insert(versions).values({ state: future ? 'scheduled' : 'published', payload: content, publishAt: future ? at : new Date(), note, createdBy: req.admin!.id });
    await audit(req, { action: future ? 'homepage_scheduled' : 'homepage_published', summary: summary ?? (future ? `Scheduled homepage changes for ${at.toISOString()}` : 'Published homepage changes'), entityType: 'homepage' });
    return future;
  }

  app.get('/', { preHandler: edit }, async () => {
    const [live, draftRow] = await Promise.all([store.live(), store.draft()]);
    const liveContent = live ? parseStoredHomepage(live.payload) : EMPTY_HOMEPAGE;
    const draft = draftRow ? parseStoredHomepage(draftRow.payload) : liveContent;
    const history = await db
      .select({ id: versions.id, state: versions.state, publishAt: versions.publishAt, note: versions.note, createdAt: versions.createdAt, by: users.name })
      .from(versions)
      .leftJoin(users, eq(users.id, versions.createdBy))
      .where(inArray(versions.state, ['published', 'scheduled']))
      .orderBy(desc(versions.publishAt))
      .limit(30);
    const now = Date.now();
    const pending = (h: (typeof history)[number]) => h.state === 'scheduled' && h.publishAt && h.publishAt.getTime() > now;
    return {
      draft,
      hasDraft: Boolean(draftRow),
      draftSavedAt: draftRow?.createdAt ?? null,
      live: { content: liveContent, version: live?.id ?? 'default', publishedAt: live?.publishAt ?? null },
      unpublishedChanges: JSON.stringify(draft) !== JSON.stringify(liveContent),
      scheduled: history.filter(pending),
      history: history.filter((h) => !pending(h)),
    };
  });

  /** the preview loads the draft, with its featured books resolved the same way the public page does */
  app.get('/draft', { preHandler: edit }, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const [row, live] = await Promise.all([store.draft(), store.live()]);
    const content = row ? parseStoredHomepage(row.payload) : live ? parseStoredHomepage(live.payload) : EMPTY_HOMEPAGE;
    return { content, featuredBooks: await resolveFeaturedBooks(content.featured) };
  });

  /** the books a featured-section rule would show right now (for the editor's live preview) */
  app.post('/resolve-featured', { preHandler: edit }, async (req) => {
    const body = parse(z.object({ featured: homepageSchema.shape.featured.unwrap() }), req.body);
    return { items: await resolveFeaturedBooks(body.featured) };
  });

  app.put('/draft', { preHandler: edit }, async (req) => {
    const { content } = parse(z.object({ content: homepageSchema }), req.body);
    await store.saveDraft(content, req.admin!.id);
    await audit(req, { action: 'homepage_draft_saved', summary: 'Saved the homepage draft', entityType: 'homepage' });
    return { ok: true };
  });

  /** throws away the draft: the editor starts again from what is live */
  app.post('/discard', { preHandler: edit }, async (req) => {
    await store.discardDraft();
    await audit(req, { action: 'homepage_draft_discarded', summary: 'Discarded the homepage draft', entityType: 'homepage' });
    const live = await store.live();
    return { ok: true, content: live ? parseStoredHomepage(live.payload) : EMPTY_HOMEPAGE };
  });

  app.post('/publish', { preHandler: publish }, async (req) => {
    const body = parse(publishBody, req.body ?? {});
    const row = await store.draft();
    if (!row) throw new HttpError(409, 'no_draft', 'Save a draft first.');
    const at = body.publishAt ? new Date(body.publishAt) : new Date();
    const scheduled = await publishContent(req, parseStoredHomepage(row.payload), at, body.note ?? null);
    return { ok: true, scheduled, publishAt: scheduled ? at : null };
  });

  /** Puts an earlier version live right now, as a new version, so reverting can itself be undone */
  app.post('/revert/:id', { preHandler: publish }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [row] = await db.select().from(versions).where(and(eq(versions.id, id), inArray(versions.state, ['published', 'scheduled']))).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Version not found.' });
    const content = parseStoredHomepage(row.payload);
    await publishContent(req, content, new Date(), `Reverted to the version of ${(row.publishAt ?? row.createdAt).toISOString().slice(0, 16).replace('T', ' ')}`, 'Reverted the homepage to an earlier version');
    await store.saveDraft(content, req.admin!.id); // the editor now matches the live page
    return { ok: true, content };
  });

  /** Back to the shipped design: the draft is emptied; with `publish` it goes live at once */
  app.post('/reset', { preHandler: edit }, async (req) => {
    const { publish: andPublish } = parse(z.object({ publish: z.boolean().default(false) }), req.body ?? {});
    if (andPublish && !can(req.admin!.role, 'homepage:publish')) throw new HttpError(403, 'forbidden', 'You do not have permission to publish.');
    await store.saveDraft(EMPTY_HOMEPAGE, req.admin!.id);
    await audit(req, { action: 'homepage_reset', summary: 'Reset the homepage to the default design', entityType: 'homepage' });
    if (andPublish) await publishContent(req, EMPTY_HOMEPAGE, new Date(), 'Reset to default design');
    return { ok: true, published: andPublish, content: EMPTY_HOMEPAGE };
  });

  app.post('/restore/:id', { preHandler: edit }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [row] = await db.select().from(versions).where(and(eq(versions.id, id), inArray(versions.state, ['published', 'scheduled']))).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Version not found.' });
    const content = parseStoredHomepage(row.payload);
    await store.saveDraft(content, req.admin!.id);
    await audit(req, { action: 'homepage_restored', summary: 'Loaded an earlier homepage version into the draft', entityType: 'homepage' });
    return { ok: true, content };
  });

  app.delete('/scheduled/:id', { preHandler: publish }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [row] = await db.select({ id: versions.id }).from(versions).where(and(eq(versions.id, id), eq(versions.state, 'scheduled'), gt(versions.publishAt, new Date()))).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'That scheduled change has already gone live or was cancelled.' });
    await db.delete(versions).where(eq(versions.id, id));
    await audit(req, { action: 'homepage_unscheduled', summary: 'Cancelled a scheduled homepage change', entityType: 'homepage' });
    return { ok: true };
  });

  app.post('/assets', { preHandler: edit, bodyLimit: config.maxUploadBytes + 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, (req, reply) => uploadAsset(req, reply, 'Homepage image'));
}
