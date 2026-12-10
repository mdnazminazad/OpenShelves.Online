import type { FastifyInstance } from 'fastify';
import { desc, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { pageSchema, parse } from '../lib/http.js';
import { requirePermission } from '../plugins/auth.js';

/** Super Admin only: recent server errors, so problems can be found without access to the server */
export async function systemRoutes(app: FastifyInstance) {
  const guard = requirePermission('settings:manage');

  app.get('/system/errors', { preHandler: guard }, async (req) => {
    const q = parse(pageSchema, req.query);
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(schema.errorLog);
    const items = await db.select().from(schema.errorLog).orderBy(desc(schema.errorLog.id)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.delete('/system/errors', { preHandler: guard }, async (req) => {
    await db.delete(schema.errorLog);
    await audit(req, { action: 'error_log_cleared', summary: 'Cleared the server error log', entityType: 'system' });
    return { ok: true };
  });
}
