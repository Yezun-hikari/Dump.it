# Web app (`apps/web`)

React 19 and plain CSS, without router, state or UI library. The same build runs in the browser (as an installable PWA), in Electron and in Capacitor.

## Layout

| Folder | Content |
|---|---|
| `src/lib` | everything without markup: sync, session, hooks, routes, shortcuts, platform |
| `src/ui` | base components, icons, Markdown; import from `ui/index.ts` |
| `src/shell` | frame: sidebar, bottom bar, project dialogs, drag and drop, banners |
| `src/auth` | screens without a session and pages behind links in mails |
| `src/views` | one file per page or dialog; `views/index.tsx` is the table of all of them |
| `src/i18n` | one file per feature area, English and German |
| `src/styles` | `theme.css` (colours), `base.css`, `ui.css`, `shell.css`; new features add their own file and import it in their view |
| `public` | service worker, manifest, icons |
| `src/demo` | the [demo](https://yezun.de/Dump.it/demo/): sample data and a server that runs in the browser |

`npm run build:demo -w @dumpit/web` builds the demo into `dist-demo`. It has its own entry, so nothing of it is in the normal build. A new REST endpoint that a page needs must also be answered in `src/demo/server.ts`; without that the demo says that it needs a real server.

## Adding features

- **Page:** replace the content of its file in `src/views`. It gets `{ route }`, starts with `<ViewHeader title actions>` and puts its content in `<div className="page">`. New pages also need a name in `lib/router.ts`.
- **Overlay:** open it with `openOverlay('project_share', { id })`. Props are typed in `lib/overlays.ts`, components are registered in `views/index.tsx` and get `onClose`.
- **Dialogs with a link:** `TaskDetail` (`?task=<id>`), `Settings` (`?settings=<page>`) and the GitHub issue (`?issue=<owner>/<name>/<number>`) live in the query of the URL: `setQuery({ task: id })`.
- **Pages without a session** (`/public/<token>`) must not use hooks that read the store.
- **Quick Add window:** `/quick-add` (`?ramble=1`) shows the `quick_add` overlay alone in the frameless window of the desktop shell. `onClose` waits there until the queue is in IndexedDB and then closes the window. The header of the dialog and the strip above it must stay free of other content.

## Data

- Read: `useEntity(type, id)`, `useList(type, where)`, `useSettings()`, `useUser()`, `useUserById(id)`, `useFilterEnv()` for the filter and view functions of `@dumpit/shared`. For direct reads of `getClient().store` depend on `useVersion(...types)`.
- Write: `dispatch({ type, args }, { toast })`, or a list of commands that belong together. It runs at once, is undoable, shows errors and returns `false` when nothing was changed. Commands: [COMMANDS.md](COMMANDS.md).
- REST calls: `api.get/post/…` with `useAction` for the busy state. Completed tasks loaded through REST must be handed to `getClient().remember(type, entities)` before commands can act on them.
- `project_pref` rows of other members are in the store too: filter by `user_id`. Use `isArchived(id)` from `lib/views.ts`.

`SyncClient` keeps the confirmed state and lays the unsent commands over it. After every answer the overlay is emptied and the rest is replayed. The queue is in IndexedDB; Web Locks and a BroadcastChannel keep several tabs in step. Commands the server refuses are reverted and listed in the "not accepted" dialog.

`leader` (`lib/sync.ts`) is true in one window per account. Only the leader may call `platform.notify`, set the badge or schedule reminders. Without HTTPS browsers have no locks, then every tab is a leader and equal tags avoid doubles.

## Conventions

- **Text:** `t('area.key', { n })`. A pair `[one, other]` is a plural, chosen by `n`. The tree is remounted when the language changes, so `t` needs no hook, but do not call it at module level.
- **Shortcuts:** the table is in `lib/shortcuts.ts`; `useShortcut(id, handler, enabled)` connects one. They do not fire in inputs or below a dialog.
- **Layers:** `Dialog`, `Popover` and `Menu` handle focus, Escape and the back button of Android. Own layers use `useLayer`.
- **Drag and drop:** there is one context in the shell. `useDragKind('task', { accepts, overlay, onEnd, … })` registers a kind; draggables and droppables carry `DragData`. Sidebar rows are targets of the kinds `nav` and `project`, with the view key in `data.view`. The project tree itself only accepts projects; a task kind has to accept `nav` and `project`.
- **CSS:** only the variables of `theme.css`, no fixed colours. The phone layout starts at 767px (`useIsMobile`), touch sizes at `pointer: coarse`.
- **Security header:** pictures only from the own server and from GitHub, no inline scripts and no `<style>` elements; the `style` prop is fine.
- **Plain HTTP** is supported in home networks: no clipboard API, Web Locks or service worker there. Use `platform.copyText`.

## Development

`npm run dev` in `apps/web` with the server on port 8080 (`DUMPIT_SERVER` changes the target). The service worker is only registered in production builds; the build writes the file list and a version into `dist/sw.js`.
