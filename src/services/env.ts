/**
 * Build-time settings (VITE_* variables, inlined by Vite; set them in .env or
 * the hosting provider's build settings). Nothing here is secret.
 *
 * - VITE_API_BASE_URL: the Lucia API. Default "/api": the same origin, proxied
 *   to the API by the dev server (vite.config.ts) or your reverse proxy.
 * - VITE_MEDIA_BASE_URL: the CDN with exercise demo videos. Default in
 *   development: the dev API's /media folder; in production builds: none.
 * - VITE_PRIVACY_URL, VITE_TERMS_URL: the published privacy policy and terms.
 *   Linked from the consent page and the welcome page footer when set.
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

/** Published legal pages (empty until they are set at build time). */
export const legalUrls = () => ({
  privacy: (import.meta.env.VITE_PRIVACY_URL as string | undefined) || '',
  terms: (import.meta.env.VITE_TERMS_URL as string | undefined) || '',
});
