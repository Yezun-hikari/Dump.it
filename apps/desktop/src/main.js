import {
  app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net, Notification,
  powerMonitor, protocol, screen, session, shell, systemPreferences, Tray,
} from 'electron';
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assetPath, count, deepLink, DEFAULT_SHORTCUTS, isAccelerator, isAppUrl, isExternalUrl, notification, ORIGIN,
  reminders, ReminderSchedule, route, shortcutId, text, visibleBounds,
} from './lib.js';
import { texts } from './texts.js';

/** @import { Reminder, ShortcutId, Bounds } from './lib.js' */

const MAC = process.platform === 'darwin';
const APP_ID = 'app.dumpit.desktop'; // appId in electron-builder.json; Windows needs the same one to show notifications
const HIDDEN = 'hidden'; // no dashes: Electron leaves switches out when it reads the autostart entry
const asset = (/** @type {string} */ name) => join(app.getAppPath(), 'assets', name);
const WEB = join(app.getAppPath(), app.isPackaged ? 'web' : '../web/dist');
// 'unsafe-inline' for styles: React and the drag-and-drop library set them on elements.
const CSP = [
  "default-src 'self'", "script-src 'self'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' http: https: data: blob:", "media-src 'self' http: https: data: blob:", "frame-src http: https: blob:",
  "connect-src 'self' http: https: ws: wss: data: blob:", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
].join('; ');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
if (!MAC) {
  app.setAppUserModelId(APP_ID);
  app.setToastActivatorCLSID('{0B0C1F0E-6C0B-4B7E-9C55-0D7B5A1F2E64}');
}
const startArgs = [...process.argv];
app.on('open-url', (_, url) => startArgs.push(url)); // macOS can deliver the link before the app is ready

if (app.requestSingleInstanceLock()) void app.whenReady().then(start);
else app.quit();

/** A crash or power cut must not leave half a file. */
function writeJson(/** @type {string} */ file, /** @type {unknown} */ value) {
  writeFileSync(`${file}.tmp`, JSON.stringify(value));
  renameSync(`${file}.tmp`, file);
}

function start() {
  const t = texts(app.getLocale());
  const settingsFile = join(app.getPath('userData'), 'settings.json');
  /** @type {{ device_id: string; shortcuts: Record<ShortcutId, string | null>; bounds?: Bounds; maximized?: boolean; start_minimized?: boolean }} */
  const settings = { device_id: randomUUID(), shortcuts: { ...DEFAULT_SHORTCUTS } };
  try { Object.assign(settings, JSON.parse(readFileSync(settingsFile, 'utf8'))); } catch { save(); }
  function save() { writeJson(settingsFile, settings); }

  /** @type {[string, unknown][]} */
  const pending = []; // events for the main window until its page has started
  let mainStarted = false;
  let quitting = false;
  let badge = 0;
  /** @type {BrowserWindow | undefined} */
  let quickAdd;

  protocol.handle('app', async (request) => {
    const file = assetPath(WEB, request.url);
    const found = file && await net.fetch(pathToFileURL(file).href).catch(() => null);
    if (!found) return new Response('Not found', { status: 404 });
    const headers = new Headers(found.headers);
    headers.set('Content-Security-Policy', CSP);
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(found.body, { headers });
  });

  const PERMISSIONS = ['clipboard-sanitized-write', 'fullscreen', 'persistent-storage'];
  session.defaultSession.setPermissionRequestHandler((_, permission, callback, details) => {
    const microphone = permission === 'media' && 'mediaTypes' in details && !details.mediaTypes?.includes('video');
    const allowed = isAppUrl(details.requestingUrl) && (PERMISSIONS.includes(permission) || microphone);
    if (MAC && allowed && microphone) void systemPreferences.askForMediaAccess('microphone').then(callback, () => callback(false));
    else callback(allowed);
  });
  session.defaultSession.setPermissionCheckHandler((_, permission, origin, details) =>
    origin.replace(/\/$/, '') === ORIGIN && (PERMISSIONS.includes(permission) || (permission === 'media' && details.mediaType !== 'video')));
  session.defaultSession.setSpellCheckerLanguages([...new Set([app.getLocale().startsWith('de') ? 'de' : 'en-US', 'en-US'])]);

  app.on('web-contents-created', (_, contents) => {
    contents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame || isAppUrl(event.url)) return;
      event.preventDefault();
      openExternal(event.url);
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (isAppUrl(url)) openWindow(new URL(url).hash.slice(1) || '/');
      else openExternal(url);
      return { action: 'deny' };
    });
    contents.on('context-menu', (_event, p) => {
      /** @type {Electron.MenuItemConstructorOptions[]} */
      const items = [];
      if (p.isEditable) {
        for (const word of p.dictionarySuggestions) items.push({ label: word, click: () => contents.replaceMisspelling(word) });
        if (p.misspelledWord) {
          items.push({ label: t.add_word, click: () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
        }
        items.push(
          { role: 'undo', label: t.undo, enabled: p.editFlags.canUndo }, { role: 'redo', label: t.redo, enabled: p.editFlags.canRedo },
          { type: 'separator' },
          { role: 'cut', label: t.cut, enabled: p.editFlags.canCut }, { role: 'copy', label: t.copy, enabled: p.editFlags.canCopy },
          { role: 'paste', label: t.paste, enabled: p.editFlags.canPaste },
          { role: 'pasteAndMatchStyle', label: t.paste_plain, enabled: p.editFlags.canPaste },
          { role: 'selectAll', label: t.select_all, enabled: p.editFlags.canSelectAll },
        );
      } else {
        if (p.selectionText) items.push({ role: 'copy', label: t.copy });
        if (isExternalUrl(p.linkURL)) items.push({ label: t.copy_link, click: () => clipboard.writeText(p.linkURL) });
      }
      if (items.length) Menu.buildFromTemplate(items).popup();
    });
  });

  function openExternal(/** @type {string} */ url) {
    if (isExternalUrl(url)) void shell.openExternal(url);
  }

  function createWindow(/** @type {string} */ path, /** @type {Electron.BrowserWindowConstructorOptions} */ options) {
    const win = new BrowserWindow({
      show: false,
      ...(!MAC && { icon: asset('icon.ico') }),
      autoHideMenuBar: true,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#191713' : '#ffffff',
      ...options,
      webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, ...options.webPreferences },
    });
    win.on('focus', () => win.webContents.send('event', 'resume', null));
    void win.loadURL(`${ORIGIN}/#${path}`);
    return win;
  }

  const main = createWindow('/', {
    width: 1200, height: 800, minWidth: 360, minHeight: 400,
    ...visibleBounds(settings.bounds, screen.getAllDisplays().map((d) => d.workArea)),
    webPreferences: { backgroundThrottling: false }, // keeps syncing in the tray
  });
  const startHidden = process.argv.includes(HIDDEN) || (MAC && !!settings.start_minimized && app.getLoginItemSettings().wasOpenedAtLogin);
  // After a start by link the window is already visible, and the event can still come when the user has closed it.
  if (!startHidden) main.once('ready-to-show', () => { if (!shownBefore) showMain(); });
  function saveBounds() {
    settings.bounds = main.getNormalBounds();
    settings.maximized = main.isMaximized();
    save();
  }
  main.on('close', (event) => {
    saveBounds();
    if (quitting) return;
    event.preventDefault();
    hideMain();
  });
  main.on('session-end', saveBounds);
  main.on('show', drawBadge); // Windows forgets it together with the taskbar button
  main.on('closed', () => app.quit());

  let shownBefore = false;
  function showMain() {
    if (!shownBefore && settings.maximized) main.maximize();
    shownBefore = true;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  }
  function hideMain() {
    if (!MAC || !main.isFullScreen()) return main.hide();
    main.once('leave-full-screen', () => main.hide()); // hidden at once, it would leave an empty black space
    main.setFullScreen(false);
  }
  function emit(/** @type {string} */ event, /** @type {unknown} */ payload) {
    if (mainStarted) main.webContents.send('event', event, payload);
    else pending.push([event, payload]);
  }
  function open(/** @type {string} */ target) {
    showMain();
    emit('open', target);
  }
  function openWindow(/** @type {string} */ path) {
    const win = createWindow(path, { width: 900, height: 700, minWidth: 360, minHeight: 300 });
    win.once('ready-to-show', () => win.show());
  }
  function drawBadge() {
    if (MAC) { app.setBadgeCount(badge); return; }
    const image = badge ? badges.crop({ x: (Math.min(badge, 100) - 1) * 32, y: 0, width: 32, height: 32 }) : null;
    main.setOverlayIcon(image, badge ? String(badge) : '');
  }
  const badges = nativeImage.createFromPath(asset('badges.png'));

  function openQuickAdd(/** @type {string} */ path) {
    if (quickAdd) return quickAdd.focus();
    const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const w = Math.min(680, width);
    const win = createWindow(path, {
      width: w, height: 420, x: Math.round(x + (width - w) / 2), y: Math.round(y + height * 0.2),
      minWidth: 320, minHeight: 200, frame: false, alwaysOnTop: true, skipTaskbar: true, maximizable: false, fullscreenable: false,
      ...(MAC && { type: 'panel' }), // opens above full-screen apps and leaves the other app active
    });
    quickAdd = win;
    win.setMenu(null);
    win.once('ready-to-show', () => { win.show(); win.focus(); });
    win.on('closed', () => { quickAdd = undefined; });
  }

  /** @type {Record<ShortcutId, () => void>} */
  const actions = {
    quick_add: () => openQuickAdd('/quick-add'),
    ramble: () => openQuickAdd('/quick-add?ramble=1'),
    toggle_app: () => { if (main.isFocused()) hideMain(); else showMain(); },
  };
  /** @returns {boolean} */
  function register(/** @type {ShortcutId} */ id, /** @type {string} */ accelerator) {
    if (!isAccelerator(accelerator)) return false;
    // register() throws on unknown key names.
    try { return !globalShortcut.isRegistered(accelerator) && globalShortcut.register(accelerator, actions[id]); } catch { return false; }
  }

  const tray = new Tray(asset(MAC ? 'trayTemplate.png' : 'icon.ico'));
  tray.setToolTip('Dump.it');
  if (!MAC) tray.on('click', showMain); // there a click opens the menu
  function updateTray() {
    const item = (/** @type {ShortcutId} */ id, /** @type {string} */ label) => {
      const accelerator = settings.shortcuts[id];
      if (!accelerator) return { label, click: actions[id] };
      if (globalShortcut.isRegistered(accelerator)) return { label, accelerator, click: actions[id] };
      return { label: `${label} (${accelerator}: ${t.taken})`, click: actions[id] };
    };
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: t.show, click: showMain }, item('quick_add', t.quick_add), item('ramble', t.ramble),
      { type: 'separator' }, { label: t.quit, click: () => app.quit() },
    ]));
  }
  for (const id of /** @type {ShortcutId[]} */ (Object.keys(actions))) {
    const accelerator = settings.shortcuts[id];
    if (accelerator) register(id, accelerator);
  }
  updateTray();

  /** @type {Electron.MenuItemConstructorOptions[]} */
  const appMenu = [{ label: 'Dump.it', submenu: [
    { role: 'about', label: t.about }, { type: 'separator' },
    { role: 'hide', label: t.hide }, { role: 'hideOthers', label: t.hide_others }, { role: 'unhide', label: t.unhide }, { type: 'separator' },
    { role: 'quit', label: t.quit_app },
  ] }];
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const windowMenu = [{ role: 'window', label: t.window, submenu: [
    { role: 'minimize', label: t.minimize }, { role: 'zoom', label: t.zoom }, { type: 'separator' }, { role: 'front', label: t.front },
  ] }];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(MAC ? appMenu : []),
    { label: t.file, submenu: [
      { label: t.new_window, accelerator: 'CmdOrCtrl+Shift+N', click: () => {
        const url = BrowserWindow.getFocusedWindow()?.webContents.getURL();
        openWindow((url && new URL(url).hash.slice(1)) || '/');
      } },
      { label: t.new_home, accelerator: 'CmdOrCtrl+Alt+Shift+N', click: () => openWindow('/') },
      { role: 'close', label: t.close },
      ...(MAC ? [] : /** @type {Electron.MenuItemConstructorOptions[]} */ ([{ type: 'separator' }, { role: 'quit', label: t.quit }])),
    ] },
    { label: t.edit, submenu: [
      { role: 'undo', label: t.undo }, { role: 'redo', label: t.redo }, { type: 'separator' },
      { role: 'cut', label: t.cut }, { role: 'copy', label: t.copy }, { role: 'paste', label: t.paste }, { role: 'selectAll', label: t.select_all },
    ] },
    { label: t.view, submenu: [
      { label: t.on_top, accelerator: 'CmdOrCtrl+F11', click: (_, win) => win?.setAlwaysOnTop(!win.isAlwaysOnTop()) },
      { type: 'separator' }, { role: 'reload', label: t.reload },
      { role: 'zoomIn', label: t.zoom_in }, { role: 'zoomOut', label: t.zoom_out }, { role: 'resetZoom', label: t.zoom_reset },
      { role: 'togglefullscreen', label: t.fullscreen }, { role: 'toggleDevTools', label: t.devtools },
    ] },
    ...(MAC ? windowMenu : []),
  ]));

  /** Keeps the objects alive: a collected notification no longer reports clicks. @type {Map<string, Notification>} */
  const shown = new Map();
  function notify(/** @type {ReturnType<typeof notification>} */ n, /** @type {Reminder | undefined} */ reminder) {
    if (MAC) shown.get(n.tag)?.close(); // otherwise its garbage collection later removes the new one with the same id
    const toast = new Notification({
      id: n.tag.slice(-64), // limit of Windows
      title: n.title,
      body: n.body,
      ...(!MAC && { icon: asset('icon.ico') }),
      ...(reminder && { actions: [{ type: 'button', text: t.complete }, { type: 'button', text: t.snooze(reminder.snooze_minutes) }] }),
      ...(reminder?.is_urgent && { urgency: 'critical', timeoutType: 'never' }),
    });
    toast.on('click', () => open(n.route));
    toast.on('failed', (_, error) => console.error('Notification failed:', error));
    if (reminder) {
      toast.on('action', (details) => {
        const action = details.actionIndex === 0 ? 'complete' : 'snooze';
        if (action === 'snooze') schedule.snooze(reminder);
        emit('reminder_action', { task_id: reminder.task_id, action, at: new Date().toISOString() });
      });
    }
    shown.delete(n.tag);
    shown.set(n.tag, toast);
    const [oldest] = shown.keys();
    if (shown.size > 100 && oldest !== undefined) shown.delete(oldest);
    toast.show();
  }
  const remindersFile = join(app.getPath('userData'), 'reminders.json');
  const schedule = new ReminderSchedule((r) => notify(r, r), (list) => writeJson(remindersFile, list));
  try { schedule.restore(reminders(JSON.parse(readFileSync(remindersFile, 'utf8')))); } catch { /* first start or damaged: the page sends the list again */ }
  powerMonitor.on('resume', () => {
    schedule.tick();
    if (mainStarted) emit('resume', null);
  });

  const trusted = (/** @type {Electron.IpcMainEvent | Electron.IpcMainInvokeEvent} */ event) =>
    !!event.senderFrame && !event.senderFrame.parent && isAppUrl(event.senderFrame.url);
  function handle(/** @type {string} */ name, /** @type {(...args: unknown[]) => unknown} */ run) {
    ipcMain.handle(name, (event, ...args) => {
      if (!trusted(event)) throw new Error('Forbidden');
      return run(...args);
    });
  }
  ipcMain.on('info', (event) => {
    if (!trusted(event)) { event.returnValue = null; return; }
    const isMain = event.sender === main.webContents;
    if (isMain) mainStarted = true;
    event.returnValue = { version: app.getVersion(), device_id: settings.device_id, events: isMain ? pending.splice(0) : [] };
  });
  handle('openExternal', (url) => openExternal(text(url, 'url')));
  handle('notify', (n) => notify(notification(n), undefined));
  handle('requestNotificationPermission', () => Notification.isSupported());
  handle('scheduleReminders', (list) => schedule.replace(reminders(list)));
  handle('setBadge', (value) => { badge = count(value); drawBadge(); });
  handle('openWindow', (path) => openWindow(route(path)));
  handle('getGlobalShortcuts', () => settings.shortcuts);
  handle('setGlobalShortcut', (value, accelerator) => {
    const id = shortcutId(value);
    const wanted = accelerator === null ? null : text(accelerator, 'accelerator', 100);
    const before = settings.shortcuts[id];
    if (before && globalShortcut.isRegistered(before)) globalShortcut.unregister(before);
    if (wanted && !register(id, wanted)) {
      if (before) register(id, before);
      return false;
    }
    settings.shortcuts[id] = wanted;
    save();
    updateTray();
    return true;
  });
  handle('getAutostart', () => {
    if (MAC) return { enabled: app.getLoginItemSettings().openAtLogin, minimized: !!settings.start_minimized };
    const item = app.getLoginItemSettings().launchItems.find((i) => i.name === APP_ID);
    return { enabled: !!item?.enabled, minimized: !!item?.args.includes(HIDDEN) };
  });
  handle('setAutostart', (/** @type {any} */ value) => {
    if (MAC) { // a login item has no arguments
      settings.start_minimized = value?.minimized === true;
      save();
      app.setLoginItemSettings({ openAtLogin: value?.enabled === true });
      return;
    }
    app.setLoginItemSettings({ name: APP_ID, openAtLogin: value?.enabled === true, args: value?.minimized === true ? [HIDDEN] : [] });
  });

  app.on('second-instance', (_, argv) => {
    const link = deepLink(argv);
    if (link) open(link);
    else showMain();
  });
  app.on('activate', (_, hasVisibleWindows) => { if (!hasVisibleWindows) showMain(); });
  app.on('open-url', (_, url) => {
    const target = deepLink([url]);
    if (target) open(target);
  });
  app.on('before-quit', () => { quitting = true; });
  const link = deepLink(startArgs);
  if (link) open(link);
}
