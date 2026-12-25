import { useCallback, useEffect, useRef, useState } from 'react';
import type { Completion, ID, Task } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';

/** Loads the completed tasks of a project page by page into the store, where the view finds them. */
export function useCompletedOf(project_id: ID | undefined, enabled: boolean): { more: boolean; load(): void } {
  const [cursor, setCursor] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  const load = useCallback((from?: string) => {
    current.current?.abort();
    const abort = (current.current = new AbortController());
    api.get<{ completions: Completion[]; tasks: Task[]; next_cursor: string | null }>('/completed', { project_id, limit: 100, cursor: from }, abort.signal).then((page) => {
      if (abort.signal.aborted) return;
      getClient().remember('task', page.tasks);
      setCursor(page.next_cursor);
    }, () => { if (!abort.signal.aborted && from) toast(t('tasks.load_failed'), { kind: 'error' }); }); // offline: what is known already stays visible
  }, [project_id]);
  useEffect(() => {
    setCursor(null);
    if (!enabled || !project_id) return;
    load();
    return () => current.current?.abort();
  }, [enabled, project_id, load]);
  return { more: enabled && !!cursor, load: () => { if (cursor) load(cursor); } };
}
