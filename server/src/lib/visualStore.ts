import { and, desc, eq, inArray, lte } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { defaultConfig, parseStoredConfig, type VisualConfig } from './visuals.js';

const { visualVersions } = schema;

/** The design visitors see right now: the newest published/scheduled version whose time has come, else the shipped default */
export async function liveVisuals() {
  const [row] = await db
    .select()
    .from(visualVersions)
    .where(and(inArray(visualVersions.state, ['published', 'scheduled']), lte(visualVersions.publishAt, new Date())))
    .orderBy(desc(visualVersions.publishAt), desc(visualVersions.createdAt))
    .limit(1);
  return { config: row ? await parseStoredConfig(row.payload) : await defaultConfig(), version: row?.id ?? 'default', publishedAt: row?.publishAt ?? null };
}

export async function getDraftRow() {
  const [row] = await db.select().from(visualVersions).where(eq(visualVersions.state, 'draft')).limit(1);
  return row ?? null;
}

export async function saveDraft(config: VisualConfig, userId: string) {
  const existing = await getDraftRow();
  if (existing) await db.update(visualVersions).set({ payload: config, createdBy: userId, createdAt: new Date() }).where(eq(visualVersions.id, existing.id));
  else await db.insert(visualVersions).values({ state: 'draft', payload: config, createdBy: userId });
}
