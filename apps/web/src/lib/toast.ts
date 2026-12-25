import { createValue } from './store.ts';

export interface Toast {
  id: number; text: string; kind: 'info' | 'error';
  action?: { label: string; run(): void };
  undo?: boolean; // also reachable with Ctrl+Z while visible
}
export const toasts = createValue<Toast[]>([]);
let next = 1;

export function dismissToast(id: number): void { toasts.set(toasts.get().filter((x) => x.id !== id)); }
/** Newest last; at most three are visible. */
export function toast(text: string, options: Partial<Omit<Toast, 'id' | 'text'>> = {}): number {
  const id = next++;
  const added: Toast = { id, text, kind: 'info', ...options };
  toasts.set([...toasts.get(), added].slice(-3));
  return id;
}
/** Undoes the newest visible action. False when there is none. */
export function undoLast(): boolean {
  const last = toasts.get().findLast((x) => x.undo);
  if (!last) return false;
  dismissToast(last.id);
  last.action?.run();
  return true;
}
