/** What the app needs from a health data source (Health Connect on Android). */

export type HealthStatus = 'unavailable' | 'needsInstall' | 'notGranted' | 'granted';

export interface HealthService {
  status(): Promise<HealthStatus>;
  install(): Promise<void>;
  requestAccess(): Promise<boolean>;
  /** Total steps on that calendar day, or null if unavailable. */
  stepsOn(day: Date): Promise<number | null>;
}

/** For tests and platforms without Health Connect. */
export const noHealth: HealthService = {
  status: async () => 'unavailable',
  install: async () => {},
  requestAccess: async () => false,
  stepsOn: async () => null,
};
