/** Apply pending database migrations (server/drizzle/): `npm run db:migrate`. */
import 'dotenv/config';

import { configure } from '../config';
import { migrateDatabase } from '../db/client';

await migrateDatabase(configure().DATABASE_URL);
console.log('Database is up to date.');
