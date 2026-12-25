# Notifications, push, calendars, webhooks, mail

Adds to [API.md](API.md): same base path, tokens and errors. All endpoints work with API tokens too; `read` tokens only for GET. Lists answer `{ results }` without pages.

`GET /info`: `features.push` (always true), `features.mail_to_task`, `features.smtp`, `vapid_key` (for `applicationServerKey`).

## Which message goes where

| Message | Browser and desktop (`kind: "web"`) | Android (`kind: "unifiedpush"`) | Mail |
|---|---|---|---|
| Reminder | `reminder_channels.desktop` | `reminder_channels.push` | `reminder_channels.email` |
| Shared work | `notify.desktop`, for all types | `notify.matrix[type].push` | `notify.matrix[type].email` |
| Morning overview, evening review | when a time is set | when a time is set | |
| Daily digest, 7:00 local time | | | `daily_digest` |
| New login | | | `new_login_alert` |

- Types missing in `notify.matrix`: push on, except `karma_level` and `sync_notice`, which never leave the inbox by default. Mail on for `item_assigned`, `note_added`, `share_invitation_accepted`, `workspace_invitation_accepted`, `removed_from_workspace`, `workspace_deleted`.
- `pause_notifications` in the status stops push and mail about shared work until `ends_at`. The inbox entry is made anyway. Reminders, overviews, digest and login mails still arrive.
- Mail needs `SMTP_URL`, `PUBLIC_URL` and a confirmed address. A failed mail is repeated after 1, 10 and 60 minutes, a push message after 1, 5 and 30.
- Nobody is told about their own actions. Completing a task with sub-tasks or archiving a section is one message per person.
- A reminder fires once per occurrence. If the server was down, it still sends reminders that are at most 50 minutes late. `fired_at` is the time of sending.
- A login counts as new when the combination of device name (`device`) and IP address was not seen before.

## Push

| Endpoint | Request | Response |
|---|---|---|
| `POST /push/subscriptions` | `endpoint, keys?: { p256dh, auth }, kind?: "web" \| "unifiedpush", name?` | 201 `{ id }`. The same endpoint again updates the entry |
| `DELETE /push/subscriptions` | `endpoint` | 204 |
| `POST /push/test` | `device_id?` (default: all) | `{ results: [{ id, name, ok, error? }] }`, 10 per minute |
| `GET /devices` | | `{ results: [{ id, name, kind, created_at, last_used_at, current }] }` |
| `DELETE /devices/:id` | | 204 |

- `PushSubscription.toJSON()` can be sent as it is, without `expirationTime`. `web` needs `keys`. Without keys the message is a plain JSON POST, readable for the push server (ntfy, UnifiedPush); with keys it is encrypted.
- Message: `{ title, body?, tag, route }` as in [PLATFORM.md](PLATFORM.md). Tags: `reminder:<id>:<epoch ms>`, `notification:<notification id>`, `morning:<date>`, `evening:<date>`, `test`. A client that shows notifications itself must use the same tag.
- A device belongs to the login that registered it. Logging out or ending the session removes it, so register again after every login. Endpoints that answer 404 or 410 are removed.

## Calendar feeds

| Endpoint | Request | Response |
|---|---|---|
| `GET /feeds` | | `{ results: [{ id, project_id, created_at, last_used_at }] }` |
| `POST /feeds` | `project_id?` | 201 `{ id, project_id, url }`. The address is shown only once |
| `DELETE /feeds/:id` | | 204, the address stops working |
| `GET /ical/<token>.ics` (public) | | iCalendar with `ETag` |

Open tasks with a date. Without `project_id`: all projects that are not archived, without tasks assigned to other people. A time without duration lasts one hour. Repeating tasks: the next 180 days, at most 60 repetitions.

## Subscribed calendars

| Endpoint | Request | Response |
|---|---|---|
| `GET /calendars` | | `{ results: [{ id, url, name, color, is_visible, created_at, fetched_at, error }] }` |
| `POST /calendars` | `url, name?, color?` | 201. 400 with the reason if the address gives no calendar. `webcal://` is accepted |
| `PATCH /calendars/:id` | `name?, color?, is_visible?` | the calendar |
| `DELETE /calendars/:id` | | 204 |
| `GET /calendar-events` | `?from=2026-12-01&to=2026-12-31`, both inclusive, at most 370 days | `{ results: [{ id, calendar_id, title, description, location, url, all_day, start, end }] }`, visible calendars only |

- `all_day: true`: `start` and `end` are dates, `end` is exclusive. Otherwise both are UTC times.
- Calendars are loaded again when events are requested and the last attempt is 30 minutes old. That request may take up to 10 seconds. After an error the last events stay, `error` has the reason. At most 5 MB and 20 calendars.
- Rules: `DAILY`, `WEEKLY`, `MONTHLY`, `YEARLY` with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`, `BYMONTH`, `BYMONTHDAY`, `BYSETPOS`, `WKST`, plus `RDATE`, `EXDATE` and `RECURRENCE-ID`. Events with other rules appear once. Self-defined time zones count as the zone of the user.

## Webhooks

| Endpoint | Request | Response |
|---|---|---|
| `GET /webhooks` | | `{ results: [{ id, url, events, is_active, failing_since, created_at }] }` |
| `POST /webhooks` | `url, events: string[]` | 201, additionally `secret`, shown only once |
| `PATCH /webhooks/:id` | `url?, events?, is_active?` | the webhook |
| `DELETE /webhooks/:id` | | 204 |
| `GET /webhooks/:id/deliveries` | | `{ results: [{ id, event, state: "pending" \| "delivered" \| "failed", attempts, status, error, created_at, next_at, payload }] }`, the last 100 |

- Events: `task.` added, updated, deleted, completed, uncompleted, moved, assigned; `comment.` added, updated, deleted; `project.` added, updated, deleted, archived, unarchived, left, member_removed, moved; `section.` added, updated, deleted, archived, unarchived; `label.` and `filter.` added, updated, deleted; `workspace.` deleted, member_removed; `reminder.fired`.
- Body: `{ event_name, user_id, event_data, event_data_extra?, initiator?: { id, name }, triggered_at, version: "1" }`. `event_data_extra.old` is the object before the change.
- Headers: `X-Dumpit-Hmac-SHA256` = base64(HMAC-SHA256(secret, raw body)), `X-Dumpit-Delivery-Id` (the same for repetitions), `User-Agent: Dumpit-Webhooks`.
- Any 2xx answer within 10 seconds is a success. Otherwise 3 more attempts, 15 minutes apart. Redirects are not followed. The order is not guaranteed.
- A webhook that has only failed for 3 days is switched off. `is_active: true` switches it on again.

## Tasks by mail

| Endpoint | Request | Response |
|---|---|---|
| `GET /mail-addresses` | | `{ results: [{ id, project_id, task_id, created_at, last_used_at }] }` |
| `POST /mail-addresses` | `project_id` or `task_id` | 201 `{ id, project_id, task_id, address }`. The address is shown only once. 404 if `features.mail_to_task` is false |
| `DELETE /mail-addresses/:id` | | 204 |

- Setup: `IMAP_URL` (`imaps://user:password@host:993/INBOX`) and `MAIL_ADDRESS`. The mail server must deliver `name+anything@domain` to that mailbox. Unread mails are read every minute and marked as read, so the mailbox must not be used for anything else.
- To a project: the subject is Quick Add text (date, priority, `/section`, existing `@labels`, `+person`), the text becomes the description. With AI configured and allowed by the user, the AI writes title and description. Neither can reach another project. To a task: the text becomes a comment.
- Whoever knows the address can write to it; the sender of a mail proves nothing and is only noted in the text. At most 60 mails per hour and address. Automatic answers (`Auto-Submitted` and similar) and mails from Dump.it itself are ignored.
- Attachments are not stored, only their names are noted. Of large mails only the first 2 MB are read.

## Address search

| Endpoint | Request | Response |
|---|---|---|
| `POST /geocode` | `query` (up to 200 characters) | `{ results: [{ name, lat, lng }] }`, at most 5. 404 if `features.geocoder` is false, 502 `geocoder_unavailable` if the service does not answer |

- Setup: `GEOCODER_URL`, a Nominatim-compatible server. Dump.it asks it for `/search` with the text and the language of the user and stores nothing. At most 20 searches per minute and user; search on request, not while typing. Show "© OpenStreetMap" next to the results.

## Addresses given by users

Webhooks, push endpoints, calendars and the address search must be `http://` or `https://` and may not lead to private networks, also not through DNS or redirects, unless `ALLOW_PRIVATE_URLS=true`.
