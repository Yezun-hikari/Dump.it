import { CommandError, csvToCommands, nowContext, type CsvImport, type UserPublic } from '@dumpit/shared';
import { t, type MessageKey } from '../../i18n/index.ts';
import { getSettings } from '../../lib/hooks.ts';

const WHAT = { task: 'The task name', description: 'The description', project: 'The project description', section: 'The section name', comment: 'The comment' };
const PATTERNS: [RegExp, string][] = [
  [/^Unknown time zone "(.*)"$/s, 'p_zone'], [/^Date "(.*)" was not understood$/s, 'p_date'], [/^Deadline "(.*)" was not understood$/s, 'p_deadline'], [/^Duration "(.*)" was not understood$/s, 'p_duration'],
  [/^"(.*)" cannot be assigned here, the task has no assignee$/s, 'p_person'], [/^Priority "(.*)" is not 1 to 4$/s, 'p_priority'], [/^Indent "(.*)" is not possible here, (\d+) was used$/s, 'p_indent'],
  [/^The reminder was not imported$/, 'p_reminder'], [/^Row skipped, unknown type "(.*)"$/s, 'p_type'], [/^Row skipped, the (?:task|section|note) is empty$/, 'p_empty'],
];
/** The reports of the shared CSV reader are in English. An unknown one is shown as it is. */
export function problemText(message: string): string {
  const cut = /^(.*) was cut to (\d+) characters$/.exec(message);
  const what = cut && Object.entries(WHAT).find(([, text]) => text === cut[1])?.[0];
  if (what) return t('templates.p_cut', { what: t(`templates.w_${what}` as MessageKey), max: cut[2]! });
  for (const [pattern, key] of PATTERNS) {
    const m = pattern.exec(message);
    if (m) return t(`templates.${key}` as MessageKey, { x: m[1] ?? '', max: m[2] ?? '' });
  }
  return message;
}

/** null = not a project file. */
export function readCsv(csv: string, members?: UserPublic[]): CsvImport | null {
  const settings = getSettings();
  try {
    return csvToCommands(csv, { project_id: 'preview' }, { now: nowContext(new Date().toISOString(), settings), lang: settings.lang, newId: () => crypto.randomUUID(), members });
  } catch (e) {
    if (e instanceof CommandError) return null;
    throw e;
  }
}
/** As the server does it: files of older spreadsheets are not UTF-8. */
export async function fileText(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
export const MAX_CSV = 5 * 1024 * 1024;
