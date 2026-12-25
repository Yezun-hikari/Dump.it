import { api } from './api.ts';
import { platform } from './platform.ts';
import { getClient, type ServerInfo } from './session.ts';
import { localValue } from './store.ts';

/** Id of the user who switched push messages on in this browser. */
export const pushUser = localValue<string | null>('dumpit.push', null);

/** `insecure`: browsers offer push messages only with HTTPS. The shells have their own ways. */
export function pushSupport(): 'ok' | 'insecure' | 'unsupported' | 'native' {
  if (platform.native) return 'native';
  if (!window.isSecureContext) return 'insecure';
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? 'ok' : 'unsupported';
}

async function pushManager(): Promise<PushManager | null> {
  // `ready` never resolves without a registration, for example in the development server.
  if (!(await navigator.serviceWorker.getRegistration())) return null;
  return (await navigator.serviceWorker.ready).pushManager;
}

const base64url = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

/** Subscribes this browser, or tells the server again: the entry there ends with the login that made it. */
async function register(): Promise<void> {
  const { vapid_key } = await api.get<ServerInfo>('/info');
  const manager = await pushManager();
  if (!manager || !vapid_key) throw new Error('Push is not available');
  let subscription = await manager.getSubscription();
  const key = subscription?.options.applicationServerKey;
  if (subscription && (!key || base64url(key) !== vapid_key)) { // from another server, or the server has new keys
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await manager.subscribe({ userVisibleOnly: true, applicationServerKey: vapid_key });
  const { endpoint, keys } = subscription.toJSON();
  await api.post('/push/subscriptions', { endpoint, keys });
}

/** False when the user or the browser does not allow notifications. */
export async function enablePush(): Promise<boolean> {
  if (!(await platform.requestNotificationPermission())) return false;
  await register();
  pushUser.set(getClient().user_id);
  return true;
}
export async function disablePush(): Promise<void> {
  pushUser.set(null);
  const subscription = await (await pushManager())?.getSubscription();
  if (!subscription) return;
  await api.delete('/push/subscriptions', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
/** Once after the start. */
export function refreshPush(): void {
  if (pushUser.get() !== getClient().user_id || pushSupport() !== 'ok') return;
  if (Notification.permission !== 'granted') pushUser.set(null);
  else register().catch((e: unknown) => console.warn('Push subscription', e)); // offline: the next start tries again
}
