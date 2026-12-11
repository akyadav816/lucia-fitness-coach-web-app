/**
 * Start-up and background behaviour, driven by sign-in state:
 * - theme, crash reports and usage events (services/analytics.ts);
 * - load the coach record from this browser, then sync with the account;
 * - once signed in: load the subscription;
 * - back on the tab: push anything still waiting, pull changes made on the
 *   phone (steps from Health Connect, a plan Lucia changed), refresh the
 *   subscription;
 * - signing out in one tab signs out every tab of this browser.
 */
import { analytics } from '../services/analytics';
import { SESSION_FLAG, api } from '../services/api';
import { appearance } from '../services/appearance';
import { browserStorage } from '../services/storage';
import { billing, coach } from './hooks';

let started = false;

export async function startApp(): Promise<void> {
  if (started) return;
  started = true;

  appearance.load();
  window.addEventListener('error', (e) => analytics.trackError(e.error ?? e.message, 'js'));
  window.addEventListener('unhandledrejection', (e) => analytics.trackError(e.reason, 'promise'));
  await analytics.init(api, browserStorage);
  analytics.track('app_open');

  let billingLoaded = false;
  const onState = () => {
    if (!coach.loaded) return;
    if (!coach.signedIn) {
      if (billingLoaded) billing.signedOut();
      billingLoaded = false;
      return;
    }
    billing.phone = coach.phone;
    if (!billingLoaded) {
      billingLoaded = true;
      void billing.refresh();
    }
  };
  coach.subscribe(onState);

  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      void analytics.flush();
      return;
    }
    if (!coach.signedIn) return;
    if (coach.hasPendingSync) void coach.syncNow();
    // Away for a while: changes may have been made on the phone.
    if (Date.now() - hiddenAt > 60_000) {
      void coach.pullFromServer();
      void billing.refresh();
    }
  });
  window.addEventListener('online', () => {
    if (coach.signedIn && coach.hasPendingSync) void coach.syncNow();
  });
  // Another tab signed out (the session flag was removed): sign out here too.
  window.addEventListener('storage', (e) => {
    if (e.key === SESSION_FLAG && e.newValue === null && coach.signedIn) void coach.signOut();
  });

  await coach.load();
  onState();
}
