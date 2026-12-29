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

    // Files: `local` keeps bytes on disk (dev, single server); `s3` for production.
    FILE_STORAGE: z.enum(['local', 's3']).default('local'),
    FILE_STORAGE_DIR: z.string().min(1).optional(),
    FILE_MAX_SIZE_MB: z.coerce.number().int().min(1).max(500).default(25),
    S3_BUCKET: z.string().min(3).optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    /** S3-compatible endpoint (MinIO, Cloudflare R2, …). Leave empty for AWS. */
    S3_ENDPOINT: z.url().optional(),
    S3_FORCE_PATH_STYLE: boolString.default(false),
    /** Optional: without them the AWS SDK uses its default chain (IAM role, env, profile). */
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_KEY_PREFIX: z
      .string()
      .regex(/^[A-Za-z0-9_\-/]*$/, 'S3_KEY_PREFIX may only contain letters, digits, - _ /')
      .default(''),
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.FILE_STORAGE === 's3' && !env.S3_BUCKET)
      fail('S3_BUCKET', 'S3_BUCKET is required when FILE_STORAGE=s3');
    if (Boolean(env.S3_ACCESS_KEY_ID) !== Boolean(env.S3_SECRET_ACCESS_KEY)) {
      fail('S3_SECRET_ACCESS_KEY', 'Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither');
    }
    if (env.NODE_ENV !== 'production') return;
    if (!env.REDIS_URL)
      fail('REDIS_URL', 'REDIS_URL is required in production (shared rate limits and caches)');
    if (!env.ENCRYPTION_KEY) fail('ENCRYPTION_KEY', 'ENCRYPTION_KEY is required in production');
    if (env.COOKIE_SECURE === false) fail('COOKIE_SECURE', 'COOKIE_SECURE cannot be false in production');
    if (!env.APP_URL.startsWith('https://')) fail('APP_URL', 'APP_URL must use https in production');
    if (/change-me/i.test(env.JWT_ACCESS_SECRET)) fail('JWT_ACCESS_SECRET', 'Set a real JWT_ACCESS_SECRET');
    // Local disk only works on one server with a persistent volume: make that a deliberate choice.
    if (env.FILE_STORAGE === 'local' && !env.FILE_STORAGE_DIR) {
      fail(
        'FILE_STORAGE_DIR',
        'Set FILE_STORAGE_DIR (a persistent volume) or use FILE_STORAGE=s3 in production',
      );
    }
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
    maxFileBytes: env.FILE_MAX_SIZE_MB * 1024 * 1024,
  };
}

export const env = load();
export type Env = typeof env;
