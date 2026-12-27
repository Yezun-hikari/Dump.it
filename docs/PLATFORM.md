# Platform interface

The same web app (`apps/web/dist`) runs in the browser, in Electron and in Capacitor. All differences go through
`apps/web/src/lib/platform.ts`. The types there are the contract; this file explains the behaviour.

## How a shell connects

1. Load `dist/index.html` from the package, not from the user's server. Serve it under the root of its own origin, because
   the asset paths are absolute: `app://dumpit/` (Electron `protocol.handle`, registered as standard and secure) or
   `https://localhost/` (Capacitor). `file://` does not work.
2. Set `window.dumpitNative` (type `DumpitNative`) **before** the module script of the page runs: preload script with
   `contextBridge`, or a script injected before the page. It is read once at start.
3. Functions and plain data only: `contextBridge` cannot pass classes. `on` returns a function that unsubscribes.

Without a stored server address the app shows its own screen for it (`platform.needsServerUrl`). The app then calls
`<server>/api/v1/...` across origins; the server allows this with CORS. Self-hosters use plain `http://` in the home
network, so the shell must allow mixed content or cleartext traffic for the API and the WebSocket.
On Android Chromium still blocks `<img>`, `<audio>` and `<video>` from `http://<IP address>`, whatever the web view allows.
There the app loads pictures with `fetch` and shows them as blobs (`usePictureUrl` in `lib/files.ts`), attached ones only
after `<img>` has failed. Audio and video are not covered: the player stays empty, but the link opens the file in the browser.
The session is kept in `localStorage`, tasks and unsent commands in IndexedDB: the origin must never change between versions.

## Members

| Member | Meaning |
|---|---|
| `kind`, `version`, `device_id` | `device_id` is a UUID made at the first start. It is compared with `UserSettings.urgent_device_id` |
| `openExternal(url)` | Opens the system browser. Accept only `http:`, `https:`, `mailto:` and `tel:` |
| `notify(n)` | Shows a notification at once. Same `tag` = replace. Click: show the app and emit `open` with `n.route` |
| `requestNotificationPermission()` | Resolves to true when notifications (Android: also exact alarms) are allowed. Desktop: always true; macOS asks the user itself |
| `scheduleReminders(list)` | Complete list for the next 30 days, at most 200 entries, sorted by time. It replaces the former one: cancel what is missing. Keep it on disk and set the alarms again after a reboot. Called after every relevant change and with `[]` on logout |
| `requestLocationPermission?()` | Asks for the position in the background. Called when a reminder at a place is added |
| `scheduleLocationReminders?(list)` | Complete list of reminders at places, replaces the former one. Called with `[]` on logout |
| `setBadge(count)` | Open tasks of the Today view, 0 = none |
| `updateWidget?(data)` | See `WidgetData`. Keep the last value on disk; the widget must work without the app. Called with empty `views` on logout |
| `getGlobalShortcuts?`, `setGlobalShortcut?` | Desktop: `quick_add`, `ramble`, `toggle_app`. The shell stores them. `false` = already in use, nothing changed. The defaults differ on macOS, which uses `Control+Space` itself |
| `getAutostart?`, `setAutostart?` | Desktop: start with the system, optionally minimised to the tray. On macOS `minimized` is kept in `settings.json`, because a login item has no arguments |
| `openWindow?(route)` | Opens a second window at `/#<route>` |
| `saveFile?(name, blob)` | Only where a download link does not work (Android web view) |
| `on(event, listener)` | See below. Events before the first listener are queued and then delivered |

Optional members: leave them out when the shell has no such feature, the settings page then hides it.

## Quick Add window

`/#/quick-add` (`?ramble=1` starts voice input) shows only the Quick Add form, made for a frameless window of 680 x 420. The strip of 28 px at the top is the drag area. The page calls `window.close()` itself, after the new task is stored in IndexedDB; another window or the next start sends it. Without a login it offers to open the main window through `openWindow('/login')`.

Of several windows of one account only one, the leader, shows notifications and feeds badge, reminders and widget. The Quick Add window never becomes the leader.

## Events from the shell

| Event | Payload |
|---|---|
| `open` | A route (`/today`, `/?task=<id>`) or a deep link (`dumpit://...`), from a notification, a widget, a jump list, a tile or the system |
| `share` | Content from the share sheet. `target: 'task'` opens Quick Add with it, `'comment'` asks for the task |
| `reminder_action` | A button on a reminder. `complete`: the app completes the task (`at` = time of the tap). `snooze`: the shell itself shows the reminder again after `snooze_minutes`; the event is only for information |
| `resume` | The app came to the foreground; the app syncs |

`reminder_action` with `complete` may arrive while the UI does not run. Queue it on disk and deliver it at the next start.
Show the task as done in the widget at once.

`window.dumpitBack(): boolean` is set by the app. The Android back button calls it: it closes the top dialog or menu, else
goes back in the history. `false` means that there is nothing left to close: leave the app.

## Deep links

`dumpit://` with: `inbox`, `today`, `upcoming`, `notifications`, `projects`, `templates`, `productivity`,
`filters-labels` (also `labels`, `filters`), `task?id=`, `project?id=`, `filter?id=`, `label?name=`, `search?query=`,
`settings?page=`, `addtask?content=&description=&date=&priority=` (also `openquickadd`).
A deep link never changes data; `addtask` only fills the Quick Add form.

## Reminders

`lib/native-sync.ts` builds the list from the local data: reminders of the user for open tasks, relative and absolute,
including further times of reminders with their own rule. `is_urgent` is only true on the chosen device. `tag` is
`reminder:<id>:<epoch ms>`; the server uses the same tag for push messages, so one reminder never shows up twice.
Location reminders are not part of the list.

## Web

- Notifications use the service worker, otherwise the `Notification` constructor. Both need HTTPS or localhost.
- `scheduleReminders` works with timers while a tab is open. With the page closed the server's Web Push takes over.
- Push message (JSON): `{ "title", "body"?, "tag"?, "route"? }`. `public/sw.js` shows it; a click opens `/#<route>`.
- The share target of the installed PWA (`manifest.webmanifest`) opens `/?share_title=&share_text=&share_url=`.
