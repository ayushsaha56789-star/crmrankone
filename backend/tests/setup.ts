import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, inject } from 'vitest';

// Must be set before any app module reads the environment.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://placeholder/overridden-in-beforeAll';
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('base64url');
process.env.APP_URL = 'http://localhost:5173';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.RATE_LIMIT = 'off';
// Uploaded bytes go to a throw-away directory per test file.
const uploadDir = path.join(os.tmpdir(), `rankone-test-uploads-${randomBytes(4).toString('hex')}`);
process.env.FILE_STORAGE_DIR = uploadDir;
process.env.FILE_MAX_SIZE_MB = '1';

beforeAll(async () => {
  const mongoose = (await import('mongoose')).default;
  await import('../src/app.js');
  const { connectDatabase } = await import('../src/db/connect.js');
  const dbName = `rankone-test-${randomBytes(4).toString('hex')}`;
  await connectDatabase(`${inject('mongoUri')}${dbName}`);
  // Build indexes up front: uniqueness tests depend on them.
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
});

afterAll(async () => {
  const mongoose = (await import('mongoose')).default;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await rm(uploadDir, { recursive: true, force: true });
});
