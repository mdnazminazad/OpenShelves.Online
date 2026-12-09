import { and, desc, eq, inArray, lte } from 'drizzle-orm';
import { db, schema } from '../db/client.js';

type Table = typeof schema.visualVersions; // homepage_versions has exactly the same columns

/** Draft / published / scheduled versions of one JSON document (homepage visuals, homepage content) */
export function versionStore(table: Table) {
  return {
    async live() {
      const [row] = await db
        .select()
        .from(table)
        .where(and(inArray(table.state, ['published', 'scheduled']), lte(table.publishAt, new Date())))
        .orderBy(desc(table.publishAt), desc(table.createdAt))
        .limit(1);
      return row ?? null;
    },
    async draft() {
      const [row] = await db.select().from(table).where(eq(table.state, 'draft')).limit(1);
      return row ?? null;
    },
    async saveDraft(payload: unknown, userId: string) {
      const existing = await this.draft();
      if (existing) await db.update(table).set({ payload, createdBy: userId, createdAt: new Date() }).where(eq(table.id, existing.id));
      else await db.insert(table).values({ state: 'draft', payload, createdBy: userId });
    },
    async discardDraft() {
      await db.delete(table).where(eq(table.state, 'draft'));
    },
  };
}

export const homepageStore = () => versionStore(schema.homepageVersions as unknown as Table);
