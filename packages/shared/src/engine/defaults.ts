import type { ID, Lang, UserSettings, ViewOptions } from '../types.ts';

const EPOCH = '1970-01-01T00:00:00.000Z';

export function defaultSettings(user_id: ID, lang: Lang, tz: string): UserSettings {
  const de = lang === 'de';
  return {
    id: user_id, user_id, created_at: EPOCH, updated_at: EPOCH,
    lang, timezone: tz, time_format: de ? 24 : 12, date_format: de ? 'DMY' : 'MDY',
    week_start: 1, next_week: 1, weekend: 6,
    home_view: 'today',
    smart_date: true, reset_subtasks: true, sound: true, auto_accept_invites: false,
    theme: 'dumpit', appearance: 'system', sync_theme: true,
    auto_reminder: 0, snooze_minutes: 15, urgent_device_id: null,
    reminder_channels: { push: true, desktop: true, email: false },
    notify: { desktop: true, matrix: {} },
    daily_digest: false, morning_overview: null, evening_review: null, new_login_alert: true,
    karma_enabled: true, daily_goal: 5, weekly_goal: 25, days_off: [6, 7], celebrations: true,
    sidebar: { hidden: [], show_counts: true },
    nav_bar: ['today', 'upcoming', 'browse'],
    swipe: { left: 'schedule', right: 'complete' },
    quick_add: {
      actions: (['date', 'deadline', 'priority', 'assignee', 'reminders', 'labels', 'location', 'attachment'] as const)
        .map((id) => ({ id, visible: id === 'date' || id === 'priority' || id === 'reminders' || id === 'attachment' })),
      labels: true, description: true,
    },
    onboarding: { done: [], dismissed: false },
    ai_enabled: true,
  };
}

export function baseViewOptions(view: string): Omit<ViewOptions, 'id' | 'user_id' | 'project_id' | 'created_at' | 'updated_at'> {
  return {
    view, layout: view === 'assigned' ? 'board' : 'list',
    group_by: view === 'assigned' ? 'project' : 'none', sort_by: view.startsWith('project:') ? 'manual' : 'smart', sort_dir: 'asc', show_completed: false,
    filter: {},
    calendar: { mode: 'month', color_by: 'priority', future_occurrences: false },
    table: { columns: [], widths: {} },
  };
}
