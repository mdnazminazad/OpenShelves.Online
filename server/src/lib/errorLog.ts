import { lt } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';

/** Redacts the things that must never reach a log: bearer tokens, cookies, long hex/base64 secrets */
const scrub = (s: string) =>
  s
    .replace(/(authorization|cookie|set-cookie|x-csrf-token)\s*[:=]\s*[^\n]+/gi, '$1: [redacted]')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]')
    .slice(0, 8000);

/** Writes a server error to the database. Never throws: logging must not make a failure worse. */
export async function logError(err: unknown, ctx: { req?: FastifyRequest; statusCode?: number } = {}) {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    await db.insert(schema.errorLog).values({
      requestId: ctx.req?.id?.toString().slice(0, 40) ?? null,
      method: ctx.req?.method ?? null,
      // the route pattern (with :id), not the URL, so ids and query strings aren't stored
      route: (ctx.req?.routeOptions?.url ?? ctx.req?.url?.split('?')[0] ?? null)?.slice(0, 200) ?? null,
      statusCode: ctx.statusCode ?? null,
      message: scrub(e.message || e.name).slice(0, 500),
      stack: e.stack ? scrub(e.stack) : null,
      userId: ctx.req?.admin?.id ?? null,
      ip: ctx.req?.ip ?? null,
    });
  } catch {
    /* the database may be what failed */
  }
}

export async function pruneErrorLog() {
  await db.delete(schema.errorLog).where(lt(schema.errorLog.createdAt, new Date(Date.now() - config.ERROR_LOG_DAYS * 86_400_000)));
}
