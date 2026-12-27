# Dump.it: architecture and contract

Self-hosted to-do app with the feature set of Todoist. Clients: web (PWA), Windows and macOS (Electron), Android (Capacitor), Wear OS (Kotlin).
The feature set follows the notes in [research](research), except for what is listed under [Out of scope](#out-of-scope).

## Packages (npm workspaces, ESM, TypeScript strict, vitest)

| Path | Content |
|---|---|
| `packages/shared` (`@dumpit/shared`) | Pure logic, no Node or DOM API: types, dates, quick add, filters, sorting, command engine, CSV, karma. Exported as TypeScript source (`"exports": "./src/index.ts"`); server and web bundle it |
| `apps/server` | Fastify, `node:sqlite`, one process, serves API, WebSocket and the built web app |
| `apps/web` | React + Vite. Also the UI of desktop and Android |
| `apps/desktop` | Electron shell for Windows and macOS |
| `apps/mobile` | Capacitor Android project with native Java for widget, tile, alarms. `android/wear`: the watch app, Kotlin and Compose, which only uses the HTTP API with an API token |

## Principles

1. **One implementation of the rules.** Every change of data is a `Command`, executed by `execute(store, command, ctx)` in shared. The client runs it at once on its in-memory store (optimistic, offline), the server runs the same code on SQLite and is authoritative.
2. **Clients create IDs** (`crypto.randomUUID()`), so no temp-id mapping. The engine rejects an existing id.
3. Lists are ordered by `order_key`, a fractional index string compared with `<`.
4. Store wall-clock dates as strings; never convert all-day or floating dates through UTC.
5. Accept only what `types.ts` allows. The engine validates every argument; the server never trusts a client.

## Shared modules and their exports

```ts
// dates.ts     (NowContext = { now: LocalDateTime; tz: string; week_start; next_week; weekend; date_format })
nowContext(now: ISODateTime, s: UserSettings): NowContext
parseDate(text, lang, ctx): Due | null                      // whole text is a date
findDates(text, lang, ctx): { start; end; due?: Due; duration?: Duration }[]  // inside a sentence
nextOccurrence(due: Due, ctx, completedAt?: LocalDateTime): Due | null   // null = series finished
occurrences(due: Due, from: LocalDate, to: LocalDate, ctx): Due[]        // calendar "future occurrences"
dueLocal(due: Due, tz): { date: LocalDate; time: string | null }         // in the viewer's zone
dueInstant(due: Due, tz): number                                         // epoch ms
formatDue(due, lang, ctx, time_format): string
addDays / addMonths / compareLocal / isoWeekday / toLocal / toInstant    // small helpers
// quickadd.ts
parseQuickAdd(text, q: { lang; ctx; smart_date; projects; sections; labels; users; default_project_id?; ignored?: string[] }): QuickAddResult
//   content, description, due, deadline, duration, priority, project, section, labels[], assignee, reminders[], tokens[{start,end,kind,text}]
parseReminder(text, lang, ctx): Omit<Reminder, ...> | null
// filter.ts
parseFilter(query, lang): FilterList[]            // throws FilterError { token, position }
matchTask(node, task, env: FilterEnv): boolean    // env: store lookups, user, users, ctx
runFilter(query, lang, tasks, env): { title: string; tasks: Task[] }[]
// view.ts
arrange(tasks, options: ViewOptions, env): { key; title; tasks }[]       // grouping + sorting, default orders
todayTasks(tasks, env) / upcomingTasks(tasks, env)
// order.ts      keyBetween(a: string | null, b: string | null): string
// engine/*.ts   execute(store, command, ctx): { events: DomainEvent[] }; throws CommandError { code, message }
//               inverse(store, command, ctx): Command[]                  // call BEFORE execute; [] = cannot be undone
//               COMMANDS: list of names; defaultSettings(user_id, lang, tz): UserSettings; can(role, action): boolean
// csv.ts        exportProjectCsv(store, project_id, opts): string; csvToCommands(csv, target, ctx): Command[]
// karma.ts      LEVELS, POINTS, level(points)
// github.ts     types and limits of /api/v1/github, no logic
```

## Commands

Overview. Exact arguments: [COMMANDS.md](COMMANDS.md).

Names are `<entity>_<verb>`; `args.id` is the target. `*_update` takes only the changed fields.

- task: add, update, move {project_id | section_id | parent_id, order_key?}, reorder {items:[{id, order_key}]}, complete {completed_at?, reset_subtasks?, forever?}, uncomplete, postpone, delete, duplicate {new_ids}, day_reorder
- restore_occurrence {id, due, completion_id}: only for undoing a completed occurrence
- section: add, update, move, reorder, archive, unarchive, delete, duplicate
- project: add, update, pref_update {parent_id, order_key, is_favorite, is_collapsed}, archive, unarchive, delete, duplicate, move_to_workspace, move_to_personal, leave, member_update, member_remove, join
- comment: add, update, delete, react, unreact
- label: add, update, delete {cascade}, rename_shared, delete_shared
- filter: add, update, delete; reminder: add, update, delete; folder: add, update, delete
- view_options_set, view_options_reset; settings_update; template: add, update, delete
- notification: read, unread, read_all
- workspace: add, update, delete, member_update, member_remove, leave

Invitations need secrets and mail, so they are REST only: they write `project_member`/`workspace_member` rows on the server.

## Scopes and sync

Every entity row has one scope: `p:<project>`, `w:<workspace>` or `u:<user>`. A user sees their own `u:`, the `p:` scopes where they have a `project_member` row and the `w:` scopes of their workspaces (guests: only the workspace row, their own membership and the folders of projects they are in).

- Table `entity(type, id, scope, project_id, parent_id, task_id, user_id, checked, rev, deleted, data)`; `rev` is a global counter raised with every write.
- `POST /api/v1/sync` executes the commands in order, one transaction each, then returns all visible entities with `rev > sync_token`.
- Gaining a scope sends the whole scope; losing it sends `data: null` for its entities.
- A full sync leaves out completed tasks and completions; clients load those through REST when needed.
- Command uuids are kept 30 days; a repeated uuid returns its earlier result and does nothing.
- A failing command does not stop the following ones and leaves the client's queue. The client shows the reason.
- `GET /api/v1/ws`: the server sends `{"type":"changed"}`; the client then syncs. No data travels over the socket.
- Offline fallback: a new task whose place is gone, moved, completed, archived or no longer allowed goes to the parent's new place, else to its section, its project or the Inbox (without the assignee if needed), with a `sync_notice` notification.

## HTTP API (`/api/v1`, JSON, `Authorization: Bearer <token>`)

Overview. Requests and answers in detail: [API.md](API.md).

Errors: `{ "error": { "code", "message" } }`. Bearer tokens only, no cookies, therefore no CSRF.

- `GET /info` (public): name, version, registration open?, features {smtp, ai, push, mail_to_task, public_projects, geocoder}, vapid key
- auth: `POST /auth/register|login|logout|forgot|reset`, `/auth/2fa/setup|enable|disable`, `/auth/recovery-codes`, `GET/DELETE /auth/sessions[/:id]`, `POST /auth/password|email`, `DELETE /auth/account`, `GET/POST/DELETE /auth/tokens` (API tokens, `read` or `write`)
- `PATCH /me` (name, status), `PUT /me/avatar`
- REST for third parties: `/tasks`, `/projects`, `/sections`, `/labels`, `/comments`, `/filters`, `/reminders` with GET list (cursor), GET, POST, PATCH, DELETE; `POST /tasks/:id/complete|uncomplete|move`; `POST /tasks/quick {text}`; `GET /tasks/filter?query&lang`. Each one only builds commands.
- `GET /completed?project_id&task_id&parent_id&from&to&cursor` returns tasks and completions; `GET /search?q&completed`
- `POST /files` (multipart), `GET /files/:id?token=<short-lived>`; `GET /files/:id/token`
- `GET /activity` with filters; `GET /activity/export` (Markdown); `GET /productivity`; `POST /productivity/reset`
- sharing: `POST /projects/:id/invite`, `GET/DELETE /projects/:id/invitations`, `POST /invitations/:id/accept|reject`, `POST /workspaces/:id/invite`, `POST /workspaces/join`, `GET /workspaces/:id/projects|people|insights`, `GET /projects/:id/insights`, `GET /projects/:id/preview`, `GET /public/:token`
- `POST /projects/:id/import` (CSV), `GET /projects/:id/export`, `GET /templates/gallery`, `POST /templates/use`
- backups: `GET/POST /backups`, `GET /backups/:id`, `GET /export` (all my data as JSON), `POST /import/todoist` (backup ZIP or CSV)
- calendars: `GET/POST/DELETE /feeds`, `GET /ical/:token.ics` (public, secret), `GET/POST/DELETE /calendars` (subscribed iCal URLs), `GET /calendar-events?from&to`
- push: `POST/DELETE /push/subscriptions` (Web Push or UnifiedPush endpoint), `POST /push/test`; `GET/DELETE /devices`
- webhooks: `GET/POST/DELETE /webhooks`; HMAC-SHA256 header `X-Dumpit-Hmac-SHA256`
- mail: `GET/POST/DELETE /mail-addresses`
- AI: `POST /ai/filter`, `/ai/capture`, `/ai/transcribe` (404 when not configured)
- GitHub (sessions only): connection, issues and pull requests, comments, reactions, unread under `/github`, see [API-GITHUB.md](API-GITHUB.md). Nothing of it is synchronised except the linked tasks
- `POST /mcp` (Model Context Protocol, streamable HTTP, API token)
- admin (first registered user): `GET/PATCH /admin/settings`, `GET/POST/PATCH/DELETE /admin/users`

## Security

scrypt or Argon2id from `node:crypto` for passwords. Sessions, API, feed, mail, reset and invitation tokens: only SHA-256 hashes stored. GitHub access and refresh tokens must be readable for the server: both AES-256-GCM in the database, key in `DATA_DIR/github.key` and not in the backups made by the app; they are never sent to a client. Errors of GitHub are never passed on as 401, which would end the session of the client. Rate limit on auth. Uploads outside the web root, served with `Content-Disposition`, `nosniff` and a sandbox CSP; only images, audio and PDF inline. Every read and write checks project access. Outgoing requests to user-given URLs (webhooks, iCal) block private addresses unless `ALLOW_PRIVATE_URLS=true`. Markdown is rendered without raw HTML. Texts of GitHub come as HTML that GitHub rendered; the client parses it into an inert document and builds React nodes from an allow list of tags and attributes, it never inserts the HTML. The CSP allows pictures of GitHub's own hosts only, and the client loads no others in these texts. Everything must work without SMTP: invitation links and password-reset links can be copied (admin).

## Configuration (environment, all optional)

Meaning of the values: [SELF-HOSTING.md](SELF-HOSTING.md#settings).

`PORT` 8080, `DATA_DIR` /data, `PUBLIC_URL`, `REGISTRATION` open|invite|closed (default: open until the first user exists, then invite), `MAX_UPLOAD_MB` 100, `SMTP_URL`, `MAIL_FROM`, `IMAP_URL`, `MAIL_ADDRESS`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TRANSCRIBE_MODEL`, `GEOCODER_URL`, `GITHUB_CLIENT_ID`, `ALLOW_PRIVATE_URLS`, `PUBLIC_PROJECTS` true, `TRUST_PROXY`, `LOG_LEVEL` info.

## Out of scope

Bound to vendor accounts: Google/Outlook OAuth sync (replaced by iCal in and out), Slack/Teams/Zapier/Gmail add-ons (replaced by REST, webhooks, MCP), Google/Apple login, Firebase. GitHub is the exception, with a token of each user; diffs, reviews and merging stay there. Later: UI extensions, iOS. Billing and plan limits do not exist: everyone gets everything.

## Working rules

- UI text in German and English through `apps/web/src/i18n`; no hard-coded text.
- Code comments, README and docs in English.
- No copied Todoist texts, logos or names.
- New logic comes with tests. `npm test` and `npm run typecheck` at the root must pass.
- `types.ts` is the contract of server and clients. Change it only together with this file, and `github.ts` only together with [API-GITHUB.md](API-GITHUB.md).
