/**
 * The user's Appearance choice (Light / Dark / Auto), saved in this browser.
 * Dark is the default, like the Android app; Auto follows the device setting.
 * The chosen scheme is applied as `data-theme` on <html>, which switches the
 * CSS colour variables (styles/theme.css).
 */
export type AppearanceMode = 'light' | 'dark' | 'system';
const KEY = 'lucia:theme_mode';

const systemDark = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : true;

class Appearance {
  mode: AppearanceMode = 'dark';
  /** The scheme in effect right now. */
  dark = true;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  load(): void {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') this.mode = saved;
    } catch {
      // Keep the default.
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.apply());
    }
    this.apply();
  }

  set(mode: AppearanceMode): void {
    this.mode = mode;
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      // Applies for this session only.
    }
    this.apply();
  }

  private apply() {
    this.dark = this.mode === 'dark' || (this.mode === 'system' && systemDark());
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = this.dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', this.dark ? '#121212' : '#FFFFFF');
    }
    for (const fn of this.listeners) fn();
  }
}

export const appearance = new Appearance();
