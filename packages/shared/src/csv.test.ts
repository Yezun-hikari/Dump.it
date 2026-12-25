import { expect, test } from 'vitest';
import { csvToCommands, exportProjectCsv, type CsvImportContext } from './csv.ts';
import { nowContext } from './dates.ts';
import { defaultSettings, execute } from './engine/index.ts';
import { World } from './engine/world.ts';

const users = [{ id: 'ann', name: 'Ann (Boss)', email: 'a@example.org', avatar_file_id: null, is_deleted: false, status: null }];
const context = (extra: Partial<CsvImportContext> = {}): CsvImportContext => {
  let n = 0;
  return { now: nowContext('2026-12-25T11:00:00.000Z', defaultSettings('ann', 'en', 'Europe/Berlin')), lang: 'en', newId: () => `i${++n}`, ...extra };
};
const load = (csv: string, extra?: Partial<CsvImportContext>) => {
  const w = new World('ann');
  w.run('ann', 'project_add', { id: 'p', name: 'P' });
  const result = csvToCommands(csv, { project_id: 'p' }, context(extra));
  for (const command of result.commands) execute(w.store, command, w.ctx('ann'));
  const tasks = w.store.list('task', { project_id: 'p' });
  return { w, result, tasks, task: (content: string) => tasks.find((t) => t.content === content)! };
};

test('real file: BOM, blank rows, meta, sections, notes', () => {
  const { w, result, tasks, task } = load([
    '\uFEFFTYPE,CONTENT,DESCRIPTION,ICON,IS_COLLAPSED,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,DEADLINE,DEADLINE_LANG,REMINDER_TYPE,REMINDER_OFFSET,REMINDER_DATE,REMINDER_DATE_LANG',
    'meta,view_style=board,"Line 1\nLine 2",,,,,,,,,,,,,,,,,',
    'note,Project note,,,,,,,,,,,,,,,,,,',
    'task,First @home @Büro,"Says ""hi"", ok",,,1,1,Someone (123),,every friday at 16:30,en,,30,minute,2027-01-05,en,,,,',
    'task,Child,,,,,2,,,,,,,None,,,,,,',
    'note,"See [[file {""file_name"":""a.pdf"",""file_url"":""https://example.org/a.pdf""}]]",,,,,,,,,,,,,,,,,,',
    ',,,,,,,,,,,,,,,,,,,',
    'section,Later,About,,True,,,,,,,,,,,,,,,',
    'task,mail a@b.de,,,,4,1,,,27 Dec 2026,en,,,,,,,,,',
  ].join('\r\n'));
  expect(result).toMatchObject({ problems: [], layout: 'board', description: 'Line 1\nLine 2', labels: ['home', 'Büro'] });
  expect(tasks).toHaveLength(3);
  expect(task('First')).toMatchObject({
    priority: 1, labels: ['home', 'Büro'], description: 'Says "hi", ok', duration: { amount: 30, unit: 'minute' }, deadline: { date: '2027-01-05' },
    due: { date: '2026-12-25T16:30:00', is_recurring: true, timezone: null },
  });
  expect(task('Child')).toMatchObject({ priority: 4, parent_id: task('First').id, comment_count: 1 });
  expect(task('mail a@b.de').due!.date).toBe('2026-12-27');
  expect(w.store.list('section', {})).toMatchObject([{ name: 'Later', description: 'About', is_collapsed: true }]);
  expect(w.store.list('comment', {}).map((c) => [c.task_id === null, c.content]).sort()).toEqual([[false, 'See [a.pdf](https://example.org/a.pdf)'], [true, 'Project note']]);
});

test('old header in another order; nothing is dropped silently', () => {
  const { result, tasks, task } = load([
    'CONTENT,TYPE,PRIORITY,INDENT,DATE,DATE_LANG,TIMEZONE,RESPONSIBLE,DURATION,REMINDER_TYPE',
    'Deep,task,9,4,,,,,,',
    'Dated,task,,2,someday maybe,en,,Bob (77),x,',
    ',task,,,,,,,,',
    'What,thing,,,,,,,,',
    `${'x'.repeat(600)},task,,1,2026-12-30 09:00,en,America/New_York,,,relative`,
    'Zone,task,,1,2026-12-30 09:00,en,Mars/Base,,,',
  ].join('\n'));
  expect(result.problems.map((p) => p.line)).toEqual([2, 2, 3, 3, 3, 4, 5, 6, 6, 7]);
  expect(tasks).toHaveLength(4);
  expect(task('Dated')).toMatchObject({ parent_id: task('Deep').id, due: null, assignee_id: null });
  expect(tasks.find((t) => t.content.length === 500)!.due).toMatchObject({ date: '2026-12-30T14:00:00.000Z', timezone: 'America/New_York' });
  expect(task('Zone').due!.date).toBe('2026-12-30T09:00:00');
});

test('not a project file', () => {
  for (const csv of ['', 'a,b\n1,2', 'TYPE,CONTENT\ntask,"open']) expect(() => csvToCommands(csv, { project_id: 'p' }, context())).toThrow();
});

test('export and import again', () => {
  const w = new World('ann');
  const ann = (type: string, args: object) => w.run('ann', type, args);
  ann('project_add', { id: 'p', name: 'P', description: 'About, "this"' });
  ann('view_options_set', { view: 'project:p', everyone: true, layout: 'calendar' });
  ann('section_add', { id: 's', project_id: 'p', name: 'Section' });
  ann('task_add', { id: 't1', section_id: 's', content: 'One, two', description: 'a\nb', priority: 2, labels: ['x', 'big deal'],
    due: { date: '2026-12-30T08:00:00.000Z', timezone: 'Europe/Berlin', string: 'x', lang: 'en', is_recurring: false }, duration: { amount: 2, unit: 'day' } });
  ann('task_add', { id: 't2', parent_id: 't1', content: '* Two', due: { date: '2026-12-28', timezone: null, string: 'jeden Montag', lang: 'de', is_recurring: true },
    deadline: { date: '2026-12-31', lang: 'en' } });
  ann('task_add', { id: 't3', project_id: 'p', content: 'Three', due: { date: '2026-12-28T10:00:00', timezone: null, string: 'x', lang: 'en', is_recurring: false } });
  ann('task_add', { id: 'done', project_id: 'p', content: 'Done' });
  ann('task_complete', { id: 'done' });
  ann('comment_add', { id: 'c', task_id: 't2', content: 'Note' });

  const csv = exportProjectCsv(w.store, 'p', { users });
  expect(csv).toContain('Ann (Boss) (ann)');
  expect(csv).not.toContain('Done');
  const { result, tasks, task } = load(csv, { members: users });
  expect(result).toMatchObject({ problems: [], layout: 'calendar', description: 'About, "this"' });
  expect(tasks).toHaveLength(3);
  expect(task('One, two')).toMatchObject({
    description: 'a\nb', priority: 2, labels: ['x', 'big_deal'], duration: { amount: 2, unit: 'day' },
    due: { date: '2026-12-30T08:00:00.000Z', timezone: 'Europe/Berlin' },
  });
  expect(task('* Two')).toMatchObject({
    parent_id: task('One, two').id, comment_count: 1, deadline: { date: '2026-12-31' }, due: { date: '2026-12-28', string: 'jeden Montag', lang: 'de' },
  });
  expect(task('Three')).toMatchObject({ section_id: null, due: { date: '2026-12-28T10:00:00' } });

  const relative = exportProjectCsv(w.store, 'p', { relative_to: '2026-12-25' });
  expect(relative).toContain('in 3 days 10:00');
  expect(load(relative).task('Three').due!.date).toBe('2026-12-28T10:00:00');
  expect(load(relative).task('* Two').deadline!.date).toBe('2026-12-31');
});

test('hostile files: too many columns, attachments without an end', () => {
  expect(() => load(`TYPE,CONTENT${','.repeat(20_000)}\n${'x\n'.repeat(5000)}`)).toThrow('columns');
  const started = Date.now();
  load(`TYPE,CONTENT\nnote,"${'[[file {'.repeat(100_000)}"`);
  expect(Date.now() - started).toBeLessThan(1000);
});
