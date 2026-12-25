import { useRef, useState } from 'react';
import type { Color } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api, ApiError, publicUrl } from '../../lib/api.ts';
import { errorText, useAction, useVersion } from '../../lib/hooks.ts';
import { platform } from '../../lib/platform.ts';
import { getClient } from '../../lib/session.ts';
import { isArchived, viewInfo } from '../../lib/views.ts';
import { ColorPicker } from '../../shell/ProjectDialog.tsx';
import { Button, Checkbox, Dialog, Field, FormError, IconButton, Input, Select, Switch } from '../../ui/index.ts';
import { CopyField, Group, Loaded, RemoveButton, Row, Rows, SecretDialog, useInfo, useRemote, when } from './parts.tsx';

type List<T> = { results: T[] };
const used = (time: string | null) => (time ? t('settings.last_used', { time: when(time) }) : t('settings.never_used'));

/** Projects of the user, the inbox first. */
function useProjects(): { value: string; label: string }[] {
  useVersion('project', 'project_member', 'project_pref');
  const { store, user_id } = getClient();
  return store.list('project_member', { user_id }).flatMap((m) => store.get('project', m.project_id) ?? []).filter((p) => !isArchived(p.id))
    .sort((a, b) => Number(b.is_inbox) - Number(a.is_inbox) || a.name.localeCompare(b.name)).map((p) => ({ value: p.id, label: viewInfo(`project:${p.id}`).title }));
}

// ---------- calendars ----------
interface Calendar { id: string; url: string; name: string; color: Color; is_visible: boolean; fetched_at: string; error: string | null }
interface Feed { id: string; project_id: string | null; created_at: string; last_used_at: string | null }

function CalendarDialog({ calendar, onClose, onDone }: { calendar?: Calendar; onClose(): void; onDone(): void }) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState(calendar?.name ?? '');
  const [color, setColor] = useState<Color>(calendar?.color ?? 'blue');
  const [error, setError] = useState('');
  const [submit, busy] = useAction(async () => {
    setError('');
    const fields = { ...(name.trim() && { name: name.trim() }), color };
    if (calendar) await api.patch(`/calendars/${calendar.id}`, fields);
    else await api.post('/calendars', { url: url.trim(), ...fields });
    onDone();
  }, (e) => setError(e instanceof ApiError && e.code === 'invalid' ? `${t('settings.calendar_unreadable')} (${e.message})` : errorText(e)));
  return (
    <Dialog title={t(calendar ? 'settings.calendar_edit' : 'settings.calendar_add')} size="s" onClose={onClose} onSubmit={() => { void submit(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy}>{t(calendar ? 'common.save' : 'common.add')}</Button></>
    }>
      <FormError>{error}</FormError>
      {!calendar && <Input label={t('settings.calendar_url')} hint={t('settings.calendar_url_hint')} value={url} required autoFocus inputMode="url" autoCapitalize="none" placeholder="https://…/calendar.ics" onChange={(e) => setUrl(e.target.value)} />}
      <Input label={t('common.name')} hint={calendar ? undefined : t('settings.calendar_name_hint')} value={name} required={!!calendar} maxLength={100} onChange={(e) => setName(e.target.value)} />
      <Field label={t('common.color')}>{() => <ColorPicker value={color} onChange={setColor} />}</Field>
    </Dialog>
  );
}

export function Calendars() {
  const calendars = useRemote<List<Calendar>>('/calendars');
  const feeds = useRemote<List<Feed>>('/feeds');
  const projects = useProjects();
  const [edit, setEdit] = useState<Calendar | 'new' | null>(null);
  const [target, setTarget] = useState('');
  const [url, setUrl] = useState<string | null>(null);
  const [show] = useAction(async (c: Calendar, is_visible: boolean) => { await api.patch(`/calendars/${c.id}`, { is_visible }); await calendars.reload(); });
  const [create, creating] = useAction(async () => {
    setUrl((await api.post<{ url: string }>('/feeds', target ? { project_id: target } : {})).url);
    await feeds.reload();
  });
  return (
    <>
      <Group title={t('settings.calendars_in')} text={t('settings.calendars_in_text')}>
        <Loaded from={calendars}>{({ results }) => (
          <Rows empty={t('settings.calendars_none')}>{results.map((c) => (
            <Row key={c.id} title={c.name} meta={c.error ? t('settings.calendar_error', { error: c.error }) : t('settings.calendar_loaded', { time: when(c.fetched_at) })}>
              <Switch label={<span className="sr-only">{t('settings.calendar_visible', { name: c.name })}</span>} checked={c.is_visible} onChange={(v) => { void show(c, v); }} />
              <IconButton icon="edit" label={t('settings.calendar_edit')} onClick={() => setEdit(c)} />
              <RemoveButton label={t('common.delete')} title={t('settings.calendar_remove', { name: c.name })} path={`/calendars/${c.id}`} onDone={calendars.reload} />
            </Row>
          ))}</Rows>
        )}</Loaded>
        <div><Button icon="plus" onClick={() => setEdit('new')}>{t('settings.calendar_add')}</Button></div>
      </Group>
      <Group title={t('settings.feeds')} text={t('settings.feeds_text')}>
        <Loaded from={feeds}>{({ results }) => (
          <Rows empty={t('settings.feeds_none')}>{results.map((f) => (
            <Row key={f.id} title={f.project_id ? viewInfo(`project:${f.project_id}`).title : t('settings.feed_all')} meta={used(f.last_used_at)}>
              <RemoveButton label={t('common.delete')} title={t('settings.feed_remove')} text={t('settings.address_dead')} path={`/feeds/${f.id}`} onDone={feeds.reload} />
            </Row>
          ))}</Rows>
        )}</Loaded>
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Select label={t('settings.feed_content')} value={target} options={[{ value: '', label: t('settings.feed_all') }, ...projects]} onChange={setTarget} />
          <Button type="submit" icon="link" busy={creating}>{t('settings.address_create')}</Button>
        </form>
      </Group>
      {edit && <CalendarDialog calendar={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); void calendars.reload(); }} />}
      {url && <SecretDialog title={t('settings.feed_created')} label={t('settings.feed_url')} value={url} onClose={() => setUrl(null)}><p>{t('settings.feed_help')}</p></SecretDialog>}
    </>
  );
}

// ---------- integrations ----------
interface Token { id: string; name: string; scope: 'read' | 'write'; created_at: string; last_used_at: string | null }
interface Webhook { id: string; url: string; events: string[]; is_active: boolean; failing_since: string | null; created_at: string }
interface Delivery { id: string; event: string; state: 'pending' | 'delivered' | 'failed'; attempts: number; status: number | null; error: string | null; created_at: string; next_at: string | null; payload: unknown }
interface MailAddress { id: string; project_id: string | null; task_id: string | null; created_at: string; last_used_at: string | null }

function Tokens() {
  const tokens = useRemote<List<Token>>('/auth/tokens');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'read' | 'write'>('read');
  const [secret, setSecret] = useState<string | null>(null);
  const [create, busy] = useAction(async () => {
    const { token } = await api.post<{ token: string }>('/auth/tokens', { name: name.trim(), scope });
    setOpen(false);
    setName('');
    setSecret(token);
    await tokens.reload();
  });
  return (
    <Group title={t('settings.tokens')} text={t('settings.tokens_text')}>
      <Loaded from={tokens}>{({ results }) => (
        <Rows empty={t('settings.tokens_none')}>{results.map((x) => (
          <Row key={x.id} title={x.name} meta={`${t(`settings.scope_${x.scope}`)} · ${used(x.last_used_at)}`}>
            <RemoveButton label={t('common.delete')} title={t('settings.token_remove', { name: x.name })} text={t('settings.token_remove_text')} path={`/auth/tokens/${x.id}`} onDone={tokens.reload} />
          </Row>
        ))}</Rows>
      )}</Loaded>
      <div><Button icon="plus" onClick={() => setOpen(true)}>{t('settings.token_add')}</Button></div>
      {open && (
        <Dialog title={t('settings.token_add')} size="s" onClose={() => setOpen(false)} onSubmit={() => { void create(); }} footer={
          <><Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy}>{t('settings.create')}</Button></>
        }>
          <Input label={t('common.name')} hint={t('settings.token_name_hint')} value={name} required autoFocus maxLength={100} onChange={(e) => setName(e.target.value)} />
          <Select label={t('settings.scope')} value={scope} onChange={setScope} options={[{ value: 'read', label: t('settings.scope_read') }, { value: 'write', label: t('settings.scope_write') }]} />
        </Dialog>
      )}
      {secret && <SecretDialog title={t('settings.token_created')} label={t('settings.token')} value={secret} onClose={() => setSecret(null)} />}
    </Group>
  );
}

const EVENTS: Record<string, string[]> = {
  task: ['added', 'updated', 'deleted', 'completed', 'uncompleted', 'moved', 'assigned'], comment: ['added', 'updated', 'deleted'],
  project: ['added', 'updated', 'deleted', 'archived', 'unarchived', 'left', 'member_removed', 'moved'], section: ['added', 'updated', 'deleted', 'archived', 'unarchived'],
  label: ['added', 'updated', 'deleted'], filter: ['added', 'updated', 'deleted'], workspace: ['deleted', 'member_removed'], reminder: ['fired'],
};

function WebhookDialog({ hook, onClose, onDone }: { hook?: Webhook; onClose(): void; onDone(secret?: string): void }) {
  const [url, setUrl] = useState(hook?.url ?? '');
  const [events, setEvents] = useState(hook?.events ?? ['task.added', 'task.updated', 'task.completed']);
  const [error, setError] = useState('');
  const [submit, busy] = useAction(async () => {
    if (!events.length) return setError(t('settings.webhook_no_event'));
    setError('');
    const body = { url: url.trim(), events };
    if (hook) { await api.patch(`/webhooks/${hook.id}`, body); onDone(); } else onDone((await api.post<{ secret: string }>('/webhooks', body)).secret);
  }, (e) => setError(e instanceof ApiError && e.code === 'invalid' ? `${t('settings.webhook_invalid')} (${e.message})` : errorText(e)));
  return (
    <Dialog title={t(hook ? 'settings.webhook_edit' : 'settings.webhook_add')} onClose={onClose} onSubmit={() => { void submit(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy}>{t(hook ? 'common.save' : 'common.add')}</Button></>
    }>
      <FormError>{error}</FormError>
      <Input label={t('settings.webhook_url')} value={url} required autoFocus inputMode="url" autoCapitalize="none" placeholder="https://" onChange={(e) => setUrl(e.target.value)} />
      <fieldset className="events">
        <legend>{t('settings.webhook_events')}</legend>
        {Object.entries(EVENTS).map(([object, verbs]) => (
          <div key={object}>{verbs.map((verb) => {
            const name = `${object}.${verb}`;
            return <Checkbox key={name} label={<code>{name}</code>} checked={events.includes(name)} onChange={(on) => setEvents(on ? [...events, name] : events.filter((x) => x !== name))} />;
          })}</div>
        ))}
      </fieldset>
    </Dialog>
  );
}

function DeliveriesDialog({ hook, onClose }: { hook: Webhook; onClose(): void }) {
  const log = useRemote<List<Delivery>>(`/webhooks/${hook.id}/deliveries`);
  return (
    <Dialog title={t('settings.deliveries')} size="l" onClose={onClose} footer={<Button icon="sync" onClick={() => { void log.reload(); }}>{t('settings.reload')}</Button>}>
      <p className="set-text">{hook.url}</p>
      <Loaded from={log}>{({ results }) => (results.length ? (
        <ul className="set-rows">{results.map((d) => (
          <li key={d.id}>
            <details className="delivery">
              <summary><code>{d.event}</code> <span className={`state state-${d.state}`}>{t(`settings.delivery_${d.state}`)}</span> <small>{when(d.created_at)}{d.status ? ` · HTTP ${d.status}` : ''}</small></summary>
              <p className="set-text">{t('settings.delivery_attempts', { n: d.attempts })}{d.next_at && ` ${t('settings.delivery_next', { time: when(d.next_at) })}`}{d.error && ` ${d.error}`}</p>
              <pre tabIndex={0}><code>{JSON.stringify(d.payload, null, 2)}</code></pre>
            </details>
          </li>
        ))}</ul>
      ) : <p>{t('settings.deliveries_none')}</p>)}</Loaded>
    </Dialog>
  );
}

function Webhooks() {
  const hooks = useRemote<List<Webhook>>('/webhooks');
  const [edit, setEdit] = useState<Webhook | 'new' | null>(null);
  const [log, setLog] = useState<Webhook | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [toggle] = useAction(async (h: Webhook, is_active: boolean) => { await api.patch(`/webhooks/${h.id}`, { is_active }); await hooks.reload(); });
  return (
    <Group title={t('settings.webhooks')} text={t('settings.webhooks_text')}>
      <Loaded from={hooks}>{({ results }) => (
        <Rows empty={t('settings.webhooks_none')}>{results.map((h) => (
          <Row key={h.id} title={h.url} meta={[t('settings.events_count', { n: h.events.length }), !h.is_active && t('settings.webhook_off'), h.failing_since && t('settings.webhook_failing', { time: when(h.failing_since) })].filter(Boolean).join(' · ')}>
            <Switch label={<span className="sr-only">{t('settings.webhook_active', { url: h.url })}</span>} checked={h.is_active} onChange={(v) => { void toggle(h, v); }} />
            <IconButton icon="list" label={t('settings.deliveries')} onClick={() => setLog(h)} />
            <IconButton icon="edit" label={t('settings.webhook_edit')} onClick={() => setEdit(h)} />
            <RemoveButton label={t('common.delete')} title={t('settings.webhook_remove')} text={h.url} path={`/webhooks/${h.id}`} onDone={hooks.reload} />
          </Row>
        ))}</Rows>
      )}</Loaded>
      <div><Button icon="plus" onClick={() => setEdit('new')}>{t('settings.webhook_add')}</Button></div>
      {edit && <WebhookDialog hook={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onDone={(s) => { setEdit(null); setSecret(s ?? null); void hooks.reload(); }} />}
      {log && <DeliveriesDialog hook={log} onClose={() => setLog(null)} />}
      {secret && <SecretDialog title={t('settings.webhook_created')} label={t('settings.webhook_secret')} value={secret} onClose={() => setSecret(null)}><p>{t('settings.webhook_help')}</p></SecretDialog>}
    </Group>
  );
}

function MailAddresses() {
  const list = useRemote<List<MailAddress>>('/mail-addresses');
  const projects = useProjects();
  const [target, setTarget] = useState('');
  const [address, setAddress] = useState<string | null>(null);
  const [create, busy] = useAction(async () => {
    setAddress((await api.post<{ address: string }>('/mail-addresses', { project_id: target || projects[0]!.value })).address);
    await list.reload();
  });
  const { store } = getClient();
  const name = (a: MailAddress) => (a.project_id ? viewInfo(`project:${a.project_id}`).title : store.get('task', a.task_id!)?.content ?? t('settings.mail_task'));
  return (
    <Group title={t('settings.mail_in')} text={t('settings.mail_in_text')}>
      <Loaded from={list}>{({ results }) => (
        <Rows empty={t('settings.mail_none')}>{results.map((a) => (
          <Row key={a.id} title={name(a)} meta={used(a.last_used_at)}>
            <RemoveButton label={t('common.delete')} title={t('settings.mail_remove')} text={t('settings.address_dead')} path={`/mail-addresses/${a.id}`} onDone={list.reload} />
          </Row>
        ))}</Rows>
      )}</Loaded>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <Select label={t('views.project')} value={target || (projects[0]?.value ?? '')} options={projects} onChange={setTarget} />
        <Button type="submit" icon="envelope" busy={busy}>{t('settings.address_create')}</Button>
      </form>
      {address && <SecretDialog title={t('settings.mail_created')} label={t('settings.mail_address')} value={address} onClose={() => setAddress(null)} />}
    </Group>
  );
}

export function Integrations() {
  const info = useInfo();
  const url = `${publicUrl()}/api/v1`;
  const config = JSON.stringify({ mcpServers: { dumpit: { type: 'http', url: `${url}/mcp`, headers: { Authorization: 'Bearer da_…' } } } }, null, 2);
  return (
    <>
      <Tokens />
      <Group title={t('settings.api')} text={t('settings.api_text')}><CopyField label={t('settings.api_url')} value={url} /></Group>
      <Group title={t('settings.mcp')} text={t('settings.mcp_text')}>
        <CopyField label={t('settings.mcp_url')} value={`${url}/mcp`} />
        <p className="set-text">{t('settings.mcp_example')}</p>
        <pre tabIndex={0}><code>{config}</code></pre>
      </Group>
      <Webhooks />
      {info?.features.mail_to_task && <MailAddresses />}
    </>
  );
}

// ---------- import and export ----------
interface Report { projects: { name: string; project_id: string | null; error: string | null; tasks?: number; problem_count?: number; problems?: { line: number; message: string }[] }[]; skipped: { file: string; reason: string }[] }

export function Transfer() {
  const file = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [exportAll, exporting] = useAction(async () => platform.saveFile(`dumpit-export-${new Date().toISOString().slice(0, 10)}.zip`, await api.blob('/export')));
  const [run, importing] = useAction(async (f: File) => {
    setError('');
    setReport(null);
    setReport(await api.upload<Report>('/import/todoist', f));
    void getClient().sync();
  }, (e) => setError(e instanceof ApiError && e.code === 'invalid' ? `${t('settings.import_unreadable')} (${e.message})` : errorText(e)));
  return (
    <>
      <Group title={t('settings.export')} text={t('settings.export_text')}>
        <div><Button icon="download" busy={exporting} onClick={() => { void exportAll(); }}>{t('settings.export_run')}</Button></div>
      </Group>
      <Group title={t('settings.import')} text={t('settings.import_text')}>
        <div><Button icon="upload" busy={importing} onClick={() => file.current!.click()}>{t('settings.import_run')}</Button></div>
        <input ref={file} type="file" hidden accept=".zip,.csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(f); }} />
        <FormError>{error}</FormError>
        {report && (
          <div role="status" className="import-report">
            <p>{t('settings.import_done', { n: report.projects.filter((p) => p.project_id).length })}</p>
            <ul className="set-rows">
              {report.projects.map((p, i) => (
                <Row key={i} title={p.project_id ? <a href={`#/project/${p.project_id}`}>{p.name}</a> : p.name}
                  meta={p.error ?? [t('settings.import_tasks', { n: p.tasks ?? 0 }), p.problem_count ? t('settings.import_problems', { n: p.problem_count }) : ''].filter(Boolean).join(' · ')}>
                  {!!p.problems?.length && <details><summary>{t('shell.sync_details')}</summary><ul>{p.problems.map((x, j) => <li key={j}>{x.line}: {x.message}</li>)}</ul></details>}
                </Row>
              ))}
              {report.skipped.map((s) => <Row key={s.file} title={s.file} meta={s.reason} />)}
            </ul>
          </div>
        )}
        <p className="set-text">{t('settings.import_csv')}</p>
      </Group>
      <Group title={t('settings.backups')} text={t('settings.backups_text')} />
    </>
  );
}
