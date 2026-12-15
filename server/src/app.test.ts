import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';

// These checks run before any database access, so they need no database.
let app: FastifyInstance;
beforeAll(async () => {
  app = await buildApp();
});
afterAll(async () => {
  await app.close();
});

const ORIGIN = 'http://localhost:3000';

describe('request protection', () => {
  it('sets security headers', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('issues a CSRF token and an httpOnly cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/admin/auth/csrf' });
    const body = res.json<{ csrfToken: string }>();
    expect(body.csrfToken.length).toBeGreaterThan(20);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain('openshelves_csrf=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('refuses state-changing requests without a CSRF token', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/login', headers: { origin: ORIGIN }, payload: { email: 'a@b.co', password: 'x' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('invalid_csrf');
  });

  it('refuses a mismatched CSRF token', async () => {
    const csrf = await app.inject({ method: 'GET', url: '/api/v1/admin/auth/csrf' });
    const cookie = String(csrf.headers['set-cookie']).split(';')[0]!;
    const res = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/login', headers: { origin: ORIGIN, cookie, 'x-csrf-token': 'forged' }, payload: { email: 'a@b.co', password: 'x' } });
    expect(res.statusCode).toBe(403);
  });

  it('refuses requests from other origins even with a valid token', async () => {
    const csrf = await app.inject({ method: 'GET', url: '/api/v1/admin/auth/csrf' });
    const cookie = String(csrf.headers['set-cookie']).split(';')[0]!;
    const token = csrf.json<{ csrfToken: string }>().csrfToken;
    const res = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/login', headers: { origin: 'https://evil.example', cookie, 'x-csrf-token': token }, payload: { email: 'a@b.co', password: 'x' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('forbidden_origin');
  });

  it('validates login input before touching the database', async () => {
    const csrf = await app.inject({ method: 'GET', url: '/api/v1/admin/auth/csrf' });
    const cookie = String(csrf.headers['set-cookie']).split(';')[0]!;
    const token = csrf.json<{ csrfToken: string }>().csrfToken;
    const res = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/login', headers: { origin: ORIGIN, cookie, 'x-csrf-token': token }, payload: { email: 'not-an-email', password: '' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().fields.email).toBeTruthy();
  });

  it('requires sign-in for the admin API', async () => {
    for (const url of ['/api/v1/admin/dashboard', '/api/v1/admin/books', '/api/v1/admin/users', '/api/v1/admin/auth/me']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(401);
    }
  });

  it('does not echo CORS headers to unknown origins', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/api/v1/admin/auth/me', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
