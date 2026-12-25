import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { UserSettings } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { dispatch, errorText, getSettings, useAction } from '../../lib/hooks.ts';
import { platform } from '../../lib/platform.ts';
import type { ServerInfo } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, confirm, Dialog, FormError, IconButton, Input, PasswordInput, Spinner } from '../../ui/index.ts';

export const save = (patch: Partial<UserSettings>) => dispatch({ type: 'settings_update', args: patch });

export function copy(text: string): void {
  platform.copyText(text).then(() => toast(t('common.copied')), () => toast(t('common.copy_failed'), { kind: 'error' }));
}

/** For dates in the order that the user has chosen. */
export const dateLocale = () => (getLang() === 'de' ? 'de' : getSettings().date_format === 'DMY' ? 'en-GB' : 'en-US');
/** Date or time in the format, zone and language of the user. */
export function when(iso: string, style: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  const { timezone, time_format } = getSettings();
  return new Intl.DateTimeFormat(dateLocale(), { timeZone: timezone, ...(style.timeStyle || style.hour ? { hour12: time_format === 12 } : {}), ...style }).format(new Date(iso));
}
/** `day`: ISO number, 1 = Monday. */
export const weekday = (day: number, style: 'long' | 'short' = 'long') =>
  new Intl.DateTimeFormat(getLang(), { weekday: style, timeZone: 'UTC' }).format(Date.UTC(2024, 0, day)); // 2024-01-01 was a Monday

export interface Remote<T> { data?: T; error?: unknown; reload(): Promise<void> }
/** Data that is not part of the sync. A new `version` loads again and keeps the old data until then. */
export function useRemote<T>(path: string, version?: unknown): Remote<T> {
  const [state, setState] = useState<{ data?: T; error?: unknown }>({});
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const call = ++latest.current;
    const next = await api.get<T>(path).then((data) => ({ data }), (error: unknown) => ({ error }));
    if (call === latest.current) setState((old) => ({ ...('data' in old ? { data: old.data } : {}), error: undefined, ...next }));
  }, [path]);
  useEffect(() => { void reload(); }, [reload, version]);
  return { ...state, reload };
}
export const useInfo = () => useRemote<ServerInfo>('/info').data;

export function Loaded<T>({ from, children }: { from: Remote<T>; children(data: T): ReactNode }) {
  if (from.data !== undefined) return children(from.data);
  if (!from.error) return <Spinner />;
  return <div className="load-error"><FormError>{errorText(from.error)}</FormError><Button onClick={() => { void from.reload(); }}>{t('common.retry')}</Button></div>;
}

export function Group({ title, text, children }: { title?: string; text?: ReactNode; children?: ReactNode }) {
  const id = useId();
  return (
    <section className="set-group" aria-labelledby={title && id}>
      {title && <h3 id={id}>{title}</h3>}
      {text && <p className="set-text">{text}</p>}
      {children}
    </section>
  );
}
export const Note = ({ children }: { children: ReactNode }) => <p className="note">{children}</p>;

export function Row({ title, meta, children }: { title: ReactNode; meta?: ReactNode; children?: ReactNode }) {
  return <li className="set-row"><div><strong>{title}</strong>{meta && <small>{meta}</small>}</div><div className="set-row-actions">{children}</div></li>;
}
/** List of rows, or a line that says that there are none. */
export function Rows({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length ? <ul className="set-rows">{children}</ul> : <p className="set-text">{empty}</p>;
}

/** Asks, deletes on the server and loads the list again. */
export function RemoveButton({ label, title, text, path, onDone }: { label: string; title: string; text?: string; path: string; onDone(): unknown }) {
  const [run, busy] = useAction(async () => {
    if (!(await confirm({ title, text, confirm: label, danger: true }))) return;
    await api.delete(path);
    await onDone();
  });
  return <IconButton icon="trash" label={label} disabled={busy} onClick={() => { void run(); }} />;
}

export function CopyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="copy-field">
      <Input label={label} value={value} hint={hint} readOnly onFocus={(e) => e.target.select()} />
      <Button icon="copy" onClick={() => copy(value)}>{t('common.copy')}</Button>
    </div>
  );
}
/** For addresses and tokens the server does not show a second time. */
export function SecretDialog({ title, label, value, text = t('settings.once'), onClose, children }: { title: string; label: string; value: string; text?: string; onClose(): void; children?: ReactNode }) {
  return (
    <Dialog title={title} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>{t('settings.done')}</Button>}>
      <Note>{text}</Note>
      <CopyField label={label} value={value} />
      {children}
    </Dialog>
  );
}

const CODES: Record<string, () => string> = {
  forbidden: () => t('settings.wrong_password'), two_factor_required: () => t('settings.code_needed'), two_factor_invalid: () => t('auth.wrong_code'),
};
/** A form that needs the password and, with two-factor login, a code. `action` may throw. */
export function PasswordDialog({ title, text, submit, danger, code: needsCode, errors = {}, action, onClose, children }: {
  title: string; text?: ReactNode; submit: string; danger?: boolean; code: boolean; errors?: Record<string, string>;
  action(credentials: { password: string; code?: string }): Promise<unknown>; onClose(): void; children?: ReactNode;
}) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [run, busy] = useAction(async () => {
    setError('');
    await action({ password, ...(needsCode && { code: code.trim() }) });
  }, (e) => {
    const name = e instanceof ApiError ? e.code : '';
    setError(errors[name] ?? CODES[name]?.() ?? errorText(e));
  });
  return (
    <Dialog title={title} size="s" onClose={onClose} onSubmit={() => { if (!busy) void run(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy}>{submit}</Button></>
    }>
      {text && <p>{text}</p>}
      <FormError>{error}</FormError>
      {children}
      <PasswordInput label={t('settings.current_password')} value={password} required autoComplete="current-password" autoFocus={!children} onChange={(e) => setPassword(e.target.value)} />
      {needsCode && <Input label={t('auth.code')} hint={t('auth.code_hint')} value={code} required autoComplete="one-time-code" autoCapitalize="none" onChange={(e) => setCode(e.target.value)} />}
    </Dialog>
  );
}

/** A whole number that is saved when the field is left. */
export function NumberField({ label, hint, value, max, onSave }: { label: string; hint?: string; value: number; max: number; onSave(n: number): void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const n = Math.round(Number(text));
    if (text?.trim() && n !== value && n >= 0 && n <= max) onSave(n);
    setText(null);
  };
  return (
    <Input label={label} hint={hint} type="number" inputMode="numeric" min={0} max={max} value={text ?? value} onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
  );
}

/** Order with buttons, which works with the keyboard and on phones alike. */
export function Sortable<T>({ items, name, onChange, children }: { items: T[]; name(item: T): string; onChange(items: T[]): void; children(item: T, index: number): ReactNode }) {
  const move = (from: number, to: number) => onChange(items.with(from, items[to]!).with(to, items[from]!));
  return (
    <ul className="set-rows">
      {items.map((item, i) => (
        <li key={name(item)} className="set-row">
          <div>{children(item, i)}</div>
          <div className="set-row-actions">
            <IconButton icon="arrow_up" label={t('settings.move_up', { name: name(item) })} disabled={i === 0} onClick={() => move(i, i - 1)} />
            <IconButton icon="arrow_down" label={t('settings.move_down', { name: name(item) })} disabled={i === items.length - 1} onClick={() => move(i, i + 1)} />
          </div>
        </li>
      ))}
    </ul>
  );
}
