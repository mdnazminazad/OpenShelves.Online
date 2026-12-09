import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError, sendError } from './lib/http.js';
import { registerAuth } from './plugins/auth.js';
import { authRoutes } from './routes/auth.js';
import { bookRoutes } from './routes/books.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { mediaAdminRoutes, mediaPublicRoutes } from './routes/media.js';
import { homepageAdminRoutes, publicHomepageRoutes } from './routes/homepage.js';
import { publicRoutes } from './routes/public.js';
import { settingsRoutes } from './routes/settings.js';
import { taxonomyRoutes } from './routes/taxonomy.js';
import { userRoutes } from './routes/users.js';
import { visualRoutes } from './routes/visuals.js';

export async function buildApp() {
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1024 * 1024, // JSON bodies: 1 MB (uploads use multipart with their own limit)
    logger: {
      level: config.NODE_ENV === 'test' ? 'silent' : config.isProd ? 'info' : 'debug',
      // never log credentials or session tokens
      redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]'],
    },
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, // an API: nothing should render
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
    return reply.code(500).send({ error: 'server_error', message: 'Something went wrong on our side.' });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not_found', message: 'Not found.' }));

  app.get('/health', async () => ({ ok: true }));

  await app.register(mediaPublicRoutes, { prefix: '/api/v1/media' });
  await app.register(publicRoutes, { prefix: '/api/v1' });
  await app.register(publicHomepageRoutes, { prefix: '/api/v1' });
  await app.register(
    async (admin) => {
      await admin.register(authRoutes, { prefix: '/auth' });
      await admin.register(dashboardRoutes);
      await admin.register(bookRoutes, { prefix: '/books' });
      await admin.register(taxonomyRoutes);
      await admin.register(mediaAdminRoutes, { prefix: '/media' });
      await admin.register(userRoutes, { prefix: '/users' });
      await admin.register(visualRoutes, { prefix: '/visuals' });
      await admin.register(homepageAdminRoutes, { prefix: '/homepage' });
      await admin.register(settingsRoutes);
    },
    { prefix: '/api/v1/admin' },
  );

  return app;
}
