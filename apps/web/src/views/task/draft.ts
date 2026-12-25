import type { FileRef } from '@dumpit/shared';
import { getClient } from '../../lib/session.ts';
import { readLocal, writeLocal } from '../../lib/store.ts';
import type { TaskFields } from './logic.ts';

/** What was typed but not saved, on this device. `add` for new tasks, else the id of the edited task. */
export interface Draft { text: string; description: string; ignored: string[]; set: Partial<TaskFields>; files: FileRef[] }
export const DRAFT_KEY = 'dumpit.draft'; // removed by `logout`
interface Stored { user_id: string; drafts: Record<string, Draft> }

function read(): Stored {
  const { user_id } = getClient();
  const stored = readLocal<Stored | null>(DRAFT_KEY, null);
  return stored?.user_id === user_id ? stored : { user_id, drafts: {} };
}
export const loadDraft = (key: string): Draft | undefined => read().drafts[key];
export function saveDraft(key: string, draft: Draft | null): void {
  const stored = read();
  if (!draft && !(key in stored.drafts)) return;
  const { [key]: _, ...others } = stored.drafts;
  const recent = Object.entries(others).slice(-4);
  writeLocal(DRAFT_KEY, { ...stored, drafts: Object.fromEntries(draft ? [...recent, [key, draft]] : recent) });
}
/** Two editors at once must not overwrite the draft of each other. */
export const inUse = new Set<string>();
