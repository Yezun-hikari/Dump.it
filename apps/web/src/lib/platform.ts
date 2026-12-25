/**
 * Everything that differs between web, Electron and Capacitor. Documentation: docs/PLATFORM.md.
 * A shell injects `window.dumpitNative` before the app starts; the app only talks to `platform`.
 */
export type ShortcutId = 'quick_add' | 'ramble' | 'toggle_app';
export type NotificationAction = 'open' | 'complete' | 'snooze';

export interface AppNotification {
  tag: string; // a newer notification with the same tag replaces the older one
  title: string;
  body?: string;
  route?: string; // opened on click, for example "/today?task=<id>"
}
export interface ScheduledReminder extends AppNotification {
  id: string; // reminder id, unique together with `at`
  at: number; // epoch ms
  task_id: string;
  is_urgent: boolean; // full-screen alarm; only sent to the device chosen for it
  snooze_minutes: number;
}
export interface LocationReminder extends AppNotification {
  id: string; // reminder id
  task_id: string;
  lat: number;
  lng: number;
  radius_m: number;
  trigger: 'enter' | 'leave';
  snooze_minutes: number;
}
export interface WidgetTask { id: string; content: string; priority: 1 | 2 | 3 | 4; due_text: string | null; is_overdue: boolean; color: string; project: string }
export interface WidgetData {
  updated_at: number;
  date: string; // local date the lists were made for
  lang: string;
  dark: boolean | null; // null = follow the system
  accent: string;
  /** View key -> tasks, already sorted. Contains today, the inbox and all favourites. */
  views: { view: string; title: string; tasks: WidgetTask[] }[];
  completed_today: number;
  daily_goal: number;
}
export interface SharePayload { target: 'task' | 'comment'; title?: string; text?: string; url?: string; files?: File[] }

export interface NativeEvents {
  share: SharePayload;
  open: string; // route ("/today") or deep link ("dumpit://today")
  reminder_action: { task_id: string; action: Exclude<NotificationAction, 'open'>; at: string }; // `at`: when it was tapped
  resume: null; // the app came to the foreground
}

/** Implemented by the shells. Optional members are features the shell does not have; the UI hides them. */
export interface DumpitNative {
  kind: 'desktop' | 'android';
  version: string;
  device_id: string; // stable per installation, compared with UserSettings.urgent_device_id
  openExternal(url: string): void;
  notify(n: AppNotification): void;
  requestNotificationPermission(): Promise<boolean>;
  /** The full list for the coming days. Replaces the list given before. */
  scheduleReminders(list: ScheduledReminder[]): void;
  /** Asks for the position in the background, which reminders at places need. */
  requestLocationPermission?(): Promise<boolean>;
  /** The full list. Replaces the list given before. */
  scheduleLocationReminders?(list: LocationReminder[]): void;
  setBadge(count: number): void;
  updateWidget?(data: WidgetData): void;
  getGlobalShortcuts?(): Promise<Record<ShortcutId, string | null>>;
  /** Accelerator in Electron syntax or null for off. Resolves to false when another program uses it. */
  setGlobalShortcut?(id: ShortcutId, accelerator: string | null): Promise<boolean>;
  getAutostart?(): Promise<{ enabled: boolean; minimized: boolean }>;
  setAutostart?(value: { enabled: boolean; minimized: boolean }): Promise<void>;
  openWindow?(route: string): void;
  saveFile?(name: string, data: Blob): Promise<void>; // web views without downloads
  /** Queues events until the first listener exists, so that a cold start by share or link loses nothing. */
  on<K extends keyof NativeEvents>(event: K, listener: (payload: NativeEvents[K]) => void): () => void;
}

declare global {
  interface Window {
    dumpitNative?: DumpitNative;
    /** Android back button: closes the top layer or goes back; false = leave the app. */
    dumpitBack?: () => boolean;
  }
}

const native = typeof window === 'undefined' ? undefined : window.dumpitNative;

function webNotify(n: AppNotification): void {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options = { body: n.body, tag: n.tag, icon: '/icon-192.png', data: { route: n.route } };
  void (async () => {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) return registration.showNotification(n.title, options);
    const shown = new Notification(n.title, options);
    shown.onclick = () => { window.focus(); if (n.route) location.hash = n.route; };
  })();
}

let timers: ReturnType<typeof setTimeout>[] = [];
const DAY = 86_400_000;

export const platform = {
  kind: native?.kind ?? ('web' as const),
  native,
  /** The shells ship the app without a server, so the user has to enter one. */
  needsServerUrl: !!native,

  openExternal(url: string): void {
    if (native) native.openExternal(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  },
  notificationState(): 'granted' | 'denied' | 'default' | 'unsupported' {
    if (native) return 'granted';
    return 'Notification' in window && window.isSecureContext ? Notification.permission : 'unsupported';
  },
  async requestNotificationPermission(): Promise<boolean> {
    if (native) return native.requestNotificationPermission();
    return 'Notification' in window && (await Notification.requestPermission()) === 'granted';
  },
  notify(n: AppNotification): void {
    if (native) native.notify(n);
    else webNotify(n);
  },
  /** On the web this works while a tab is open; the same tag as in the server's push avoids doubles. */
  scheduleReminders(list: ScheduledReminder[]): void {
    if (native) return native.scheduleReminders(list);
    timers.forEach(clearTimeout);
    const now = Date.now();
    timers = list.filter((r) => r.at > now && r.at - now < DAY).map((r) => setTimeout(() => webNotify(r), r.at - now));
  },
  setBadge(count: number): void {
    if (native) return native.setBadge(count);
    void navigator.setAppBadge?.(count).catch(() => {}); // only allowed for installed apps
  },
  updateWidget(data: WidgetData): void { native?.updateWidget?.(data); },
  on<K extends keyof NativeEvents>(event: K, listener: (payload: NativeEvents[K]) => void): () => void {
    return native?.on(event, listener) ?? (() => {});
  },
  /** The page is not in a secure context on plain http, where the clipboard API is missing. */
  async copyText(text: string): Promise<void> {
    if (navigator.clipboard) return navigator.clipboard.writeText(text);
    const area = document.createElement('textarea');
    area.value = text;
    // Inside the open dialog, because the rest of the page is inert there.
    const host = document.activeElement?.parentElement ?? document.body;
    host.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('Copy failed');
  },
  async saveFile(name: string, data: Blob): Promise<void> {
    if (native?.saveFile) return native.saveFile(name, data);
    const url = URL.createObjectURL(data);
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};

/** Name of this device in the list of logins, e.g. "Firefox · Windows". The order matters: most browsers also call themselves Chrome or Safari. */
export function deviceName(ua: string, app: boolean): string {
  const find = (list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1];
  const program = app ? 'Dump.it' : find([[/Edg/, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  const system = find([[/Android/, 'Android'], [/iPhone|iPad/, 'iOS'], [/Windows/, 'Windows'], [/Mac OS X/, 'macOS'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']]);
  return [program ?? 'Browser', system].filter(Boolean).join(' · ');
}
