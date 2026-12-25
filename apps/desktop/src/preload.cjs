const { contextBridge, ipcRenderer } = require('electron');

/** @typedef {import('../../web/src/lib/platform.ts').DumpitNative} DumpitNative */

/** @type {{ version: string; device_id: string; events: [string, unknown][] }} */
const { version, device_id, events } = ipcRenderer.sendSync('info');
const call = (/** @type {string} */ name, /** @type {unknown[]} */ ...args) => ipcRenderer.invoke(name, ...args);

/** @type {Map<string, Set<(payload: any) => void>>} */
const listeners = new Map();
function dispatch(/** @type {string} */ event, /** @type {unknown} */ payload) {
  const set = listeners.get(event);
  if (set?.size) for (const listener of [...set]) listener(payload);
  else if (event !== 'resume') events.push([event, payload]);
}
ipcRenderer.on('event', (_, event, payload) => dispatch(event, payload));

/** @type {DumpitNative} */
const api = {
  kind: 'desktop',
  version,
  device_id,
  openExternal: (url) => void call('openExternal', url),
  notify: (n) => void call('notify', n),
  requestNotificationPermission: () => call('requestNotificationPermission'),
  scheduleReminders: (list) => void call('scheduleReminders', list),
  setBadge: (count) => void call('setBadge', count),
  getGlobalShortcuts: () => call('getGlobalShortcuts'),
  setGlobalShortcut: (id, accelerator) => call('setGlobalShortcut', id, accelerator),
  getAutostart: () => call('getAutostart'),
  setAutostart: (value) => call('setAutostart', value),
  openWindow: (route) => void call('openWindow', route),
  on(event, listener) {
    const set = listeners.get(event) ?? new Set();
    listeners.set(event, set.add(listener));
    for (const [name, payload] of events.splice(0)) dispatch(name, payload);
    return () => { set.delete(listener); };
  },
};
contextBridge.exposeInMainWorld('dumpitNative', api);
