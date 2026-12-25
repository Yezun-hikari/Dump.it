// Runs before the page's own scripts; NativePlugin.java fills in the constants. Contract: apps/web/src/lib/platform.ts
(() => {
  const call = (method, args) => Capacitor.nativePromise('Dumpit', method, args ?? {});
  const listeners = {}, waiting = {}, seen = new Set();

  async function openShare({ files, ...share }) {
    if (!files) return share;
    const loaded = await Promise.all(files.map(async ({ uri, name, type }) => {
      try {
        const response = await fetch(Capacitor.convertFileSrc(uri));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return new File([await response.blob()], name, { type });
      } catch (e) {
        console.error('Shared file not readable', e);
        call('fileFailed');
      }
    }));
    return { ...share, files: loaded.filter(Boolean) };
  }
  // Acknowledged only after the app has taken it: until then the action stays on disk.
  async function deliver({ id, event, payload }) {
    try {
      const value = event === 'share' ? await openShare(payload) : payload;
      await Promise.all([...listeners[event]].map((listener) => listener(value)));
      await call('acknowledge', { id });
    } catch (e) {
      console.error(`Event ${event} failed`, e);
    }
  }
  async function pull() {
    for (const e of (await call('events')).events) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      if (listeners[e.event]?.size) deliver(e);
      else (waiting[e.event] ??= []).push(e);
    }
  }
  addEventListener('dumpit-events', pull);
  addEventListener('dumpit-resume', () => listeners.resume?.forEach((listener) => listener(null)));

  // The bars follow the theme of the app, which can differ from the system's.
  const bars = () => {
    const root = document.querySelector('[data-mode]');
    if (!root) return;
    const color = getComputedStyle(root).getPropertyValue('--bg').trim().replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
    call('bars', { dark: root.dataset.mode === 'dark', color });
  };
  new MutationObserver(bars).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-mode', 'data-theme'] });
  addEventListener('load', bars);

  const base64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  window.dumpitNative = {
    kind: 'android',
    version: __VERSION__,
    device_id: __DEVICE_ID__,
    openExternal: (url) => { call('openExternal', { url }); },
    notify: (n) => { call('notify', n); },
    requestNotificationPermission: async () => (await call('requestNotificationPermission')).granted,
    scheduleReminders: (list) => { call('scheduleReminders', { list }); },
    setBadge: () => {}, // Android has no API for it; launchers derive a dot from the notifications
    updateWidget: (data) => { call('updateWidget', data); },
    requestLocationPermission: async () => (await call('requestLocationPermission')).granted,
    scheduleLocationReminders: (list) => { call('scheduleLocationReminders', { list }); },
    async saveFile(name, data) {
      if (!(await call('createFile', { name, type: data.type || 'application/octet-stream' })).created) return;
      const CHUNK = 1 << 20; // the bridge passes strings, so a large file would not fit in memory at once
      try {
        for (let i = 0; i < data.size; i += CHUNK) await call('writeFile', { data: await base64(data.slice(i, i + CHUNK)) });
        await call('closeFile', { ok: true });
      } catch (e) {
        await call('closeFile', { ok: false });
        throw e;
      }
    },
    on(event, listener) {
      (listeners[event] ??= new Set()).add(listener);
      (waiting[event] ?? []).splice(0).forEach(deliver);
      pull();
      return () => { listeners[event].delete(listener); };
    },
  };
})();
