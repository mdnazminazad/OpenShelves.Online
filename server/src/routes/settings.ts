import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { parse } from '../lib/http.js';
import { getSettings, setSetting } from '../lib/settings.js';
import { requireAuth, requirePermission } from '../plugins/auth.js';

export async function settingsRoutes(app: FastifyInstance) {
  // any signed-in admin may read them (the books screen needs to know whether delete means "trash")
  app.get('/settings', { preHandler: requireAuth }, async () => getSettings());

  app.put('/settings', { preHandler: requirePermission('settings:manage') }, async (req) => {
    const body = parse(z.object({ softDelete: z.boolean() }).partial(), req.body);
    if (body.softDelete !== undefined) {
      await setSetting('softDelete', body.softDelete);
      await audit(req, { action: 'settings_changed', summary: `Soft delete turned ${body.softDelete ? 'on' : 'off'}`, entityType: 'settings' });
    }
    return getSettings();
  });
}
