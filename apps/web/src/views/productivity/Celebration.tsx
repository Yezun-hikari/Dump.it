import { useCallback, useEffect, useRef, useState } from 'react';
import type { Completion } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { useNow, useSettings } from '../../lib/hooks.ts';
import { localValue } from '../../lib/store.ts';
import { toast } from '../../lib/toast.ts';
import type { ProductivityData } from './data.ts';
import { justReached } from './goal.ts';
import '../../styles/productivity.css';

/** First day of the period that was celebrated last, so that reopening a task does not start it again. */
const celebrated = localValue<{ day: string; week: string }>('dumpit.celebrated', { day: '', week: '' });

/** Once in the shell: confetti and a message when a goal is reached on this device. */
export function Celebration({ completed }: { completed: Completion[] }) {
  const { karma_enabled, celebrations, daily_goal, weekly_goal } = useSettings();
  const today = useNow().now.slice(0, 10);
  const [party, setParty] = useState(0);
  const before = useRef(completed);
  const week = useRef<{ from: string; done: number } | null>(null);
  const enabled = karma_enabled && celebrations;

  const celebrate = useCallback((kind: 'day' | 'week', period: string, goal: number) => {
    if (celebrated.get()[kind] === period) return;
    celebrated.set({ ...celebrated.get(), [kind]: period });
    toast(t(kind === 'day' ? 'productivity.celebrate_day' : 'productivity.celebrate_week', { n: goal }));
    setParty(Date.now());
  }, []);

  useEffect(() => {
    const old = before.current;
    before.current = completed;
    if (enabled && justReached(old, completed, daily_goal, Date.now())) celebrate('day', today, daily_goal);
    if (!enabled || !weekly_goal) return;
    // Only the server knows the whole week. It needs a moment to get the new completion.
    const timer = setTimeout(() => {
      api.get<ProductivityData>('/productivity').then(({ weekly }) => {
        const from = weekly.bars.at(-1)!.from;
        const last = week.current;
        week.current = { from, done: weekly.done };
        if (last?.from === from && last.done < weekly.goal && weekly.done >= weekly.goal) celebrate('week', from, weekly.goal);
      }, () => {}); // offline: no party for the week
    }, 2000);
    return () => clearTimeout(timer);
  }, [completed, enabled, daily_goal, weekly_goal, today, celebrate]);

  useEffect(() => {
    if (!party) return;
    const timer = setTimeout(() => setParty(0), 4000);
    return () => clearTimeout(timer);
  }, [party]);
  if (!party) return null;
  return <div className="confetti" aria-hidden="true">{Array.from({ length: 48 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${((i * i * 7) % 17) * 0.07}s` }} />)}</div>;
}
