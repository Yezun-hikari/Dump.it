import { afterEach, expect, test } from 'vitest';
import { csvToCommands, nowContext, defaultSettings } from '@dumpit/shared';
import { setLang } from '../../i18n/index.ts';
import { problemText } from './csv.ts';
import { parseInvitees } from './invitees.ts';
import { commandOutline, outline, type OutlineTask } from './outline.ts';

afterEach(() => setLang('en'));

test('invitations: addresses, names and entries of an address book', () => {
  const users = [{ name: 'Ann Bee', email: 'Ann@example.org' }, { name: 'Max', email: 'max1@example.org' }, { name: 'max', email: 'max2@example.org' }];
  expect(parseInvitees(' ann bee, BOB@example.org;bob@example.org\nCy <cy@example.org>, a@b.c d@e.f,', users)).toEqual({ emails: ['ann@example.org', 'bob@example.org', 'cy@example.org', 'a@b.c', 'd@e.f'], unknown: [] });
  expect(parseInvitees('Max, nobody', users)).toEqual({ emails: [], unknown: ['Max', 'nobody'] });
});

const task = (id: string, x: Partial<OutlineTask> = {}): OutlineTask => ({ id, section_id: null, parent_id: null, content: id, description: '', priority: 4, labels: [], due: null, deadline: null, ...x });
test('outline: order keys, sub-tasks, tasks whose parent or section is missing', () => {
  const groups = outline([{ id: 's', name: 'S', description: '' }], [
    task('b', { order_key: 'b' }), task('a', { order_key: 'a' }), task('child', { parent_id: 'a' }), task('orphan', { parent_id: 'gone', order_key: 'c' }), task('lost', { section_id: 'gone', order_key: 'd' }), task('in', { section_id: 's' }),
  ]);
  expect(groups.map((g) => [g.section?.id ?? null, g.tasks.map((x) => x.id)])).toEqual([[null, ['a', 'b', 'orphan', 'lost']], ['s', ['in']]]);
  expect(groups[0]!.tasks[0]!.children.map((x) => x.id)).toEqual(['child']);
});

const read = (csv: string) => csvToCommands(csv, { project_id: 'p' }, { now: nowContext('2026-01-05T10:00:00.000Z', defaultSettings('', 'en', 'UTC')), lang: 'en', newId: () => crypto.randomUUID(), members: [] });
test('every report of the CSV reader has a German text', () => {
  const { problems, commands } = read([
    'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,DEADLINE,DEADLINE_LANG,REMINDER_TYPE',
    `task,One,,9,7,Somebody,no date at all,en,Nowhere/City,x,minute,nonsense,en,relative`,
    'task,Two,,4,1,,tomorrow at 10,en,Nowhere/City,,,,,', `task,${'x'.repeat(600)},,4,1,,,,,,,,,`, `task,Three,${'x'.repeat(17000)},4,1,,,,,,,,,`, `section,${'x'.repeat(3000)},,,,,,,,,,,,`, `note,${'x'.repeat(16000)},,,,,,,,,,,,`,
    'task,,,4,1,,,,,,,,,', 'thing,What,,,,,,,,,,,,',
  ].join('\n'));
  setLang('de');
  expect(problems.length).toBeGreaterThanOrEqual(12);
  expect(problems.map((p) => p.message).filter((m) => problemText(m) === m)).toEqual([]);
  expect(problemText('something new')).toBe('something new');
  setLang('en');
  expect(problems.map((p) => problemText(p.message)).join('\n')).toMatch(/“9”.*\n(.*\n)*.*500 characters/);
  expect(commandOutline(commands).sections).toHaveLength(1);
});
