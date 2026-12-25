import { describe, expect, it } from 'vitest';
import { nowContext, defaultSettings, parseDate, parseFilter, parseQuickAdd } from '@dumpit/shared';
import filters from '../../../../docs/guide/filters.md?raw';
import shortcuts from '../../../../docs/guide/shortcuts.md?raw';
import tasks from '../../../../docs/guide/tasks.md?raw';
import texts from '../i18n/shortcuts.ts';
import { SHORTCUTS, type ShortcutId } from './shortcuts.ts';

/** What the guide promises must work. */
const part = (text: string, title: string) => text.split(`\n## ${title}\n`)[1]!.split('\n## ')[0]!;
const code = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!);
const ctx = nowContext('2026-03-02T09:00:00.000Z', defaultSettings('me', 'en', 'UTC'));

describe('guide', () => {
  it('lists every shortcut', () => {
    const arrows: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
    const show = (key: string) => key.split(' ').map((step) => step.split('+').map((k) => `<kbd>${arrows[k] ?? k}</kbd>`).join('+')).join(' ');
    for (const [id, { keys }] of Object.entries(SHORTCUTS)) expect(shortcuts).toContain(`| ${keys.map(show).join(' or ')} | ${texts.en[id as ShortcutId]} |`);
  });
  it.each(code(part(tasks, 'Dates').split('**Settings')[0]!))('date: %s', (text) => {
    expect(parseQuickAdd(`Call ${text}`, { lang: 'en', ctx, smart_date: true, projects: [], sections: [], labels: [], users: [] })).toMatchObject({ content: 'Call', due: { date: expect.any(String) as string } });
  });
  it.each(code(part(tasks, 'Repeating tasks')).filter((x) => x.includes(' ')))('repeats: %s', (text) => {
    expect(parseDate(text, 'en', ctx)?.is_recurring).toBe(true);
  });
  it('quick add', () => {
    const r = parseQuickAdd('Clean tomorrow 5pm for 45min {30 March} p1 #Home /Kitchen @errands +Mia !30min before // text', {
      lang: 'en', ctx, smart_date: true, projects: [{ id: 'h', name: 'Home' }], sections: [{ id: 'k', name: 'Kitchen', project_id: 'h' }], labels: [], users: [{ id: 'm', name: 'Mia Berger', email: '' }],
    });
    expect(r).toMatchObject({ content: 'Clean', priority: 1, project: 'h', section: 'k', assignee: 'm', labels: ['errands'], description: 'text', duration: { amount: 45 }, deadline: { date: '2026-03-30' }, reminders: [{ minute_offset: 30 }] });
  });
  const queries = [...code(part(filters, 'Conditions')).filter((x) => !['others', 'due after:'].includes(x)), ...code(part(filters, 'Combine')).filter((x) => /\w/.test(x)), ...[...filters.matchAll(/```text\n(.*)\n```/g)].map((m) => m[1]!)];
  it.each(queries)('filter: %s', (query) => { expect(() => parseFilter(query, 'en')).not.toThrow(); });
});
