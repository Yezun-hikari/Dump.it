import type { AppContext } from '../../context.ts';
import type { UserRow } from '../../access.ts';
import { sha256 } from '../../crypto.ts';
import { queueMail } from './deliver.ts';
import { loginMail } from './texts.ts';
import { wakeJobs } from './jobs.ts';

export const LOGIN_SQL = `
  CREATE TABLE known_login (user_id TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (user_id, hash)) STRICT;
`;

/** Tells the user about a login from a device or address that was not seen before. `silent`: the registration itself. */
export function loginAlert(app: AppContext, user: UserRow, device: string, address: string, silent = false): void {
  // The name of the device comes from the client, so it alone proves nothing.
  if (!app.db.run('INSERT OR IGNORE INTO known_login (user_id, hash) VALUES (?, ?)', user.id, sha256(`${device}\n${address}`)) || silent) return;
  const settings = app.store.get('user_settings', user.id);
  if (!settings?.new_login_alert || !app.config.publicUrl) return;
  const at = new Intl.DateTimeFormat(settings.lang, { dateStyle: 'medium', timeStyle: 'long', timeZone: settings.timezone }).format(Date.now());
  queueMail(app, user, 'new_login', loginMail(settings.lang, device, address, at, app.config.publicUrl));
  wakeJobs(app);
}
