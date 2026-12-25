import { describe, expect, test } from 'vitest';
import { addDays, type NowContext } from './dates.ts';
import { MemoryStore } from './engine/store.ts';
import { FilterError, hasDateQuery, matchTask, parseFilter, renameInFilter, runFilter, type FilterEnv } from './filter.ts';
import type { Due, EntityMap, EntityType, Lang, Task } from './types.ts';

// Friday
const ctx: NowContext = { now: '2026-12-25T12:00:00', tz: 'Europe/Berlin', week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' };
const store = new MemoryStore();
const put = <T extends EntityType>(type: T, entity: Partial<EntityMap[T]>) => store.put(type, entity as EntityMap[T]);
const users = [
  { id: 'me', name: 'Tim Test', email: 'tim@example.org' }, { id: 'becky', name: 'Becky Smith', email: 'becky@example.org' },
  { id: 'steve', name: 'Steve Gray', email: 'steve@example.org' }, { id: 'max', name: 'Max Smith', email: 'max1@example.org' },
  { id: 'max2', name: 'Max Miller', email: 'max2@example.org' },
].map((u) => ({ ...u, avatar_file_id: null, is_deleted: false, status: null }));
const env: FilterEnv = { store, user_id: 'me', users, ctx };

put('workspace', { id: 'ws', name: 'Doist' });
put('folder', { id: 'folder', workspace_id: 'ws', name: 'Design team' });
const project = (id: string, name: string, extra: Partial<EntityMap['project']> = {}, parent_id: string | null = null, members = ['me']) => {
  put('project', { id, name, owner_id: 'me', is_inbox: false, is_archived: false, workspace_id: null, folder_id: null, order_key: 'a1', ...extra });
  for (const user_id of members) put('project_member', { id: `${id}:${user_id}`, project_id: id, user_id, role: 'admin' });
  put('project_pref', { id: `${id}:me`, project_id: id, user_id: 'me', parent_id, order_key: 'a1', is_archived: false });
};
project('inbox', 'Inbox', { is_inbox: true });
project('work', 'Work');
project('science', 'Science', {}, 'work');
project('physics', 'Physics', {}, 'science');
project('network', 'Network', {}, null, ['me', 'becky']);
project('welcome', 'Welcome 👋');
project('odd', 'One & Two');
project('list', 'Shopping list');
project('team', 'Logo', { workspace_id: 'ws', folder_id: 'folder' });
project('old', 'Old', { is_archived: true });
project('foreign', 'Foreign', {}, null, ['becky']);
put('section', { id: 's1', project_id: 'work', name: 'Meetings', is_archived: false });
put('section', { id: 's2', project_id: 'network', name: 'Team Work today', is_archived: false });
put('section', { id: 's3', project_id: 'work', name: 'Gone', is_archived: true });

const due = (date: string, is_recurring = false): Due => ({ date, timezone: date.endsWith('Z') ? 'UTC' : null, string: '', lang: 'en', is_recurring });
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, project_id: 'inbox', section_id: null, parent_id: null, content: id, description: '', priority: 4, labels: [], due: null, deadline: null,
  duration: null, assignee_id: null, assigned_by_id: null, created_by_id: 'me', order_key: 'a1', is_collapsed: false, checked: false,
  completed_at: null, completed_by_id: null, comment_count: 0, postponed_count: 0, completed_count: 0,
  created_at: '2026-06-01T10:00:00.000Z', updated_at: '2026-06-01T10:00:00.000Z', ...extra,
});
const run = (query: string, tasks: Task[], lang: Lang = 'en') => runFilter(query, lang, tasks, env).map((l) => l.tasks.map((t) => t.id).join(' '));

const dated = [
  task('d-9', { due: due('2026-12-16') }), task('d-3', { due: due('2026-12-22') }), task('d-1', { due: due('2026-12-24') }),
  task('d0', { due: due('2026-12-25') }), task('d0-11h', { due: due('2026-12-25T11:00:00') }), task('d0-13h', { due: due('2026-12-25T13:00:00') }),
  task('d0-17h', { due: due('2026-12-25T16:00:00.000Z') }), task('d1', { due: due('2026-12-26', true) }), task('d3', { due: due('2026-12-28') }),
  task('d4', { due: due('2026-12-29') }), task('d5', { due: due('2026-12-30') }), task('d9', { due: due('2027-01-03') }), task('d10', { due: due('2027-01-04') }),
  task('dl0', { deadline: { date: '2026-12-25', lang: 'en' } }), task('d1-dl-1', { due: due('2026-12-26'), deadline: { date: '2026-12-24', lang: 'en' } }),
  task('none'),
];
const today = 'd0 d0-11h d0-13h d0-17h';
const overdue = 'd-9 d-3 d-1';

describe('dates', () => {
  test.each<[string, string, string]>([
    ['today', 'heute', `${today} dl0`],
    ['date: today', 'Datum: heute', today],
    ['due: today', 'fällig: heute', `${today} dl0`],
    ['deadline: today', 'Deadline: heute', 'dl0'],
    ['deadline before: today', 'Deadline vor: heute', 'd1-dl-1'],
    ['deadline after: yesterday & deadline before: in 7 days', 'Deadline nach: gestern & Deadline vor: in 7 Tagen', 'dl0'],
    ['tomorrow', 'morgen', 'd1 d1-dl-1'],
    ['yesterday', 'gestern', 'd-1'],
    ['overdue', 'überfällig', overdue],
    ['over due', 'überfällige', overdue],
    ['od', 'Überfällig', overdue],
    ['Jan 3', '3. Januar', 'd9'],
    ['due: Jan 3', 'fällig: 3. Januar 2027', 'd9'],
    ['date after: Jan 3', 'Datum nach: 3. Januar', 'd10'],
    ['date before: 24/12/2026', 'Datum vor: 24.12.2026', 'd-9 d-3'],
    ['date before: +4 hours', 'Datum vor: +4 Stunden', `${overdue} d0-11h d0-13h`],
    ['date before: +90 minutes', 'Datum vor: +90 Minuten', `${overdue} d0-11h d0-13h`],
    ['due before: in 1 minute', 'fällig vor: in 1 Minute', `${overdue} d0-11h`],
    ['date before: next week', 'Datum vor: nächste Woche', `${overdue} ${today} d1 d1-dl-1`],
    ['date before: sat', 'Datum vor: Sa', `${overdue} ${today}`],
    ['(date: next week | date after: next week) & date before: 1 week after next week', '(Datum: nächste Woche | Datum nach: nächste Woche) & Datum vor: 1 Woche nach nächste Woche', 'd3 d4 d5 d9'],
    ['date before: first day', 'Datum vor: erster Tag', `${overdue} ${today} d1 d3 d4 d5 d1-dl-1`],
    ['date: today & date before: today at 2pm', 'Datum: heute & Datum vor: heute um 14 Uhr', 'd0-11h d0-13h'],
    ['date after: today at 2pm', 'Datum nach: heute um 14 Uhr', 'd0-17h'],
    ['date: today at 5pm', 'Datum: heute um 17 Uhr', 'd0-17h'],
    ['no date', 'kein Datum', 'dl0 none'],
    ['no due date', 'kein Fälligkeitsdatum', 'dl0 none'],
    ['no date & no deadline', 'kein Datum & keine Deadline', 'none'],
    ['!no deadline', '!keine Deadline', 'dl0 d1-dl-1'],
    ['!no date & !no time', '!kein Datum & !keine Zeit', 'd0-11h d0-13h d0-17h'],
    ['no time & date: today', 'keine Zeit & Datum: heute', 'd0'],
    ['5 days', '5 Tage', `${today} d1 d3 d4 dl0 d1-dl-1`],
    ['next 5 days', 'in den nächsten 5 Tagen', `${today} d1 d3 d4 dl0 d1-dl-1`],
    ['date: 4 hours', 'Datum: 4 Stunden', 'd0-13h'],
    ['in 5 days', 'in 5 Tagen', 'd5'],
    ['-3 days', '-3 Tage', 'd-3 d-1'],
    ['3 days ago', 'vor 3 Tagen', 'd-3'],
    ['recurring', 'wiederkehrend', 'd1'],
    ['(due after: sunday & due before: 8 days after sunday)', '(fällig nach: Sonntag & fällig vor: 8 Tage nach Sonntag)', 'd3 d4 d5 d9'],
  ])('%s = %s', (en, de, expected) => {
    expect(run(en, dated)).toEqual([expected]);
    expect(run(de, dated, 'de')).toEqual([expected]);
    expect(run(en, dated, 'de')).toEqual([expected]); // English works in every language
  });

  test('several lists', () => {
    expect(runFilter('date: yesterday, today', 'en', dated, env).map((l) => [l.title, l.tasks.length])).toEqual([['date: yesterday', 1], ['today', 5]]);
    expect(run('overdue & !no time, date: today & !no time', dated)).toEqual(['', 'd0-11h d0-13h d0-17h']);
    expect(run('überfällig, heute & !keine Zeit', dated, 'de')).toEqual([overdue, 'd0-11h d0-13h d0-17h dl0']); // dl0 has no date, so "no time" does not apply
  });

  test.each<[string, Lang, string]>([
    ['10/5/2022', 'en', '2022-05-10'], ['Oct 5th 2022', 'en', '2022-10-05'], ['10/5/2022 5pm', 'en', '2022-05-10T17:00:00'], ['05.10.2022 17 Uhr', 'de', '2022-10-05T17:00:00'],
    ['+4 weeks', 'en', '2027-01-22'], ['in 7 days', 'en', '2027-01-01'], ['in 7 Tagen', 'de', '2027-01-01'], ['monday', 'en', '2026-12-28'], ['Mo', 'de', '2026-12-28'],
    ['+1 month', 'en', '2027-01-25'], ['2 days before 01/01/2027', 'en', '2026-12-30'],
  ])('date: %s (%s)', (text, lang, date) => {
    const near = [-1, 1].map((n) => task(`x${n}`, { due: due(addDays(date.slice(0, 10), n)) }));
    expect(run(`date: ${text}`, [task('hit', { due: due(date) }), ...near], lang)).toEqual(['hit']);
  });

  test('day and month follow the settings', () => {
    const tasks = [task('may', { due: due('2027-05-06') }), task('june', { due: due('2027-06-05') })];
    expect(run('6/5', tasks)).toEqual(['may']);
    expect(runFilter('6/5', 'en', tasks, { ...env, ctx: { ...ctx, date_format: 'MDY' } })[0]!.tasks[0]!.id).toBe('june');
  });

  test('creation, in the time zone of the user', () => {
    const tasks = [
      task('late', { created_at: '2026-12-24T23:30:00.000Z' }), // 00:30 on the 25th in Berlin
      task('eve', { created_at: '2026-12-24T22:30:00.000Z' }), task('jan', { created_at: '2023-01-03T12:00:00.000Z' }),
    ];
    for (const [en, de, expected] of [
      ['created: today', 'erstellt: heute', 'late'], ['created: Jan 3 2023', 'erstellt: 3. Januar 2023', 'jan'],
      ['created before: -365 days', 'erstellt vor: -365 Tagen', 'jan'], ['created after: -365 days', 'erstellt nach: -365 Tagen', 'late eve'],
      ['created before: today', 'erstellt vor: heute', 'eve jan'],
    ] as const) {
      expect(run(en, tasks)).toEqual([expected]);
      expect(run(de, tasks, 'de')).toEqual([expected]);
    }
  });
});

const mixed = [
  task('meeting', { content: 'Meeting with Bob', description: 'send the report', project_id: 'work', section_id: 's1', priority: 1, labels: ['email'], created_by_id: 'becky' }),
  task('milk', { content: 'milk * 2 http://x.org', parent_id: 'meeting', project_id: 'science', priority: 2, labels: ['home-office', 'Home'], assignee_id: 'me', assigned_by_id: 'steve' }),
  task('sky', { content: '* Skyline', project_id: 'physics', priority: 3, labels: ['a&b'] }),
  task('net', { content: 'Send email', project_id: 'network', section_id: 's2', assignee_id: 'becky', assigned_by_id: 'me' }),
  task('welcome', { project_id: 'welcome', assignee_id: 'steve', assigned_by_id: 'me' }),
  task('odd', { project_id: 'odd' }), task('list', { project_id: 'list' }), task('team', { project_id: 'team', assignee_id: 'max' }),
  task('inbox'),
  // never found:
  task('done', { checked: true }), task('old', { project_id: 'old' }), task('foreign', { project_id: 'foreign' }), task('gone', { project_id: 'work', section_id: 's3' }),
];
const all = 'meeting milk sky net welcome odd list team inbox';

describe('other terms', () => {
  test.each<[string, string, string]>([
    ['search: Meeting', 'Suche: Meeting', 'meeting'],
    ['search: Meeting | search: Send', 'Suche: Meeting | Suche: Send', 'meeting net'],
    ['search: email send', 'Suche: email send', 'net'],
    ['search: http', 'Suche: http', 'milk'],
    ['search: sky*', 'Suche: sky*', 'sky'],
    ['search: m*k', 'Suche: m*k', 'milk'],
    ['search: * milk', 'Suche: \\* milk', 'milk'],
    ['subtask', 'Unteraufgabe', 'milk'],
    ['!subtask & p2', '!Unteraufgabe & p2', ''],
    ['p1', 'P1', 'meeting'],
    ['priority 2 | p3', 'Priorität 2 | p3', 'milk sky'],
    ['No priority & #Work*', 'Keine Priorität & #Work*', ''],
    ['p4 & assigned', 'p4 & zugewiesen', 'net welcome team'],
    ['@email', '%email', 'meeting'],
    ['@home*', '%home*', 'milk'],
    ['@home', '%Home', 'milk'],
    ['@a\\&b', '%a\\&b', 'sky'],
    ['no labels & #Network', 'Keine Etiketten & #Network', 'net'],
    ['view all', 'alle anzeigen', all],
    ['All', 'Alle', all],
    ['uncompletable', 'unerledigbar', 'sky'],
    ['#Work', '#work', 'meeting'],
    ['##Work', '##work', 'meeting milk sky'],
    ['##Work & !#Science', '##Work&!#Science', 'meeting sky'],
    ['##Design team', '##Design\\ team', 'team'],
    ['#*Work', '#*work', 'meeting net'],
    ['#Welcome *', '#welcome *', 'welcome'],
    ['#One \\& Two', '#One\\ \\&\\ Two', 'odd'],
    ['#Shopping\\ list', '#Shopping list', 'list'],
    ['/Meetings', '/meetings', 'meeting'],
    ['#Work & /Meetings', '#Work&/Meetings', 'meeting'],
    ['/*Work*', '/*work*', 'net'],
    ['!/*', '! /*', 'milk sky welcome odd list team inbox'],
    ['!/* & !#Inbox', '!/* & !#Eingang', 'milk sky welcome odd list team'],
    ['workspace: My projects & !##Work', 'Workspace: Meine Projekte & !##Work', 'net welcome odd list inbox'],
    ['(workspace: Doist | workspace: Halist)', '(Workspace: Doist | Workspace: Halist)', 'team'],
    ['added by: me & #Inbox', 'hinzugefügt von: mir & #Eingang', 'inbox'],
    ['added by: Becky', 'hinzugefügt von: Becky', 'meeting'],
    ['assigned to: me', 'zugewiesen an: mich', 'milk'],
    ['assigned to: others', 'zugewiesen an: andere', 'net welcome team'],
    ['assigned to: Steve Gray', 'zugewiesen an: steve@example.org', 'welcome'],
    ['assigned to: b* smith', 'zugewiesen an: b* smith', 'net'],
    ['assigned to: Max', 'zugewiesen an: Max', ''], // two of them
    ['assigned to: Max Smith', 'zugewiesen an: Max Smith', 'team'],
    ['assigned by: me', 'zugewiesen von: mir', 'net welcome'],
    ['assigned by: Steve Gray', 'zugewiesen von: Steve Gray', 'milk'],
    ['assigned', 'zugewiesen', 'milk net welcome team'],
    ['!assigned to: others', '!zugewiesen an: andere', 'meeting milk sky odd list inbox'],
    ['shared', 'geteilt', 'net'],
    ['shared & !assigned', 'geteilt & !zugewiesen', ''],
    ['p1 | p2 & p3', 'p1 | (p2 & p3)', 'meeting'], // & before |
    ['!(p1 | p4)', '!!!(p1|p4)', 'milk sky'],
    ['#Unknown', '@unknown', ''],
  ])('%s = %s', (en, de, expected) => {
    expect(run(en, mixed)).toEqual([expected]);
    expect(run(de, mixed, 'de')).toEqual([expected]);
  });

  test('lists', () => {
    expect(run('#Inbox & no date, All & !#Inbox & no date', mixed)).toEqual(['inbox', all.replace(' inbox', '')]);
    expect(run('assigned to: Steve Gray, assigned to: Becky', mixed)).toEqual(['welcome', 'net']);
  });

  test('matchTask', () => {
    const node = parseFilter('p1', 'en')[0]!.node;
    expect(matchTask(node, mixed[0]!, env)).toBe(true);
    expect(matchTask(node, { ...mixed[0]!, checked: true }, env)).toBe(false);
  });
});

test.each<[string, string, number]>([
  ['', '', 0], ['  ', '', 2], ['foo', 'foo', 0], ['today & foo bar | p1', 'foo bar', 8], ['p5', 'p5', 0], ['today,', '', 6], ['today,,p1', ',', 6],
  [', today', ',', 0], ['& p1', '&', 0], ['p1 & & p2', '&', 5], ['p1 |', '', 4], ['(today', '(', 0], ['(today, p1)', ',', 6], ['today)', ')', 5],
  ['p1 (p2)', '(', 3], ['()', ')', 1], ['!', '', 1], ['#', '#', 0], ['p1 & ##', '##', 5], ['@ & p1', '@', 0], ['search:', 'search:', 0],
  ['date: gibberish', 'date: gibberish', 0], ['date before:', 'date before:', 0], ['every day', 'every day', 0], ['99999999 days', '99999999 days', 0],
])('error in "%s"', (query, token, position) => {
  let error: unknown;
  try {
    parseFilter(query, 'en');
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(FilterError);
  expect(error).toMatchObject({ token, position });
});

test('hasDateQuery', () => {
  const has = (q: string) => hasDateQuery(parseFilter(q, 'en')[0]!.node);
  expect([has('p1 & !(today | #Work)'), has('overdue'), has('p1 & created: today'), has('no date')]).toEqual([true, true, false, false]);
});

test('10,000 tasks and hostile patterns stay fast', () => {
  const many = Array.from({ length: 10000 }, (_, i) => ({ ...mixed[i % 9]!, id: `t${i}`, content: 'a'.repeat(500), due: dated[i % 15]!.due }));
  const start = performance.now();
  runFilter('(today | overdue) & ##Work & !@email, shared | created after: -30 days | assigned to: b* smith', 'en', many, env);
  runFilter(`search: ${'a*'.repeat(400)}b | /${'*a'.repeat(100)}*b`, 'en', many, env);
  expect(performance.now() - start).toBeLessThan(1500);
});
declare const performance: { now(): number };

test.each([
  ['#One \\& Two | #One', 'One & Two', 'x (y), *z', '#x \\(y\\)\\, \\*z | #One'],
  ['#Shopping\\ list&p1', 'Shopping list', 'Food', '#Food&p1'],
  ['#a  |  # a ,##a', 'a', '#b', '# #b  |  # #b ,###b'],
  ['#a\\* & #a*', 'a*', 'c', '#c & #a*'],
  ['#a & (', 'a', 'b', '#a & ('],
  ['\\#a', 'a', 'b', '\\#a'],
])('renameInFilter %s', (query, from, to, expected) => {
  expect(renameInFilter(query, 'en', ['project', 'project_tree'], from, to)).toBe(expected);
  if (query === expected) return;
  const names: string[] = [];
  parseFilter(expected, 'en', (node) => { if ('name' in node) names.push(node.name.replaceAll('\uE000', '*')); });
  expect(names).toContain(to);
});
