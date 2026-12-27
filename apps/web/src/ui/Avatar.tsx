import { useState } from 'react';
import { COLORS, type UserPublic } from '@dumpit/shared';
import { usePictureUrl } from '../lib/files.ts';
import { Icon } from './Icon.tsx';

// Dark enough for white initials.
const TONES = ['berry_red', 'orange', 'green', 'teal', 'grape', 'charcoal', 'light_blue', 'magenta'] as const;

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words.at(-1)![0]! : '')).toUpperCase();
}

/** `progress` (0 to 1) draws a ring for the daily goal. The status emoji appears at the lower edge. */
export function Avatar({ user, size = 24, progress, status = true }: {
  user: Pick<UserPublic, 'id' | 'name' | 'avatar_file_id' | 'status'> & { is_deleted?: boolean } | undefined; size?: number; progress?: number; status?: boolean;
}) {
  const url = usePictureUrl(user?.avatar_file_id);
  const [broken, setBroken] = useState<string | null>(null);
  const name = user?.name ?? '';
  const tone = COLORS[TONES[[...(user?.id ?? '')].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]!];
  const ended = user?.status?.ends_at && user.status.ends_at < new Date().toISOString();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }} role="img" aria-label={name}>
      {url && url !== broken
        ? <img src={url} alt="" onError={() => setBroken(url)} />
        : <span className="avatar-initials" style={{ background: `color-mix(in srgb, ${tone} 72%, black)` }}>{!user || user.is_deleted ? <Icon name="person" size={size * 0.7} /> : initials(name)}</span>}
      {progress !== undefined && (
        <svg className="avatar-ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="16.5" />
          <circle cx="18" cy="18" r="16.5" pathLength="100" strokeDasharray={`${Math.min(1, Math.max(0, progress)) * 100} 100`} />
        </svg>
      )}
      {status && user?.status?.emoji && !ended && <span className="avatar-status" aria-hidden="true">{user.status.emoji}</span>}
    </span>
  );
}
