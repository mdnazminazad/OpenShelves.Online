import argon2 from 'argon2';

// OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane)
const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string) => argon2.hash(plain, options);

export const verifyPassword = async (hash: string, plain: string) => {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
};

// A real hash to compare against when the account doesn't exist, so response time doesn't reveal which emails are registered
export const DUMMY_HASH = await argon2.hash('openshelves-dummy-password', options);

const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', 'qwerty123', 'iloveyou', 'admin123', 'letmein123', 'welcome123']);

/** Returns a message when the password is too weak, otherwise null */
export const passwordProblem = (plain: string, email?: string): string | null => {
  if (plain.length < 12) return 'Use at least 12 characters.';
  if (plain.length > 128) return 'Use at most 128 characters.';
  if (COMMON.has(plain.toLowerCase())) return 'That password is too common.';
  if (email && plain.toLowerCase().includes(email.split('@')[0]!.toLowerCase()) && email.split('@')[0]!.length >= 4) {
    return 'The password must not contain your email name.';
  }
  if (new Set(plain).size < 5) return 'Use a greater variety of characters.';
  return null;
};
