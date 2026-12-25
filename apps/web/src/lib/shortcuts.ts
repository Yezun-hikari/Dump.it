import { createContext, useContext, useEffect, useRef } from 'react';
import { modalDepth } from './layers.ts';

/**
 * Central table. Keys: "Q", "Shift+Q", "Ctrl+K" (Cmd on a Mac), "Alt+P", "G T" (sequence).
 * Several ids may share a key: the handler registered last wins; returning false passes the key on.
 */
export const SHORTCUTS = {
  quick_add: { group: 'general', keys: ['Q'] },
  ramble: { group: 'general', keys: ['Shift+Q'] },
  new_project: { group: 'general', keys: ['Alt+P'] },
  search: { group: 'general', keys: ['/', 'F'] },
  command_menu: { group: 'general', keys: ['Ctrl+K'] },
  undo: { group: 'general', keys: ['Ctrl+Z'] },
  toggle_sidebar: { group: 'general', keys: ['M'] },
  show_shortcuts: { group: 'general', keys: ['?'] },
  print: { group: 'general', keys: ['Ctrl+P'] },
  collapse_all: { group: 'general', keys: ['Ctrl+Alt+0'] },
  collapse_view: { group: 'general', keys: ['Ctrl+Alt+T'] },
  copy_link: { group: 'general', keys: ['Ctrl+Shift+C'] },
  focus_sidebar: { group: 'general', keys: ['F6'] },

  focus_up: { group: 'navigation', keys: ['K', 'ArrowUp'] },
  focus_down: { group: 'navigation', keys: ['J', 'ArrowDown'] },
  focus_left: { group: 'navigation', keys: ['ArrowLeft'] },
  focus_right: { group: 'navigation', keys: ['ArrowRight'] },
  go_home: { group: 'navigation', keys: ['H', 'G H'] },
  go_inbox: { group: 'navigation', keys: ['G I'] },
  go_today: { group: 'navigation', keys: ['G T'] },
  go_upcoming: { group: 'navigation', keys: ['G U'] },
  go_label: { group: 'navigation', keys: ['G L'] },
  go_filters_labels: { group: 'navigation', keys: ['G V'] },
  go_project: { group: 'navigation', keys: ['G P'] },
  go_section: { group: 'navigation', keys: ['G /'] },
  go_reporting: { group: 'navigation', keys: ['G A'] },
  open_settings: { group: 'navigation', keys: ['O S'] },
  open_theme: { group: 'navigation', keys: ['O T'] },
  open_productivity: { group: 'navigation', keys: ['O P'] },
  open_notifications: { group: 'navigation', keys: ['O N'] },
  open_help: { group: 'navigation', keys: ['O H'] },
  open_profile_menu: { group: 'navigation', keys: ['O U'] },
  open_in_project: { group: 'navigation', keys: ['Shift+G'] },

  add_bottom: { group: 'create', keys: ['A'] },
  add_top: { group: 'create', keys: ['Shift+A'] },

  complete: { group: 'task', keys: ['E'] },
  open_task: { group: 'task', keys: ['Enter'] },
  edit_task: { group: 'task', keys: ['Ctrl+E'] },
  set_date: { group: 'task', keys: ['T'] },
  remove_date: { group: 'task', keys: ['Shift+T'] },
  set_deadline: { group: 'task', keys: ['D'] },
  remove_deadline: { group: 'task', keys: ['Shift+D'] },
  priority_1: { group: 'task', keys: ['1'] },
  priority_2: { group: 'task', keys: ['2'] },
  priority_3: { group: 'task', keys: ['3'] },
  priority_4: { group: 'task', keys: ['4'] },
  priority_menu: { group: 'task', keys: ['Y'] },
  comment: { group: 'task', keys: ['C'] },
  set_labels: { group: 'task', keys: ['L'] },
  assign: { group: 'task', keys: ['Shift+R'] },
  move_to: { group: 'task', keys: ['V'] },
  more_actions: { group: 'task', keys: ['.'] },
  select_task: { group: 'task', keys: ['X'] },
  focus_selection_bar: { group: 'task', keys: [','] },
  delete_task: { group: 'task', keys: ['Shift+Delete'] },
  // Bracket keys need AltGr on many layouts, therefore the second binding.
  indent: { group: 'task', keys: ['Ctrl+]', 'Alt+Shift+ArrowRight'] },
  outdent: { group: 'task', keys: ['Ctrl+[', 'Alt+Shift+ArrowLeft'] },
  toggle_subtasks: { group: 'task', keys: ['Shift+E'] },

  cycle_layout: { group: 'view', keys: ['Shift+V'] },
  add_section: { group: 'view', keys: ['S'] },
  share_project: { group: 'view', keys: ['Shift+S'] },
  sort_date: { group: 'view', keys: ['D'] },
  sort_priority: { group: 'view', keys: ['P'] },
  sort_name: { group: 'view', keys: ['N'] },
  sort_assignee: { group: 'view', keys: ['R'] },
  project_actions: { group: 'view', keys: ['W'] },
  toggle_insights: { group: 'view', keys: ['I'] },
  project_comments: { group: 'view', keys: ['C'] },
  calendar_today: { group: 'view', keys: ['T', 'Shift+Alt+Y'] },
  calendar_next: { group: 'view', keys: ['Shift+ArrowRight'] },
  calendar_previous: { group: 'view', keys: ['Shift+ArrowLeft'] },
} as const satisfies Record<string, { group: 'general' | 'navigation' | 'create' | 'task' | 'view'; keys: readonly string[] }>;
export type ShortcutId = keyof typeof SHORTCUTS;

const isLetter = (key: string) => /^[a-z]$/.test(key);

/** All notations under which an event may be listed in the table. */
export function eventKeys(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string[] {
  const keys = new Set<string>();
  const add = (key: string, shift: boolean) => {
    keys.add([(e.ctrlKey || e.metaKey) && 'ctrl', e.altKey && 'alt', shift && 'shift', key].filter(Boolean).join('+'));
  };
  const key = e.key === ' ' ? 'space' : e.key.toLowerCase();
  // Shift only helps to type characters such as "?" or, on a German keyboard, "/".
  add(key, e.shiftKey && (key.length > 1 || isLetter(key)));
  // Alt (Mac) and Ctrl+Alt (= AltGr) turn a letter or digit into another character.
  if (e.altKey) {
    const physical = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1];
    if (physical && !isLetter(key)) add(physical.toLowerCase(), e.shiftKey);
  }
  return [...keys];
}
function normalize(combo: string): string {
  const parts = combo.toLowerCase().split('+');
  const key = parts.pop()!;
  return [...['ctrl', 'alt', 'shift'].filter((m) => parts.includes(m)), key].join('+');
}

const BY_KEYS = new Map<string, ShortcutId[]>();
const PREFIXES = new Set<string>();
for (const [id, { keys }] of Object.entries(SHORTCUTS)) {
  for (const k of keys) {
    const steps = k.split(' ').map(normalize);
    const full = steps.join(' ');
    BY_KEYS.set(full, [...(BY_KEYS.get(full) ?? []), id as ShortcutId]);
    if (steps.length > 1) PREFIXES.add(steps[0]!);
  }
}

type Handler = (e: KeyboardEvent) => void | boolean;
interface Registration { id: ShortcutId; depth: number; run: Handler }
const registrations: Registration[] = [];

/** Runs the newest matching handler of the current layer. Exported for tests. */
export function runShortcut(combo: string, e: KeyboardEvent, depth: number): boolean {
  const ids: readonly ShortcutId[] = BY_KEYS.get(combo) ?? [];
  for (const r of registrations.toReversed()) {
    if (!ids.includes(r.id) || (r.depth !== depth && r.id !== 'undo')) continue;
    if (r.run(e) !== false) return true;
  }
  return false;
}
/** For the command menu: what the page behind the dialogs can do right now, and doing it. */
export const availableShortcuts = () => new Set(registrations.filter((r) => r.depth === 0).map((r) => r.id));
export const triggerShortcut = (id: ShortcutId): boolean =>
  registrations.toReversed().some((r) => r.id === id && r.depth === 0 && r.run(new KeyboardEvent('keydown')) !== false);
export function register(id: ShortcutId, run: Handler, depth = 0): () => void {
  const entry: Registration = { id, depth, run };
  registrations.push(entry);
  return () => { registrations.splice(registrations.indexOf(entry), 1); };
}

/** Depth of the surrounding modal dialog, provided by ui/Dialog. */
export const LayerDepth = createContext(0);

/** Active while the component is mounted and `enabled`. Handlers inside a dialog replace those of the page behind it. */
export function useShortcut(id: ShortcutId, handler: Handler, enabled = true): void {
  const depth = useContext(LayerDepth);
  const latest = useRef(handler);
  useEffect(() => { latest.current = handler; });
  useEffect(() => (enabled ? register(id, (e) => latest.current(e), depth) : undefined), [id, enabled, depth]);
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && !!target.closest('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select, [contenteditable=""], [contenteditable=true]');
}

let prefix = '';
let prefixTimer: ReturnType<typeof setTimeout>;

/** One listener for the whole app, installed by the shell. */
export function listenForShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || document.body.dataset.dragging) return;
    if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return;
    if (isTyping(e.target)) return;
    // Enter and arrows belong to the focused control.
    const control = (e.target as Element).closest?.('button, a[href], [role=menu], [role=listbox], [role=tablist], [role=separator], summary');
    if (control && (e.key === 'Enter' || (e.key.startsWith('Arrow') && !control.matches('a[href], button')))) return;
    const keys = eventKeys(e);
    const depth = modalDepth();
    const before = prefix;
    prefix = '';
    clearTimeout(prefixTimer);
    if (before) {
      if (keys.some((k) => runShortcut(`${before} ${k}`, e, depth))) e.preventDefault();
      return;
    }
    if (keys.some((k) => runShortcut(k, e, depth))) return e.preventDefault();
    const start = depth === 0 && keys.find((k) => PREFIXES.has(k));
    if (start) {
      prefix = start;
      prefixTimer = setTimeout(() => { prefix = ''; }, 1500);
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
const SYMBOLS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
/** For display: a list of steps, each a list of key caps. */
export function keyCaps(keys: string, names: { ctrl: string; shift: string; delete: string }): string[][] {
  return keys.split(' ').map((step) => step.split('+').map((k) => {
    if (k === 'Ctrl') return MAC ? '⌘' : names.ctrl;
    if (k === 'Alt') return MAC ? '⌥' : 'Alt';
    if (k === 'Shift') return names.shift;
    if (k === 'Delete') return names.delete;
    return SYMBOLS[k] ?? k;
  }));
}
