/**
 * A reader's "My Shelf", against a real MySQL database.
 * Skipped unless TEST_DATABASE_URL is set (see integration.test.ts).
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN } from './testkit.js';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
process.env.UPLOAD_DIR = './uploads-test';

describe.skipIf(!URL_)('a reader’s shelf', () => {
  let app: FastifyInstance;
  let pool: typeof import('./db/client.js').pool;
  const sfx = Date.now().toString(36);
  const mediaId = randomUUID();
  const bookId = randomUUID();

  beforeAll(async () => {
    const dbm = await import('./db/client.js');
    pool = dbm.pool;
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(dbm.db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    app = await (await import('./app.js')).buildApp();
    const { storage } = await import('./storage/index.js');
    const thumbKey = `covers/${mediaId}-thumb.webp`;
    await storage.put(thumbKey, Buffer.from('thumb'), 'image/webp');
    await dbm.db.insert(dbm.schema.media).values({ id: mediaId, storageKey: `covers/${mediaId}.webp`, thumbKey, mime: 'image/webp', bytes: 5, width: 1, height: 1 });
    await dbm.db.insert(dbm.schema.books).values({ id: bookId, title: `Shelf book ${sfx}`, slug: `shelf-book-${sfx}`, status: 'published', coverMediaId: mediaId });
  });
  afterAll(async () => {
    const dbm = await import('./db/client.js');
    const { eq } = await import('drizzle-orm');
    await dbm.db.delete(dbm.schema.books).where(eq(dbm.schema.books.id, bookId));
    await dbm.db.delete(dbm.schema.media).where(eq(dbm.schema.media.id, mediaId));
    await app?.close();
    await pool?.end();
  });

  it('gives each shelved book a cover address that serves the picture', async () => {
    const remoteAddress = '10.7.0.1';
    const me = await app.inject({ method: 'GET', url: '/api/v1/account/me', remoteAddress });
    const cookies = new Map(me.cookies.map((c) => [c.name, c.value]));
    let csrf = me.json().csrfToken as string;
    const send = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
      const res = await app.inject({ method, url: `/api/v1/account${url}`, remoteAddress, payload, headers: { origin: ORIGIN, 'x-csrf-token': csrf, cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
      for (const c of res.cookies) cookies.set(c.name, c.value);
      if (res.json().csrfToken) csrf = res.json().csrfToken;
      return res;
    };

    expect((await send('POST', '/register', { name: 'Shelf Reader', email: `shelf-${sfx}@example.com`, password: 'correct horse battery staple' })).statusCode).toBe(201);
    expect((await send('PUT', `/shelf/${bookId}`, { status: 'reading' })).statusCode).toBe(200);
    const [item] = (await send('GET', '/shelf')).json().shelf;

    const picture = await app.inject({ method: 'GET', url: item.thumbUrl, remoteAddress });
    expect({ url: item.thumbUrl, status: picture.statusCode }).toEqual({ url: `/api/v1/media/${mediaId}/thumb`, status: 200 });
  });
});
