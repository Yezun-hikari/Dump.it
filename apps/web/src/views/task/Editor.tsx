import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { parseDate, type ID, type QuickAddTokenKind, type Task } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { dispatch, useInbox, useIsMobile, useNow, useSettings, useUsers, useVersion } from '../../lib/hooks.ts';
import { useLayer } from '../../lib/layers.ts';
import { byOrder } from '../../lib/order.ts';
import { setQuery } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { viewInfo } from '../../lib/views.ts';
import { Avatar, Button, Dialog, Icon, type MenuItems } from '../../ui/index.ts';
import { Chip, Chips } from './Chips.tsx';
import { formatDay } from './Calendar.tsx';
import { Dictation } from './Dictation.tsx';
import { inUse, loadDraft, saveDraft, type Draft } from './draft.ts';
import { addCommands, assignees, fullDefaults, interpret, MAX_CONTENT, search, sortedIds, updateCommands, withoutTokens, type Interpreted, type ParseEnv, type TaskFields, type Trigger } from './logic.ts';
import { FileButton, fileTarget, UploadList, useUploads } from './media.tsx';
import { canManageSections, createProject, createSection, useProjectRows } from './pickers.tsx';
import { TokenInput, type Suggestion } from './TokenInput.tsx';
import type { InlineTaskEditorProps, ReminderValue, TaskPosition } from './types.ts';
import '../../styles/task.css';

const KINDS: Partial<Record<keyof TaskFields, QuickAddTokenKind[]>> = {
  due: ['date'], duration: ['duration'], deadline: ['deadline'], priority: ['priority'], labels: ['label'], project: ['project', 'section'], assignee_id: ['assignee'], reminders: ['reminder'],
};
const EXAMPLES = {
  deadline: { en: ['tomorrow', 'friday', 'next week', 'end of month'], de: ['morgen', 'Freitag', 'nächste Woche', 'Monatsende'] },
  reminder: { en: ['30 min before', '1h', 'later', 'tomorrow 9am'], de: ['30 min vorher', '1h', 'später', 'morgen 9 Uhr'] },
};

export interface EditorProps extends Omit<InlineTaskEditorProps, 'task'> {
  task?: Task;
  variant: 'dialog' | 'inline' | 'text'; // text = only name and description
  initial?: { text: string; description?: string; files?: File[] };
  dictation?: 'button' | 'started';
  menu?: MenuItems; tools?: React.ReactNode;
}

/**
 * The one form for new and existing tasks. New: Enter saves (inline: and stays open), Ctrl+Enter saves and adds one above
 * (dialog: stays open). Existing: Enter saves, Shift+Enter / Ctrl+Enter also add one below / above.
 */
export function Editor({ defaults, task, position, onClose, onAdded, variant, initial, dictation, menu, tools }: EditorProps) {
  const { store, user_id } = getClient();
  const settings = useSettings();
  const mobile = useIsMobile();
  const ctx = useNow();
  const users = useUsers();
  const inbox = useInbox();
  const rows = useProjectRows();
  const lang = getLang();
  const version = useVersion('project', 'section', 'label', 'project_member', 'project_pref');
  const env: ParseEnv = { store, user_id, users, ctx, lang, smart_date: settings.smart_date };

  // The state at the beginning: later changes by others are not overwritten with old values.
  const [before] = useState(() => (task ? { task, reminders: store.list('reminder', { task_id: task.id, user_id }) as ReminderValue[] } : null));
  const base = useMemo(() => (before
    ? { ...fullDefaults(before.task, ''), reminders: before.reminders }
    : fullDefaults(defaults, inbox?.id ?? '')), [before, defaults, inbox?.id]);
  const [start] = useState<Draft>(() => {
    const text = before?.task.content ?? initial?.text ?? '';
    // Words that are part of the saved name are no dates: "Create monthly report".
    return { text, description: before?.task.description ?? initial?.description ?? '', ignored: before ? interpret(text, [], {}, base, env).tokens.map((x) => x.text) : [], set: {}, files: [] };
  });
  const [draftKey] = useState(() => {
    const key = task?.id ?? 'add';
    return inUse.has(key) || (initial && loadDraft(key)) ? null : key;
  });
  const [stored] = useState(() => (draftKey && !initial ? loadDraft(draftKey) : undefined));
  const [restored, setRestored] = useState(!!stored);
  const first = stored ?? start;
  const [text, setText] = useState(first.text);
  const [description, setDescription] = useState(first.description);
  const [ignored, setIgnored] = useState(first.ignored);
  const [set, setSet] = useState(first.set);
  const uploads = useUploads(first.files);
  const [showDescription, setShowDescription] = useState(settings.quick_add.description || variant === 'text' || !!first.description);
  const [place, setPlace] = useState<TaskPosition | undefined>(position);
  const [lines, setLines] = useState<string[] | null>(null);
  const [joined, setJoined] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const saved = useRef(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the store behind `env`
  const read = useMemo(() => (value: string, words = ignored) => interpret(value, words, set, base, env), [ignored, set, base, ctx, lang, users, settings.smart_date, version]);
  const parsed = useMemo(() => read(text), [read, text]);

  const { add: addFiles } = uploads;
  useEffect(() => { if (initial?.files?.length) addFiles(initial.files); }, [initial, addFiles]);
  useEffect(() => { input.current?.focus(); input.current?.setSelectionRange(1e6, 1e6); }, []);

  // ---------- draft ----------
  const files = JSON.stringify(uploads.refs);
  const dirty = text !== start.text || description !== start.description || Object.keys(set).length > 0 || files !== '[]' || (!!initial && !!text);
  useEffect(() => {
    if (!draftKey) return;
    inUse.add(draftKey);
    return () => { inUse.delete(draftKey); };
  }, [draftKey]);
  useEffect(() => {
    if (draftKey && !saved.current) saveDraft(draftKey, dirty ? { text, description, ignored, set, files: JSON.parse(files) } : null);
  }, [draftKey, dirty, text, description, ignored, set, files]);
  const forget = () => { saved.current = true; if (draftKey) saveDraft(draftKey, null); };
  const reset = () => { setText(start.text); setDescription(start.description); setIgnored(start.ignored); setSet({}); uploads.reset(); setRestored(false); };

  /** Escape: unlike the button "Cancel" it is easily hit by accident. */
  const leave = () => { if (dirty && draftKey) toast(t('quickadd.draft_kept')); onClose(); };
  useLayer(variant !== 'dialog', false, leave);

  // ---------- changes ----------
  const type = (next: string) => { setText(next); setIgnored((list) => list.filter((x) => next.includes(x))); };
  const change = (patch: Partial<TaskFields>) => {
    // The typed words of the changed attributes disappear; what they meant is part of `patch`.
    setText(withoutTokens(text, parsed.tokens, ...Object.keys(patch).flatMap((k) => KINDS[k as keyof TaskFields] ?? [])));
    setSet((old) => ({ ...old, ...patch }));
  };

  const suggest = ({ kind, query, start: at }: Trigger): Suggestion[] => {
    const name = query.trim();
    const project_id = parsed.project.project_id;
    const exact = (names: string[]) => names.some((n) => n.toLowerCase() === name.toLowerCase());
    const fresh = !!name && !/\s/.test(query);
    if (kind === 'project') {
      const list = search(rows, query, (r) => r.project.name).slice(0, 30);
      return [
        ...list.map(({ project, depth }) => { const info = viewInfo(`project:${project.id}`); return { id: project.id, label: info.title, icon: info.icon, level: name ? 0 : depth, insert: () => `#${project.name}` }; }),
        ...(fresh && !exact(rows.map((r) => r.project.name)) ? [{ id: '+', label: t('quickadd.create_project', { name }), icon: 'plus' as const, insert: () => (createProject(name) ? `#${name}` : null) }] : []),
      ];
    }
    if (kind === 'section') {
      const sections = store.list('section', { project_id, is_archived: false }).sort(byOrder);
      return [
        ...search(sections, query, (s) => s.name).map((s) => ({ id: s.id, label: s.name, icon: 'board' as const, insert: () => `/${s.name}` })),
        ...(fresh && !exact(sections.map((s) => s.name)) && canManageSections(project_id) ? [{ id: '+', label: t('quickadd.create_section', { name }), icon: 'plus' as const, insert: () => (createSection(project_id, name) ? `/${name}` : null) }] : []),
      ];
    }
    if (kind === 'label') {
      const labels = store.list('label', { user_id }).sort(byOrder).map((l) => l.name);
      return [
        ...search(labels, query, (n) => n).slice(0, 30).map((n) => ({ id: n, label: n, icon: 'label' as const, insert: () => `@${n}` })),
        // The label itself is created when the task is saved.
        ...(fresh && /^\p{L}[\p{L}\p{N}_-]*$/u.test(name) && !exact(labels) ? [{ id: '+', label: t('quickadd.create_label', { name }), icon: 'plus' as const, insert: () => `@${name}` }] : []),
      ];
    }
    if (kind === 'assignee') {
      return search(assignees(store, project_id, users), query, (u) => `${u.name} ${u.email}`).map((u) => ({
        id: u.id, label: u.id === user_id ? t('quickadd.me', { name: u.name }) : u.name, before: <Avatar user={u} size={20} />,
        insert: () => `+${assignees(store, project_id, users).some((o) => o.id !== u.id && o.name === u.name) ? u.email : u.name}`,
      }));
    }
    if (kind === 'emoji' || (kind === 'deadline' && !settings.smart_date)) return [];
    if (parsed.tokens.some((x) => x.start === at)) return [];
    return search(EXAMPLES[kind][lang], query, (x) => x).map((x) => {
      const day = kind === 'deadline' && parseDate(x, lang, ctx);
      return {
        id: x, label: x, icon: kind === 'deadline' ? 'deadline' as const : 'alarm' as const, hint: day ? formatDay(day.date, { weekday: 'short', day: 'numeric', month: 'short' }) : undefined,
        insert: () => (kind === 'deadline' ? `{${x}}` : `!${x}`),
      };
    });
  };

  // ---------- saving ----------
  const check = (next: Interpreted): boolean => {
    if (!next.content) { input.current?.focus(); return false; }
    if (next.content.length > MAX_CONTENT) { toast(t('quickadd.too_long', { n: MAX_CONTENT }), { kind: 'error' }); return false; }
    return true;
  };
  const addOne = (next: Interpreted, at: TaskPosition | undefined, comments: boolean): ID | null => {
    const id = crypto.randomUUID();
    const notes = [description.trim(), next.typed_description].filter(Boolean).join('\n');
    const comment_ids = sortedIds(uploads.refs.length);
    return dispatch([
      ...addCommands(id, next, notes, { parent_id: defaults.parent_id, position: at }, store, user_id),
      ...(comments ? uploads.refs.map((file, i) => ({ type: 'comment_add', args: { id: comment_ids[i], task_id: id, content: '', file } })) : []),
    ]) ? id : null;
  };
  const announce = (id: ID, next: Interpreted) => {
    if (variant === 'dialog') toast(t('quickadd.added', { project: viewInfo(`project:${next.project.project_id}`).title }), { action: { label: t('quickadd.open'), run: () => setQuery({ task: id }) } });
  };
  const added = (id: ID) => { if (place) setPlace({ after: id }); onAdded?.(id); };

  const save = (then: 'close' | 'stay' | 'above' | 'below') => {
    if (!check(parsed)) return;
    if (!uploads.ready) return void toast(t('quickadd.upload_wait'), { kind: 'error' });
    if (before) {
      const notes = [description.trim(), parsed.typed_description].filter(Boolean).join('\n');
      const commands = updateCommands(before.task, before.reminders, parsed, notes, store, user_id);
      if (commands.length && !dispatch(commands)) return;
      forget();
      return onClose(then === 'above' ? { before: before.task.id } : then === 'below' ? { after: before.task.id } : undefined);
    }
    const id = addOne(parsed, place, true);
    if (!id) return;
    announce(id, parsed);
    added(id);
    if (then !== 'stay') { forget(); return onClose(then === 'above' ? { before: id } : undefined); }
    if (draftKey) saveDraft(draftKey, null);
    setText('');
    setDescription('');
    setIgnored([]);
    setSet({});
    uploads.reset();
    setRestored(false);
    input.current?.focus();
  };
  const saveLines = () => {
    const all = lines!.map((l) => read(l)).filter((x) => x.content);
    setLines(null);
    if (!all.every(check)) return;
    let at = place;
    let last: ID | null = null;
    for (const next of all) {
      last = addOne(next, at, false);
      if (!last) return;
      if (at) at = { after: last };
      onAdded?.(last);
    }
    if (last) announce(last, all.at(-1)!);
    setPlace(at);
    forget();
    if (variant === 'dialog') return onClose();
    saved.current = false;
    reset();
  };

  const inline = variant === 'inline';
  const primary = before || variant === 'dialog' ? 'close' : 'stay';
  const onEnter = (e: KeyboardEvent): boolean => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.shiftKey && !ctrl) { if (before && inline) { save('below'); return true; } return false; }
    save(ctrl ? (variant === 'dialog' ? 'stay' : inline ? 'above' : 'close') : primary);
    return true;
  };
  const openDescription = () => { setShowDescription(true); setTimeout(() => descriptionField.current?.focus()); };
  const hintId = `hint-${draftKey ?? 'x'}`;

  return (
    // No <form>: the popovers inside have forms of their own, and browsers do not support nested ones.
    <div ref={form} role="form" className={`editor editor-${variant}`} aria-label={t(before ? 'quickadd.edit_title' : 'quickadd.title')} {...(before ? {} : fileTarget(uploads.add))}>
      {restored && <p className="draft-note" role="status">{t('quickadd.draft_restored')} <Button variant="ghost" onClick={() => { reset(); input.current?.focus(); }}>{t('quickadd.draft_discard')}</Button></p>}
      <TokenInput ref={input} value={text} onChange={type} tokens={parsed.tokens} suggest={suggest} label={t('quickadd.content')} placeholder={before ? undefined : t('quickadd.content_placeholder')} describedBy={hintId}
        onIgnore={(x) => setIgnored([...ignored, x.text])} onEnter={onEnter}
        onLines={before ? undefined : (head, all, tail) => {
          setJoined(`${head}${all.join(' ')}${tail}`);
          setLines(all.map((l, i) => `${i ? '' : head}${l}${i === all.length - 1 ? tail : ''}`));
        }}
        onKey={(e) => {
          const last = !text.slice(e.currentTarget.selectionEnd).includes('\n');
          if (e.key !== 'ArrowDown' || !last || e.ctrlKey || e.altKey || e.metaKey) return;
          e.preventDefault();
          if (e.shiftKey) more.current?.click();
          else openDescription();
        }} />
      <span id={hintId} hidden>{t('quickadd.token_hint')}</span>
      {showDescription
        ? <TokenInput ref={descriptionField} markdown className="editor-description" value={description} maxLength={16383} label={t('quickadd.description')} placeholder={t('quickadd.description')} onChange={setDescription} enterKeyHint="enter"
          onEnter={(e) => { if (!e.ctrlKey && !e.metaKey) return false; save(primary); return true; }}
          onKey={(e) => {
            if (e.key === 'ArrowUp' && e.currentTarget.selectionEnd === 0) { e.preventDefault(); input.current?.focus(); }
          }} />
        : null}
      <UploadList uploads={uploads} />
      {variant !== 'text' && (
        <Chips value={parsed} onChange={change} moreRef={more}
          attach={before ? undefined : {
            button: (label) => <FileButton className="pill" onFiles={uploads.add}>{label && <span>{t('quickadd.attachment')}</span>}</FileButton>,
            item: { label: t('quickadd.attachment'), icon: 'attach', onSelect: () => form.current?.querySelector<HTMLInputElement>('.hidden-file input')?.click() },
          }}
          menu={[...(showDescription ? [] : [{ label: t('quickadd.description_add'), icon: 'list' as const, onSelect: openDescription }]), ...(menu ?? [])]} />
      )}
      {!before && <span className="hidden-file" hidden><FileButton onFiles={uploads.add} /></span>}
      <footer>
        {variant === 'text' ? <span /> : <Chip id="project" value={parsed} onChange={change} label />}
        {tools}
        {dictation && <Dictation autoStart={dictation === 'started'} onText={(said) => setText((old) => `${old}${old && !/\s$/.test(old) ? ' ' : ''}${said}`)} />}
        {variant !== 'dialog' && (mobile && inline
          ? <button type="button" className="icon-btn" aria-label={t('common.cancel')} onClick={() => { forget(); onClose(); }}><Icon name="close" /></button>
          : <Button onClick={() => { forget(); onClose(); }}>{t('common.cancel')}</Button>)}
        <Button variant="primary" disabled={!parsed.content} onClick={() => save(primary)}>{t(before ? 'quickadd.save' : 'quickadd.add')}</Button>
      </footer>
      {variant === 'dialog' && !mobile && <p className="hint">{t('quickadd.hint')}</p>}
      {lines && (
        <Dialog title={t('quickadd.paste_title', { n: lines.length })} size="s" onClose={() => setLines(null)} onSubmit={saveLines} footer={
          <>
            <Button onClick={() => setLines(null)}>{t('common.cancel')}</Button>
            <Button onClick={() => { type(joined); setLines(null); }}>{t('quickadd.paste_one')}</Button>
            <Button type="submit" variant="primary" data-autofocus>{t('quickadd.paste_many', { n: lines.length })}</Button>
          </>
        }>
          <p>{t('quickadd.paste_text')}</p>
          <ul className="paste-lines">{lines.slice(0, 8).map((l, i) => <li key={i}>{read(l).content}</li>)}{lines.length > 8 && <li>…</li>}</ul>
        </Dialog>
      )}
    </div>
  );
}

/** The editor inside a list: a new task, or `task` in place of its row. */
export function InlineTaskEditor({ task, ...props }: InlineTaskEditorProps) {
  const known = task && getClient().store.get('task', task.id);
  if (task && !known) return null;
  return <Editor {...props} task={known || undefined} variant="inline" />;
}
