import { describe, expect, it } from 'vitest';
import { MemoryStore, type EntityMap, type NowContext, type Task } from '@dumpit/shared';
import {
  addCommands, defaultRecipients, fullDefaults, interpret, parseCoordinates, repeatText, splitLines, startRule, teammates, triggerAt, updateCommands, withoutTokens, type ParseEnv,
} from './logic.ts';

const ctx: NowContext = { now: '2026-09-29T10:00:00', tz: 'Europe/Berlin', week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' }; // a Tuesday
const store = new MemoryStore();
const put = <T extends keyof EntityMap>(type: T, entity: object) => store.put(type, entity as EntityMap[T]);
const user = (id: string, name: string) => ({ id, name, email: `${id}@example.org`, is_deleted: false });
const users = [user('me', 'Ann'), user('bob', 'Bob')] as unknown as ParseEnv['users'];
for (const id of ['inbox', 'work']) put('project', { id, name: id === 'inbox' ? 'Inbox' : 'Work', owner_id: 'me', workspace_id: null, is_inbox: id === 'inbox', is_archived: false, order_key: 'a' });
for (const [project_id, user_id] of [['inbox', 'me'], ['work', 'me'], ['work', 'bob']]) put('project_member', { id: `${project_id}:${user_id}`, project_id, user_id, role: user_id === 'me' ? 'admin' : 'read_write' });
put('section', { id: 'plan', project_id: 'work', name: 'Plan', is_archived: false, order_key: 'a' });
put('label', { id: 'l1', user_id: 'me', name: 'home', order_key: 'a' });
const env: ParseEnv = { store, user_id: 'me', users, ctx, lang: 'en', smart_date: true };
const base = fullDefaults({ due: { date: '2026-09-29', timezone: null, string: '2026-09-29', lang: 'en', is_recurring: false } }, 'inbox');

describe('interpret', () => {
  it('reads all kinds of words', () => {
    const r = interpret('Call mom tomorrow 9am #Work /Plan @home +Bob p1 {friday} !30 min before // bring cake', [], {}, base, env);
    expect(r).toMatchObject({ content: 'Call mom', typed_description: 'bring cake', priority: 1, labels: ['home'], project: { project_id: 'work', section_id: 'plan' }, assignee_id: 'bob', deadline: { date: '2026-10-02' } });
    expect(r.due?.date).toBe('2026-09-30T09:00:00');
    expect(r.reminders).toMatchObject([{ type: 'relative', minute_offset: 30 }]);
  });
  it('typed words win over buttons, those over the view', () => {
    const set = { due: null, priority: 2 as const };
    expect(interpret('A', [], {}, base, env).due?.date).toBe('2026-09-29');
    expect(interpret('A', [], set, base, env)).toMatchObject({ due: null, priority: 2 });
    expect(interpret('A tomorrow p3', [], set, base, env)).toMatchObject({ due: { date: '2026-09-30' }, priority: 3 });
  });
  it('leaves dissolved words in the name', () => {
    expect(interpret('Pay today', ['today'], {}, fullDefaults({}, 'inbox'), env)).toMatchObject({ content: 'Pay today', due: null, tokens: [] });
  });
  it('drops a person who is not in the project', () => {
    expect(interpret('A #Inbox', [], { assignee_id: 'bob', project: { project_id: 'work', section_id: 'plan' } }, base, env)).toMatchObject({ assignee_id: null, project: { project_id: 'inbox', section_id: null } });
  });
  it('counts "before" from the time of a button, and from now without a time', () => {
    const due = { date: '2026-09-30T18:00:00', timezone: null, string: '', lang: 'en' as const, is_recurring: false };
    expect(interpret('A !30 min before', [], { due }, base, env).reminders).toMatchObject([{ type: 'relative', minute_offset: 30 }]);
    expect(interpret('A !30 min before', [], {}, base, env).reminders).toMatchObject([{ type: 'absolute', due: { date: '2026-09-29T10:30:00' } }]);
  });
});

it('cuts words out of the text', () => {
  const text = 'Pay p1 rent tomorrow';
  const { tokens } = interpret(text, [], {}, base, env);
  expect(withoutTokens(text, tokens, 'priority')).toBe('Pay rent tomorrow');
  expect(withoutTokens(text, tokens, 'priority', 'date')).toBe('Pay rent');
});

it('finds the word that is being typed', () => {
  expect(triggerAt('Call #wo', 8)).toEqual({ kind: 'project', start: 5, query: 'wo' });
  expect(triggerAt('Call @', 6)).toEqual({ kind: 'label', start: 5, query: '' });
  for (const text of ['a#b', 'mail@x', 'Really! no', '50 %', '# heading']) expect(triggerAt(text, text.length), text).toBeNull();
});

it('offers people of the team who are not in the project', () => {
  const team = new MemoryStore();
  const add = <T extends keyof EntityMap>(type: T, entity: object) => team.put(type, entity as EntityMap[T]);
  const all = [user('me', 'Ann'), user('bob', 'Bob'), user('gus', 'Gus'), user('eve', 'Eve'), { ...user('old', 'Old'), is_deleted: true }] as unknown as ParseEnv['users'];
  add('project', { id: 't', name: 'T', workspace_id: 'w' });
  add('project', { id: 'p', name: 'P', workspace_id: null });
  for (const project_id of ['t', 'p']) add('project_member', { id: `${project_id}:me`, project_id, user_id: 'me', role: 'creator' });
  for (const [user_id, role] of [['me', 'admin'], ['bob', 'member'], ['gus', 'guest'], ['old', 'member']]) add('workspace_member', { id: `w:${user_id}`, workspace_id: 'w', user_id, role });
  expect(teammates(team, 't', all).map((u) => u.id)).toEqual(['bob']);
  expect(teammates(team, 'p', all)).toEqual([]);
});

it('splits a pasted list', () => {
  expect(splitLines('- [ ] Milk\r\n\r\n2. Eggs\n  • Tea \n3.5 kg flour\n-5 degrees')).toEqual(['Milk', 'Eggs', 'Tea', '3.5 kg flour', '-5 degrees']);
});

describe('repeat rules are understood by the parser', () => {
  for (const lang of ['en', 'de'] as const) {
    for (const unit of ['day', 'workday', 'week', 'month', 'year'] as const) {
      for (const n of [1, 3]) {
        for (const extra of [{}, { from_completion: true }, { until: '2027-01-31' }]) {
          if (unit === 'workday' && (n > 1 || 'from_completion' in extra)) continue;
          const rule = repeatText({ n, unit, weekdays: [], from_completion: false, until: null, ...extra }, lang, '09:00');
          it(rule, () => {
            const due = startRule(rule, '2026-10-05', null, lang, ctx);
            expect(due).toMatchObject({ is_recurring: true, date: '2026-10-05T09:00:00', string: rule });
          });
        }
      }
    }
    it(`weekdays ${lang}`, () => {
      expect(startRule(repeatText({ n: 1, unit: 'week', weekdays: [3, 1], from_completion: false, until: null }, lang), '2026-09-29', null, lang, ctx)?.date).toBe('2026-09-30');
    });
  }
});

describe('commands', () => {
  const task = { id: 't1', project_id: 'work', section_id: 'plan', parent_id: null, content: 'One', description: '', priority: 4, labels: [], due: null, deadline: null, duration: null, assignee_id: null, checked: false, order_key: 'b' } as unknown as Task;
  put('task', task);
  put('task', { ...task, id: 't2', order_key: 'd' });
  const add = (position?: Parameters<typeof addCommands>[3]['position']) =>
    addCommands('new', interpret('New', [], {}, fullDefaults({ project_id: 'work', section_id: 'plan' }, 'inbox'), env), '', { position }, store, 'me').at(-1)!.args as { order_key?: string; section_id: string };

  it('puts a new task at the wanted place', () => {
    expect(add().order_key).toBeUndefined();
    const between = add({ after: 't1' });
    expect(between.section_id).toBe('plan');
    expect(between.order_key! > 'b' && between.order_key! < 'd').toBe(true);
    expect(add('top').order_key! < 'b').toBe(true);
    expect(add({ before: 't1' }).order_key! < 'b').toBe(true);
  });
  it('creates new labels before the task', () => {
    const commands = addCommands('new', interpret('New @home @fresh', [], {}, base, env), '', {}, store, 'me');
    expect(commands.map((c) => c.type)).toEqual(['label_add', 'task_add']);
    expect(commands[0]!.args).toMatchObject({ name: 'fresh' });
  });
  it('updates only what differs', () => {
    const own = fullDefaults(task, '');
    expect(updateCommands(task, [], interpret('One', [], {}, own, env), '', store, 'me')).toEqual([]);
    expect(updateCommands(task, [], interpret('Two', [], { priority: 1 }, own, env), '', store, 'me')).toEqual([{ type: 'task_update', args: { id: 't1', content: 'Two', priority: 1 } }]);
    expect(updateCommands(task, [], interpret('One #Inbox', [], {}, own, env), '', store, 'me')).toEqual([{ type: 'task_move', args: { id: 't1', project_id: 'inbox' } }]);
  });
});

it('tells the right people about a comment', () => {
  const task = { created_by_id: 'me', assignee_id: 'bob', assigned_by_id: 'gone' };
  expect(defaultRecipients([], task, ['bob', 'cat'], 'me')).toEqual(['bob']);
  expect(defaultRecipients([{ author_id: 'cat', notify_user_ids: ['me'] }], task, ['bob', 'cat'], 'me')).toEqual(['cat']);
  expect(defaultRecipients([], undefined, ['bob'], 'me')).toEqual([]);
});

it('reads coordinates', () => {
  expect(parseCoordinates('52.52, 13.405')).toEqual({ lat: 52.52, lng: 13.405 });
  expect(parseCoordinates('91, 0')).toBeNull();
  expect(parseCoordinates('Berlin')).toBeNull();
});
