import { useMemo, useState } from 'react';
import { COLORS, LIMITS, type Folder, type ID, type Project } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { dispatch } from '../lib/hooks.ts';
import { Icon, projectIcon } from '../ui/index.ts';
import { dragData, INDENT, useDragKind, type DragData } from './dnd.tsx';
import { dropChanges, find, flatten, height, isFolder, landing, type Landing, type Node, type Row } from './tree.ts';

type Item = Project | Folder;
/** Drag and drop in a tree: the visible rows, and for the dragged one the depth where it would land. */
function useTreeDrag<T extends Item>(kind: string, tree: Node<T>[], { maxLevels, levels = height, holds, onDrop }: {
  maxLevels: number; levels?(node: Node<T>): number; holds?(item: T): boolean; onDrop(changes: ReturnType<typeof dropChanges>): void;
}): (Row<T> & { shown: number })[] {
  const [drag, setDrag] = useState<{ id: ID; target: Landing<T> | null } | null>(null);
  const rows = useMemo(() => flatten(tree, drag?.id), [tree, drag?.id]);
  const land = (active: DragData, over: DragData | undefined, x: number): Landing<T> | null => {
    const node = find(tree, active.id);
    if (!node || over?.kind !== kind) return null;
    const now = flatten(tree, active.id);
    return now.some((r) => r.id === over.id) ? landing(now, active.id, over.id, Math.round(x / INDENT), levels(node), maxLevels, holds) : null;
  };
  useDragKind(kind, {
    accepts: (target) => target.kind === kind,
    overlay: (a) => {
      const item = find(tree, a.id)?.item;
      return item && <div className="nav-row floating">{isFolder(item) ? <Icon name="folder" /> : <Icon name={projectIcon(item.icon)} color={COLORS[item.color]} />}<span className="nav-title">{item.name}</span></div>;
    },
    onStart: (e) => setDrag({ id: dragData(e.active)!.id, target: null }),
    onMove: (e) => {
      const target = land(dragData(e.active)!, dragData(e.over), e.delta.x);
      setDrag((d) => (d && (d.target?.depth !== target?.depth || d.target?.parent_id !== target?.parent_id) ? { ...d, target } : d));
    },
    onEnd: (e) => {
      setDrag(null);
      const active = dragData(e.active)!;
      const target = land(active, dragData(e.over), e.delta.x);
      const changes = target ? dropChanges(tree, active.id, target) : [];
      if (changes.length) onDrop(changes);
    },
    onCancel: () => setDrag(null),
  });
  return rows.map((r) => ({ ...r, shown: (drag?.id === r.id ? drag.target?.depth : undefined) ?? r.depth }));
}

export const usePersonalDrag = (kind: string, tree: Node[]) => useTreeDrag(kind, tree, {
  maxLevels: LIMITS.max_project_depth,
  onDrop: (changes) => { dispatch(changes.map((args) => ({ type: 'project_pref_update', args })), { toast: t('shell.project_moved') }); },
});
/** Folders hold projects and nothing else. */
export const useTeamDrag = (kind: string, tree: Node<Item>[]) => useTreeDrag(kind, tree, {
  maxLevels: 2, levels: (n) => (isFolder(n.item) ? 2 : 1), holds: isFolder,
  onDrop: (changes) => {
    dispatch(changes.map(({ id, parent_id, order_key }) => (isFolder(find(tree, id)!.item)
      ? { type: 'folder_update', args: { id, order_key } }
      : { type: 'project_update', args: { id, order_key, ...(parent_id !== undefined && { folder_id: parent_id }) } })), { toast: t('shell.project_moved') });
  },
});
