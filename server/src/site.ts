import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { config } from './config.js';

/** the API returns data only, so nothing it sends should ever be rendered or framed */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'";

/**
 * The website and the admin are one React app served from this origin. Only its own scripts may run; the Google Fonts
 * stylesheet and the two image hosts the site already used are the only outside sources.
 */
export const SITE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://api.dicebear.com https://images.unsplash.com",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export const siteMode = Boolean(config.SITE_DIR);

/**
 * One-hosting mode: when SITE_DIR points at the built website, this server also serves it, so a single Node app on one
 * hosting account runs the public site, /admin and the API on one address (no CORS, cookies stay first-party).
 */
export async function registerSite(app: FastifyInstance) {
  if (!siteMode) return;
  const root = path.resolve(config.SITE_DIR);
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error(`SITE_DIR is set to ${root}, but there is no index.html in it. Build the website first (npm run bundle:host).`);
  }

  await app.register(fastifyStatic, {
    root,
    index: 'index.html',
    // file names under /assets carry a content hash, so they can be cached for good; everything else is revalidated
    setHeaders(res, filePath) {
      const hashed = filePath.split(path.sep).includes('assets');
      res.header('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=3600');
    },
  });

  // the sitemap always reflects the library, so it is built on request instead of shipping a stale file
  app.get('/sitemap.xml', async (_req, reply) => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/sitemap.xml' });
    return reply
      .code(res.statusCode)
      .header('Content-Type', 'application/xml; charset=utf-8')
      .header('Cache-Control', 'public, max-age=900')
      .send(res.body);
  });
}

/** deep links such as /books/some-book or /admin/books are pages of the app, not files */
export function wantsApp(method: string, url: string) {
  if (!siteMode || (method !== 'GET' && method !== 'HEAD')) return false;
  const pathname = url.split('?')[0] ?? '';
  if (pathname === '/api' || pathname.startsWith('/api/')) return false;
  return !path.posix.basename(pathname).includes('.'); // a missing /assets/x.js must stay a 404
}
