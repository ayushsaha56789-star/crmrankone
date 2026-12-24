import { randomUUID } from 'node:crypto';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import { env } from '../config/env.js';
import { ApiError } from './errors.js';

const ISSUER = 'rankone-api';
const AUDIENCE = 'rankone-app';
const secret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export interface AccessClaims {
  userId: string;
  orgId: string;
  sessionId: string;
}

export const accessTokenTtlSeconds = env.ACCESS_TOKEN_TTL_MINUTES * 60;

export function signAccessToken({ userId, orgId, sessionId }: AccessClaims): Promise<string> {
  return new SignJWT({ org: orgId, sid: sessionId })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${accessTokenTtlSeconds}s`)
    .setJti(randomUUID())
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    const { sub, org, sid } = payload;
    if (typeof sub !== 'string' || typeof org !== 'string' || typeof sid !== 'string') {
      throw ApiError.unauthorized('Invalid access token');
    }
    return { userId: sub, orgId: org, sessionId: sid };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof joseErrors.JWTExpired) {
      throw ApiError.unauthorized('Your session has expired', 'TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid access token');
  }
}
