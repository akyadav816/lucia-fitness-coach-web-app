/**
 * Build-time settings (VITE_* variables, inlined by Vite; set them in .env or
 * the hosting provider's build settings). Nothing here is secret.
 *
 * - VITE_API_BASE_URL: the Lucia API. Default "/api": the same origin, proxied
 *   to the API by the dev server (vite.config.ts) or your reverse proxy.
 * - VITE_MEDIA_BASE_URL: the CDN with exercise demo videos. Default in
 *   development: the dev API's /media folder; in production builds: none.
 */

export const APP_VERSION = '1.0.0-web';

export function apiBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
}

export function mediaBaseUrl(): string {
  const set = import.meta.env.VITE_MEDIA_BASE_URL;
  if (set) return set.replace(/\/$/, '');
  return import.meta.env.DEV ? `${apiBaseUrl()}/media` : '';
}
