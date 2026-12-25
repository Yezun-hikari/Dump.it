import type { Folder, Project, ProjectPref } from '@dumpit/shared';
import { describe, expect, it } from 'vitest';
import { buildTeam, buildTree, dropChanges, find, flatten, height, isFolder, landing } from './tree.ts';

const make = (rows: [id: string, parent: string | null, key: string, collapsed?: boolean][]) => buildTree(
  rows.map(([id]) => ({ id, is_inbox: false, workspace_id: null, is_archived: false, order_key: 'a0' }) as unknown as Project),
  rows.map(([project_id, parent_id, order_key, is_collapsed = false]) => ({ project_id, parent_id, order_key, is_collapsed, is_archived: false }) as unknown as ProjectPref),
);
// a, b(b1(b2)), c(hidden: c1), lost
const tree = make([['c', null, 'a3', true], ['a', null, 'a1'], ['b', null, 'a2'], ['b1', 'b', 'a1'], ['b2', 'b1', 'a1'], ['c1', 'c', 'a1'], ['lost', 'gone', 'a9']]);
const drop = (active: string, over: string, offset: number) => {
  const target = landing(flatten(tree, active), active, over, offset, height(find(tree, active)!), 3);
  return { target, changes: dropChanges(tree, active, target) };
};

describe('team', () => {
  const p = (id: string, folder_id: string | null, order_key: string) => ({ id, name: id, folder_id, order_key, is_inbox: false }) as unknown as Project;
  const f = (id: string, order_key: string) => ({ id, name: id, order_key }) as unknown as Folder;
  const nodes = buildTeam([p('x', null, 'a1'), p('y', null, 'a4'), p('m', 'F', 'a1'), p('n', 'F', 'a2'), p('s', 'G', 'a1'), p('lost', 'gone', 'a5')], [f('F', 'a2'), f('G', 'a3')], ['G'], 'manual');
  const move = (active: string, over: string, offset = 0) => {
    const node = find(nodes, active)!;
    return dropChanges(nodes, active, landing(flatten(nodes, active), active, over, offset, isFolder(node.item) ? 2 : 1, 2, isFolder));
  };
  it('has folders with projects, shut ones without', () => expect(flatten(nodes).map((r) => `${r.id}/${r.depth}`)).toEqual(['x/0', 'F/0', 'm/1', 'n/1', 'G/0', 'y/0', 'lost/0']));
  it('sorts projects and moves them into folders and out', () => {
    expect(move('n', 'm')).toMatchObject([{ id: 'n', parent_id: 'F' }]);
    expect(move('x', 'm')).toMatchObject([{ id: 'x', parent_id: 'F' }]);
    expect(move('n', 'n', -1)).toMatchObject([{ id: 'n', parent_id: null }]);
    expect(move('y', 'y', 1)).toMatchObject([{ id: 'y', parent_id: 'G' }]);
    expect(move('lost', 'lost', 1)).toEqual([]); // a project holds nothing
  });
  it('keeps folders at the top level', () => {
    expect(move('G', 'm', 3)).toEqual([]); // between F and its first project is still behind F
    expect(move('G', 'x', 3)).toMatchObject([{ id: 'G', parent_id: null }]);
    expect(move('F', 'G')[0]!.order_key > 'a3').toBe(true);
  });
});

describe('project tree', () => {
  it('is sorted, hides collapsed parts and rescues orphans', () => {
    expect(flatten(tree).map((r) => `${r.id}/${r.depth}`)).toEqual(['a/0', 'b/0', 'b1/1', 'b2/2', 'c/0', 'lost/0']);
    expect(flatten(tree, 'b').map((r) => r.id)).toEqual(['a', 'b', 'c', 'lost']);
  });
  it('reorders', () => {
    const { changes } = drop('a', 'c', 0);
    expect(changes).toMatchObject([{ id: 'a', parent_id: null }]);
    expect(changes[0]!.order_key > 'a3' && changes[0]!.order_key < 'a9').toBe(true);
  });
  it('nests, but not deeper than three levels', () => {
    expect(drop('b', 'b', 1).target).toMatchObject({ depth: 0 }); // b has three levels itself
    expect(drop('lost', 'lost', 5).target).toMatchObject({ depth: 1, parent_id: 'c' });
    expect(drop('lost', 'c', 5).target).toMatchObject({ depth: 2, parent_id: 'b1' });
    expect(drop('a', 'b1', 5).target).toMatchObject({ depth: 2, parent_id: 'b1' });
  });
  it('goes to the end of a collapsed project', () => {
    const { changes } = drop('lost', 'lost', 1);
    expect(changes).toMatchObject([{ id: 'lost', parent_id: 'c' }]);
    expect(changes[0]!.order_key > 'a1').toBe(true);
  });
  it('changes nothing when dropped at its place', () => expect(drop('b1', 'b1', 0).changes).toEqual([]));
});
