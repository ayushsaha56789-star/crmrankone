import { createHmac } from 'node:crypto';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import { env } from '../../config/env.js';
import type { Disposition } from './storage/types.js';

/**
 * Signed download links for the local storage driver (S3 presigns its own).
 * The key is derived from the access-token secret for a different purpose and
 * the token has its own audience, so neither token type can stand in for the other.
 */
const key = createHmac('sha256', env.JWT_ACCESS_SECRET).update('rankone:file-url:v1').digest();
const ISSUER = 'rankone-api';
const AUDIENCE = 'rankone-file';

export interface FileTokenClaims {
  fileId: string;
  orgId: string;
  disposition: Disposition;
}

export function signFileToken(claims: FileTokenClaims, expiresInSeconds: number): Promise<string> {
  return new SignJWT({ org: claims.orgId, d: claims.disposition })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.fileId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(key);
}

/** Returns the claims, or null for anything invalid or expired (the route answers 404). */
export async function verifyFileToken(token: string): Promise<FileTokenClaims | null> {
  if (token.length > 1024) return null;
  try {
    const { payload } = await jwtVerify(token, key, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    const { sub, org, d } = payload;
    if (typeof sub !== 'string' || typeof org !== 'string' || (d !== 'attachment' && d !== 'inline')) {
      return null;
    }
    if (!/^[a-f\d]{24}$/i.test(sub) || !/^[a-f\d]{24}$/i.test(org)) return null;
    return { fileId: sub, orgId: org, disposition: d };
  } catch (err) {
    if (err instanceof joseErrors.JOSEError) return null;
    throw err;
  }
}
