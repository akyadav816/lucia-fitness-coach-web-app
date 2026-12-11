/**
 * Brand constants, shared wording and the colour palette (same values as the
 * Android app). Colours reach the page as CSS variables (styles/theme.css);
 * components use `var(--primary)` etc., and this file is the reference.
 *
 * Warm saffron for actions and highlights, sky blue as the calm second colour
 * (water, fasting, information). Dark is the default.
 */
import { useSyncExternalStore } from 'react';

import { appearance } from './services/appearance';

/** `APP_NAME` is the short name; `APP_FULL_NAME` the full product name;
 * `COACH_NAME` the coach persona users talk to. */
export const APP_NAME = 'Lucia';
export const APP_TAGLINE = 'AI Health And Fitness Coach';
export const APP_FULL_NAME = `${APP_NAME}: ${APP_TAGLINE}`;
export const COACH_NAME = 'Lucia';
export const PRICE_MONTHLY = 499;

export const Brand = {
  saffron: '#E8613C',
  /** White text on it is 5.5:1 (WCAG AA). */
  saffronDeep: '#B8401C',
  sunrise: '#F59E42',
  sky: '#3A7BD5',
  gradient: 'linear-gradient(135deg, #E8613C 0%, #F59E42 100%)',
  danger: '#D93025',
};

/** True when the dark scheme is in effect; re-renders on change. */
export function useDark(): boolean {
  return useSyncExternalStore(appearance.subscribe, () => appearance.dark);
}
