import { generateSecret, generateURI, verifySync } from 'otplib';

const PERIOD = 30;

export const newTotpSecret = () => generateSecret();

export const totpUri = (secret: string, email: string) => generateURI({ issuer: 'OpenShelves Admin', label: email, secret });

/**
 * Checks a 6-digit code (one step either side for clock drift) and returns the matched time step,
 * or null. Callers store the step and reject anything not newer, so a code works only once.
 */
export const checkTotp = (secret: string, token: string, lastStep: number | null): number | null => {
  if (!/^\d{6}$/.test(token)) return null;
  const now = Math.floor(Date.now() / 1000);
  for (const delta of [0, -1, 1]) {
    const step = Math.floor(now / PERIOD) + delta;
    const result = verifySync({ secret, token, epoch: step * PERIOD, epochTolerance: 0 });
    if (result.valid) return lastStep !== null && step <= lastStep ? null : step;
  }
  return null;
};
