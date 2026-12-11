/**
 * The app-wide state objects and the React hooks that re-render a component
 * when they change.
 */
import { useSyncExternalStore } from 'react';

import { api } from '../services/api';
import { Billing } from '../services/billing';
import { noHealth } from '../services/healthService';
import { browserStorage } from '../services/storage';
import { CoachState } from './coach';

/** Steps can't be read from a browser: the web app logs them by hand, and the
 * Android app's Health Connect steps arrive through the account. */
export const coach = new CoachState(api, browserStorage, noHealth);
export const billing = new Billing(api);

/** The coach state; the component re-renders on every change. */
export function useCoach(): CoachState {
  useSyncExternalStore(coach.subscribe, () => coach.revision);
  return coach;
}

/** The subscription state; the component re-renders on every change. */
export function useBilling(): Billing {
  useSyncExternalStore(billing.subscribe, () => billing.revision);
  return billing;
}
