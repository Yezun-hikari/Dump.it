# 05 – Technical feasibility

Checked 2026-12-25 on Windows 11, Node 26.13.0, npm 11.20.0, JDK 17.0.21, not running as administrator.

- **TESTED**: ran on this machine.
- **DOCS**: taken from the cited official source.
- **SOURCE**: read in the published package source.
- **UNTESTED**: not verified.

## Decisions

1. Server: `node:sqlite` (no native module), image `node:26-slim` or `node:26-alpine`.
2. Android: Capacitor 9.2.1. JDK 17 alone cannot build it, but Gradle downloads a private JDK 21 by itself after a one-time setup (TESTED).
3. Android WebView: stay on `https://localhost`, set `server.cleartext: true` and `android.allowMixedContent: true` so that `http://` LAN servers work (TESTED).
4. Authentication for the Android and desktop shells: bearer token, not a cookie.
5. Windows: Electron 45.8.2 and electron-builder 26.18.0. The unsigned NSIS installer builds without admin rights (TESTED).
6. Web Push only works on an HTTPS server. Android uses local notifications and Electron uses its own notifications, so both also work with a plain HTTP server.

## Pinned versions

From `npm view` on 2026-12-25. "Run" means installed and executed on Node 26.13.0.

| Package | Version | Declared Node range | Node 26 result |
|---|---|---|---|
| fastify | 5.12.10 | none | Run |
| @fastify/websocket | 11.3.8 | none | Run (echo) |
| @fastify/static | 11.0.0 | none | Run |
| @fastify/multipart | 10.1.10 | none | Run (upload) |
| @fastify/rate-limit | 11.3.1 | none | Run (429 returned) |
| @fastify/cors | 11.4.3 | none | Run (preflight) |
| @fastify/cookie | 11.1.6 | none | UNTESTED |
| react / react-dom | 19.3.1 | >=0.10 / none | Built with Vite, not rendered |
| @types/react / @types/react-dom | 19.3.4 / 19.3.0 | – | Type-checked |
| vite | 8.4.6 | ^20.19 or >=22.12 | Run (build) |
| @vitejs/plugin-react | 6.4.0 | ^20.19 or >=22.12 | Run (build) |
| vite-plugin-pwa | 2.0.0 | >=20.19 | Run (generates `sw.js`) |
| vitest | 5.1.2 | ^22.12, ^24 or >=26 | Run, including `node:sqlite` in a test |
| typescript | 7.1.2 | >=16.20 | Run (`tsc`) |
| @types/node | 26.6.12 | – | Type-checked |
| @playwright/test | 1.66.1 | >=20 | Only `--version`; browser run UNTESTED |
| @dnd-kit/react | 0.5.4 | none | Built, drag behaviour UNTESTED |
| nodemailer | 11.1.0 | >=20 | Run (JSON transport, no real SMTP) |
| web-push | 4.0.0 | >=16 | Run (encrypts and signs, no real delivery) |
| electron | 45.8.2 | >=22.12 | Run (Chromium 156, embedded Node 24.24.0) |
| electron-builder | 26.18.0 | >=14 | Run |
| electron-updater | 6.8.11 | none | UNTESTED |
| @capacitor/core, cli, android | 9.2.1 | cli >=24 | Run |
| @capacitor/local-notifications | 9.0.1 | – | Run on the emulator |
| @capacitor/app, @capacitor/preferences | 9.0.3 | – | Compiled |
| @capgo/capacitor-share-target | 9.0.0 | – | Compiled, sharing UNTESTED |
| @capawesome/capacitor-app-shortcuts | 9.0.0 | – | Compiled, shortcuts UNTESTED |

Notes:

- **dnd-kit**: `@dnd-kit/react` is the current line; the docs file `@dnd-kit/core` under "Legacy" and its last release (6.3.1) is from December 2024. `@dnd-kit/react` is still 0.x, so pin it exactly. `@dnd-kit/core` 6.3.1 with `@dnd-kit/sortable` 10.0.0 is the fallback; its peer range accepts React 19.
- **web-push 4** is ESM and has no default export. `import webpush from 'web-push'` crashes with a SyntaxError. Use `import * as webpush from 'web-push'` or named imports. It ships no types and `@types/web-push` is still at 3.6.4, so check it against v4.
- **vite-plugin-pwa 2.0.0** pulls in `workbox-build` with 4 moderate `npm audit` findings (`glob`, `minimatch`). They are build-time only. The suggested fix is a downgrade to 1.1.0. A small hand-written service worker avoids the dependency.
- **TypeScript 7** worked for `tsc`. Tools that use the TypeScript JavaScript API, such as typescript-eslint, are UNTESTED with it.
- npm 11 did not run the install script of `electron-winstaller` (it asked for `allowScripts` approval). NSIS does not need it.

## 1. node:sqlite

- Stability is **1.2, release candidate**, not "stable" (DOCS). It needs no flag, and 26.13.0 printed no experimental warning (TESTED). Node 26 is LTS since 2026-10-28 and ends 2029-04-30.
- TESTED locally: SQLite 3.54.0; FTS5 with `unicode61 remove_diacritics 2` (`muller*` finds `Müller`) and with `trigram` substring search; `json_extract`; `backup` is exported; foreign keys are on by default.
- FTS5 is a compile flag in Node's own `deps/sqlite/sqlite.gyp` for every platform (SOURCE). The Alpine Dockerfile installs the nodejs.org musl build on x64 and compiles from source on other architectures, so both should contain it. **Running inside `node:26-alpine` or `-slim` is UNTESTED** because Docker was not to be started. Check with:

  ```sh
  docker run --rm node:26-alpine node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync(':memory:').exec('create virtual table t using fts5(a)');console.log('ok')"
  ```

- Current image is 26.15.1, for `amd64` and `arm64`. Download size: Alpine 63 MB, slim 87 MB (amd64). No 32-bit ARM image is listed, so 32-bit Raspberry Pi systems are out.

Pitfalls:

- The API is synchronous: a long query blocks all requests. Set `journal_mode=WAL` and `busy_timeout`.
- Put the database on a local volume. WAL does not work on network file systems.
- Do not copy the live `.db` file for backups. Use `backup()` or `VACUUM INTO`.
- Rows have a null prototype, so strict deep-equality checks in tests can fail.

## 2. Capacitor

### Toolchain

| Major | JDK level compiled | AGP | Gradle | compileSdk | Status |
|---|---|---|---|---|---|
| 9 | 21 | 9.4.1 | 9.8.2 | 37 (min 26, target 37) | Active |
| 8 | 21 | 8.13.0 | 8.14.3 | 36 (min 24) | Maintenance until 2027-05-30 |
| 7 | 21 | 8.7.2 | – | 35 | Ended 2026-12-08 |
| 6 | 17 | 8.2.1 | – | 34 | Ended |

The newest major that compiles at Java 17 level is 6, which is out of support. Do not use it.

Installed here: platforms 33 and 36; build-tools 33.0.1, 34.0.0, 36.0.0, 36.1.0; the `android-sdk-license` is accepted; no `cmdline-tools`. JDK 17 is the default. An Oracle JDK 24 (`C:\Program Files\Java\jdk-24`) and Gradle-downloaded JDKs 17 and 25 (`C:\Users\me\.gradle\jdks`) also exist but were not used.

Build results, with only JDK 17 on the path and the Gradle and SDK folders isolated (TESTED):

| Setup | Result |
|---|---|
| Plain JDK 17 | Fails: `Cannot find a Java installation ... languageVersion=21` |
| foojay resolver plugin only | JDK 21 is downloaded, but the build fails: `invalid source release: 21` |
| foojay resolver **and** daemon JVM criteria | Debug build works (5.1 MB), release build with R8 works (1.1 MB, unsigned) |

Working recipe:

1. First line of `android/settings.gradle`: `plugins { id 'org.gradle.toolchains.foojay-resolver-convention' version '1.0.0' }`
2. Run `./gradlew updateDaemonJvm --jvm-version=21` once and commit `android/gradle/gradle-daemon-jvm.properties`.
3. Set `sdk.dir` in `android/local.properties` (`ANDROID_HOME` is not set on this machine).

Android platform 37 is missing. The Android Gradle Plugin installs it on the first build because the license is accepted (TESTED against a separate SDK folder). With the real SDK, that first build adds platform 37 there.

### Connecting to a LAN server

Tested on an Android 16 emulator (WebView 134) with a Fastify server on `http://10.0.2.2`:

| Request from `https://localhost` | Default config | `cleartext` + `allowMixedContent` |
|---|---|---|
| `fetch` | Blocked, mixed content | Works |
| `WebSocket` (`ws://`) | Blocked, throws SecurityError | Works |
| `CapacitorHttp` | Blocked, cleartext not permitted | Works |
| Cookie set by the server | – | **Not sent back** |

- The Capacitor docs describe both options as development settings. They are necessary here because users can enter an `http://` address. Show a clear warning in the app for `http://` servers: password and token travel unencrypted.
- Keep `androidScheme: https`. The page stays a secure context.
- **CORS**: allow `https://localhost`, plus the Electron origin, with the `Authorization` and `Content-Type` headers. `@fastify/cors` needs `methods` set explicitly so that PUT, PATCH and DELETE are covered.
- **Token**: send `Authorization: Bearer`. A browser `WebSocket` cannot send this header, so authenticate with the first message or a short-lived one-time ticket, not with the long-lived token in the URL.
- `@capacitor/preferences` stores plain text in app storage. The generated manifest has `allowBackup="true"`; set it to `false` so the token is not included in backups.
- **Self-signed certificates** are rejected by the WebView by default (UNTESTED here). Document a reverse proxy with a real certificate.
- **Android 17 (API 37)**: an app that targets 37 cannot reach LAN addresses without the runtime permission `ACCESS_LOCAL_NETWORK`; without it TCP connections time out. WebView traffic is included (DOCS). Neither Capacitor nor the plugins used here contain this permission (SOURCE). Two options:
  - Set `targetSdkVersion = 36` and keep `compileSdkVersion = 37`. LAN access is then granted implicitly. This is the smallest option for a sideloaded APK. UNTESTED on Android 17.
  - Target 37, declare the permission and request it from a few lines of native code before the first connection. Google Play may require this later.

### Android features

| Feature | How | Status |
|---|---|---|
| Local notifications | `@capacitor/local-notifications`, works without a push service | TESTED, fired with two buttons |
| Notification permission | Runtime prompt on Android 13+, `requestPermissions()` | DOCS; granted through adb in the test |
| Action buttons | `registerActionTypes` + `actionTypeId` | Buttons shown (TESTED); tap handling UNTESTED |
| After reboot | The plugin registers a boot receiver | SOURCE, UNTESTED |
| Share target | `@capgo/capacitor-share-target` + `SEND` intent filters in the manifest; the event is retained until a listener registers, so a cold start should work (SOURCE) | Compiled only |
| App shortcuts | `@capawesome/capacitor-app-shortcuts`, or a static `shortcuts.xml` | Compiled only |
| Home-screen widget | No official plugin. Own `AppWidgetProvider` + `RemoteViews` in Java/Kotlin | UNTESTED |
| Quick settings tile | Own `TileService` with `BIND_QUICK_SETTINGS_TILE`; `requestAddTileService()` on Android 13+ | UNTESTED |

Pitfalls:

- **Exact alarms**: on Android 14+ `SCHEDULE_EXACT_ALARM` is denied for new installs, and the plugin then opens the system settings page or falls back to an inexact alarm. With `USE_EXACT_ALARM` in the manifest, `checkExactNotificationSetting()` returned `granted` without any prompt (TESTED). Google Play allows that permission only for core features and names alarm, timer and calendar apps; to-do apps are not mentioned. It is fine for a sideloaded APK and a risk for Play.
- Set `allowWhileIdle: true`, otherwise Doze can delay reminders. Android limits this to about one per 9 minutes per app.
- Repeating schedules are inexact. Schedule the next single occurrences instead and refresh them after each sync.
- Notification IDs must be 32-bit integers, so string or UUID task IDs need a mapping.
- Action buttons **open the app** (`PendingIntent.getActivity`, TESTED in the notification dump). "Done" without opening the app needs an own native broadcast receiver.
- Local notifications only know what the app has synced. A reminder created on another device while the phone app is closed is missed until the next sync. Closing that gap needs a native background sync (WorkManager) or a push service. The Android WebView has no Web Push.
- Widget and tile cannot read the WebView storage. The web code must write a small JSON snapshot to `@capacitor/preferences` (Android SharedPreferences) and trigger the widget update through a small own plugin.
- From Android 14 on, a tile must call `startActivityAndCollapse()` with a `PendingIntent`.
- Capacitor 9 enables edge-to-edge and no longer injects the `--safe-area-inset-*` CSS variables by default. Check that headers are not under the status bar.
- Release APKs must be signed. Keep the keystore outside the repository and back it up: without it, installed apps cannot be updated.

## 3. Electron

Building with `win.target: nsis`, `oneClick: true`, `perMachine: false`, no certificate, no admin rights and an empty tool cache worked (TESTED). Result: a 121 MB `Setup.exe`, and the unpacked packaged app started.

- **winCodeSign symlink problem**: did not occur. electron-builder 26 replaced `rcedit.exe` with the `resedit` npm package, so an unsigned build no longer downloads the winCodeSign archive. The test used the default icon; a custom icon is UNTESTED.
- Unsigned installers trigger the Windows SmartScreen warning ("More info", then "Run anyway"). Mention this in the README.
- **Installing the setup was not tested**, because it would have changed the user profile.

| Feature | API | Status |
|---|---|---|
| Global shortcut | `globalShortcut.register`, returns `false` if taken | Registered (TESTED) |
| Tray | `Tray` + `Menu`; keep a global reference or it is garbage-collected | Created (TESTED) |
| Autostart | `app.setLoginItemSettings({ openAtLogin })`, per user, no admin | Only the getter TESTED |
| Notifications | `Notification`; `app.setAppUserModelId(appId)` must match the builder `appId`; needs the Start Menu shortcut the installer creates | Only `isSupported()` TESTED |
| Notification buttons | `toastXml` with escaped text, `action` event | UNTESTED |

How to load the web client (TESTED with a non-loopback host name mapped to this PC, so a real LAN IP is still UNTESTED):

| Page | Secure context | `fetch` / `ws://` to an HTTP server |
|---|---|---|
| Bundled UI on a custom `app://` scheme (registered as standard, secure, fetch, CORS) | Yes | Works, no extra flags |
| Server page loaded directly over `http://` | **No** | Works |

Use the bundled UI on `app://`: it starts offline, is a secure context, and shares the bearer-token code with Android. Keep `contextIsolation` and `sandbox` on, expose a small preload API and open external links with `shell.openExternal` after checking for `http(s)`.

## 4. PWA and Web Push

- Service workers and Web Push need HTTPS; `localhost` is exempt. A LAN address such as `http://192.168.1.10` is **not** a secure context.
- On such an address `navigator.serviceWorker`, `crypto.subtle` and **`crypto.randomUUID` are undefined** (TESTED in Chromium 156). The web client must not depend on them: generate IDs with `crypto.getRandomValues`, which also works in insecure contexts (UNTESTED here), and hide the push setting when `isSecureContext` is false.
- `web-push` 4.0.0 generated VAPID keys and an encrypted, signed request (TESTED). Delivery to a real browser is UNTESTED.
- Create the VAPID keys once, store them in the data volume and never regenerate them; new keys invalidate every subscription. The VAPID subject must be a `mailto:` or `https:` address.
- No account is needed, but the server needs outgoing internet access to the browser vendors' push services. The payload is encrypted; the vendor still sees timing and endpoint.
- `userVisibleOnly: true` is required in Chrome, so every push must show a notification.
- iOS: 16.4 or newer, and only after the site was added to the Home Screen with `display: standalone`. The permission request must follow a tap.
- Delete a subscription when the push service answers 404 or 410.

Recommended HTTPS paths for the README: reverse proxy (Caddy, Traefik, nginx) with a real certificate, or Tailscale Serve / Cloudflare Tunnel. None of these were tested.

## Not verified

- Anything inside Docker.
- A physical phone, Android 17, reboot behaviour, Doze.
- Share, shortcuts, widget and tile at runtime.
- Installing, updating and uninstalling the Windows setup.
- Real push and mail delivery.

## Sources

- Node: https://nodejs.org/docs/latest-v26.x/api/sqlite.html · https://github.com/nodejs/node/blob/v26.13.0/deps/sqlite/sqlite.gyp · https://github.com/nodejs/Release/blob/main/schedule.json
- Docker image: https://github.com/nodejs/docker-node · https://hub.docker.com/_/node
- Capacitor: https://capacitorjs.com/docs/updating/9-0 · https://capacitorjs.com/docs/updating/8-0 · https://capacitorjs.com/docs/updating/7-0 · https://capacitorjs.com/docs/main/reference/support-policy · https://capacitorjs.com/docs/config · https://capacitorjs.com/docs/apis/local-notifications · `capacitor/build.gradle` of `@capacitor/android` 6.2.4, 7.6.11, 8.7.2 and 9.2.1
- Gradle toolchains: https://docs.gradle.org/9.8.2/userguide/toolchains.html
- Android: https://developer.android.com/privacy-and-security/local-network-permission · https://developer.android.com/about/versions/14/changes/schedule-exact-alarms · https://support.google.com/googleplay/android-developer/answer/16558241 · https://developer.android.com/develop/ui/views/quicksettings-tiles
- Share target: https://github.com/Cap-go/capacitor-share-target
- Electron: https://www.electronjs.org/docs/latest/tutorial/notifications · https://www.electron.build/docs/nsis (describes v27) · https://github.com/electron-userland/electron-builder/pull/9717 · https://github.com/electron-userland/electron-builder/issues/8149
- Web: https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content · https://web.dev/articles/push-notifications-subscribing-a-user · https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- dnd-kit: https://dndkit.com/react/guides/migration
- Versions: npm registry through `npm view`, 2026-12-25

Claims without a tag in the pitfall lists that are not covered by a source above (SQLite WAL on network drives, tray garbage collection, SmartScreen, the tile `PendingIntent` rule, 404/410 cleanup) are general knowledge and were not re-checked.
