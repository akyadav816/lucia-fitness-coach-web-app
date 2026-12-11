#!/usr/bin/env node
/**
 * The web app and the Android app share their core logic: the data models, the
 * rule-based plan engine, the food and exercise content, the offline-first sync
 * (CoachState) and the analytics queue. These files are plain TypeScript with no
 * React Native imports, so they are copied unchanged from the Android app
 * (`app/src` of the Lucia app repository) instead of being rewritten.
 *
 *   npm run sync-core     copy the files from the app into src/
 *   npm run check-core    fail if any copy differs (run before committing)
 *
 * The app's location: LUCIA_APP_SRC, default ../Fitness-Health-App-React-Native/app/src.
 * Edit these files in the app, then sync; never edit the copies here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appSrc = path.resolve(root, process.env.LUCIA_APP_SRC ?? '../Fitness-Health-App-React-Native/app/src');

export const SHARED = [
  'models/logs.ts',
  'models/plan.ts',
  'models/profile.ts',
  'engine/planEngine.ts',
  'engine/fasting.ts',
  'engine/safety.ts',
  'content/exercises.ts',
  'content/meals.ts',
  'state/coach.ts',
  'state/draft.ts',
  'services/analytics.ts',
  'services/healthService.ts',
  'services/subscriptionText.ts',
  '__tests__/planEngine.test.ts',
];

const check = process.argv.includes('--check');

if (!fs.existsSync(appSrc)) {
  console.log(`Lucia app not found at ${appSrc}; set LUCIA_APP_SRC. Skipped.`);
  process.exit(0);
}

let differ = 0;
for (const rel of SHARED) {
  const from = path.join(appSrc, rel);
  const to = path.join(root, 'src', rel);
  const want = fs.readFileSync(from, 'utf8');
  const have = fs.existsSync(to) ? fs.readFileSync(to, 'utf8') : null;
  if (want === have) continue;
  if (check) {
    console.error(`differs from the app: src/${rel}`);
    differ++;
  } else {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, want);
    console.log(`updated src/${rel}`);
  }
}
if (check && differ) {
  console.error(`${differ} shared file(s) out of date. Run: npm run sync-core`);
  process.exit(1);
}
console.log(check ? 'Shared core is in sync with the app.' : 'Shared core synced.');
