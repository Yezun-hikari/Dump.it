import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { pointerWithin } from '@dnd-kit/core';
import { addDays, type ID, type LocalDate } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { dispatch, getSettings } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { viewInfo } from '../../lib/views.ts';
import { dragData, useDragKind } from '../../shell/dnd.tsx';
import * as actions from '../tasks/actions.ts';
import { HOUR, type Drag, type EntryDragData } from './context.ts';
import type { Entry } from './entries.ts';
import { placeName } from './format.ts';
import { daysBetween, minuteOf, moveTo, snap, stepTarget, type Mode, type Target } from './layout.ts';

const TICK = 40;
const EDGE = 26; // px at the sides where holding a task turns the page
const HOLD = 700;
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyK: [0, -1], ArrowDown: [0, 1], KeyJ: [0, 1], ArrowLeft: [-1, 0], KeyH: [-1, 0], ArrowRight: [1, 0], KeyL: [1, 0],
};

interface Options {
  root: RefObject<HTMLElement | null>;
  mode: Mode; days: LocalDate[]; today: LocalDate;
  single: boolean; // no other days
  selected: ReadonlySet<ID>;
  movable(id: ID): boolean;
  turn(n: number): void;
  show(date: LocalDate): void;
  overlay(entry: Entry, n: number): ReactNode;
}

/**
 * Moving entries. The place under the pointer is looked up in the page (`data-drop`, `data-date`) on a timer, because the
 * page scrolls and turns below a pointer that does not move. With the keyboard only the target moves, not the entry.
 */
export function useDrag(o: Options) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [target, setState] = useState<Target | null>(null);
  const current = useRef<Target | null>(null);
  const started = useRef<Drag | null>(null); // the shell draws the overlay before `drag` arrives there
  const point = useRef<{ x: number; y: number } | null>(null);
  const latest = useRef(o);
  useEffect(() => { latest.current = o; });

  const setTarget = (next: Target | null) => {
    if (JSON.stringify(next) === JSON.stringify(current.current)) return;
    current.current = next;
    setState(next);
  };
  const locate = ({ grab, shift }: Pick<Drag, 'grab' | 'shift'>): Target | null => {
    const p = point.current;
    const el = p && document.elementsFromPoint(p.x, p.y).map((x) => x.closest<HTMLElement>('[data-drop]')).find(Boolean);
    if (!el || !o.root.current?.contains(el)) return null;
    const { drop, date } = el.dataset;
    if (drop === 'panel') return { zone: 'panel' };
    if (drop === 'slot') return { zone: 'slot', date: date!, minute: snap(((p!.y - grab - el.getBoundingClientRect().top) / HOUR) * 60) };
    return { zone: drop as 'allday' | 'day', date: addDays(date!, -shift) };
  };

  useEffect(() => {
    if (!drag || drag.keyboard) return;
    let edge = { side: 0, since: 0 };
    const timer = setInterval(() => {
      const p = point.current;
      if (!p) return;
      const { root, single, turn } = latest.current;
      const scroller = root.current?.querySelector<HTMLElement>('[data-scroll]');
      const body = root.current?.querySelector('.cal-body')?.getBoundingClientRect();
      if (!body) return;
      const inside = p.x > body.left && p.x < body.right && p.y > body.top && p.y < body.bottom;
      if (scroller && inside) {
        const top = body.top + (scroller.querySelector<HTMLElement>('.cal-top')?.offsetHeight ?? 0);
        if (p.y > body.bottom - 40) scroller.scrollBy(0, 10);
        else if (p.y > top && p.y < top + 30) scroller.scrollBy(0, -10);
      }
      const side = !inside || single ? 0 : p.x < body.left + EDGE ? -1 : p.x > body.right - EDGE ? 1 : 0;
      if (side !== edge.side) edge = { side, since: Date.now() };
      else if (side && Date.now() - edge.since > HOLD) { edge.since = Date.now(); turn(side); }
      setTarget(locate(drag));
    }, TICK);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `latest` holds the rest
  }, [drag]);

  const finish = () => { setDrag(null); setTarget(null); point.current = null; };

  function drop(ids: ID[], to: Target) {
    const { store } = getClient();
    const commands = ids.flatMap((id) => {
      const task = store.get('task', id);
      const change = task && moveTo(task, to, ids.length > 1, getSettings().timezone, getLang());
      return change ? [{ type: 'task_update', args: { id, ...change } }] : [];
    });
    const n = commands.length;
    if (!n) return;
    const place = placeName(to.zone !== 'panel' && ids.length > 1 ? { zone: 'day', date: to.date } : to);
    dispatch(commands, { toast: to.zone === 'panel' ? t('calendar.unscheduled', { n }) : t('calendar.moved', { n, place }) });
  }
  function dropOnView(ids: ID[], view: string) {
    if (view === 'today') return drop(ids, { zone: 'day', date: o.today });
    const name = view.slice(view.indexOf(':') + 1);
    if (view.startsWith('project:')) return actions.moveToProject(ids, { project_id: name, section_id: null });
    if (view.startsWith('label:')) return actions.setLabels(ids, [], [name]);
    const inbox = getClient().store.list('project', { is_inbox: true, owner_id: getClient().user_id })[0];
    if (inbox) actions.moveToProject(ids, { project_id: inbox.id, section_id: null });
  }

  useDragKind('calendar', {
    accepts: ({ view }) => !!view && (['today', 'inbox'].includes(view) || /^(project|label):/.test(view)) && viewInfo(view).exists,
    overlay: () => started.current && !started.current.keyboard && o.overlay(started.current.entry, started.current.ids.length),
    collision: (args) => {
      point.current = args.pointerCoordinates;
      return args.pointerCoordinates ? pointerWithin(args) : [];
    },
    onStart(e) {
      const { entry } = dragData(e.active) as EntryDragData;
      const id = entry.task!.id;
      const ids = o.selected.has(id) ? [...o.selected].filter(o.movable) : [id];
      const event = e.activatorEvent;
      const keyboard = event instanceof KeyboardEvent;
      let grab = 0;
      let shift = 0;
      if (keyboard) {
        const date = o.days.includes(entry.from) ? entry.from : o.days.includes(o.today) ? o.today : o.days[0]!;
        setTarget(o.mode === 'month' || o.mode === 'agenda' ? { zone: 'day', date } : entry.start ? { zone: 'slot', date, minute: minuteOf(entry.start) } : { zone: 'allday', date });
      } else {
        const { clientX, clientY } = 'touches' in event ? (event as TouchEvent).touches[0]! : (event as MouseEvent);
        const box = (event.target as Element).closest('.cal-block')?.getBoundingClientRect();
        if (box) grab = clientY - box.top;
        point.current = { x: clientX, y: clientY };
        // A bar over several days keeps the day under the pointer.
        const at = entry.from < entry.to && !entry.start && !String(e.active.id).startsWith('panel:') ? locate({ grab, shift }) : null;
        if (at && at.zone !== 'panel') shift = daysBetween(entry.from, at.date);
      }
      started.current = { source: String(e.active.id), entry, ids, keyboard, grab, shift };
      setDrag(started.current);
    },
    keyboard(e, { currentCoordinates }) {
      const [x, y] = ARROWS[e.code]!;
      const to = current.current && stepTarget(current.current, o.mode, o.single ? 0 : x, o.mode === 'agenda' && x ? 0 : y, e.shiftKey);
      if (to) {
        setTarget(to);
        if (to.zone !== 'panel' && !o.days.includes(to.date)) o.show(to.date);
      }
      return currentCoordinates;
    },
    onEnd(e) {
      const view = dragData(e.over)?.view;
      const to = !drag ? null : drag.keyboard ? current.current : locate(drag);
      finish();
      if (!drag) return;
      if (view) dropOnView(drag.ids, view);
      else if (to) drop(drag.ids, to);
      if (drag.keyboard) {
        // Drag and drop gives the focus back only if the entry is still where it was.
        setTimeout(() => o.root.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(drag.entry.key)}"]`)?.focus(), 50);
      }
    },
    onCancel: finish,
  });
  return { drag, target };
}
