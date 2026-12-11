/**
 * Closed-test metrics in the terminal:
 *   npm run metrics            # last 30 days
 *   npm run metrics -- --days 7
 */
import 'dotenv/config';

import { configure } from '../config';
import { connect } from '../db/client';
import { computeMetrics } from '../metrics';

const i = process.argv.indexOf('--days');
const days = i > 0 ? Number(process.argv[i + 1]) : 30;
const { db, close } = connect(configure().DATABASE_URL);
try {
  console.log(JSON.stringify(await computeMetrics(db, days), null, 2));
} finally {
  await close();
}
