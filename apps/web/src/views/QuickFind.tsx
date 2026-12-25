import { useDeferredValue, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { COLORS, FilterError, parseFilter, type Project } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { publicUrl } from '../lib/api.ts';
import { useList, useSettings, useVersion } from '../lib/hooks.ts';
import { plainText } from '../lib/native-sync.ts';
import { openOverlay, type Overlays } from '../lib/overlays.ts';
import { getRoute, navigate, routePath, routeView, setQuery, viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { availableShortcuts, SHORTCUTS, triggerShortcut, type ShortcutId } from '../lib/shortcuts.ts';
import { toast } from '../lib/toast.ts';
import { isArchived, viewInfo } from '../lib/views.ts';
import { Keys } from '../shell/ShortcutOverview.tsx';
import { Dialog, Icon, projectIcon, type IconName } from '../ui/index.ts';
import '../styles/search.css';
import { linkPath, rank } from './search/find.ts';
import { addSearch, useRecent } from './search/recent.ts';
import { sectionPath } from './tasks/BlockHead.tsx';

interface Item { key: string; label: string; icon: IconName; color?: string; hint?: string; keys?: string; run(): void }
interface Group { title: string; items: Item[] }

const VIEWS = ['inbox', 'today', 'upcoming', 'assigned', 'filters-labels', 'projects', 'templates', 'reporting', 'productivity', 'notifications'];
/** Shortcuts that make no sense as an entry: they need a place on the screen or lead back to this dialog. */
const HIDDEN = new Set<ShortcutId>(['search', 'command_menu', 'go_project', 'go_label', 'go_section', 'open_task', 'open_help', 'focus_up', 'focus_down', 'focus_left', 'focus_right', 'focus_sidebar', 'focus_selection_bar']);
const ICONS: Partial<Record<ShortcutId, IconName>> = { quick_add: 'plus', ramble: 'microphone', new_project: 'hash', undo: 'undo', print: 'print', copy_link: 'link', toggle_sidebar: 'sidebar', show_shortcuts: 'keyboard', complete: 'check', delete_task: 'trash', open_settings: 'settings', open_theme: 'paintpalette', share_project: 'person_add', add_section: 'plus' };

const go = (path: string) => () => navigate(path);
const viewItem = (view: string): Item | null => {
  const { title, icon, color, exists } = viewInfo(view);
  return exists ? { key: `view:${view}`, label: title, icon, color: color && COLORS[color], run: go(viewPath(view)) } : null;
};
function commands(): Item[] {
  const available = availableShortcuts();
  const listed = (Object.keys(SHORTCUTS) as ShortcutId[]).filter((id) => available.has(id) && !HIDDEN.has(id)).map((id): Item => ({
    key: `command:${id}`, label: t(`shortcuts.${id}`), icon: ICONS[id] ?? (id.startsWith('go_') || id.startsWith('open_') ? 'arrow_right' : 'command_prompt'), keys: SHORTCUTS[id].keys[0],
    run: () => { if (!triggerShortcut(id)) toast(t('search.no_command')); },
  }));
  const extra = (label: string, icon: IconName, run: () => void): Item => ({ key: `command:${label}`, label, icon, run });
  return [
    ...listed,
    extra(t('search.label_add'), 'label', () => openOverlay('label')),
    extra(t('search.filter_add'), 'filter', () => openOverlay('filter')),
    extra(t('shell.workspace_add'), 'person_2', () => openOverlay('name', { kind: 'workspace' })),
    extra(t('views.templates'), 'template', go('/templates')),
    extra(`${t('views.projects')}: ${t('collab.show_archived')}`, 'archive', go('/projects?show=archived')),
    extra(t('shell.sync_now'), 'sync', () => { void getClient().sync().then(() => { if (!getClient().status.error) toast(t('search.sync_done')); }); }),
  ];
}

/** `commands`: the empty field lists the commands, otherwise what was viewed last. */
export default function QuickFind({ commands: menu = false, onClose }: Overlays['search'] & { onClose(): void }) {
  const { store, user_id } = getClient();
  const id = useId();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const query = useDeferredValue(text.trim());
  const { lang } = useSettings();
  const recent = useRecent();
  const tasks = useList('task', { checked: false });
  const version = useVersion('project', 'project_pref', 'section', 'label', 'filter', 'folder', 'workspace');
  const [all] = useState(commands);
  const [here] = useState(() => routeView(getRoute()));
  const list = useRef<HTMLDivElement>(null);

  const groups = useMemo((): Group[] => {
    const inProject = (p: Project | undefined) => (p?.is_inbox ? t('views.inbox') : p?.name);
    if (!query) {
      return menu ? [{ title: t('search.group_commands'), items: all }] : [
        { title: t('search.group_searches'), items: recent.searches.map((q): Item => ({ key: `q:${q}`, label: q, icon: 'search', run: go(routePath('search', '', { q })) })) },
        { title: t('search.group_recent'), items: recent.views.filter((v) => v !== here).flatMap((v) => viewItem(v) ?? []) },
        { title: t('search.group_commands'), items: all.slice(0, 5) },
      ];
    }
    const lookup = (x: string) => {
      const section = store.get('section', x);
      return store.get('task', x) ? routePath('home', '', { task: x }) : store.get('project', x) ? viewPath(`project:${x}`) : store.get('filter', x) ? viewPath(`filter:${x}`)
        : store.get('workspace', x) ? viewPath(`workspace:${x}`) : section ? sectionPath(section) : null;
    };
    const link = linkPath(query, publicUrl(), lookup);
    const projects = store.list('project', {}).filter((p) => !p.is_inbox && store.get('project_member', `${p.id}:${user_id}`) && !isArchived(p.id));
    const reachable = new Set([...projects.map((p) => p.id), ...store.list('project', { is_inbox: true, owner_id: user_id }).map((p) => p.id)]);
    const labels = [...new Set([...store.list('label', { user_id }).map((l) => l.name), ...tasks.flatMap((x) => x.labels)])];
    let isFilter = /[&|!#@:,/(]|^p[1-4]$/i.test(query);
    if (isFilter) try { parseFilter(query, lang); } catch (e) { if (!(e instanceof FilterError)) throw e; isFilter = false; }
    const found: Group[] = [
      { title: t('search.group_link'), items: link ? [{ key: 'link', label: t('search.open_link'), icon: 'link', hint: link, run: go(link) }] : [] },
      { title: t('search.group_views'), items: rank(VIEWS.flatMap((v) => viewItem(v) ?? []), (x) => x.label, query, 4) },
      { title: t('search.group_projects'), items: rank(projects, (p) => p.name, query, 6).map((p) => ({ key: p.id, label: p.name, icon: projectIcon(p.icon), color: COLORS[p.color], hint: p.workspace_id ? store.get('workspace', p.workspace_id)?.name : undefined, run: go(viewPath(`project:${p.id}`)) })) },
      { title: t('search.group_filters'), items: rank(store.list('filter', {}), (f) => f.name, query, 4).map((f) => ({ key: f.id, label: f.name, icon: 'filter', color: COLORS[f.color], hint: f.query, run: go(viewPath(`filter:${f.id}`)) })) },
      { title: t('search.group_labels'), items: rank(labels, (l) => l, query, 4).flatMap((l) => ({ ...viewItem(`label:${l}`)!, key: `label:${l}` })) },
      { title: t('search.group_sections'), items: rank(store.list('section', {}).filter((s) => !s.is_archived && reachable.has(s.project_id)), (s) => s.name, query, 4).map((s) => ({ key: s.id, label: s.name, icon: 'list', hint: inProject(store.get('project', s.project_id)), run: go(sectionPath(s)) })) },
      { title: t('search.group_tasks'), items: rank(tasks.filter((x) => reachable.has(x.project_id)), (x) => x.content, query, 8).map((x) => ({ key: x.id, label: plainText(x.content), icon: 'check', hint: inProject(store.get('project', x.project_id)), run: () => { addSearch(query); setQuery({ task: x.id }); } })) },
      { title: t('search.group_folders'), items: rank([...store.list('workspace', {}), ...store.list('folder', {})], (x) => x.name, query, 4).map((x) => ({ key: x.id, label: x.name, icon: 'workspace_id' in x ? 'folder' : 'person_2', hint: 'workspace_id' in x ? store.get('workspace', x.workspace_id)?.name : undefined, run: go(viewPath(`workspace:${'workspace_id' in x ? x.workspace_id : x.id}`)) })) },
    ];
    const more: Group = { title: t('search.group_more'), items: [{ key: 'everywhere', label: t('search.everywhere', { q: query }), icon: 'search', run: go(routePath('search', '', { q: query })) }] };
    const actions: Group = { title: t('search.group_commands'), items: rank(all, (c) => c.label, query, menu ? 12 : 5) };
    const [first, ...rest] = found as [Group, ...Group[]];
    return isFilter ? [first, more, ...rest, actions] : menu ? [first, actions, ...rest, more] : [first, ...rest, actions, more];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the content of the store
  }, [query, menu, all, here, recent, tasks, version, store, user_id, lang]);

  const shown = groups.filter((g) => g.items.length);
  const items = shown.flatMap((g) => g.items);
  const index = Math.min(active, items.length - 1);
  // The page behind gets its focus and shortcuts back before the entry runs.
  const choose = (item: Item | undefined) => { if (item) { onClose(); setTimeout(item.run); } };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const next = { ArrowDown: (index + 1) % items.length, ArrowUp: (index - 1 + items.length) % items.length, PageDown: Math.min(items.length - 1, index + 8), PageUp: Math.max(0, index - 8) }[e.key];
    if (e.key === 'Enter') { e.preventDefault(); choose(items[index]); }
    if (next === undefined || !items.length) return;
    e.preventDefault();
    setActive(next);
    list.current?.querySelectorAll('[role=option]')[next]?.scrollIntoView({ block: 'nearest' });
  };
  let n = -1;
  return (
    <Dialog title={t('search.find')} header={false} onClose={onClose} className="find-dialog">
      <div className="find-input">
        <Icon name="search" />
        <input value={text} autoFocus role="combobox" aria-expanded aria-autocomplete="list" aria-controls={id} aria-activedescendant={items.length ? `${id}-${index}` : undefined} aria-label={t('search.find')} placeholder={t('search.find_placeholder')}
          autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="go" onChange={(e) => { setText(e.target.value); setActive(0); if (list.current) list.current.scrollTop = 0; }} onKeyDown={onKeyDown} />
      </div>
      <div ref={list} id={id} role="listbox" aria-label={t('search.find')} className="find-list">
        {shown.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <h3 aria-hidden="true">{g.title}</h3>
            {g.items.map((item) => {
              const i = ++n;
              return (
                <div key={item.key} id={`${id}-${i}`} role="option" aria-selected={i === index} className="find-option" onPointerMove={() => setActive(i)} onClick={() => choose(item)}>
                  <Icon name={item.icon} size={18} color={item.color} /><span>{item.label}</span>{item.hint && <small>{item.hint}</small>}{item.keys && <Keys keys={item.keys} />}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="sr-only" role="status">{query && t('search.found', { n: items.length })}</p>
      <div className="find-foot" aria-hidden="true"><span><kbd>↑</kbd> <kbd>↓</kbd> {t('search.hint_move')}</span><span><kbd>↵</kbd> {t('search.hint_open')}</span><span><kbd>Esc</kbd> {t('search.hint_close')}</span></div>
    </Dialog>
  );
}
