import { useState } from 'react';
import { LIMITS, toInstant, toLocal, type UserStatus } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { useAction, useNow, useSettings, useUser } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { Button, Dialog, FormError, Input, Switch } from '../../ui/index.ts';
import '../../styles/settings.css';

const PRESETS = [['🎯', 'focus'], ['📅', 'meeting'], ['🍽️', 'break'], ['🤒', 'sick'], ['🌴', 'vacation']] as const;
/** An expired status stays stored until it is replaced. */
export const activeStatus = (s: UserStatus | null | undefined) => (s && (!s.ends_at || s.ends_at > new Date().toISOString()) ? s : null);

export default function StatusDialog({ onClose }: { onClose(): void }) {
  const old = activeStatus(useUser().status);
  const { timezone, karma_enabled } = useSettings();
  const { now } = useNow();
  const [emoji, setEmoji] = useState(old?.emoji ?? '');
  const [message, setMessage] = useState(old?.message ?? '');
  const [ends, setEnds] = useState(old?.ends_at ? toLocal(old.ends_at, timezone).slice(0, 16) : '');
  const [notifications, setNotifications] = useState(old?.pause_notifications ?? false);
  const [karma, setKarma] = useState(old?.pause_karma ?? false);
  const [error, setError] = useState('');
  const [send, busy] = useAction(async (status: UserStatus | null) => {
    await api.patch('/me', { status });
    void getClient().sync();
    onClose();
  });
  const submit = () => {
    if (!emoji.trim() && !message.trim()) return setError(t('settings.status_empty'));
    if (ends && ends <= now.slice(0, 16)) return setError(t('settings.status_past'));
    void send({
      emoji: emoji.trim(), message: message.trim(), ends_at: ends ? new Date(toInstant(`${ends}:00`, timezone)).toISOString() : null,
      pause_notifications: notifications, pause_karma: karma,
    });
  };
  return (
    <Dialog title={t('settings.status')} size="s" onClose={onClose} onSubmit={submit} footer={
      <>
        {old && <Button disabled={busy} onClick={() => { void send(null); }}>{t('settings.status_clear')}</Button>}
        <Button type="submit" variant="primary" busy={busy}>{t('common.save')}</Button>
      </>
    }>
      <p className="set-text">{t('settings.status_text')}</p>
      <div className="chips">
        {PRESETS.map(([e, key]) => <button key={key} type="button" className="status-chip" onClick={() => { setEmoji(e); setMessage(t(`settings.status_${key}`)); }}>{e} {t(`settings.status_${key}`)}</button>)}
      </div>
      <FormError>{error}</FormError>
      <div className="status-text">
        <Input label={t('settings.status_emoji')} value={emoji} maxLength={16} onChange={(e) => setEmoji(e.target.value)} />
        <Input label={t('settings.status_message')} value={message} maxLength={LIMITS.status_message} autoFocus onChange={(e) => setMessage(e.target.value)} />
      </div>
      <Input label={t('settings.status_ends')} hint={t('settings.status_ends_hint')} type="datetime-local" min={now.slice(0, 16)} value={ends} onChange={(e) => setEnds(e.target.value)} />
      <Switch label={t('settings.status_pause')} hint={t('settings.status_pause_hint')} checked={notifications} onChange={setNotifications} />
      {karma_enabled && <Switch label={t('settings.status_karma')} hint={t('settings.status_karma_hint')} checked={karma} onChange={setKarma} />}
    </Dialog>
  );
}
