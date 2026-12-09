import { describe, expect, it } from 'vitest';
import { generateSync } from 'otplib';
import { decrypt, encrypt, safeEqual, sha256 } from './crypto.js';
import { hashPassword, passwordProblem, verifyPassword } from './password.js';
import { slugify, likeEscape } from './slug.js';
import { checkTotp, newTotpSecret } from './totp.js';

describe('passwords', () => {
  it('hashes with argon2id and verifies', async () => {
    const hash = await hashPassword('a long passphrase 42');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'a long passphrase 42')).toBe(true);
    expect(await verifyPassword(hash, 'wrong')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });

  it('rejects weak passwords', () => {
    expect(passwordProblem('short')).toMatch(/12/);
    expect(passwordProblem('password123')).toBeTruthy();
    expect(passwordProblem('aaaaaaaaaaaaaaaa')).toBeTruthy();
    expect(passwordProblem('janedoe-is-here-1', 'janedoe@example.com')).toMatch(/email/);
    expect(passwordProblem('correct horse battery')).toBeNull();
  });
});

describe('crypto helpers', () => {
  it('round-trips AES-GCM and detects tampering', () => {
    const sealed = encrypt('JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decrypt(sealed)).toBe('JBSWY3DPEHPK3PXP');
    const parts = sealed.split('.');
    parts[2] = Buffer.from('tampered').toString('base64url');
    expect(() => decrypt(parts.join('.'))).toThrow();
  });

  it('compares in constant time and hashes tokens', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(sha256('x')).toHaveLength(64);
  });
});

describe('two-factor codes', () => {
  it('accepts the current code once and rejects replays', () => {
    const secret = newTotpSecret();
    const code = generateSync({ secret });
    const step = checkTotp(secret, code, null);
    expect(step).not.toBeNull();
    expect(checkTotp(secret, code, step)).toBeNull(); // same step again
    expect(checkTotp(secret, '000000', null)).toBeNull();
    expect(checkTotp(secret, 'abcdef', null)).toBeNull();
  });
});

describe('slugs and search escaping', () => {
  it('makes URL-safe slugs', () => {
    expect(slugify('Whispers of the Deep Blue')).toBe('whispers-of-the-deep-blue');
    expect(slugify('Café & Crème')).toBe('cafe-and-creme');
    expect(slugify('!!!')).toBe('item');
  });
  it('escapes LIKE wildcards', () => {
    expect(likeEscape('50%_off')).toBe('50\\%\\_off');
  });
});
