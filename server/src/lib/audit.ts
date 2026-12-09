import type { FastifyRequest } from 'fastify';
import { db, schema } from '../db/client.js';

/** Appends to the activity log. Never throws: a logging failure must not fail the request. */
export async function audit(
  req: FastifyRequest,
  entry: { action: string; summary: string; entityType?: string; entityId?: string; userId?: string | null },
) {
  try {
    await db.insert(schema.activityLog).values({
      userId: entry.userId === undefined ? (req.admin?.id ?? null) : entry.userId,
      action: entry.action,
      summary: entry.summary.slice(0, 500),
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      ip: req.ip,
    });
  } catch (err) {
    req.log.error({ err }, 'failed to write activity log');
  }
}
