# HTTP API

Base path `/api/v1`, JSON in and out, `Authorization: Bearer <token>`. Field names and types: `packages/shared/src/types.ts`. Commands and their arguments: [COMMANDS.md](COMMANDS.md). More endpoints: [files, activity, productivity, import, templates, backups](API-CONTENT.md), [notifications, push, calendars, webhooks, mail](API-MESSAGING.md), [AI and MCP](API-ASSISTANT.md), [GitHub](API-GITHUB.md).

**Errors**: `{ "error": { "code", "message" } }`

| Status | Codes |
|---|---|
| 400 | `invalid`, `limit`, `unknown_command` |
| 401 | `unauthorized` (log in again), `two_factor_required`, `two_factor_invalid` |
| 403 | `forbidden` (also: wrong password when confirming a change) |
| 404 | `not_found` (also for everything the caller may not see) |
| 409 | `conflict` |
| 429 | `rate_limited` |
| 500 | `internal` |

The GitHub endpoints have [codes of their own](API-GITHUB.md#errors).

**Tokens**: session tokens (`ds_...`, 90 days, extended by use) may do everything. API tokens (`da_...`) have the scope `read` or `write` and cannot use `/auth/*`, `/admin/*` or `/github/*`; `read` allows GET and `/sync` without commands.

**Lists** marked "paged": `?limit=` 1 to 200 (default 50) and `?cursor=`; answer `{ results, next_cursor }`, `next_cursor: null` = end.

`204` answers have no body. `?` = optional.

## Public

| Endpoint | Request | Response |
|---|---|---|
| `GET /info` | | `{ name, version, registration_open, features: { smtp, ai, ai_transcribe, push, mail_to_task, public_projects, geocoder }, vapid_key }` |
| `GET /health` | | `{ ok: true }` |
| `GET /public/:token` | | `{ project: { name, color, icon, description, disable_duplication }, layout, comments, sections, tasks }`; tasks have `assignee` (name or null) and `comments: [{ id, content, created_at, author }]` instead of user ids |

## Account

All endpoints that take a password or code are limited to 20 requests per minute and address. After 10 wrong second factors an account is blocked for 15 minutes for this step.

| Endpoint | Request | Response |
|---|---|---|
| `POST /auth/register` | `email, name, password, lang?, timezone?, device?, invitation?: { id, secret }, workspace_token?` | `{ token, user }` (`user` as in `/sync`). The invitation is accepted at once |
| `POST /auth/login` | `email, password, code?, device?` | `{ token, user }`; `two_factor_required` = repeat with `code` |
| `POST /auth/logout` | | 204 |
| `POST /auth/forgot` | `email` | always `{ ok: true }`. Sends a mail only if mail is configured |
| `POST /auth/reset` | `token, password` | `{ ok: true }`. Ends all sessions and API tokens; 2FA stays on |
| `POST /auth/password` | `password, code?, new_password` | `{ ok: true }`. Ends the other sessions |
| `POST /auth/email` | `password, code?, email` | `{ state: "changed" }` without mail server, else `{ state: "confirmation_sent" }`. With the current address: sends the confirmation again |
| `POST /auth/email/confirm` | `token` | `{ ok: true }` |
| `DELETE /auth/account` | `password, code?` | 204. 409 for the last admin of a team or of the server |
| `POST /auth/2fa/setup` | `password` | `{ secret, otpauth_url }`, not active yet |
| `POST /auth/2fa/enable` | `code, logout_others?` (default true) | `{ recovery_codes }` (10, each works once) |
| `POST /auth/2fa/disable` | `password, code` | `{ ok: true }` |
| `POST /auth/recovery-codes` | `password, code` | `{ recovery_codes }`, the old ones stop working |
| `GET /auth/sessions` | | `{ results: [{ id, name, created_at, last_used_at, current }] }` |
| `DELETE /auth/sessions/:id` | | 204 |
| `GET /auth/tokens` | | `{ results: [{ id, name, scope, created_at, last_used_at }] }` |
| `POST /auth/tokens` | `name, scope` | 201 `{ id, name, scope, token }`, the only time the token is shown |
| `DELETE /auth/tokens/:id` | | 204 |
| `GET /me` | | `user` plus `email_verified, two_factor, created_at` |
| `PATCH /me` | `name?, status?: UserStatus \| null` | `user` |

`code` is a code of the authenticator app or a recovery code, needed only while 2FA is on.

Passwords: at least 8 characters, not a common one, not containing the address.

## Sync

`POST /sync` with `SyncRequest`, answer `SyncResponse`. Optional header `X-Dumpit-Client: web | desktop | android`.

- `sync_token: "*"` (or an unusable one) gives a full sync: `full_sync: true`, the client replaces everything it has. Completed tasks and completions are left out, see `GET /completed`.
- Otherwise `changes` holds everything new since the token. `data: null` = remove the entity locally.
- At most 100 commands. A command needs `uuid` (8 to 64 of `A-Za-z0-9_-`), `type`, `args`, optionally `at` (ISO UTC, the time of an offline action). Malformed requests are refused as a whole with 400.
- `results[uuid]` is final, also for errors. A repeated uuid within 30 days returns its first result. After a 5xx answer send the same request again.
- `task_add` into a project that is gone goes to the inbox, one into a section or parent that is gone stays in its project; both create a `sync_notice` notification.
- Guests of a team get only the workspace (without `invite_token`), their own `workspace_member` row and the folders that contain a project they are a member of.

`GET /ws` (WebSocket): send `{"type":"auth","token":"..."}` within 10 seconds, the server answers `{"type":"ready"}`, then `{"type":"changed"}` whenever a sync is worthwhile, also after own changes. Close code 4401 = token not valid. The server closes the connection with it as soon as the session has ended (logout on another device, new password, account disabled or deleted); the client then syncs at once and gets 401.

## Resources

`/tasks`, `/projects`, `/sections`, `/labels`, `/comments`, `/filters`, `/reminders`, each with

| Endpoint | Request | Response |
|---|---|---|
| `GET /<resource>` | filters below | paged; open tasks only |
| `GET /<resource>/:id` | | the entity |
| `POST /<resource>` | arguments of `<entity>_add`, `id` optional | 201, the entity |
| `PATCH /<resource>/:id` | arguments of `<entity>_update` | the entity |
| `DELETE /<resource>/:id` | labels: `{ cascade? }` | 204 |

Filters: tasks `project_id, section_id, parent_id, assignee_id, label`; projects `workspace_id`; sections `project_id`; comments `project_id, task_id`; filters `workspace_id`; reminders `task_id, project_id`.

Tasks and reminders take `due_string` with `due_lang?` instead of `due`; an empty `due_string` removes the date. Projects additionally show `parent_id`, `is_favorite` and `is_archived` from the caller's own project tree.

| Endpoint | Request | Response |
|---|---|---|
| `POST /tasks/:id/complete`, `/uncomplete`, `/move`, `/duplicate` | arguments of the command | the task |
| `POST /projects/:id/archive`, `/unarchive`, `/join`, `/leave` | | the project, or `{ ok: true }` when it is no longer visible |
| `POST /sections/:id/archive`, `/unarchive`, `/move` | arguments of the command | the section |
| `POST /tasks/quick` | `text, lang?` | 201, the task. Creates missing labels and the reminders too |
| `GET /tasks/filter` | `?query=&lang=` | `{ lists: [{ title, tasks }] }`, one list per comma-separated query |
| `GET /completed` | `?project_id=&task_id=&parent_id=&user_id=&from=&to=`, paged | `{ completions, tasks, next_cursor }`, newest first; `parent_id` means the sub-tasks of a task on every level; `from` inclusive, `to` exclusive |
| `GET /search` | `?q=&completed=true` | `{ tasks, projects, sections, comments, labels, filters }`, at most 50 each |

## Sharing and teams

| Endpoint | Request | Response |
|---|---|---|
| `POST /projects/:id/invite` | `emails: string[], role?` | `{ results }`, per address `{ id, email, role, state: "invited", link }` or `{ email, state: "member" \| "accepted" }`. Inviting again renews the link, keeps the role and makes the caller the inviter; only an admin of the team can renew the invitation of an admin |
| `POST /workspaces/:id/invite` | `emails, role?: "admin" \| "member"` | the same |
| `GET /projects/:id/invitations`, `GET /workspaces/:id/invitations` | | `{ results: [{ id, email, role, state, inviter_id, created_at }] }`, open ones |
| `DELETE .../invitations/:invitation_id` | | 204 |
| `POST /invitations/:id/preview` (no login) | `secret` | `{ type: "project" \| "workspace", name, email, role, inviter_name }` |
| `POST /invitations/:id/accept`, `/reject` | `secret?` (not needed for the invited address) | `{ project_id, workspace_id }` |
| `POST /workspaces/join` | `token` (`invite_token` of the workspace) | `{ workspace_id }` |
| `GET /workspaces/:id/projects` | | `{ results: [Project + { role \| null, member_count, open, completed, progress }] }`. Here and below tasks that cannot be completed (`* `) do not count as open |
| `GET /workspaces/:id/people` | | `{ results: [{ user, role, assigned, overdue }] }`, `overdue` is null unless the caller is admin |
| `GET /workspaces/:id/insights` | | `{ results: [{ project_id, name, color, status, open, completed, progress, health, at_risk_count }] }` |
| `GET /projects/:id/preview` | | `{ project, sections, tasks, members: [{ role, user }] }`, also for team projects not joined yet |
| `GET /projects/:id/insights` | | `{ open, completed, progress, health, at_risk_count, recently_completed, at_risk, assigned: [{ user_id, open }] }` |

`health`: share of open tasks that are overdue or were postponed at least three times. Below 10 % `excellent`, below 25 % `on_track`, below 50 % `at_risk`, else `critical`; `pending` without open tasks.

Pages of the web app that links lead to; the secret is behind `#` and never reaches a server log: `/invite/<id>#<secret>`, `/join#<token>`, `/reset#<token>`, `/confirm-email#<token>`, `/public/<token>`.

## Administration (server admins)

| Endpoint | Request | Response |
|---|---|---|
| `GET /admin/settings`, `PATCH` | `registration?: "open" \| "invite" \| "closed", public_projects?` | `{ registration, public_projects }`; saved values override the environment |
| `GET /admin/users` | | `{ results: [{ id, email, name, is_admin, is_disabled, two_factor, created_at, last_used_at }] }` |
| `POST /admin/users` | `email, name, lang?, is_admin?` | 201 `{ user, reset_link }`, the link sets the password (7 days) |
| `PATCH /admin/users/:id` | `name?, is_admin?, is_disabled?, two_factor?: false` | the user |
| `POST /admin/users/:id/reset-link` | | `{ reset_link }` (24 hours) |
| `DELETE /admin/users/:id` | | 204 |

Mail needs `SMTP_URL` and `PUBLIC_URL`. `TRUST_PROXY=true` trusts exactly one reverse proxy.
