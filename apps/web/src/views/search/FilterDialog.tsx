import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { FilterError, LIMITS, parseFilter, runFilter, type Color, type Lang } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { FILTER_EXAMPLES, FILTER_HELP } from '../../i18n/search.ts';
import { api, ApiError } from '../../lib/api.ts';
import { dispatch, errorText, useAction, useFilterEnv, useList, useSettings } from '../../lib/hooks.ts';
import type { Overlays } from '../../lib/overlays.ts';
import { navigate, viewPath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { countOpen } from '../../lib/views.ts';
import { ColorPicker } from '../../shell/ProjectDialog.tsx';
import { Button, Dialog, Field, Input, InlineMarkdown, Select, Switch, Textarea } from '../../ui/index.ts';
import '../../styles/search.css';
import { myTeams } from '../collab/teams.ts';
import { useInfo } from '../settings/parts.tsx';
import { QueryError } from './QueryError.tsx';

const PREVIEW = 4;

function Results({ query, lang, onGoto }: { query: string; lang: Lang; onGoto(position: number): void }) {
  const env = useFilterEnv();
  const tasks = useList('task', { checked: false });
  const result = useMemo(() => {
    try { return runFilter(query, lang, tasks, env); } catch (e) {
      if (e instanceof FilterError) return e;
      throw e;
    }
  }, [query, lang, tasks, env]);
  if (result instanceof FilterError) return <QueryError query={query} error={result} onGoto={onGoto} />;
  return (
    <div className="query-results">
      {result.map((list, i) => (
        <div key={i}>
          <strong role="status">{result.length > 1 ? t('search.results_list', { title: list.title, n: countOpen(list.tasks) }) : t('search.results', { n: countOpen(list.tasks) })}</strong>
          <ul>
            {list.tasks.slice(0, PREVIEW).map((x) => <li key={x.id}><InlineMarkdown text={x.content.replace(/^\* /, '')} /></li>)}
            {list.tasks.length > PREVIEW && <li>{t('search.more', { n: list.tasks.length - PREVIEW })}</li>}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Describe({ lang, onQuery }: { lang: Lang; onQuery(query: string): void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [run, busy] = useAction(async () => {
    setError(null);
    onQuery((await api.post<{ query: string }>('/ai/filter', { text: text.trim(), lang })).query);
  }, (e) => setError(e instanceof ApiError && (e.code === 'ai_failed' || e.code === 'ai_unavailable') ? t(`search.error_${e.code}`) : errorText(e)));
  return (
    <div className="ai-row">
      <Input label={t('search.ai_label')} value={text} maxLength={500} placeholder={t('search.ai_placeholder')} error={error} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (text.trim() && !busy) void run(); } }} />
      <Button icon="sparkles" busy={busy} disabled={!text.trim()} onClick={() => { void run(); }}>{t('search.ai_run')}</Button>
      <p className="hint">{t('search.ai_hint')}</p>
    </div>
  );
}

export default function FilterDialog({ id, workspace_id = '', query: initial = '', onClose }: Overlays['filter'] & { onClose(): void }) {
  const { store, user_id } = getClient();
  const settings = useSettings();
  const old = id ? store.get('filter', id) : undefined;
  const lang = old?.lang ?? settings.lang;
  const teams = myTeams();
  const [name, setName] = useState(old?.name ?? '');
  const [query, setQuery] = useState(old?.query ?? initial);
  const [place, setPlace] = useState(workspace_id);
  const [color, setColor] = useState<Color>(old?.color ?? 'charcoal');
  const [description, setDescription] = useState(old?.description ?? '');
  const [favorite, setFavorite] = useState(!!old && (old.workspace_id ? !!old.favorite_user_ids?.includes(user_id) : old.is_favorite));
  const [tried, setTried] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const shown = useDeferredValue(query);
  const ai = useInfo()?.features.ai && settings.ai_enabled;

  const goto = (position: number) => { field.current?.focus(); field.current?.setSelectionRange(position, position); };
  const replace = (text: string) => { setQuery(text); field.current?.focus(); };
  // The help adds to the query, the examples replace it.
  const insert = (text: string) => {
    const el = field.current!;
    const before = query.slice(0, el.selectionStart).trimEnd();
    replace(before && !/[&|!(,]$/.test(before) ? `${before} & ${text}${query.slice(el.selectionEnd)}` : `${before}${before && ' '}${text}${query.slice(el.selectionEnd)}`);
  };
  const submit = () => {
    setTried(true);
    if (!name.trim() || !query.trim()) return;
    try { parseFilter(query, lang); } catch (e) {
      if (e instanceof FilterError) { goto(e.position); return; }
      throw e;
    }
    const args = { name: name.trim(), query: query.trim(), lang, color, description: description.trim(), is_favorite: favorite };
    const new_id = crypto.randomUUID();
    if (!dispatch(old ? { type: 'filter_update', args: { id, ...args } } : { type: 'filter_add', args: { id: new_id, ...args, ...(place && { workspace_id: place }) } })) return;
    onClose();
    if (!old) navigate(viewPath(`filter:${new_id}`));
  };
  return (
    <Dialog title={t(old ? 'search.filter_edit' : 'search.filter_add')} size="l" onClose={onClose} onSubmit={submit} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary">{t(old ? 'common.save' : 'common.add')}</Button></>
    }>
      <Input label={t('search.filter_name')} value={name} maxLength={LIMITS.filter_name} autoFocus autoComplete="off" error={tried && !name.trim() ? t('search.name_missing') : null} onChange={(e) => setName(e.target.value)} />
      {ai && <Describe lang={lang} onQuery={replace} />}
      <Textarea ref={field} label={t('search.query')} value={query} rows={2} maxLength={LIMITS.filter_query} spellCheck={false} autoCapitalize="none" placeholder={FILTER_EXAMPLES[lang][0]![0]}
        error={tried && !query.trim() ? t('search.err_missing', { n: 1 }) : null}
        onChange={(e) => setQuery(e.target.value.replace(/\n/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
      {shown.trim() && <Results query={shown} lang={lang} onGoto={goto} />}
      <div>
        <p className="hint">{t('search.examples')}</p>
        <div className="query-examples">{FILTER_EXAMPLES[lang].map(([q, meaning]) => <button key={q} type="button" data-tip={meaning} aria-label={`${q}: ${meaning}`} onClick={() => replace(q)}>{q}</button>)}</div>
      </div>
      <details className="query-help">
        <summary>{t('search.help')}</summary>
        {FILTER_HELP[lang].map((g) => (
          <div key={g.title}><h4>{g.title}</h4><dl>{g.rows.map(([q, meaning]) => <div key={q} style={{ display: 'contents' }}><dt><button type="button" onClick={() => insert(q)}>{q}</button></dt><dd>{meaning}</dd></div>)}</dl></div>
        ))}
      </details>
      <Field label={t('common.color')}>{() => <ColorPicker value={color} onChange={setColor} />}</Field>
      <Textarea label={t('search.description')} hint={t('search.description_hint')} value={description} rows={2} maxLength={LIMITS.task_description} onChange={(e) => setDescription(e.target.value)} />
      {!old && teams.length > 0 && <Select label={t('search.filter_place')} value={place} onChange={setPlace} options={[{ value: '', label: t('search.filter_me') }, ...teams.map((w) => ({ value: w.id, label: t('search.filter_team', { name: w.name }) }))]} />}
      <Switch label={t('search.favorite')} checked={favorite} onChange={setFavorite} />
    </Dialog>
  );
}
