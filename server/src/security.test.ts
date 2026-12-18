/**
 * Security properties that need no database: every admin route is behind sign-in, plain HTTP is
 * refused in production, staging is never indexed, requests carry an id, and the virus scanner
 * hook blocks what ClamAV flags (tested against a stand-in clamd). Each of these sets its
 * environment before the app is loaded, because configuration is read once at start-up.
 */
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const UUID = '00000000-0000-4000-8000-000000000000';
const ORIGIN = 'http://localhost:3000';

/** a stand-in for clamd: answers "OK", or "FOUND" when the file contains the EICAR test string */
function fakeClamd() {
  const server = net.createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('data', (d: Buffer) => {
      chunks.push(d);
      const all = Buffer.concat(chunks);
      if (all.length >= 4 && all.subarray(all.length - 4).equals(Buffer.alloc(4))) {
        socket.end(all.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
      }
    });
  });
  return new Promise<{ port: number; close: () => void }>((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close() })));
}

describe('every admin route is protected', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await (await import('./app.js')).buildApp();
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });

  // the only admin routes a signed-out visitor may call: they exist to sign in, recover, or learn they are signed out
  const OPEN = new Set(['GET /api/v1/admin/auth/csrf', 'POST /api/v1/admin/auth/login', 'POST /api/v1/admin/auth/logout', 'POST /api/v1/admin/auth/forgot-password', 'POST /api/v1/admin/auth/reset-password', 'POST /api/v1/admin/auth/2fa/verify', 'GET /api/v1/admin/auth/me']);

  it('answers 401 to a signed-out request on all of them', async () => {
    const admin = app.routeTable.filter((r) => r.url.startsWith('/api/v1/admin') && r.method !== 'HEAD' && r.method !== 'OPTIONS');
    expect(admin.length).toBeGreaterThan(60); // the whole surface was found, not a handful
    const csrf = await app.inject({ method: 'GET', url: '/api/v1/admin/auth/csrf' });
    const cookie = String(csrf.headers['set-cookie']).split(';')[0]!;
    const token = csrf.json<{ csrfToken: string }>().csrfToken;
    const open: string[] = [];
    for (const r of admin) {
      const key = `${r.method} ${r.url}`;
      if (OPEN.has(key)) {
        open.push(key);
        continue;
      }
      const url = r.url.replace(/:[A-Za-z]+/g, UUID);
      const res = await app.inject({ method: r.method as 'GET', url, headers: { origin: ORIGIN, cookie, 'x-csrf-token': token }, payload: r.method === 'GET' || r.method === 'DELETE' ? undefined : {} });
      expect(res.statusCode, key).toBe(401);
    }
    expect(open.length).toBe(OPEN.size);
  });

  it('never exposes admin data on the public API', async () => {
    const publicRoutes = app.routeTable.filter((r) => r.url.startsWith('/api/v1/') && !r.url.startsWith('/api/v1/admin'));
    // read-only, except for what a visitor does to their own account and reading: sign up and in, progress and bookmarks
    const VISITOR_WRITES = new Set([
      'POST /api/v1/account/register',
      'POST /api/v1/account/login',
      'POST /api/v1/account/logout',
      'PUT /api/v1/account/shelf/:bookId',
      'DELETE /api/v1/account/shelf/:bookId',
      'POST /api/v1/account/subscriptions',
      'PATCH /api/v1/account/subscriptions/:id',
      'POST /api/v1/comics/:slug/progress',
      'PUT /api/v1/comics/:slug/bookmarks',
      'DELETE /api/v1/comics/:slug/bookmarks/:page',
    ]);
    const writes = publicRoutes.filter((r) => !['GET', 'HEAD'].includes(r.method) && !(r.method === 'OPTIONS'));
    for (const r of writes) expect(VISITOR_WRITES.has(`${r.method} ${r.url}`), `${r.method} ${r.url}`).toBe(true);
    expect(writes.length).toBe(VISITOR_WRITES.size); // none of them went missing either
  });
});

describe('plain HTTP and staging', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    vi.resetModules(); // configuration is read once, so load it again with this environment
    process.env.REQUIRE_HTTPS = 'true';
    process.env.TRUST_PROXY = 'true';
    process.env.APP_ENV = 'staging';
    const { buildApp } = await import('./app.js');
    app = await buildApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('refuses plain HTTP, but accepts what the TLS proxy forwards as https', async () => {
    const plain = await app.inject({ method: 'GET', url: '/api/v1/admin/auth/csrf', remoteAddress: '10.0.9.1' });
    expect(plain.statusCode).toBe(426);
    const viaProxy = await app.inject({ method: 'GET', url: '/api/v1/admin/auth/csrf', headers: { 'x-forwarded-proto': 'https' }, remoteAddress: '10.0.9.1' });
    expect(viaProxy.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200); // the host's health check can't speak https
  });

  it('marks a staging API as not to be indexed, and gives every response a request id', async () => {
    const res = await app.inject({ method: 'GET', url: '/health', headers: { 'x-request-id': 'attacker-chosen' } });
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/); // generated here; a client-supplied id is not trusted
  });
});

describe('virus scanning', () => {
  let clamd: Awaited<ReturnType<typeof fakeClamd>>;
  beforeAll(async () => {
    vi.resetModules();
    clamd = await fakeClamd();
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(clamd.port);
  });
  afterAll(() => clamd.close());
  const log = { warn: () => undefined };

  it('lets a clean file through and blocks an infected one', async () => {
    const { scanUpload } = await import('./lib/scan.js');
    await expect(scanUpload(Buffer.from('a perfectly ordinary file'), log)).resolves.toBeUndefined();
    await expect(scanUpload(Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'), log)).rejects.toMatchObject({ status: 422, code: 'malware_detected' });
    // a file bigger than one protocol chunk is streamed whole
    await expect(scanUpload(Buffer.alloc(300_000, 1), log)).resolves.toBeUndefined();
  });

  it('fails open or closed, as configured, when the scanner is down', async () => {
    const { scanUpload } = await import('./lib/scan.js');
    const { config } = await import('./config.js');
    clamd.close();
    const warned: unknown[] = [];
    await new Promise((r) => setTimeout(r, 50));
    const saved = config.CLAMAV_REQUIRED;
    (config as { CLAMAV_REQUIRED: boolean }).CLAMAV_REQUIRED = false;
    await expect(scanUpload(Buffer.from('x'), { warn: (o) => warned.push(o) })).resolves.toBeUndefined();
    expect(warned.length).toBe(1);
    (config as { CLAMAV_REQUIRED: boolean }).CLAMAV_REQUIRED = true;
    await expect(scanUpload(Buffer.from('x'), log)).rejects.toMatchObject({ status: 503, code: 'scan_unavailable' });
    (config as { CLAMAV_REQUIRED: boolean }).CLAMAV_REQUIRED = saved;
  });
});
