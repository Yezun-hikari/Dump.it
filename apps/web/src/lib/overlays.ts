import type { ID } from '@dumpit/shared';
import { createValue } from './store.ts';
import type { QuickAddPrefill } from './router.ts';
import type { SharePayload } from './platform.ts';

/** Dialogs that can be opened from anywhere. The components are registered in views/index.tsx. */
export interface Overlays {
  quick_add: { prefill?: QuickAddPrefill; share?: SharePayload; project_id?: ID; section_id?: ID; ramble?: boolean };
  share_comment: { share: SharePayload };
  search: { commands?: boolean }; // true = command menu
  shortcuts: object;
  print: object;
  sync_failed: object;
  status: object;
  project: { id?: ID; parent_id?: ID; workspace_id?: ID; folder_id?: ID };
  name: { kind: 'folder' | 'workspace'; id?: ID; workspace_id?: ID };
  project_share: { id: ID };
  project_move: { id: ID };
  project_address: { kind: 'mail' | 'feed'; value: string };
  project_import: { id: ID };
  project_export: { id: ID };
  template_save: { project_id: ID };
  label: { id?: ID; name?: string };
  github_new: { repo?: string };
  filter: { id?: ID; workspace_id?: ID; query?: string };
}
export type OverlayName = keyof Overlays;
type Open = { [K in OverlayName]: { name: K; props: Overlays[K]; key: number } }[OverlayName];

export const overlay = createValue<Open | null>(null);
let key = 0;
/** Replaces an open one: two of them at once are never needed. */
export function openOverlay<K extends OverlayName>(name: K, props: Overlays[K] = {} as Overlays[K]): void {
  overlay.set({ name, props, key: ++key } as Open);
}
export const closeOverlay = () => overlay.set(null);
