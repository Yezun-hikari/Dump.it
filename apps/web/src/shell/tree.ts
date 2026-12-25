import type { Folder, Project, ProjectPref } from '@dumpit/shared';
import { byOrder, placeKeys } from '../lib/order.ts';
import { sortTeam, type TeamSort } from '../lib/teamSort.ts';

export interface Node<T = Project> { id: string; order_key: string; parent_id: string | null; is_collapsed: boolean; item: T; children: Node<T>[] }
export interface Row<T = Project> extends Omit<Node<T>, 'children'> { depth: number; has_children: boolean }

/** Personal projects as a tree. A project whose parent is missing or archived appears at the top level. */
export function buildTree(projects: Project[], prefs: ProjectPref[]): Node[] {
  const pref = new Map(prefs.map((p) => [p.project_id, p]));
  const nodes = new Map<string, Node>();
  for (const project of projects) {
    const p = pref.get(project.id);
    if (project.is_inbox || project.workspace_id || project.is_archived || p?.is_archived) continue;
    nodes.set(project.id, { id: project.id, order_key: p?.order_key ?? project.order_key, parent_id: p?.parent_id ?? null, is_collapsed: p?.is_collapsed ?? false, item: project, children: [] });
  }
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.parent_id === null ? undefined : nodes.get(node.parent_id);
    if (!parent) node.parent_id = null;
    (parent?.children ?? roots).push(node);
  }
  const sort = (list: Node[]) => { list.sort(byOrder); for (const n of list) sort(n.children); };
  sort(roots);
  return roots;
}

export const isFolder = (item: Project | Folder): item is Folder => !('is_inbox' in item);
/** Folders and projects of a team. `closed`: ids of the folders that are shut. */
export function buildTeam(projects: Project[], folders: Folder[], closed: string[], sort: TeamSort): Node<Project | Folder>[] {
  const node = (item: Project | Folder, parent_id: string | null = null): Node<Project | Folder> => ({
    id: item.id, order_key: item.order_key, parent_id, item, is_collapsed: closed.includes(item.id),
    children: isFolder(item) ? sortTeam(projects.filter((p) => p.folder_id === item.id), sort).map((p) => node(p, item.id)) : [],
  });
  return sortTeam([...folders, ...projects.filter((p) => !folders.some((f) => f.id === p.folder_id))], sort).map((x) => node(x));
}

/** Visible rows. While `dragging`, its sub-projects are left out because they move along. */
export function flatten<T>(nodes: Node<T>[], dragging: string | null = null, depth = 0): Row<T>[] {
  return nodes.flatMap(({ children, ...n }) => [
    { ...n, depth, has_children: children.length > 0 },
    ...(n.is_collapsed || n.id === dragging ? [] : flatten(children, dragging, depth + 1)),
  ]);
}
export function find<T>(nodes: Node<T>[], id: string): Node<T> | undefined {
  for (const n of nodes) {
    const hit = n.id === id ? n : find(n.children, id);
    if (hit) return hit;
  }
  return undefined;
}
export const height = (n: Node<unknown>): number => 1 + Math.max(0, ...n.children.map(height));

export interface Landing<T = Project> { depth: number; parent_id: string | null; order: Row<T>[] }
/** Where the dragged row would land: `offset` = levels moved to the right (negative: left), `levels` = height of its subtree. */
export function landing<T>(rows: Row<T>[], active: string, over: string, offset: number, levels: number, maxLevels: number, holds: (item: T) => boolean = () => true): Landing<T> {
  const from = rows.findIndex((r) => r.id === active);
  const to = rows.findIndex((r) => r.id === over);
  const order = [...rows];
  order.splice(to, 0, ...order.splice(from, 1));
  const above = order[to - 1];
  const max = Math.min(above ? above.depth + (holds(above.item) ? 1 : 0) : 0, maxLevels - levels);
  const min = Math.min(order[to + 1]?.depth ?? 0, Math.max(0, max));
  const depth = Math.max(min, Math.min(rows[from]!.depth + offset, max));
  let parent_id: string | null = null;
  for (let i = to - 1; depth > 0 && i >= 0; i--) if (order[i]!.depth === depth - 1) { parent_id = order[i]!.id; break; }
  order[to] = { ...order[to]!, depth, parent_id };
  return { depth, parent_id, order };
}

/** Arguments of the `project_pref_update` commands that store the drop. */
export function dropChanges<T>(tree: Node<T>[], active: string, target: Landing<T>): { id: string; parent_id?: string | null; order_key: string }[] {
  const node = find(tree, active)!;
  const before = target.parent_id === null ? tree : find(tree, target.parent_id)!.children;
  const others = before.filter((n) => n.id !== active);
  const visible = target.order.filter((r) => r.id === active || others.some((n) => n.id === r.id));
  // The children of a collapsed parent are not visible; the project then goes to their end.
  const siblings = visible.length > others.length ? visible : [...others, node];
  if (node.parent_id === target.parent_id && siblings.every((s, i) => s.id === before[i]?.id)) return [];
  return placeKeys(siblings, active).map((k) => (k.id === active ? { ...k, parent_id: target.parent_id } : k));
}
