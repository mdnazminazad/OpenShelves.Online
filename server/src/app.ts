import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { config } from './config.js';
import { logError } from './lib/errorLog.js';
import { HttpError, sendError } from './lib/http.js';
import { registerAuth } from './plugins/auth.js';
import { authRoutes } from './routes/auth.js';
import { bookRoutes } from './routes/books.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { mediaAdminRoutes, mediaPublicRoutes } from './routes/media.js';
import { documentRoutes } from './routes/documents.js';
import { comicAdminRoutes } from './routes/comics.js';
import { comicPublicRoutes } from './routes/comicsPublic.js';
import { readerRoutes } from './routes/readers.js';
import { homepageAdminRoutes, publicHomepageRoutes } from './routes/homepage.js';
import { publicRoutes } from './routes/public.js';
import { engageRoutes } from './routes/engage.js';
import { engageAdminRoutes } from './routes/engageAdmin.js';
import { settingsRoutes } from './routes/settings.js';
import { systemRoutes } from './routes/system.js';
import { taxonomyRoutes } from './routes/taxonomy.js';
import { userRoutes } from './routes/users.js';
import { visualRoutes } from './routes/visuals.js';
import { API_CSP, SITE_CSP, registerSite, sendShell, siteMode, wantsApp } from './site.js';

export async function buildApp() {
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    // every request gets its own id (a client-supplied one is never trusted); it is returned in X-Request-Id and logged
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    bodyLimit: 1024 * 1024, // JSON bodies: 1 MB (uploads use multipart with their own limit)
    logger: {
      level: config.NODE_ENV === 'test' ? 'silent' : config.isProd ? 'info' : 'debug',
      // never log credentials or session tokens
      redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]'],
    },
  });

  // every route registered anywhere below, so a test can check that all admin routes are protected
  const routeTable: Array<{ method: string; url: string }> = [];
  app.addHook('onRoute', (r) => {
    for (const method of Array.isArray(r.method) ? r.method : [r.method]) routeTable.push({ method, url: r.url });
  });
  app.decorate('routeTable', routeTable);

  // plain HTTP is refused in production (TLS is ended by the proxy in front, which sets X-Forwarded-Proto)
  app.addHook('onRequest', async (req, reply) => {
    if (config.requireHttps && req.protocol !== 'https' && req.url !== '/health') {
      return reply.code(426).header('Upgrade', 'TLS/1.2').send({ error: 'https_required', message: 'Use https://.' });
    }
  });
  app.addHook('onSend', async (req, reply) => {
    reply.header('X-Request-Id', String(req.id));
    if (config.isStaging) reply.header('X-Robots-Tag', 'noindex, nofollow'); // a staging copy must never be indexed
    const isApi = req.url === '/api' || req.url.startsWith('/api/');
    // an API renders nothing; the site (when this server also serves it) gets a policy that lets its own app run
    reply.header('Content-Security-Policy', siteMode && !isApi ? SITE_CSP : API_CSP);
    // raw API data must never turn up in search results (cover images are the exception: they can be found in image search)
    if (isApi && !req.url.startsWith('/api/v1/media/') && !reply.hasHeader('x-robots-tag')) reply.header('X-Robots-Tag', 'noindex');
    if (siteMode && !isApi) {
      reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
      if (req.url === '/admin' || req.url.startsWith('/admin/') || req.url.startsWith('/admin?')) {
        // the admin is never indexed and never cached
        reply.header('X-Robots-Tag', 'noindex, nofollow').header('Cache-Control', 'no-store');
      }
    }
  });

  await app.register(helmet, {
    contentSecurityPolicy: false, // set per response above
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginResourcePolicy: { policy: 'same-site' },
    hsts: config.isProd ? { maxAge: 63_072_000, includeSubDomains: true } : false,
  });
  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || config.allowedOrigins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    maxAge: 600,
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: config.maxUploadBytes, files: 1, fields: 5 } });
  registerAuth(app);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return sendError(reply, err);
    if (err instanceof ZodError) return reply.code(400).send({ error: 'invalid_input', message: 'Please check your input.' });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ error: 'rate_limited', message: 'Too many attempts. Please wait a while and try again.' });
    if (status === 413 || (err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ error: 'too_large', message: `The file is larger than ${config.MAX_UPLOAD_MB} MB.` });
    }
    if (status < 500) return reply.code(status).send({ error: 'bad_request', message: 'The request could not be processed.' });
    req.log.error({ err }, 'unhandled error');
    void logError(err, { req, statusCode: status });
    return reply.code(500).send({ error: 'server_error', message: 'Something went wrong on our side.', requestId: req.id });
  });
  app.setNotFoundHandler((req, reply) => {
    if (wantsApp(req.method, req.url)) return sendShell(req, reply);
    return reply.code(404).send({ error: 'not_found', message: 'Not found.' });
  });

  app.get('/health', async () => ({ ok: true }));

  await app.register(mediaPublicRoutes, { prefix: '/api/v1/media' });
  await app.register(readerRoutes, { prefix: '/api/v1/account' });
  await app.register(comicPublicRoutes, { prefix: '/api/v1/comics' });
  await app.register(engageRoutes, { prefix: '/api/v1' });
  await app.register(publicRoutes, { prefix: '/api/v1' });
  await app.register(publicHomepageRoutes, { prefix: '/api/v1' });
  await app.register(
    async (admin) => {
      await admin.register(authRoutes, { prefix: '/auth' });
      await admin.register(dashboardRoutes);
      await admin.register(bookRoutes, { prefix: '/books' });
      await admin.register(documentRoutes, { prefix: '/documents' });
      await admin.register(comicAdminRoutes, { prefix: '/comics' });
      await admin.register(taxonomyRoutes);
      await admin.register(engageAdminRoutes);
      await admin.register(mediaAdminRoutes, { prefix: '/media' });
      await admin.register(userRoutes, { prefix: '/users' });
      await admin.register(visualRoutes, { prefix: '/visuals' });
      await admin.register(homepageAdminRoutes, { prefix: '/homepage' });
      await admin.register(settingsRoutes);
      await admin.register(systemRoutes);
    },
    { prefix: '/api/v1/admin' },
  );

  await registerSite(app); // after the API routes, so /api/* always wins

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    routeTable: Array<{ method: string; url: string }>;
  }
}
