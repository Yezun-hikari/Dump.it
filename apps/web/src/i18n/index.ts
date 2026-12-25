import type { Lang } from '@dumpit/shared';
import type { Message } from './define.ts';
import auth from './auth.ts';
import calendar from './calendar.ts';
import collab from './collab.ts';
import common from './common.ts';
import detail from './detail.ts';
import github from './github.ts';
import notifications from './notifications.ts';
import productivity from './productivity.ts';
import quickadd from './quickadd.ts';
import search from './search.ts';
import settings from './settings.ts';
import shell from './shell.ts';
import shortcuts from './shortcuts.ts';
import tasks from './tasks.ts';
import templates from './templates.ts';
import views from './views.ts';

/** One file per feature area; its keys are prefixed with the area: `t('tasks.complete')`. */
const areas = {
  auth, calendar, collab, common, detail, github, notifications, productivity, quickadd, search, settings, shell, shortcuts, tasks, templates, views,
};
type Areas = typeof areas;
export type MessageKey = { [A in keyof Areas]: `${A}.${keyof Areas[A]['en'] & string}` }[keyof Areas];

const table = (lang: Lang) => new Map<string, Message>(
  Object.entries(areas).flatMap(([area, m]) => Object.entries(m[lang] as Record<string, Message>).map(([k, v]) => [`${area}.${k}`, v] as const)),
);
const messages = { en: table('en'), de: table('de') };

export const detectLang = (): Lang => (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en');

let lang: Lang = 'en';
export const getLang = () => lang;
/** Called by App before rendering. A change remounts the tree, therefore `t` needs no hook. */
export function setLang(next: Lang): void {
  lang = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  const message = messages[lang].get(key) ?? key;
  const text = typeof message === 'string' ? message : message[params.n === 1 ? 0 : 1];
  return text.replace(/\{(\w+)\}/g, (all, name: string) => {
    const value = params[name];
    return value === undefined ? all : typeof value === 'number' ? value.toLocaleString(lang) : value;
  });
}

/** For keys that come from data (error codes, notification types). */
export function hasMessage(key: string): key is MessageKey { return messages.en.has(key); }
