import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

export interface PageTokenPayload {
  /** comic id */
  c: string;
  /** who it was issued to: a reader id, "staff" or "guest" */
  v: string;
  /** expiry, ms since epoch */
  exp: number;
}

// a key derived from the site secret, used for nothing else
const key = () => createHmac('sha256', Buffer.from(config.ENCRYPTION_KEY, 'hex')).update('comic-page-token').digest();

/** a short-lived, signed permission to fetch one comic's page images. Page URLs without a valid one are refused. */
export function signPageToken(p: PageTokenPayload) {
  const body = Buffer.from(JSON.stringify(p)).toString('base64url');
  return `${body}.${createHmac('sha256', key()).update(body).digest('base64url')}`;
}

export function verifyPageToken(token: unknown): PageTokenPayload | null {
  if (typeof token !== 'string' || token.length > 400) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', key()).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PageTokenPayload;
    return typeof p.c === 'string' && typeof p.v === 'string' && typeof p.exp === 'number' && p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}
