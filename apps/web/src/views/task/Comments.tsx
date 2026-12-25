import { useEffect, useRef, useState } from 'react';
import { LIMITS, type Comment, type ID } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { dispatch, useEntity, useList, useSettings, useUser, useUsers, useVersion, type CommandInput } from '../../lib/hooks.ts';
import { useLayer } from '../../lib/layers.ts';
import { routePath, useRoute } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { platform } from '../../lib/platform.ts';
import { toast } from '../../lib/toast.ts';
import { copyLink } from '../../shell/projectMenu.tsx';
import { Avatar, Button, confirm, Icon, IconButton, Markdown, MenuButton, Popover, type Anchor, type MenuItems } from '../../ui/index.ts';
import { emojiName, searchEmoji, singleEmoji } from './emoji.ts';
import { defaultRecipients, membersOf, search, sortedIds } from './logic.ts';
import { FileButton, fileTarget, FileView, UploadList, useUploads, VoiceDialog } from './media.tsx';
import { PickList } from './PickList.tsx';
import { TokenInput } from './TokenInput.tsx';
import '../../styles/task.css';

export function useMoment(): (iso: string, long?: boolean) => string {
  const { timezone, time_format, date_format } = useSettings();
  const locale = getLang() === 'de' ? 'de-DE' : date_format === 'MDY' ? 'en-US' : 'en-GB';
  return (iso, long) => new Intl.DateTimeFormat(locale, { timeZone: timezone, dateStyle: long ? 'full' : 'medium', timeStyle: 'short', hour12: time_format === 12 }).format(new Date(iso));
}

function EmojiPicker({ anchor, onPick, onClose }: { anchor: Anchor; onPick(emoji: string): void; onClose(): void }) {
  const [query, setQuery] = useState('');
  const own = singleEmoji(query); // from the keyboard of the device, may be missing in the list
  const found = own ? [own] : searchEmoji(query);
  const pick = (emoji: string) => { onPick(emoji); onClose(); };
  return (
    <Popover anchor={anchor} label={t('detail.react')} className="emoji-popover" onClose={onClose}>
      <input className="input" type="search" data-autofocus autoComplete="off" value={query} aria-label={t('detail.emoji_search')} placeholder={t('detail.emoji_search')} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          const first = found[0];
          if (first) pick(typeof first === 'string' ? first : first.emoji);
        }} />
      {found.length ? (
        <div className="emoji-grid">
          {found.map((e) => (typeof e === 'string' ? <button key={e} type="button" onClick={() => pick(e)}>{e}</button>
            : <button key={e.emoji} type="button" aria-label={emojiName(e)} title={emojiName(e)} onClick={() => pick(e.emoji)}>{e.emoji}</button>))}
        </div>
      ) : <p className="hint" role="status">{t('quickadd.nothing_found')}</p>}
    </Popover>
  );
}

/** Texts of unsent comments while the app is open, by task or project. */
const unsent = new Map<string, string>();

export function Composer({ project_id, task_id, comment, initial, autoFocus, onDone }: {
  project_id: ID; task_id: ID | null; comment?: Comment; initial?: { text: string; files?: File[] }; autoFocus?: boolean; onDone?(): void;
}) {
  const { store } = getClient();
  const me = useUser().id;
  const users = useUsers();
  useVersion('project_member');
  const target = task_id ?? project_id;
  const task = useEntity('task', task_id);
  const earlier = useList('comment', { project_id, task_id });
  const members = membersOf(store, project_id, users).filter((u) => u.id !== me);
  const [text, setText] = useState(comment?.content ?? initial?.text ?? unsent.get(target) ?? '');
  const [chosen, setChosen] = useState<ID[] | null>(null); // null = default rule
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const [voice, setVoice] = useState(false);
  const uploads = useUploads(comment?.file ? [comment.file] : []);
  const input = useRef<HTMLTextAreaElement>(null);
  const { add } = uploads;
  useEffect(() => { if (initial?.files?.length) add(initial.files); }, [initial, add]);
  useEffect(() => { if (autoFocus || comment) { input.current?.focus(); input.current?.setSelectionRange(1e6, 1e6); } }, [autoFocus, comment]);
  useEffect(() => { if (!comment && !initial) { if (text) unsent.set(target, text); else unsent.delete(target); } }, [text, target, comment, initial]);

  const notify = (chosen ?? defaultRecipients([...earlier].sort(byDate), task, members.map((u) => u.id), me)).filter((id) => members.some((u) => u.id === id));
  const toggle = (id: ID) => setChosen(notify.includes(id) ? notify.filter((x) => x !== id) : [...notify, id]);
  const changed = !!comment && (text !== comment.content || uploads.refs[0]?.id !== comment.file?.id);
  const leave = async () => {
    if (!changed || await confirm({ title: t('detail.comment_discard_title'), confirm: t('detail.comment_discard'), danger: true })) onDone?.();
  };
  useLayer(!!comment, false, () => { void leave(); });

  const empty = !text.trim() && !uploads.items.length;
  const send = () => {
    if (empty) return;
    if (text.length > LIMITS.comment) return void toast(t('detail.comment_too_long', { n: LIMITS.comment }), { kind: 'error' });
    if (!uploads.ready) return void toast(t('quickadd.upload_wait'), { kind: 'error' });
    const [file = null, ...others] = uploads.refs;
    const ids = sortedIds(uploads.refs.length + 1);
    const row = (content: string, ref: typeof file, notify_user_ids: ID[]): CommandInput => ({
      type: 'comment_add', args: { id: ids.shift(), ...(task_id ? { task_id } : { project_id }), content, file: ref, notify_user_ids },
    });
    // A comment holds one file, so further ones follow in their own comments, without telling everybody again.
    const main = comment ? { type: 'comment_update', args: { id: comment.id, content: text, file } } : row(text, file, notify);
    const extra = others.map((f) => row('', f, []));
    if (!dispatch([main, ...extra])) return;
    setText('');
    setChosen(null);
    uploads.reset();
    unsent.delete(target);
    onDone?.();
  };

  const people = [...members].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div role="form" className="composer" aria-label={t(comment ? 'common.edit' : 'detail.comment_placeholder')} {...fileTarget(uploads.add)}>
      <TokenInput ref={input} value={text} onChange={setText} markdown label={t('detail.comment_placeholder')} placeholder={t('detail.comment_placeholder')} enterKeyHint="enter"
        onEnter={(e) => { if (!e.ctrlKey && !e.metaKey) return false; send(); return true; }}
        suggest={({ kind, query }) => (kind !== 'label' ? [] : search(people, query, (u) => `${u.name} ${u.email}`).map((u) => ({
          id: u.id, label: u.name, before: <Avatar user={u} size={20} />, insert: () => { if (!notify.includes(u.id)) toggle(u.id); return `@${u.name}`; },
        })))} />
      <UploadList uploads={uploads} />
      <footer>
        <FileButton onFiles={uploads.add} />
        <IconButton icon="microphone" size={18} label={t('detail.record')} onClick={() => setVoice(true)} />
        {!comment && members.length > 0 && (
          <div className="notify" role="group" aria-label={t('detail.notify')}>
            <Icon name="bell" size={16} />
            {notify.map((id) => {
              const name = members.find((u) => u.id === id)!.name;
              return <button key={id} type="button" className="pill set" aria-label={t('detail.notify_remove', { name })} data-tip={t('detail.notify_remove', { name })} onClick={() => toggle(id)}>{name}<Icon name="close" size={12} /></button>;
            })}
            <button type="button" className="pill" aria-label={t('detail.notify_choose')} aria-haspopup="dialog" aria-expanded={!!picker} onClick={(e) => setPicker(picker ? null : e.currentTarget)}>{notify.length ? <Icon name="plus" size={14} /> : t('detail.notify_none')}</button>
          </div>
        )}
        <span className="spacer" />
        {comment && <Button onClick={() => { void leave(); }}>{t('common.cancel')}</Button>}
        <Button variant="primary" disabled={empty} onClick={send}>{t(comment ? 'detail.comment_save' : 'detail.comment_send')}</Button>
      </footer>
      {picker && (
        <Popover anchor={picker} label={t('detail.notify_choose')} className="pick-popover" onClose={() => setPicker(null)}>
          <PickList label={t('quickadd.search_person')} multiple options={(query) => [
            ...(query ? [] : [{ id: '*', label: t('detail.notify_all'), icon: 'person_2' as const, selected: notify.length === members.length, run: () => setChosen(notify.length === members.length ? [] : members.map((u) => u.id)) }]),
            ...search(people, query, (u) => `${u.name} ${u.email}`).map((u) => ({ id: u.id, label: u.name, before: <Avatar user={u} size={22} />, selected: notify.includes(u.id), run: () => toggle(u.id) })),
          ]} />
          <Button variant="ghost" onClick={() => setPicker(null)}>{t('quickadd.done')}</Button>
        </Popover>
      )}
      {voice && <VoiceDialog onRecorded={(file, seconds) => uploads.add([file], seconds)} onClose={() => setVoice(false)} />}
    </div>
  );
}

const byDate = (a: Comment, b: Comment) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1);

function CommentItem({ comment, linked }: { comment: Comment; linked: boolean }) {
  const me = useUser().id;
  const users = useUsers();
  const moment = useMoment();
  const [editing, setEditing] = useState(false);
  const [emoji, setEmoji] = useState<HTMLElement | null>(null);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => { if (linked) row.current?.scrollIntoView({ block: 'center' }); }, [linked]);
  const author = users.find((u) => u.id === comment.author_id);
  const name = author && !author.is_deleted ? author.name : t('detail.deleted_user');
  const mine = comment.author_id === me;
  const path = comment.task_id ? routePath('task', comment.task_id, { comment: comment.id }) : routePath('project', comment.project_id, { comment: comment.id });
  const react = (e: string) => { dispatch({ type: comment.reactions[e]?.includes(me) ? 'comment_unreact' : 'comment_react', args: { id: comment.id, emoji: e } }); };
  const items = (): MenuItems => [
    mine && { label: t('common.edit'), icon: 'edit', onSelect: () => setEditing(true) },
    { label: t('detail.comment_link'), icon: 'link', onSelect: () => { void copyLink(path); } },
    !!comment.content && { label: t('detail.comment_copy'), icon: 'copy', onSelect: () => { platform.copyText(comment.content).then(() => toast(t('common.copied')), () => toast(t('common.copy_failed'), { kind: 'error' })); } },
    mine && { label: t('common.delete'), icon: 'trash', danger: true, onSelect: () => {
      void confirm({ title: t('detail.comment_delete_title'), text: t('detail.comment_delete_text'), confirm: t('common.delete'), danger: true })
        .then((yes) => { if (yes) dispatch({ type: 'comment_delete', args: { id: comment.id } }); });
    } },
  ];
  const reactions = Object.entries(comment.reactions).filter(([, ids]) => ids.length);
  return (
    <li ref={row} className={`comment ${linked ? 'linked' : ''}`}>
      <Avatar user={author} size={30} status={false} />
      <div>
        <header>
          <strong>{name}</strong>
          <a href={`#${path}`} aria-label={t('detail.comment_link_of', { date: moment(comment.created_at) })} title={moment(comment.created_at, true)}><time dateTime={comment.created_at}>{moment(comment.created_at)}</time></a>
          <span className="spacer" />
          <IconButton icon="face_smiling" size={18} label={t('detail.react')} aria-haspopup="dialog" aria-expanded={!!emoji} onClick={(e) => setEmoji(emoji ? null : e.currentTarget)} />
          <MenuButton label={t('detail.comment_menu', { name })} items={items} />
        </header>
        {editing ? <Composer project_id={comment.project_id} task_id={comment.task_id} comment={comment} onDone={() => setEditing(false)} /> : (
          <>
            {comment.content && <Markdown text={comment.content} />}
            {comment.file && <FileView file={comment.file} />}
          </>
        )}
        {reactions.length > 0 && (
          <div className="reactions">
            {reactions.map(([e, ids]) => {
              const names = ids.map((id) => users.find((u) => u.id === id)?.name ?? t('detail.deleted_user')).join(', ');
              return <button key={e} type="button" aria-pressed={ids.includes(me)} aria-label={t('detail.reaction', { n: ids.length, emoji: e, names })} data-tip={names} onClick={() => react(e)}>{e} {ids.length}</button>;
            })}
          </div>
        )}
      </div>
      {emoji && <EmojiPicker anchor={emoji} onPick={(e) => { if (!comment.reactions[e]?.includes(me)) react(e); }} onClose={() => setEmoji(null)} />}
    </li>
  );
}

const PAGE = 20;
/** Comments of a task, or of the project when `task_id` is null, with the form for a new one. */
export function CommentThread({ project_id, task_id }: { project_id: ID; task_id: ID | null }) {
  const comments = [...useList('comment', { project_id, task_id })].sort(byDate);
  const linked = useRoute().query.comment;
  const [shown, setShown] = useState(PAGE);
  const at = comments.findIndex((c) => c.id === linked);
  const count = Math.max(shown, at < 0 ? 0 : comments.length - at);
  const older = Math.max(0, comments.length - count);
  return (
    <section className="comments" aria-label={t(task_id ? 'detail.comments' : 'detail.project_comments')}>
      {older > 0 && <Button variant="ghost" onClick={() => setShown(count + PAGE)}>{t('detail.comment_older', { n: Math.min(PAGE, older) })}</Button>}
      {comments.length ? <ol>{comments.slice(older).map((c) => <CommentItem key={c.id} comment={c} linked={c.id === linked} />)}</ol> : <p className="hint">{t('detail.no_comments')}</p>}
      <Composer key={task_id ?? project_id} project_id={project_id} task_id={task_id} autoFocus={linked === 'new'} />
    </section>
  );
}
