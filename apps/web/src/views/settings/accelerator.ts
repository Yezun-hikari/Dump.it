import { MAC } from '../../lib/shortcuts.ts';

const NAMED: Record<string, string> = {
  Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
};

/** Electron notation of a key press ("CommandOrControl+Shift+A"), or null when it cannot be a global shortcut. */
export function accelerator(e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, mac = MAC): string | null {
  // `key` for letters, because keyboards place them differently; Alt can replace it by a special character.
  const letter = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : /^Key([A-Z])$/.exec(e.code)?.[1];
  const name = letter ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? (/^F([1-9]|1\d|2[0-4])$/.test(e.code) ? e.code : NAMED[e.code]);
  if (!name) return null;
  const main = [...(mac ? [e.metaKey && 'Command', e.ctrlKey && 'Control'] : [(e.ctrlKey || e.metaKey) && 'CommandOrControl']), e.altKey && 'Alt'].filter(Boolean);
  if (!main.length && !/^F\d/.test(name)) return null; // a plain letter would be lost to every other program
  return [...main, e.shiftKey && 'Shift', name].filter(Boolean).join('+');
}
