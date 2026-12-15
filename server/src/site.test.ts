/**
 * One-hosting mode: with SITE_DIR set, this server also serves the built website and /admin (deep links open the app,
 * a missing file stays a 404, the API is untouched, headers differ between site and API). Needs no database.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const INDEX = '<!doctype html><html><head><title>OpenShelves</title></head><body><div id="root"></div></body></html>';
let dir: string;
let app: FastifyInstance;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openshelves-site-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'index.html'), INDEX);
  fs.writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dir, 'robots.txt'), 'User-agent: *\nAllow: /\n');
  fs.writeFileSync(path.join(dir, '.secret'), 'nope');
  vi.resetModules();
  process.env.SITE_DIR = dir;
  app = await (await import('./app.js')).buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
  delete process.env.SITE_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('serving the site from the API server', () => {
  it('serves the home page and the app shell for deep links', async () => {
    for (const url of ['/library', '/books/some-book', '/library/category/fantasy']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type'], url).toContain('text/html');
      expect(res.body, url).toBe(INDEX);
      expect(res.headers['cache-control'], url).toMatch(/no-cache|no-store/);
    }
  });

  it('gives the home page its canonical link, and sends a trailing-slash address to the one without', async () => {
    const home = await app.inject({ method: 'GET', url: '/' });
    expect(home.statusCode).toBe(200);
    expect(home.body).toMatch(/<link rel="canonical" href="[^"]+\/" \/>/);
    expect(home.body).toContain('<title>OpenShelves</title>'); // the hand-written head of index.html stays
    const slash = await app.inject({ method: 'GET', url: '/library/?page=2' });
    expect(slash.statusCode).toBe(301);
    expect(slash.headers.location).toBe('/library?page=2');
  });

  it('serves files, caches hashed assets for good, and keeps a missing file a 404', async () => {
    const js = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['cache-control']).toContain('immutable');
    expect((await app.inject({ method: 'GET', url: '/robots.txt' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/assets/missing-1.js' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/nope.png' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/.secret' })).body).not.toContain('nope');
    expect((await app.inject({ method: 'GET', url: '/../../etc/passwd' })).body).not.toContain('root:');
  });

  it('leaves the API alone: JSON answers, never the app shell', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.json()).toEqual({ ok: true });
    const missing = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: 'not_found' });
    expect((await app.inject({ method: 'GET', url: '/api/v1/admin/books' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/library' })).body).not.toBe(INDEX); // only GET opens the app
  });

  it('gives the site a policy that lets its own scripts run, and the API a policy that renders nothing', async () => {
    const page = await app.inject({ method: 'GET', url: '/library' });
    const csp = String(page.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(page.headers['permissions-policy']).toContain('camera=()');
    const api = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(api.headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
  });

  it('keeps raw API data out of search results, but not the cover images', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/books' })).headers['x-robots-tag']).toContain('noindex');
    expect((await app.inject({ method: 'GET', url: '/api/v1/media/00000000-0000-0000-0000-000000000000/full' })).headers['x-robots-tag']).toBeUndefined();
  });

  it('opens the admin with noindex added to the app shell', async () => {
    for (const url of ['/admin', '/admin/books/upload']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain('<title>OpenShelves</title>');
      expect(res.body, url).toContain('content="noindex, follow"');
    }
  });

  it('never lets the admin be indexed or cached', async () => {
    const admin = await app.inject({ method: 'GET', url: '/admin/books' });
    expect(admin.headers['x-robots-tag']).toContain('noindex');
    expect(admin.headers['cache-control']).toBe('no-store');
    expect((await app.inject({ method: 'GET', url: '/library' })).headers['x-robots-tag']).toBeUndefined();
  });
});
