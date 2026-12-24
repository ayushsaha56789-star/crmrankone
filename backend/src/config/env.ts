import { existsSync } from 'node:fs';
import { z } from 'zod';

// Load backend/.env in development. Tests and production get their env from the runner.
if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'production' && existsSync('.env')) {
  process.loadEnvFile('.env');
}

const boolString = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    APP_URL: z.url().default('http://localhost:5173'),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
    MONGODB_POOL_SIZE: z.coerce.number().int().min(1).max(500).default(20),
    REDIS_URL: z.string().optional(),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    ENCRYPTION_KEY: z
      .string()
      .regex(/^[0-9a-f]{64}$/i, 'ENCRYPTION_KEY must be 64 hex characters (32 bytes)')
      .optional(),
    COOKIE_SECURE: boolString.optional(),

    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_SECURE: boolString.default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    EMAIL_FROM: z.string().default('RankOne CRM <no-reply@rankone.local>'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!env.REDIS_URL)
      fail('REDIS_URL', 'REDIS_URL is required in production (shared rate limits and caches)');
    if (!env.ENCRYPTION_KEY) fail('ENCRYPTION_KEY', 'ENCRYPTION_KEY is required in production');
    if (env.COOKIE_SECURE === false) fail('COOKIE_SECURE', 'COOKIE_SECURE cannot be false in production');
    if (!env.APP_URL.startsWith('https://')) fail('APP_URL', 'APP_URL must use https in production');
    if (/change-me/i.test(env.JWT_ACCESS_SECRET)) fail('JWT_ACCESS_SECRET', 'Set a real JWT_ACCESS_SECRET');
  });

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || 'env'}: ${i.message}`);
    // Logger depends on env, so print directly and stop: never boot with a bad config.
    process.stderr.write(`Invalid environment configuration:\n${lines.join('\n')}\n`);
    process.exit(1);
  }
  const env = parsed.data;
  return {
    ...env,
    isProd: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  };
}

export const env = load();
export type Env = typeof env;
