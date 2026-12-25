import { useEffect, useMemo, useState } from 'react';
import { addDays, toInstant, toLocal, type Color, type Completion, type LocalDate, type Task } from '@dumpit/shared';
import { api } from '../../lib/api.ts';
import { useList, useSettings } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import type { TaskContext } from '../tasks/index.ts';
import type { ExternalEvent } from './entries.ts';

export interface EventCalendar { id: string; name: string; color: Color }
const NONE = { events: [] as ExternalEvent[], calendars: new Map<string, EventCalendar>() };

/** Events of subscribed calendars, read again every hour. Without connection the calendar just has none. */
export function useExternalEvents(enabled: boolean, from: LocalDate, to: LocalDate, hour: string): typeof NONE {
  const [data, setData] = useState(NONE);
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    Promise.all([
      api.get<{ results: ExternalEvent[] }>('/calendar-events', { from, to }, abort.signal),
      api.get<{ results: EventCalendar[] }>('/calendars', {}, abort.signal),
    ]).then(([e, c]) => setData({ events: e.results, calendars: new Map(c.results.map((x) => [x.id, x])) }), () => {});
    return () => abort.abort();
  }, [enabled, from, to, hour]);
  return enabled ? data : NONE;
}

/** Completed tasks and past occurrences of the days. What the server answers goes into the store, so changes show at once. */
export function useCompleted(enabled: boolean, context: TaskContext, from: LocalDate, to: LocalDate, open: Task[]) {
  const { store, user_id } = getClient();
  const { timezone } = useSettings();
  const { project_id } = context;
  const mine = context.view === 'today' || context.view === 'upcoming';
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    const query = {
      from: new Date(toInstant(from, timezone)).toISOString(), to: new Date(toInstant(addDays(to, 1), timezone)).toISOString(),
      limit: 200, project_id, user_id: mine ? user_id : undefined,
    };
    const load = async () => {
      let cursor: string | null | undefined;
      do {
        const page: { completions: Completion[]; tasks: Task[]; next_cursor: string | null } = await api.get('/completed', { ...query, cursor }, abort.signal);
        if (abort.signal.aborted) return;
        getClient().remember('task', page.tasks);
        getClient().remember('completion', page.completions);
        cursor = page.next_cursor;
      } while (cursor);
    };
    load().catch(() => {}); // offline: what is known already stays visible
    return () => abort.abort();
  }, [enabled, from, to, timezone, project_id, mine, user_id]);

  const checked = useList('task', { checked: true });
  const completions = useList('completion', { is_occurrence: true });
  return useMemo(() => {
    if (!enabled) return { done: [], occurrences: [] };
    const visible = (at: string | null) => { const day = at && toLocal(at, timezone).slice(0, 10); return !!day && day >= from && day <= to; };
    const ids = new Set(open.map((x) => x.id));
    return {
      done: checked.filter((x) => visible(x.completed_at) && (project_id ? x.project_id === project_id : mine && x.completed_by_id === user_id)),
      occurrences: completions
        .filter((c) => visible(c.completed_at) && (project_id ? c.project_id === project_id : mine ? c.user_id === user_id : ids.has(c.task_id)))
        .flatMap((completion) => { const task = store.get('task', completion.task_id); return task ? [{ completion, task }] : []; }),
    };
  }, [enabled, checked, completions, open, project_id, mine, user_id, timezone, from, to, store]);
}
