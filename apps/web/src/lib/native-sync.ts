import { useEffect, useMemo } from 'react';
import {
  addDays, arrange, COLORS, defaultViewOptions, dueInstant, dueLocal, formatDue, occurrences, toInstant,
  type Completion, type FilterEnv, type NowContext, type Reminder, type Task, type UserSettings,
} from '@dumpit/shared';
import { api } from './api.ts';
import { useFilterEnv, useList, useSettings, useVersion } from './hooks.ts';
import { platform, type LocationReminder, type ScheduledReminder, type WidgetData, type WidgetTask } from './platform.ts';
import { getClient } from './session.ts';
import { leader } from './sync.ts';
import { routePath } from './router.ts';
import { countOpen, favoriteViews, tasksOrNone, viewInfo } from './views.ts';

const DAYS = 30;
/** Task name without Markdown, for places that show plain text. */
export const plainText = (text: string) => text.replace(/^\* /, '').replace(/\[([^[\]]*)\]\([^)]{0,2000}\)/g, '$1').replace(/(\*\*|__|~~|`)/g, '').replace(/(^|[^\w*])\*(\S|\S[^*]*\S)\*(?![\w*])/g, '$1$2');

/** Times at which a reminder fires within the next days. */
export function reminderTimes(r: Reminder, task: Task, ctx: NowContext, now: number): number[] {
  const end = now + DAYS * 86_400_000;
  let times: number[] = [];
  if (r.type === 'relative') {
    // Only the current occurrence: the next one starts when this one is completed.
    if (task.due && r.minute_offset !== null && dueLocal(task.due, ctx.tz).time) times = [dueInstant(task.due, ctx.tz) - r.minute_offset * 60_000];
  } else if (r.type === 'absolute' && r.due) {
    const today = ctx.now.slice(0, 10);
    times = [r.due, ...(r.due.is_recurring ? occurrences(r.due, today, addDays(today, DAYS), ctx) : [])].map((d) => dueInstant(d, ctx.tz));
  }
  const fired = r.fired_at ? Date.parse(r.fired_at) : 0;
  return times.filter((at) => at > now && at > fired && at <= end);
}

export function buildReminders(reminders: Reminder[], getTask: (id: string) => Task | undefined, settings: UserSettings, ctx: NowContext, now: number, device_id?: string): ScheduledReminder[] {
  const list: ScheduledReminder[] = [];
  for (const r of reminders) {
    const task = getTask(r.task_id);
    if (!task || task.checked) continue;
    for (const at of reminderTimes(r, task, ctx, now)) {
      list.push({
        id: r.id, at, task_id: task.id, tag: `reminder:${r.id}:${at}`, title: plainText(task.content),
        body: task.due ? formatDue(task.due, settings.lang, ctx, settings.time_format) : plainText(task.description).slice(0, 200) || undefined,
        route: routePath('home', '', { task: task.id }),
        is_urgent: r.is_urgent && !!device_id && settings.urgent_device_id === device_id, snooze_minutes: settings.snooze_minutes,
      });
    }
  }
  return list.sort((a, b) => a.at - b.at).slice(0, 200);
}

/** Reminders at places. The server never marks them as fired, so they stay until the task is done. */
export function buildLocationReminders(reminders: Reminder[], getTask: (id: string) => Task | undefined, settings: UserSettings): LocationReminder[] {
  return reminders.flatMap((r) => {
    const task = getTask(r.task_id);
    if (r.type !== 'location' || !r.location || !task || task.checked) return [];
    const { name, lat, lng, radius_m, trigger } = r.location;
    return [{ id: r.id, task_id: task.id, tag: `reminder:${r.id}`, title: plainText(task.content), body: name || undefined, route: routePath('home', '', { task: task.id }), lat, lng, radius_m, trigger, snooze_minutes: settings.snooze_minutes }];
  });
}

function widgetData(tasks: Task[], env: FilterEnv, settings: UserSettings, completed: Completion[]): WidgetData {
  const { store, user_id, ctx } = env;
  const inbox = store.list('project', { is_inbox: true, owner_id: user_id }).map((p) => `project:${p.id}`);
  const shown = (x: Task): WidgetTask => {
    const project = store.get('project', x.project_id);
    const due = x.due && dueLocal(x.due, ctx.tz);
    return {
      id: x.id, content: plainText(x.content), priority: x.priority, due_text: x.due && formatDue(x.due, settings.lang, ctx, settings.time_format),
      is_overdue: !!due && (due.time ? dueInstant(x.due!, ctx.tz) < Date.now() : due.date < ctx.now.slice(0, 10)),
      color: COLORS[project?.color ?? 'charcoal'], project: project ? viewInfo(`project:${project.id}`).title : '',
    };
  };
  const mode = document.documentElement.dataset.mode;
  return {
    updated_at: Date.now(), date: ctx.now.slice(0, 10), lang: settings.lang,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    dark: settings.appearance === 'system' ? null : mode === 'dark',
    views: [...new Set(['today', 'upcoming', ...inbox, ...favoriteViews()])].map((view) => {
      const options = { ...(store.get('view_options', `${view}:${user_id}`) ?? defaultViewOptions(view, user_id)), show_completed: false };
      const sorted = new Set(arrange(tasksOrNone(view, tasks, env), options, env).flatMap((g) => g.tasks));
      return { view, title: viewInfo(view).title, tasks: [...sorted].slice(0, 100).map(shown) };
    }),
    completed_today: completed.length, daily_goal: settings.daily_goal,
  };
}

/** My completions of today. A full sync leaves completions out, so they are loaded once a day. */
export function useCompletedToday(): Completion[] {
  const client = getClient();
  const { ctx } = useFilterEnv();
  const start = toInstant(ctx.now.slice(0, 10), ctx.tz);
  useEffect(() => {
    // shortcut: at most one page, enough for the goal ring; load further pages if goals above 100 become common
    api.get<{ completions: Completion[] }>('/completed', { from: new Date(start).toISOString(), user_id: client.user_id, limit: 100 })
      .then((r) => client.remember('completion', r.completions), () => {}); // offline: only what is known locally
  }, [client, start]);
  const all = useList('completion', { user_id: client.user_id });
  return useMemo(() => all.filter((c) => Date.parse(c.completed_at) >= start), [all, start]);
}

/** Once in the shell: keeps badge, reminders and widget of the platform up to date. */
export function useNativeSync(completed: Completion[]): void {
  const env = useFilterEnv();
  const settings = useSettings();
  const tasks = useList('task', { checked: false });
  const reminders = useList('reminder', { user_id: env.user_id });
  const options = useVersion('view_options');
  const first = leader.use();
  useEffect(() => {
    if (!first) return;
    const timer = setTimeout(() => {
      platform.setBadge(countOpen(tasksOrNone('today', tasks, env)));
      const wanted = platform.kind === 'android' ? settings.reminder_channels.push : settings.reminder_channels.desktop;
      platform.scheduleReminders(wanted ? buildReminders(reminders, (id) => env.store.get('task', id), settings, env.ctx, Date.now(), platform.native?.device_id) : []);
      platform.native?.scheduleLocationReminders?.(wanted ? buildLocationReminders(reminders, (id) => env.store.get('task', id), settings) : []);
      if (platform.native?.updateWidget) platform.updateWidget(widgetData(tasks, env, settings, completed));
    }, 1000);
    return () => clearTimeout(timer);
  }, [first, env, settings, tasks, reminders, completed, options]);
}
