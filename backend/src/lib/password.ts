import argon2, { type HashOptions } from 'argon2';
import { env } from '../config/env.js';

/**
 * Argon2id with OWASP's recommended minimum (19 MiB, 2 iterations).
 * Tests use a cheaper setting so the suite stays fast.
 */
const options: HashOptions = {
  type: argon2.argon2id,
  memoryCost: env.isTest ? 1024 : 19_456,
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, options);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function passwordNeedsRehash(hash: string): boolean {
  return argon2.needsRehash(hash, options);
}

let dummyHash: Promise<string> | undefined;

/**
 * Spend the same time verifying a password for an unknown email as for a real one,
 * so response timing doesn't reveal which emails have accounts.
 */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('dummy-password-for-timing-equalisation-1');
  await verifyPassword(await dummyHash, password);
}
