type Entry = { value: unknown; expires: number };

const store = new Map<string, Entry>();
const MAX = 500;

export function cacheGet<T>(key: string): T | null {
  const hit = store.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    store.delete(key);
    return null;
  }
  return hit.value as T;
}

export function cacheSet(key: string, value: unknown, ttlMs: number): void {
  if (store.size > MAX) {
    const now = Date.now();
    for (const [k, v] of store) {
      if (v.expires < now) store.delete(k);
    }
    if (store.size > MAX) store.clear();
  }
  store.set(key, { value, expires: Date.now() + ttlMs });
}
