import { groupBy } from './group.ts';
import { byOrder } from '../../lib/order.ts';
import type { Command, Deadline, Due, FileRef, ID, Priority } from '@dumpit/shared';

/** What the read-only lists need: public pages, previews of team projects, templates and imports. */
export interface OutlineComment { id: ID; content: string; author?: string | null; created_at?: string; file?: FileRef | null }
export interface OutlineTask {
  id: ID; section_id: ID | null; parent_id: ID | null; content: string; description: string; priority: Priority; labels: string[];
  due: Due | null; deadline: Deadline | null; order_key?: string; assignee?: string | null; comments?: OutlineComment[];
}
export interface OutlineSection { id: ID; name: string; description: string; order_key?: string }
export interface OutlineNode extends OutlineTask { children: OutlineNode[] }

const order = (a: { id: ID; order_key?: string }, b: { id: ID; order_key?: string }) =>
  (a.order_key !== undefined && b.order_key !== undefined ? byOrder(a as Required<typeof a>, b as Required<typeof b>) : 0);

/** The list without a section first (`section` null), then the sections. Without order keys the given order stays. */
export function outline<S extends OutlineSection>(sections: S[], tasks: OutlineTask[]): { section: S | null; tasks: OutlineNode[] }[] {
  const nodes = new Map(tasks.map((x) => [x.id, { ...x, children: [] as OutlineNode[] }]));
  const roots: OutlineNode[] = [];
  for (const node of nodes.values()) ((node.parent_id && nodes.get(node.parent_id)?.children) || roots).push(node);
  for (const node of nodes.values()) node.children.sort(order);
  roots.sort(order);
  const known = new Set(sections.map((s) => s.id));
  return [null, ...[...sections].sort(order)].map((section) => ({
    section, tasks: roots.filter((x) => (section ? x.section_id === section.id : !x.section_id || !known.has(x.section_id))),
  })).filter((g) => g.section || g.tasks.length);
}

/** Content of a CSV file that was turned into commands. */
export function commandOutline(commands: Command[]): { sections: OutlineSection[]; tasks: OutlineTask[] } {
  const of = <T>(type: string) => commands.filter((c) => c.type === type).map((c) => c.args as T);
  const comments = groupBy(of<OutlineComment & { task_id?: ID }>('comment_add'), (c) => c.task_id);
  return { sections: of<OutlineSection>('section_add'), tasks: of<OutlineTask>('task_add').map((x) => ({ ...x, comments: comments.get(x.id) })) };
}
