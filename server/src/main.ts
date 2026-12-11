/**
 * API server entry point: `npm run dev` (watch) or `npm start`.
 * Reads server/.env, applies pending database migrations, then listens.
 */
import 'dotenv/config';

import { buildApp } from './app';
import { configure } from './config';
import { connect, migrateDatabase } from './db/client';

const s = configure();
await migrateDatabase(s.DATABASE_URL);
const { db, close } = connect(s.DATABASE_URL);
const app = await buildApp({
  db,
  logger: s.ENV === 'prod' ? true : { level: 'info', transport: undefined },
});

if (s.TEST_MODE) app.log.warn('TEST MODE: test numbers, mock coach, simulated calls and fake billing are on');

const shutdown = async () => {
  await app.close();
  await close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: s.PORT, host: s.HOST });
