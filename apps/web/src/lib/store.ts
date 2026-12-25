import { useSyncExternalStore } from 'react';

/** Minimal observable value for state that lives outside React. */
export interface Value<T> {
  get(): T;
  set(next: T): void;
  subscribe(listener: () => void): () => void;
  use(): T;
}

export function createValue<T>(initial: T): Value<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  const store: Value<T> = {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const l of [...listeners]) l();
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    use: () => useSyncExternalStore(store.subscribe, store.get),
  };
  return store;
}

/** localStorage can be blocked or full; device preferences are never worth a crash. */
export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
export function writeLocal(key: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* see readLocal */ }
}

/** A device preference: observable, kept in localStorage, shared between tabs. */
export function localValue<T>(key: string, fallback: T): Value<T> {
  const v = createValue(readLocal(key, fallback));
  v.subscribe(() => writeLocal(key, v.get()));
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => { if (e.key === key) v.set(readLocal(key, fallback)); });
  }
  return v;
}
