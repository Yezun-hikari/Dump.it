import { useRef, useState, type ReactNode } from 'react';
import { COLORS, formatDue, type QuickAddAction } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { useNow, useSettings, useUsers, useVersion } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { viewInfo } from '../../lib/views.ts';
import { Avatar, Icon, Menu, tip, type IconName, type MenuItems } from '../../ui/index.ts';
import { formatDay } from './Calendar.tsx';
import { DatePopover, DeadlinePopover, durationText } from './dates.tsx';
import { assignees, type TaskFields } from './logic.ts';
import { AssigneePicker, LabelPopover, priorityColor, PriorityMenu, ProjectPicker, ReminderPopover, useReminderText } from './pickers.tsx';

export type AttributeId = Exclude<QuickAddAction['id'], 'attachment'> | 'project';
const ICONS: Record<AttributeId, IconName> = {
  date: 'today', deadline: 'deadline', priority: 'flag', assignee: 'person', reminders: 'alarm', labels: 'label', location: 'location', project: 'hash',
};

/** The popover that edits one attribute. */
export function AttributePopover({ id, anchor, value, onChange, onClose }: {
  id: AttributeId; anchor: HTMLElement; value: TaskFields; onChange(patch: Partial<TaskFields>): void; onClose(): void;
}) {
  const props = { anchor, onClose };
  switch (id) {
    case 'date': return <DatePopover {...props} value={{ due: value.due, duration: value.duration }} onChange={onChange} />;
    case 'deadline': return <DeadlinePopover {...props} value={value.deadline} due={value.due} onChange={(deadline) => onChange({ deadline })} />;
    case 'priority': return <PriorityMenu {...props} value={value.priority} onChange={(priority) => onChange({ priority: priority! })} />;
    case 'labels': return <LabelPopover {...props} value={value.labels} onChange={(labels) => onChange({ labels })} />;
    case 'assignee': return <AssigneePicker {...props} project_id={value.project.project_id} value={value.assignee_id} onChange={(assignee_id) => onChange({ assignee_id })} />;
    case 'project': return <ProjectPicker {...props} value={value.project} onChange={(project) => onChange({ project: project! })} />;
    case 'reminders': case 'location':
      return <ReminderPopover {...props} kind={id === 'location' ? 'place' : undefined} value={value.reminders} due={value.due} project_id={value.project.project_id} onChange={(reminders) => onChange({ reminders })} />;
  }
}

/** Text of an attribute, or null while it is not set. */
export function useAttributeText(value: TaskFields): (id: AttributeId) => ReactNode {
  const ctx = useNow();
  const { time_format } = useSettings();
  const users = useUsers();
  const describe = useReminderText();
  useVersion('project', 'section');
  const list = (r: TaskFields['reminders']) => (r.length === 1 ? describe(r[0]!) : r.length ? t('quickadd.reminder_count', { n: r.length }) : null);
  return (id) => {
    switch (id) {
      case 'date': return [value.due && formatDue(value.due, getLang(), ctx, time_format), value.duration && durationText(value.duration)].filter(Boolean).join(' · ') || null;
      case 'deadline': return value.deadline && formatDay(value.deadline.date, { day: 'numeric', month: 'short', ...(value.deadline.date.slice(0, 4) !== ctx.now.slice(0, 4) && { year: 'numeric' }) });
      case 'priority': return value.priority < 4 ? t('quickadd.p_short', { n: value.priority }) : null;
      case 'labels': return value.labels.join(', ') || null;
      case 'assignee': return users.find((u) => u.id === value.assignee_id)?.name ?? null;
      case 'reminders': return list(value.reminders.filter((r) => r.type !== 'location'));
      case 'location': return list(value.reminders.filter((r) => r.type === 'location'));
      case 'project': {
        const section = value.project.section_id && getClient().store.get('section', value.project.section_id)?.name;
        return [viewInfo(`project:${value.project.project_id}`).title, section].filter(Boolean).join(' / ');
      }
    }
  };
}

export function AttributeIcon({ id, value, size = 18 }: { id: AttributeId; value: TaskFields; size?: number }) {
  const users = useUsers();
  if (id === 'assignee' && value.assignee_id) return <Avatar user={users.find((u) => u.id === value.assignee_id)} size={size} />;
  if (id === 'project') {
    const info = viewInfo(`project:${value.project.project_id}`);
    return <Icon name={info.icon} size={size} color={info.color && info.icon !== 'inbox' ? COLORS[info.color] : undefined} />;
  }
  return <Icon name={id === 'date' && value.due?.is_recurring ? 'recurring' : ICONS[id]} size={size} color={id === 'priority' ? priorityColor(value.priority) : undefined} />;
}

export function Chip({ id, value, onChange, label }: { id: AttributeId; value: TaskFields; onChange(patch: Partial<TaskFields>): void; label: boolean }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const text = useAttributeText(value)(id);
  const name = t(`quickadd.${id}`);
  return (
    <>
      <button type="button" className={`pill pill-${id} ${text ? 'set' : ''}`} aria-haspopup="dialog" aria-expanded={!!anchor} aria-label={text ? `${name}: ${String(text)}` : name} {...tip(name)} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <AttributeIcon id={id} value={value} />{(text || label) && <span>{text ?? name}</span>}
      </button>
      {anchor && <AttributePopover id={id} anchor={anchor} value={value} onChange={onChange} onClose={() => setAnchor(null)} />}
    </>
  );
}

/** Buttons for the attributes in the order of the settings; hidden ones are in the menu at the end until they are set. */
export function Chips({ value, onChange, attach, menu = [], moreRef }: {
  value: TaskFields; onChange(patch: Partial<TaskFields>): void; attach?: { button(label: boolean): ReactNode; item: MenuItems[number] }; menu?: MenuItems; moreRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const { quick_add } = useSettings();
  const { store } = getClient();
  const users = useUsers();
  const text = useAttributeText(value);
  const own = useRef<HTMLButtonElement>(null);
  const more = moreRef ?? own;
  const [open, setOpen] = useState<'menu' | AttributeId | null>(null);
  const usable = quick_add.actions.filter((a) => a.id !== 'assignee' || assignees(store, value.project.project_id, users).length > 0);
  const shown = usable.filter((a) => a.visible || (a.id !== 'attachment' && text(a.id)));
  const items: MenuItems = [
    ...usable.filter((a) => !shown.includes(a)).map((a) => (a.id === 'attachment' ? attach?.item
      : { label: t(`quickadd.${a.id}`), icon: ICONS[a.id], onSelect: () => setOpen(a.id as AttributeId) })),
    ...menu,
  ];
  return (
    <div className="pills">
      {shown.map((a) => (a.id === 'attachment'
        ? attach && <span key={a.id}>{attach.button(quick_add.labels)}</span>
        : <Chip key={a.id} id={a.id} value={value} onChange={onChange} label={quick_add.labels} />))}
      {items.some(Boolean) && <button ref={more} type="button" className="pill pill-more" aria-label={t('quickadd.more')} aria-haspopup="menu" aria-expanded={open === 'menu'} {...tip(t('quickadd.more'))} onClick={() => setOpen(open ? null : 'menu')}><Icon name="more" size={18} /></button>}
      {open === 'menu' && <Menu anchor={more.current!} label={t('quickadd.more')} items={items} onClose={() => setOpen(null)} />}
      {open && open !== 'menu' && <AttributePopover id={open} anchor={more.current!} value={value} onChange={onChange} onClose={() => setOpen(null)} />}
    </div>
  );
}
