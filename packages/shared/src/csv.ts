import { dueLocal, parseDate, toInstant, toLocal, type NowContext } from './dates.ts';
import { CommandError } from './engine/validate.ts';
import { keyBetween } from './order.ts';
import {
  LIMITS, type Command, type Comment, type Deadline, type Due, type Duration, type FileRef, type ID, type Lang, type Layout,
  type LocalDate, type Store, type Task, type UserPublic,
} from './types.ts';

const HEADER = [
  'TYPE', 'CONTENT', 'DESCRIPTION', 'IS_COLLAPSED', 'PRIORITY', 'INDENT', 'AUTHOR', 'RESPONSIBLE', 'DATE', 'DATE_LANG', 'TIMEZONE',
  'DURATION', 'DURATION_UNIT', 'DEADLINE', 'DEADLINE_LANG',
] as const;
type Row = Partial<Record<(typeof HEADER)[number] | 'REMINDER_TYPE', string>>;

// ---------- RFC 4180 ----------
/** Rows with the number of the line where they start. */
function parseCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const endRow = () => {
    rows.push({ line: start, cells: [...cells, cell] });
    cells = [];
    cell = '';
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (input[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      cells.push(cell);
      cell = '';
    } else if (c === '\n') {
      endRow();
      start = line;
    } else cell += c;
  }
  if (quoted) throw new CommandError('invalid', `The CSV file has an unclosed quote in the row that starts at line ${start}`);
  if (cell || cells.length) endRow();
  return rows;
}

const quote = (value: string) => (/[",\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

// ---------- export ----------
export interface CsvExportOptions {
  /** For the names of authors and assignees. */
  users?: UserPublic[];
  /** Write one-time dates relative to this day (`in 3 days`), for templates. */
  relative_to?: LocalDate;
  /** Link for attachments; without it only the file name is written. */
  file_url?: (file: FileRef) => string;
}

const byOrder = (a: { order_key: string; id: ID }, b: { order_key: string; id: ID }) =>
  (a.order_key < b.order_key || (a.order_key === b.order_key && a.id < b.id) ? -1 : 1);

export function exportProjectCsv(store: Store, project_id: ID, opts: CsvExportOptions = {}): string {
  const project = store.get('project', project_id);
  if (!project) throw new CommandError('not_found', 'Project not found');
  const lines = [HEADER.join(',')];
  const write = (row: Row) => lines.push(HEADER.map((column) => quote(row[column] ?? '')).join(','));

  const person = (id: ID | null) => (id === null ? '' : `${opts.users?.find((u) => u.id === id)?.name ?? ''} (${id})`.trim());
  const day = (date: LocalDate): string => {
    if (!opts.relative_to || date < opts.relative_to) return date;
    const days = (Date.parse(date) - Date.parse(opts.relative_to)) / 864e5;
    return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  };
  const dateCells = (due: Due): Row => {
    const TIMEZONE = due.timezone ?? '';
    if (due.is_recurring) return { DATE: due.string, DATE_LANG: due.lang, TIMEZONE };
    const { date, time } = dueLocal(due, due.timezone ?? 'UTC');
    return { DATE: time === null ? day(date) : `${day(date)} ${time}`, DATE_LANG: 'en', TIMEZONE };
  };

  const tasks = store.list('task', { project_id, checked: false }).sort(byOrder);
  const comments = store.list('comment', { project_id }).sort((a, b) => (a.created_at + a.id < b.created_at + b.id ? -1 : 1));
  const children = group(tasks, (t) => t.parent_id ?? `section:${t.section_id}`);
  const notes = group(comments, (c) => c.task_id ?? '');

  const writeNote = ({ file, content, author_id }: Comment) => {
    const link = file && (opts.file_url ? `[${file.name}](${opts.file_url(file)})` : file.name);
    write({ TYPE: 'note', CONTENT: [content, link].filter(Boolean).join('\n'), AUTHOR: person(author_id) });
  };
  const writeTask = (task: Task, indent: number) => {
    write({
      TYPE: 'task', DESCRIPTION: task.description,
      // Labels are part of the text and end at a space.
      CONTENT: [task.content, ...task.labels.map((l) => `@${l.replace(/\s+/g, '_')}`)].join(' '),
      IS_COLLAPSED: task.is_collapsed ? 'True' : 'False', PRIORITY: String(task.priority), INDENT: String(indent),
      AUTHOR: person(task.created_by_id), RESPONSIBLE: person(task.assignee_id),
      ...(task.due && dateCells(task.due)),
      ...(task.duration && { DURATION: String(task.duration.amount), DURATION_UNIT: task.duration.unit }),
      ...(task.deadline && { DEADLINE: day(task.deadline.date), DEADLINE_LANG: 'en' }),
    });
    notes.get(task.id)?.forEach(writeNote);
    children.get(task.id)?.forEach((child) => writeTask(child, indent + 1));
  };

  const layout = store.get('view_options', `project:${project_id}:default`)?.layout ?? 'list';
  write({ TYPE: 'meta', CONTENT: `view_style=${layout}`, DESCRIPTION: project.description });
  notes.get('')?.forEach(writeNote);
  children.get('section:null')?.forEach((task) => writeTask(task, 1));
  for (const section of store.list('section', { project_id, is_archived: false }).sort(byOrder)) {
    write({});
    write({ TYPE: 'section', CONTENT: section.name, DESCRIPTION: section.description, IS_COLLAPSED: section.is_collapsed ? 'True' : 'False' });
    children.get(`section:${section.id}`)?.forEach((task) => writeTask(task, 1));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function group<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
}

// ---------- import ----------
export interface CsvImportContext {
  now: NowContext;
  lang: Lang; // for dates without DATE_LANG
  newId: () => ID; // crypto.randomUUID
  /** People who can be assigned in the target project; without it nobody gets assigned. */
  members?: UserPublic[];
}
export interface CsvImport {
  commands: Command[];
  /** Every row or value that was not taken over completely. */
  problems: { line: number; message: string }[];
  /** From the meta row, for the caller to use when the project is new. */
  layout: Layout | null;
  description: string;
  /** All names used, so that the caller can create missing personal labels. */
  labels: string[];
}

const LAYOUTS: string[] = ['list', 'board', 'calendar', 'table'] satisfies Layout[];
const isTrue = (value: string | undefined) => value?.trim().toLowerCase() === 'true';

/** Commands that add the content of a CSV file to a project. */
export function csvToCommands(csv: string, target: { project_id: ID }, ctx: CsvImportContext): CsvImport {
  const [header, ...rows] = parseCsv(csv).filter((r) => r.cells.some((c) => c.trim()));
  const columns = header?.cells.map((c) => c.trim().toUpperCase()) ?? [];
  if (!columns.includes('TYPE') || !columns.includes('CONTENT'))
    throw new CommandError('invalid', 'This is not a project CSV file, the columns TYPE and CONTENT are missing');
  if (columns.length > 100) throw new CommandError('invalid', 'The CSV file has more than 100 columns');

  const { project_id } = target;
  const result: CsvImport = { commands: [], problems: [], layout: null, description: '', labels: [] };
  const labelNames = new Set<string>();
  const add = (type: string, args: Record<string, unknown>) => result.commands.push({ uuid: ctx.newId(), type, args });

  let line = 0;
  const problem = (message: string) => result.problems.push({ line, message });
  const cut = (text: string, max: number, what: string) => {
    if (text.length <= max) return text;
    problem(`${what} was cut to ${max} characters`);
    return text.slice(0, max);
  };

  let section_id: ID | null = null;
  let path: ID[] = []; // the current task and its ancestors
  // Only lists that start empty get keys here; what goes to the project itself is appended by the engine.
  const lastKey = new Map<ID, string>();
  const nextKey = (list: ID) => {
    const key = keyBetween(lastKey.get(list) ?? null, null);
    lastKey.set(list, key);
    return key;
  };

  const parseIn = (text: string, language: string | undefined, now: NowContext): Due | null => {
    if (text.length > LIMITS.date_string) return null;
    const first: Lang = language?.startsWith('de') ? 'de' : language ? 'en' : ctx.lang;
    return parseDate(text, first, now) ?? parseDate(text, first === 'de' ? 'en' : 'de', now);
  };

  const readDue = (row: Row): Due | null => {
    const text = row.DATE?.trim();
    if (!text) return null;
    let timezone = row.TIMEZONE?.trim() || null;
    let now = ctx.now;
    if (timezone) {
      try {
        now = { ...now, tz: timezone, now: toLocal(toInstant(now.now, now.tz), timezone) };
      } catch {
        problem(`Unknown time zone "${timezone.slice(0, 50)}"`);
        timezone = null;
      }
    }
    const due = parseIn(text, row.DATE_LANG?.trim(), now);
    if (!due) problem(`Date "${text.slice(0, 100)}" was not understood`);
    if (!due || !timezone || due.date.length === 10 || due.date.endsWith('Z')) return due;
    return { ...due, date: new Date(toInstant(due.date, timezone)).toISOString(), timezone };
  };

  const readDeadline = (row: Row): Deadline | null => {
    const text = row.DEADLINE?.trim();
    if (!text) return null;
    const due = parseIn(text, row.DEADLINE_LANG?.trim(), ctx.now);
    if (due && !due.is_recurring) return { date: due.date.slice(0, 10), lang: due.lang };
    problem(`Deadline "${text.slice(0, 100)}" was not understood`);
    return null;
  };

  const readDuration = (row: Row): Duration | null => {
    const text = row.DURATION?.trim();
    if (!text || text === 'None') return null;
    const amount = Number(text);
    if (Number.isInteger(amount) && amount >= 1 && amount <= 100_000)
      return { amount, unit: row.DURATION_UNIT?.trim().toLowerCase() === 'day' ? 'day' : 'minute' };
    problem(`Duration "${text.slice(0, 50)}" was not understood`);
    return null;
  };

  const readAssignee = (row: Row): ID | null => {
    const text = row.RESPONSIBLE?.trim();
    if (!text) return null;
    const open = text.endsWith(')') ? text.lastIndexOf('(') : -1;
    const name = open < 0 ? text : text.slice(0, open).trim();
    const id = open < 0 ? null : text.slice(open + 1, -1);
    const named = ctx.members?.filter((m) => m.name === name) ?? [];
    const found = ctx.members?.find((m) => m.id === id) ?? (named.length === 1 ? named[0] : undefined);
    if (!found) problem(`"${text.slice(0, 100)}" cannot be assigned here, the task has no assignee`);
    return found?.id ?? null;
  };

  const readTask = (row: Row, text: string) => {
    const labels = new Set<string>();
    let content = text.replace(/(^|\s)@(\S+)/g, (all, _space, name: string) => {
      if (name.length > LIMITS.label_name || labels.size >= LIMITS.labels_per_task) return all;
      labels.add(name);
      return '';
    }).trim();
    if (!content) {
      content = text; // a name made of labels only
      labels.clear();
    }
    for (const name of labels) labelNames.add(name);

    const priorityText = row.PRIORITY?.trim() || '4';
    const priority = /^[1-4]$/.test(priorityText) ? Number(priorityText) : 4;
    if (String(priority) !== priorityText) problem(`Priority "${priorityText.slice(0, 20)}" is not 1 to 4`);

    const indentText = row.INDENT?.trim() || '1';
    const wanted = /^\d+$/.test(indentText) ? Number(indentText) : 1;
    const indent = Math.min(Math.max(1, wanted), path.length + 1, LIMITS.max_task_depth + 1);
    if (String(indent) !== indentText) problem(`Indent "${indentText.slice(0, 20)}" is not possible here, ${indent} was used`);
    path = path.slice(0, indent - 1);
    const parent_id = path.at(-1) ?? null;
    if (row.REMINDER_TYPE?.trim()) problem('The reminder was not imported');

    const id = ctx.newId();
    const list = parent_id ?? section_id;
    add('task_add', {
      id, project_id, section_id, parent_id, ...(list !== null && { order_key: nextKey(list) }),
      content: cut(content, LIMITS.task_content, 'The task name'),
      description: cut(row.DESCRIPTION ?? '', LIMITS.task_description, 'The description'),
      priority, labels: [...labels], due: readDue(row), deadline: readDeadline(row), duration: readDuration(row),
      assignee_id: readAssignee(row), is_collapsed: isTrue(row.IS_COLLAPSED),
    });
    path.push(id);
  };

  for (const { line: start, cells } of rows) {
    line = start;
    const row: Row = Object.fromEntries(columns.map((column, i) => [column, (cells[i] ?? '').replaceAll('\0', '')]));
    const type = row.TYPE!.trim().toLowerCase();
    const content = row.CONTENT!.trim();
    if (type === 'meta') {
      const layout = /view_style=(\w+)/.exec(content)?.[1];
      if (layout && LAYOUTS.includes(layout)) result.layout = layout as Layout;
      result.description = cut(row.DESCRIPTION ?? '', LIMITS.task_description, 'The project description');
    } else if (type !== 'task' && type !== 'section' && type !== 'note') problem(`Row skipped, unknown type "${type.slice(0, 50)}"`);
    else if (!content) problem(`Row skipped, the ${type} is empty`);
    else if (type === 'task') readTask(row, content);
    else if (type === 'section') {
      section_id = ctx.newId();
      path = [];
      add('section_add', {
        id: section_id, project_id, name: cut(content, LIMITS.section_name, 'The section name'),
        description: cut(row.DESCRIPTION ?? '', LIMITS.task_description, 'The description'), is_collapsed: isTrue(row.IS_COLLAPSED),
      });
    } else {
      const task_id = path.at(-1);
      const text = content.slice(0, 2 * LIMITS.comment).replace(/\[\[file (\{.*?\})\]\]/gs, attachmentLink);
      add('comment_add', { id: ctx.newId(), ...(task_id ? { task_id } : { project_id }), content: cut(text, LIMITS.comment, 'The comment') });
    }
  }
  result.labels = [...labelNames];
  return result;
}

/** Todoist writes attachments as JSON into the text. */
function attachmentLink(all: string, json: string): string {
  try {
    const { file_name, file_url } = JSON.parse(json) as Record<string, unknown>;
    return typeof file_url === 'string' && /^https?:/.test(file_url) ? `[${String(file_name ?? file_url)}](${file_url})` : all;
  } catch {
    return all;
  }
}
