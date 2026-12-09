import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

/** SHA-256 hex of a secret token, for storing tokens we only need to look up (sessions, reset links) */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** a URL-safe random token with `bytes` bytes of entropy */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** constant-time string comparison */
export const safeEqual = (a: string, b: string) => {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
};

export const hmac = (value: string) => createHmac('sha256', Buffer.from(config.ENCRYPTION_KEY, 'hex')).update(value).digest('hex');

const key = () => Buffer.from(config.ENCRYPTION_KEY, 'hex');

/** AES-256-GCM. Output is "iv.tag.ciphertext" in base64url. */
export const encrypt = (plain: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
};

export const decrypt = (payload: string) => {
  const [iv, tag, data] = payload.split('.').map((p) => Buffer.from(p ?? '', 'base64url'));
  if (!iv || !tag || !data) throw new Error('Malformed ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
};
