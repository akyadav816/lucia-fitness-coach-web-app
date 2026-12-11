/**
 * Local persistence (the browser's localStorage). The coach record is kept in
 * the browser after every change so the app works offline; the server copy is
 * the account's source of truth, and everything here is removed on sign-out.
 * Sign-in tokens are NOT stored here (see api.ts).
 */

export interface KeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

const PREFIX = 'lucia:';

export const browserStorage: KeyValue = {
  get: async (k) => {
    try {
      return localStorage.getItem(PREFIX + k);
    } catch {
      return null; // storage blocked (private mode, policy)
    }
  },
  set: async (k, v) => {
    try {
      localStorage.setItem(PREFIX + k, v);
    } catch {
      // Full or blocked: the app still works for this session.
    }
  },
  remove: async (k) => {
    try {
      localStorage.removeItem(PREFIX + k);
    } catch {
      // Ignore.
    }
  },
  clear: async () => {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
    } catch {
      // Ignore.
    }
  },
};

/** In-memory store for tests. */
export function memoryStorage(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => {
      data.set(k, v);
    },
    remove: async (k) => {
      data.delete(k);
    },
    clear: async () => data.clear(),
  };
}

export async function loadJson<T>(kv: KeyValue, key: string): Promise<T | null> {
  try {
    const raw = await kv.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export const saveJson = (kv: KeyValue, key: string, value: unknown) => kv.set(key, JSON.stringify(value));
