/**
 * Local MongoDB without Docker: downloads a mongod binary once (cached) and
 * runs it on 127.0.0.1:27017 with data persisted in backend/.data/mongo.
 * Stop with Ctrl+C. If you have Docker, `docker compose up mongo` works too.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

const dbPath = resolve('.data/mongo');
mkdirSync(dbPath, { recursive: true });

const server = await MongoMemoryServer.create({
  instance: {
    port: Number(process.env.MONGO_PORT ?? 27017),
    ip: '127.0.0.1',
    dbPath,
    storageEngine: 'wiredTiger',
  },
});

console.log(`\n  MongoDB ready at ${server.getUri()}  (data: ${dbPath})\n  Press Ctrl+C to stop.\n`);

const stop = async () => {
  await server.stop({ doCleanup: false, force: false });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
