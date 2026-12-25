# 04 - Apps, keyboard, API and integrations (Todoist, state of December 2026)

Research date: 2026-12-25. Everything below was read on the official help center (`www.todoist.com/help`), `developer.todoist.com/api/v1/` or its `openapi.json`, unless marked **UNVERIFIED**.
"Self-host" lines answer: can a self-hosted server offer this without third-party accounts or keys? They are our own assessment, not Todoist statements.

`HELP` = `https://www.todoist.com/help/todoist`, `API` = `https://developer.todoist.com/api/v1/`.

Versions at the last changelog read (2026-12-11): web v12409, Android v12360, Wear OS w12361, desktop v9.31.0.

---

## 1. Keyboard shortcuts (web and Windows)

Source: `HELP/features/use-keyboard-shortcuts-in-todoist-Wyovn2` (updated 2026-12-16), `HELP/features/move-tasks-with-the-keyboard-in-todoist-rEqeMsjMH`, plus the changelog `HELP/product-updates/2026-changelog-HD3jJAtLd` for rows marked (CL). Rows marked (CL) are missing from the official shortcut table.

"A then B" is a sequence. Officially supported layouts are QWERTY and QWERTZ. `Ctrl+[` and `Ctrl+]` need dedicated bracket keys, so they fail on many non-English layouts (German QWERTZ included). Dump.it needs an alternative binding for them.

### 1.1 General

| Action | Shortcut |
|---|---|
| Quick Add | `Q` |
| Ramble (voice capture) in the app | `Shift+Q` (Ramble article) |
| New project | `Alt+P` |
| Search | `/` or `F` |
| Quick Find / command menu | `Ctrl+K` |
| Dismiss / cancel | `Esc` |
| Undo (only while the undo toast is visible) | `Ctrl+Z` |
| Toggle sidebar | `M` |
| Show shortcuts | `?` |
| Print view | `Ctrl+P` |
| Zoom in / out / reset | `Ctrl+=` (Windows app: `Ctrl+Shift+=`) / `Ctrl+-` / `Ctrl+0` |
| Collapse/expand all sections and sub-tasks (no sorting or grouping active) | `Ctrl+Alt+0` |
| Collapse/expand view | `Ctrl+Alt+T` (CL 2026-10-01) |
| Copy link to current view (no task focused) | `Ctrl+Shift+C` (CL 2026-10-01) |

### 1.2 Navigation

| Action | Shortcut |
|---|---|
| Focus up / down | `K` or `Up` / `J` or `Down` |
| Focus left / right | `Left` / `Right` |
| Next / previous element | `Tab` / `Shift+Tab` |
| Home | `H`, or `G` then `H` |
| Inbox / Today / Upcoming | `G` then `I` / `T` / `U` |
| Labels / Filters & Labels | `G` then `L` / `V` |
| Go to project / section | `G` then `P` / `/` |
| Reporting | `G` then `A` |
| Open settings / theme | `O` then `S` / `T` |
| Productivity / notifications | `O` then `P` / `N` |
| Help / profile menu | `O` then `H` / `U` |
| Open the task in its project | `Shift+G` (list and task view) |
| Back / forward (Windows app) | `Alt+Left` / `Alt+Right` |

### 1.3 Creating tasks

| Action | Shortcut |
|---|---|
| Add at bottom of list (board: bottom of first section) | `A` |
| Add at top of list (board: top of first section) | `Shift+A` |
| Save new task and open another below | `Enter` |
| Save edit and create a task below | `Shift+Enter` |
| Save and create a task above | `Ctrl+Enter` |
| Paste a file in a project: new task, file name as title, file attached (web) | `Ctrl+V` |
| Quick Add: jump to description / show more actions | `Down` / `Shift+Down` (CL 2026-08-20) |

### 1.4 Quick Add tokens

| Token | Meaning |
|---|---|
| `p1`..`p4` (API also `P1`..`P4`, `!!1`..`!!4`) | priority |
| `#Project` | project; offers to create it |
| `/Section` | section, needs a project |
| `@label` | label; offers to create it |
| `+Name` | assignee, needs a shared project |
| `!time`, `!30mb`, `!30m` | reminder (see 3.4) |
| `!time!` | urgent reminder; the shortcut form is paid-only |
| `{date}` | deadline |
| `// text` | description, must be last (documented for the API endpoint) |
| `9-10` after a date | start time plus duration, for example `Meet tomorrow 9-10` (CL, paid) |

Spaces in names are escaped with a backslash in the API and Slack: `#My\ Project`. A recognised word can be clicked to turn it back into plain text.

### 1.5 Acting on the focused task

| Action | Shortcut |
|---|---|
| Complete | `E` |
| Complete a recurring task for good | `Shift+Click` on the checkbox |
| Open / close task view | `Enter` / `Esc` |
| Edit / save | `Ctrl+E` or `Alt+Click` / `Ctrl+Enter` |
| Edit previous / next task while editing | `Ctrl+Up` / `Ctrl+Down` |
| Set / remove date | `T` / `Shift+T` |
| Set / remove deadline | `D` / `Shift+D` (CL 2026-03-05) |
| Priority 1-4 / priority menu | `1`-`4` / `Y` |
| Comment | `C` |
| Labels | `L` |
| Assign | `Shift+R` |
| Move to... | `V` |
| More actions | `.` |
| Select focused task | `X` or `Ctrl+Click` |
| Select several / a range | `Ctrl+Click` / `Shift+Click` |
| Focus the multi-select toolbar | `,` |
| Delete selected | `Shift+Delete` |
| Copy link to task | `Ctrl+Shift+C` |
| Indent / outdent | `Ctrl+]` / `Ctrl+[` |
| Show / hide sub-tasks | `Shift+E` |

`T`, `D`, `L`, `V` and similar must apply to all selected tasks when a selection exists (the changelog fixes this for `D` and `Shift+R`).

### 1.6 Project and view

| Action | Shortcut |
|---|---|
| Cycle layout | `Shift+V` (table says list/board/calendar; whether table layout is part of the cycle is UNVERIFIED) |
| Add section | `S` |
| Share project | `Shift+S` |
| Sort by date / priority / name / assignee | `D` / `P` / `N` / `R` |
| More project actions | `W` |
| Toggle Insights | `I` |
| Project comments | `C` (CL 2026-07-02) |
| Scroll to top / bottom (Windows app) | `Ctrl+Home` / `Ctrl+End` |

Key overloading: `D` sorts by date when no task is focused and opens the deadline picker when one is; `C` does the same for project/task comments. That focus rule is inferred from the two sources, **UNVERIFIED** as an exact rule.

### 1.7 Upcoming and calendar

| Action | Shortcut |
|---|---|
| Go to today | `T` or `Shift+Alt+Y` |
| Next / previous week | `Shift+Right` / `Shift+Left` |

### 1.8 Moving items by keyboard (accessible drag and drop)

`Shift+Space` picks up; arrows or `H J K L` move; `Space` or `Enter` drops; `Esc` cancels; `F6` jumps to the sidebar and back.

- Works for tasks, sub-tasks, sections, personal projects, filters, personal labels, team projects/folders (admins) and Quick Add actions (settings).
- List/table: `Right` nests under the task above, `Left` moves out. Board: `Left`/`Right` change column.
- Reordering a project list needs grouping "None" and sorting "Manual".
- Dropping on Today in the sidebar schedules for today. A multi-selection moves together.
- Week calendar: `Left`/`Right` = one day, `Up`/`Down` = 15 minutes, with `Shift` = 1 hour. Month calendar: `Up`/`Down` = one week.
- Screen readers announce pick-up, position, drop and cancel. Sidebar, overviews and calendar each use a single tab stop with arrow keys inside.

### 1.9 Windows app only

| Action | Default | Scope |
|---|---|---|
| Global Quick Add | `Ctrl+Space` | system-wide, configurable |
| Global Ramble | `Alt+Shift+R` (older installs keep `Alt+Space`) | system-wide, configurable |
| Show / hide app | `Win+Alt+S` | system-wide |
| Current view in new window | `Ctrl+Shift+N` | app |
| New Home window | `Ctrl+Alt+Shift+N` | app |
| Float window on top | `Ctrl+F11` | app |

### 1.10 Android with a hardware keyboard

`Ctrl+N` Quick Add; `H` Home; `Ctrl+Shift+N` new task at top (in a project); `Ctrl+Shift+P`/`L`/`F` new project/label/filter; `Ctrl+Enter` save comment; `Ctrl+1`/`2`/`3` Inbox/Today/Upcoming; `Ctrl+F` search; `Ctrl+,` settings; `Ctrl+S` sync.

---

## 2. Windows desktop app

Sources: `HELP/features/introduction-to-todoist-multi-windows-on-desktop-H9by8jUOH`, `HELP/features/open-the-todoist-desktop-app-at-startup-rzvJH2F3I`, `HELP/troubleshooting/troubleshoot-quick-add-issues-with-the-todoist-desktop-apps-KRZBCdvWO`, `HELP/troubleshooting/troubleshoot-performance-issues-with-the-todoist-desktop-apps-w7j8XNbfu`, `HELP/troubleshooting/install-todoist-for-windows-as-an-msix-app-VHhgnNqiV`, `HELP/get-started/system-requirements-for-todoist-Bqx0EW`, `HELP/product-updates/drag-tasks-and-projects-out-into-their-own-windows-december-2-LoNe70jNJ`.

| Feature | Behaviour |
|---|---|
| Requirements | Windows 10 or 11. Win32 installer from the website (self-updating); MSIX from the Microsoft Store (documented for Windows 11, updated by the store). |
| Tray | Closing the window does not quit; the app keeps running in the tray. Verified menu entries: start Ramble, Clear application data, Troubleshooting (Download logs, Disable hardware acceleration and restart), Quit Todoist. Full menu and left-click behaviour UNVERIFIED. |
| Update | Downloaded in the background; installed on quit, or through "Restart to update" in the avatar menu. |
| Global Quick Add | Small floating window over any app while Todoist runs and the user is logged in. Movable by its edges. Shortcut set in Settings > Desktop: clear it, record a new one (at least one modifier plus one key), confirm with Update. Clearing app data resets it. |
| Autostart | Settings > Desktop > "Launch at startup". It can start minimised (CL 2026-07-02); whether that is a separate setting is UNVERIFIED. |
| Notifications | One toggle "Desktop and web notifications" for collaboration events, independent of email and mobile. Reminders have their own desktop channel. The app must be running (minimised is fine). **No snooze on web or desktop.** Settings > Reminders has "Test desktop", "Test web" and "Test mobile" buttons. |
| Taskbar badge | Count of the Today view. Turned off through Windows taskbar settings, not in the app. |
| Multiple windows | "Open in new window" in project and task menus; shortcuts in 1.9; always-on-top per window. |
| Drag out (experimental, v9.36.2+) | Dragging up to 5 tasks, a view, project, filter or label outside the window opens a window there. Tasks and sections can be dragged between windows. |
| Deep links | `todoist://` scheme, see 9. |
| Theme | Light, dark or system. All themes free since November 2026: Todoist, Moonstone, Tangerine, Kale, Blueberry, Lavender, Raspberry. "Sync theme" on/off per account. |

Self-host: yes, all of it is client-side. Desktop reminders can be scheduled locally from synced data. Code signing or store distribution needs a paid certificate/account for the project, not for the self-hoster.

---

## 3. Android app

### 3.1 Entry points on the device

Sources: `HELP/features/use-a-todoist-widget-on-your-android-device-632pZA`, `.../add-an-add-task-quick-setting-tile-on-android-F5QYjq`, `.../add-todoist-shortcuts-to-your-android-home-screen-zZJxJu`, `.../add-files-and-links-to-todoist-from-your-mobile-devices-zez9K3cj`.

Minimum Android 8.0.

**Widgets**

| Widget | Content and options |
|---|---|
| Add task | One tap opens Quick Add. |
| Task list | Any view, project, label or filter. Options with live preview: view, own theme, appearance (automatic/light/dark), font size (normal/small), opacity 0-100, compact mode, show app icon, preset styles. Actions: tap a task opens it, tap the circle completes it (not in compact mode), top-left arrow switches the view, plus adds, Ramble icon records into the shown project, app icon opens the app. Resizable, keeps its scroll position after a completion. Calendar events never appear in it. |
| Productivity | Karma, daily goal; weekly goal and trends on paid plans. Options: theme, opacity, tap target (Productivity or Home), edit goals. |
| Ramble | 1x1, opens in listening mode. Offered only after one completed Ramble session. |
| Quick Actions | Named in the changelog (CL 2026); its content is UNVERIFIED. |

**Quick Settings tile**: "Add task" opens Quick Add from the notification shade.

**App shortcuts** (long press on the icon, Android 7.1+): Add task, Search, Today by default. Upcoming, project, filter and label shortcuts become available after the view was opened once in the app (dynamic shortcuts). They can be pinned to the home screen.

**Share sheet**: two targets.
- *Todoist Task*: a new task from the shared file, link or text, edited in Quick Add.
- *Todoist Comment*: choose project, then task; the file or link becomes a comment.

**Attachments in Quick Add**: camera, last photo, gallery, file, audio recording.

**App icon** can be changed in settings (free on all plans).

### 3.2 In-app interaction

Sources: `HELP/features/how-to-change-your-swipe-actions-D5DQOQz6`, `.../use-the-dynamic-add-button-in-todoist-ysybl2M1`, `.../customize-the-todoist-navigation-bar-L4qpkI0xj`, `.../customize-quick-add-in-todoist-eqRRlZJNN`.

- **Swipe actions** (Settings > General), left and right separately: Complete, Schedule, Delete, Select (Android only), Reminders, None. The article body omits the last two for Android; the changelog (January 2026) adds them. Default assignment UNVERIFIED.
- **Dynamic Add button**: tap adds at the default place. Drag it into a list (list layout, no sorting or grouping) to insert exactly there; drop below a task and slightly right to create a sub-task; drag to the far left edge to create a section; drop on a calendar day to schedule. Placement left, centre or right (Android only), under Settings > Navigation bar.
- **Navigation bar**: 3 to 5 tabs including Browse. Any default view, project, filter or label can be a tab. Stored per device; logout resets it on Android. A tab whose object was deleted stays and offers "Customize tabs". Default: Inbox, Today, Upcoming, Browse.
- **Quick Add customisation**, synced over all platforms: show, hide and reorder the actions priority, date, deadline, assignee, reminders, labels, location, attachment; "Show action labels"; "Show description". Project cannot be hidden.

### 3.3 Notifications

Source: `HELP/features/manage-your-notifications-in-todoist-QxQGXkMu`.

- Collaboration events (each with separate email and push switches): mention/comment for you, task assigned, completed, uncompleted, project archived, invite accepted, invite declined, collaborator left, collaborator removed; workspace invite accepted/declined, removed from workspace, workspace deleted, joined by domain.
- Mobile only: **morning overview** (count of tasks left, time configurable), **evening review** (time configurable), onboarding tips, goal celebrations. Tasks with only a deadline today count too.
- Email: daily digest every morning (stats plus today's tasks), new login alert, marketing lists.
- Android notification channels exist at least for "Reminders" and "Urgent Reminders", so users can set different sounds.

### 3.4 Reminders on the phone

Sources: `HELP/features/introduction-to-reminders-9PezfU`, `.../add-an-urgent-reminder-in-todoist-WeBYdY5ra`, `.../use-location-reminders-in-todoist-uGcwH2AJ6`.

- **Snooze**: from the notification, mobile only. Length comes from Settings > Reminders > "When snoozed...". An older help version gives a default of 30 minutes on Android and 5 on iOS (search excerpt only). The list of selectable intervals is **UNVERIFIED**.
- **Complete button on the normal reminder notification**: **UNVERIFIED**; the help center documents it only for iOS urgent alarms. Offer both Complete and Snooze in Dump.it regardless.
- **Channels** per user: mobile push, desktop push, email.
- **Automatic reminder**: account-wide offset, added when a task gets a date with time. Can be switched off.
- **Urgent reminders** (all plans; Android, iOS 26+): full-screen alarm through silent and Do Not Disturb, rings until stopped. **Rings on exactly one designated device per account.** If the phone is in use it appears as a notification instead. Android 14+ needs the full-screen-intent permission. Time-based reminders only. Not configurable on web or desktop.
- **Location reminders**: arrive or leave, address search, radius. Created anywhere, fired only on mobile as a normal notification. Previously used places are suggested and can be cleared.
- A custom date/time reminder on a recurring task fires once only; "before task" reminders fire for every occurrence; recurring reminders have their own rule.

Quick Add reminder syntax:

| Input | Result |
|---|---|
| `!30m`, `!2h30m` | that long from now |
| `!30mb`, `!30min before`, `!1hb` | before the task time (without a task time: from now) |
| `!0mb` | at the task time |
| `!later` | about 4 hours from now, rounded down to the hour |
| `!tomorrow` | next day 09:00 |
| `!6pm`, `!tmr 3pm`, `!mon 9am` | next matching time |
| `!every 5pm`, `!every sat 9am`, `!every 2 hours` | recurring |

**Documentation conflict**: the API Quick Add page says `!30m` means 30 minutes *before* the task; the help center says 30 minutes *from now*. The help center describes the clients; follow it.

Self-host: local alarms (AlarmManager) need no push service, if the device has synced. Instant push while the app sleeps normally needs Firebase (Google account and key). Key-free alternatives: UnifiedPush/ntfy, a foreground connection, or periodic background sync. Web push needs only self-generated VAPID keys, but passes through the browser vendor's push service. Address search and maps need a geocoder (OpenStreetMap Nominatim can be self-hosted). Geofencing itself needs Google Play services or own position polling.

### 3.5 Wear OS

Source: `HELP/features/use-todoist-on-wear-os-t8tzJ0mO`.

- Wear OS 3+, standalone app. Login via the paired phone, on the phone, or by Google account.
- Views Inbox, Today and favourites. Add task and sub-task by voice or typing with parsed date, description, deadline, priority, project. Complete. After creation only date, deadline and priority can be changed.
- Tiles: "Day progress", "Goals and progress". Complications: daily goal, weekly goal, day progress, day summary (next task), app shortcut. Ramble complication and a day-progress widget (CL).
- Not possible: comments, reminders, assigning, creating projects/filters/labels.
- Ramble on the watch saves to Inbox and captures name, date and priority only.

Self-host: yes. Speech input uses the watch's own recogniser.

---

## 4. Offline and sync behaviour

Sources: `HELP/features/use-todoist-while-offline-4rbaZw`, `HELP/troubleshooting/troubleshoot-syncing-issues-in-todoist-d6dDzzpF`, changelog.

- Web, desktop and mobile allow adding, editing, completing and deleting offline after a first login. An offline icon shows top right.
- Changes are queued as sync commands and sent on reconnect.
- Logout with a non-empty queue asks "Discard unsynced changes?". Unsent changes are lost on logout or clearing local data.
- Sync failure shows a yellow triangle; clicking it lists the reason (for example a plan limit) and the unsynced items, so they can be copied.
- Manual sync: avatar menu > Sync (web/desktop); Settings > About > "Sync last completed" (Android).

Edge cases the changelog shows being solved, worth building in from the start:

1. The queue belongs to an account; switching accounts must not mix queues.
2. Task added offline to a project that was deleted meanwhile: it goes to Inbox with an explanation.
3. Task moved to a parent that no longer exists: stop retrying and notify the user.
4. A command that fails for good must leave the queue and must not block later commands.
5. A forced full reset must keep unsent changes.
6. A new window must show the pending changes too.
7. Reminders for tasks completed on another device must be cancelled after sync; alarms must be rescheduled after a reboot.
8. Send the date change before the automatic reminder that depends on it.

Self-host: yes.

---

## 5. Email

Source: `HELP/features/forward-emails-to-todoist-JPJ1V339`; API `emails`.

- Every project (Inbox included) and every task has its own secret address. Not possible for sections.
- **To a project**: subject becomes the task name; the mail body is stored as an attachment in a comment, together with the mail's attachments.
- **To a task**: creates a comment. Text written above the forwarded part becomes the comment.
- Markup in the subject or anywhere above the signature:

| Markup | Effect |
|---|---|
| `<date tomorrow>` | date; the word `date` is mandatory; recurring works |
| `@label` | existing label only |
| `p1`..`p3` | priority |
| `+First\ Last` or a unique prefix `+First` | assignee in a shared project; documented for the subject |

- Size limit for mail attachments: 5 MB on Beginner, 25 MB on Pro.
- API: `PUT /api/v1/emails` with `{obj_type, obj_id}` returns `{email}` (get or create). `DELETE /api/v1/emails?obj_type=&obj_id=` disables it. `obj_type`: `project`, `project_comments`, `task`.

Email Assist: see 10.

Self-host: yes, but it needs a domain with an MX record and an inbound mail server, or polling one IMAP mailbox with plus-addressing (`inbox+<token>@domain`). No vendor account needed. Outgoing mail (digests, reminders, invitations) needs SMTP.

---

## 6. Calendars

### 6.1 iCal feeds (one-way, read-only)

Source: `HELP/integrations/add-a-todoist-calendar-feed-pAk3tk`.

- Account feed: Settings > Integrations > "Calendar Subscription URL (iCal)". Project feed: project menu > Import & export > Project calendar feed. Web/desktop only.
- Date only: all-day event. Date and time: one-hour event. With duration: exactly that length.
- Shared projects where the user collaborates are included. Completed tasks drop out.
- Recurring tasks: only the first 7 occurrences are listed.
- "Generate new feed" exists for project feeds. Issuing a new API token invalidates all feeds (and logs out all devices).
- Refresh interval is decided by the calendar app (5 minutes to once a day).
- URL format, time zone handling and event UID are not documented: UNVERIFIED.

Self-host: yes, fully. Use a separate random token per feed instead of tying it to the API token. Google and Outlook on the web can only fetch feeds from a publicly reachable server.

### 6.2 Google and Outlook Calendar integration (two parts)

Source: `HELP/integrations/use-the-calendar-integration-rCqwLCt3G`, `HELP/troubleshooting/troubleshoot-google-calendar-integration-issues-in-todoist-SsSatVeir`.

One account on Beginner and Pro Legacy, up to 3 on Pro/Business.

**Part A, events in Todoist**: events of all connected calendars appear read-only in Today and Upcoming (nowhere else). List/board: a stack at the top. Calendar layout: all-day row or time block. Clicking opens the event in the calendar app. Visibility per calendar; global "Show events in Todoist". Events are visible only to the owner, are not stored on Todoist servers, are not in backups, widgets or the digest. Outlook calendars the user does not own are hidden by default.

**Part B, tasks to calendar**: "Sync tasks to calendar" creates a separate calendar named "Todoist" in one chosen account. "Sync all-day tasks" is a second switch. Included: tasks in non-shared projects, and tasks assigned to me in shared ones. The first sync takes yesterday, today and the future. (Sources conflict on whether a time without duration is enough; the troubleshooting page says date and time suffice.)

| Change in Todoist | Calendar |
|---|---|
| add, rename, change date/time/duration | event follows |
| complete a normal task, or a recurring task forever | title gets a check mark, event stays; future occurrences removed |
| complete one occurrence | no change |
| reschedule one occurrence | recurring event not updated |
| remove time | event removed (or becomes all-day if that switch is on) |
| delete task or archive project | events removed, completed ones included |

| Change in the "Todoist" calendar | Todoist |
|---|---|
| rename, change date, time or length | task follows |
| change recurrence for all following | task recurrence follows |
| change "this event only" | ignored |
| make it all-day | task loses time/duration |
| **cancel** the event | task is removed |
| **delete** the event | task stays |
| add a new event | no task created |

Turning the sync off, or changing the account, deletes the whole "Todoist" calendar including manual entries. Unsupported recurrences (among others `every!`, several days of a month, on Google every X days) are written as single events, one occurrence at a time.

Self-host: **not** without vendor accounts. The operator must register an OAuth app with Google or Microsoft (Google restricts unverified apps to test users). Key-free substitutes: subscribe to an external iCal URL to show events (part A), offer the feed (part B, one-way), or CalDAV against Nextcloud/Radicale/iCloud with an app password (two-way).

---

## 7. Webhooks

Source: API `webhooks`.

- Registered per app in the App Management Console, activated for a user when they finish that app's OAuth flow. The app creator's own account does not get events until they do this too.
- Target must be `https`, with no port in the URL.
- Method `POST`, JSON body. Success is exactly **HTTP 200**. Otherwise retry after 15 minutes, at most 3 times.
- Order and delivery are not guaranteed.

**Events**

| Object | Events |
|---|---|
| `item` | `added`, `updated`, `deleted`, `completed`, `uncompleted` |
| `note` | `added`, `updated`, `deleted` |
| `project` | `added`, `updated`, `deleted`, `archived`, `unarchived` |
| `section` | `added`, `updated`, `deleted`, `archived`, `unarchived` |
| `label` | `added`, `updated`, `deleted` |
| `filter` | `added`, `updated`, `deleted` |
| `reminder` | `fired` (dropped if processed more than 50 minutes late) |

**Body**

| Field | Type | Meaning |
|---|---|---|
| `event_name` | string | for example `item:added` |
| `user_id` | string | user the event is delivered for |
| `event_data` | object | the full changed object |
| `event_data_extra` | object, optional | `old_item` (task before the change) and `update_intent`: `item_updated`, `item_completed`, `item_uncompleted`, `responsible_uid_changed`. Moves, re-parenting and collapsing send `old_item` only |
| `initiator` | object | `id`, `email`, `full_name`, `image_id`, `is_premium` |
| `triggered_at` | string | UTC timestamp |
| `version` | string | configured webhook version, for example `"10"` |

**Headers**

| Header | Content |
|---|---|
| `User-Agent` | `Todoist-Webhooks` |
| `X-Todoist-Hmac-SHA256` | base64(HMAC-SHA256(key = app `client_secret`, message = raw request body)) |
| `X-Todoist-Delivery-ID` | unique; identical on retries, so use it to deduplicate |

Self-host: yes. Allow per-user webhooks without the OAuth detour. Guard against SSRF, but allow private network targets by configuration, because self-hosters will point them at n8n or Home Assistant.

---

## 8. Unified API v1

### 8.1 Basics

Sources: API overview, `authorization`, `pagination`, `request-limits`, `migrating-from-v9`; machine-readable: `https://developer.todoist.com/openapi.json`; per-section Markdown via `https://developer.todoist.com/llms.txt`.

- Base `https://api.todoist.com/api/v1/`, lowercase paths only, `Authorization: Bearer <token>`.
- IDs are opaque strings. Clients use `tmp-...` placeholders before the first sync; REST rejects them.
- No conditional writes: last write wins, per field. No request-ID header.
- REST names: `tasks`, `comments`, `reminders`, `location_reminders`. `/sync`, `/activities` and webhooks keep the old names `items` and `notes`.
- **Priority is inverted**: API `4` = client p1, API `1` = p4.
- Error body: `{"error","error_code","error_extra":{"event_id","retry_after",...},"error_tag","http_code"}`.

**Limits**

| Limit | Value |
|---|---|
| Incremental syncs | 1000 per user per 15 minutes |
| Full syncs | 100 per user per 15 minutes |
| Commands per sync request | 100 |
| POST body | 1 MiB (uploads: by plan) |
| Headers | 65 KiB |
| Processing time | 15 s, uploads 5 min |
| Page size | default 50, max 200 (workspace lists: default 100, max 500) |

A rate limit for plain REST calls is not stated separately: UNVERIFIED.

**Pagination**: `?limit=&cursor=`, response `{"results":[...],"next_cursor":string|null}`. The cursor is opaque and tied to user and parameters. A limit above 200 returns 400.

**Authentication**

- Personal token in Settings > Integrations > Developer. Reissuing logs out every device.
- OAuth2: `https://app.todoist.com/oauth/authorize` (`client_id`, `scope`, `state`; optional `redirect_uri`, `response_type=code`, `access_level`, PKCE), then `POST https://api.todoist.com/oauth/access_token`.
- New apps get 1-hour access tokens plus rotating refresh tokens. A consumed refresh token may be replayed for 60 seconds; later reuse revokes all tokens of that user and app.
- Dynamic Client Registration and Client ID Metadata Documents exist for MCP clients. The consent screen then offers full or read-only access.
- Scopes: `task:add`, `data:read`, `data:read_write`, `data:delete`, `project:delete`, `backups:read`.
- Revocation: `DELETE /access_tokens` and RFC 7009 `POST /revoke`.

### 8.2 REST resources (prefix `/api/v1`)

| Area | Endpoints |
|---|---|
| Tasks | `GET, POST /tasks`; `GET, POST, DELETE /tasks/{id}`; `POST /tasks/{id}/close`, `/reopen`, `/move`; `POST /tasks/quick`; `GET /tasks/filter?query=&lang=`; `GET /tasks/completed/by_completion_date` (max 3 months), `/by_due_date` (max 6 weeks), `/stats` |
| Projects | `GET, POST /projects`; `GET, POST, DELETE /projects/{id}`; `POST .../archive`, `/unarchive`, `/join`, `/import` (CSV), `/import_template`; `GET .../collaborators`; `GET /projects/archived`, `/search`, `/permissions`; `POST /projects/import`, `/projects/from_template` |
| Sections | `GET, POST /sections`; `GET, POST, DELETE /sections/{id}`; `POST .../archive`, `/unarchive`; `GET /sections/archived`, `/search` |
| Labels | `GET, POST /labels`; `GET, POST, DELETE /labels/{id}`; `GET /labels/search`, `/shared`; `POST /labels/shared/rename`, `/shared/remove` |
| Comments | `GET, POST /comments`; `GET, POST, DELETE /comments/{id}`; `POST .../reactions`, `/reactions/remove` |
| Reminders | `GET, POST /reminders`, `/location_reminders`; `GET, POST, DELETE` on `/{id}` |
| Filters | `DELETE /filters/{id}` only; create and edit through `/sync` |
| Folders | `GET, POST /folders`; `GET, POST, DELETE /folders/{id}` (team workspaces only) |
| Workspaces | CRUD, users, invitations, join, logo, active/archived projects |
| Templates | user templates, gallery, import/export as file or URL, create project from file |
| Other | `POST, DELETE /uploads`; `GET /activities`; `GET /backups`, `/backups/download`; `PUT, DELETE /emails`; `PUT /notification_setting`; `GET /user`; `GET /id_mappings/{object}/{ids}` |

Updates use `POST`, not `PATCH`.

**`POST /tasks` body**: `content`* , `description`, `project_id`, `section_id`, `parent_id`, `order`, `labels[]`, `priority` 1-4, `assignee_id`, one of `due_string` / `due_date` / `due_datetime`, `due_lang`, `duration` + `duration_unit` (`minute`|`day`), `deadline_date`.

**`GET /tasks` filters**: `project_id`, `section_id`, `parent_id`, `label`, `ids`.

**`POST /tasks/quick` body**: `text`*, `note`, `reminder`, `auto_reminder`, `meta` (returns the parse result). Unparsable parts stay in the task name.

**`GET /tasks/filter`**: `query` 1-1024 characters; comma-separated multi-queries are rejected.

**Completed endpoints** return recurring tasks only if completed forever. Single occurrences are only in the activity log.

**`POST /uploads`**: multipart (`file`, `file_name`, `project_id`) or raw body with `X-File-Name`. Returns `file_url`, `file_name`, `file_size`, `file_type`, `resource_type`, `image`, `image_width`, `image_height`, `upload_state`.

**`GET /activities`**: filters `object_type` (`project|item|note|section`, negatable with `!`), `object_id`, `parent_project_id`, `parent_item_id`, `initiator_id`, `event_type`, `object_event_types` (for example `["item:deleted"]`), `workspace_id`, `date_from`, `date_to`, `annotate_notes`, `annotate_parents`. Event types: added, updated, deleted, completed, uncompleted, archived, unarchived, shared, left, moved.

### 8.3 Sync endpoint

Source: API `sync/overview`.

`POST /api/v1/sync`, `application/x-www-form-urlencoded`, no GET.

| Parameter | Meaning |
|---|---|
| `sync_token` | `*` for a full sync, afterwards the last token received |
| `resource_types` | JSON array; `["all"]`; `-name` excludes |
| `commands` | JSON array of commands |

Resource types: `labels`, `projects`, `items`, `notes`, `sections`, `filters`, `reminders`, `reminders_location`, `locations`, `user`, `live_notifications`, `collaborators`, `user_settings`, `notification_settings`, `user_plan_limits`, `completed_info`, `stats`, `workspaces`, `workspace_users` (incremental only), `workspace_filters`, `view_options`, `project_view_options_defaults`, `role_actions`, `user_item_orders`.

Response: `sync_token`, `full_sync`, `full_sync_date_utc` (full only), one array/object per resource, and for writes `sync_status` and `temp_id_mapping`. Deleted objects arrive in incremental syncs with `is_deleted: true`. A full sync returns active data only; completed tasks are represented by counters in `completed_info`.

**Command**: `{"type","uuid","args","temp_id"}`; `temp_id` only for creating commands. Later commands in the same request may use the `temp_id` wherever an ID is expected.

Rules:

1. Commands run in order. The batch is **not** a transaction: a failure neither undoes earlier commands nor stops later ones.
2. `sync_status[uuid]` is `"ok"` or an error object.
3. **Idempotency**: a successful UUID is remembered per user for at least 14 days. A repeat returns `"ok"` without executing, and `temp_id_mapping` still returns the real ID. Failed UUIDs are executed again.
4. A `400` in a command status is final: do not retry. After a `5xx` of the whole request, repeat it with the same UUIDs.
5. More than 100 commands, or a missing `uuid`, rejects the whole request.

**Command types** (`*` = required argument)

| Object | Commands |
|---|---|
| Task | `item_add`(content*...), `item_update`(id*), `item_move`(id* and exactly one of parent_id/section_id/project_id), `item_delete`, `item_complete`(id*, completed_at, from_undo), `item_uncomplete`, `item_update_date_complete`(id*, due, is_forward, reset_subtasks), `item_close`, `user_item_order_update`(item_id*, scope*, order_key*); deprecated: `item_reorder`, `item_update_day_orders` |
| Project | `project_add`, `project_update`, `project_move`(id*, parent_id), `project_move_to_workspace`, `project_move_to_personal`, `project_leave`, `project_delete`, `project_archive`, `project_unarchive`, `project_change_role`; deprecated: `project_reorder` |
| Section | `section_add`(name*, project_id*), `section_update`, `section_move`, `section_reorder`, `section_delete`, `section_archive`, `section_unarchive` |
| Label | `label_add`, `label_update`, `label_delete`(id*, cascade), `label_rename`(name_old*, name_new*), `label_delete_occurrences`(name*); deprecated: `label_update_orders` |
| Filter | `filter_add`(name*, query*), `filter_update`, `filter_delete`; deprecated: `filter_update_orders`; same set with `workspace_` prefix |
| Comment | `note_add`(item_id* or project_id*, content*, file_attachment, uids_to_notify), `note_update`, `note_delete` |
| Reminder | `reminder_add`(item_id*, type*), `reminder_update`, `reminder_delete`, `clear_locations` |
| Sharing | `share_project`(project_id*, email*, role), `delete_collaborator`, `accept_invitation`(invitation_id*, invitation_secret*), `reject_invitation`, `delete_invitation` |
| Notifications | `live_notifications_set_last_read`, `live_notifications_mark_read`(ids*), `live_notifications_mark_read_all`, `live_notifications_mark_unread` |
| User | `user_update`, `user_settings_update`, `update_goals`(daily_goal, weekly_goal, ignore_days, vacation_mode, karma_disabled) |
| View | `view_options_set`, `view_options_delete`, `project_view_options_defaults_set` |
| Team | `workspace_add/update/leave/delete`, `workspace_invite`, `workspace_resend_invite`, `workspace_update_user`, `workspace_delete_user`, `workspace_set_default_project_ordering`, `workspace_update_user_sidebar_preference`, `folder_add`, `folder_update` |

**Ordering**: Todoist is replacing integer orders (`child_order`, `item_order`, `section_order`, `day_order`) by a fractional index string `order_key`, compared lexicographically among siblings. On collision the server stores an adjusted key directly behind the requested one and returns it with the next sync. The personal Today/Upcoming order is separate, in `user_item_orders`. Build Dump.it on `order_key` only.

### 8.4 Object fields

**Task (`item`)**

| Field | Type | Notes |
|---|---|---|
| `id`, `user_id`, `project_id` | string | |
| `section_id`, `parent_id` | string or null | |
| `content`, `description` | string | Markdown; max 500 / 16383 characters |
| `priority` | int 1-4 | 4 = p1 |
| `due` | object or null | see below |
| `deadline` | `{date, lang}` or null | date only, never recurring |
| `duration` | `{amount, unit}` or null | `minute` or `day`; amount >= 1 |
| `labels` | string[] | label **names**, not IDs |
| `child_order`, `order_key`, `day_order` | int, string, int | |
| `is_collapsed`, `checked`, `is_deleted` | bool | |
| `added_by_uid`, `assigned_by_uid`, `responsible_uid` | string or null | |
| `added_at`, `updated_at`, `completed_at` | string or null | UTC |

REST samples additionally show `note_count`, `completed_count` and `postponed_count`.

**Due** (tasks and reminders)

| Field | Notes |
|---|---|
| `date` | `YYYY-MM-DD` (all day); `YYYY-MM-DDTHH:MM:SS` without Z (floating, moves with the user's zone); `...Z` (fixed, UTC) |
| `timezone` | null, or an IANA name for fixed times |
| `string` | what the user typed; source of the recurrence |
| `lang` | en, da, pl, zh, ko, de, pt, ja, it, fr, sv, ru, es, nl, fi, nb, tw |
| `is_recurring` | bool |

Times are floating unless a time zone is given. If only `string` is sent, the server drops the "starting ..." part and turns a relative end into a date. If `date` is sent as well, the string is kept. Android also parses Czech and Turkish (CL); the Quick Add help still says otherwise.

**Project**: `id`, `name` (max 120), `description`, `color`, `icon`, `parent_id`, `child_order`, `order_key`, `is_collapsed`, `shared`, `can_assign_tasks`, `is_deleted`, `is_archived`, `is_favorite`, `is_frozen`, `view_style` (`list|board|calendar|table`), `inbox_project` (sent only for the Inbox), `created_at`, `updated_at`. Team only: `workspace_id`, `folder_id`, `role`, `status` (`PLANNED|IN_PROGRESS|PAUSED|COMPLETED|CANCELED`), `is_invite_only`, `is_link_sharing_enabled`, `collaborator_role_default` (`READ_WRITE|EDIT_ONLY|COMPLETE_ONLY|ADMIN`, `CREATOR` automatic), `access.visibility` (`restricted|team|public`), `is_project_insights_enabled`, `default_order_key`.

**Section**: `id`, `name`, `description`, `project_id`, `user_id`, `section_order`, `order_key`, `is_collapsed`, `is_archived`, `archived_at`, `is_deleted`, `added_at`, `updated_at`.

**Label (personal)**: `id`, `name`, `color`, `item_order`, `order_key`, `is_favorite`, `is_deleted`. Shared labels are no objects: they exist only as names on tasks and vanish with the last active task.

**Filter**: `id`, `name`, `query`, `description`, `color`, `item_order`, `order_key`, `is_favorite`, `is_frozen`, `is_deleted`. Workspace filters add `workspace_id`, `creator_uid`, `updater_uid`, `created_at`, `updated_at`.

**Comment (`note`)**: `id`, `item_id` or `project_id`, `posted_uid`, `content` (max 15000), `file_attachment`, `uids_to_notify`, `reactions` (emoji to list of user IDs), `posted_at`, `is_deleted`. Exactly one attachment per comment.

`file_attachment`: `file_name`, `file_size`, `file_type` (MIME), `file_url`, `upload_state` (`pending|completed`); images `tn_s`/`tn_m`/`tn_l` as `[url, width, height]` (96, 288, 528 px); audio `file_duration` in seconds.

**Reminder**

| Field | Notes |
|---|---|
| `id`, `item_id`, `notify_uid`, `is_deleted` | `notify_uid` = who gets it; can be a collaborator |
| `type` | `relative`, `absolute`, `location` |
| `minute_offset` | relative: minutes before the due time; the task needs a time. 0 = at due time |
| `due` | absolute: due object with time, may recur |
| `is_urgent` | time-based only |
| `name`, `loc_lat`, `loc_long`, `loc_trigger`, `radius` | location; trigger `on_enter` or `on_leave`; lat/long are strings; REST accepts radius 1-255 m, default 100 |

**View options**: `view_type` (`today|upcoming|assigned_to_me|project|label|filter|workspace_filter`), `object_id`, `view_mode`, `grouped_by` (`assignee|added_date|due_date|deadline|label|priority|project|workspace`), `sorted_by` (same plus `alphabetically`, `manual`), `sort_order`, `filtered_by`, `deadline`, `show_completed_tasks`, `calendar_settings` (`layout` `WEEK|MONTH`, `visible_day_count` 1/3/7, `color` `PRIORITY|LABEL|PROJECT`), `property_settings`. Stored per user; projects additionally have shared defaults in `project_view_options_defaults`.

**User (selection)**: `email`, `full_name`, `lang`, `tz_info`, `start_page`, `start_day`, `next_week`, `weekend_start_day`, `date_format` (0 = DD-MM), `time_format` (0 = 24 h), `auto_reminder` (minutes), `daily_goal`, `weekly_goal`, `days_off`, `karma`, `karma_trend`, `theme_id`, `theme_appearance`, `inbox_project_id`, `urgent_reminder_device`. **User settings**: `reminder_push`, `reminder_desktop`, `reminder_email`, `completed_sound_desktop`, `completed_sound_mobile`, `reset_recurring_subtasks`.

**Live notification**: `id`, `notification_type`, `from_uid`, `created_at`, `is_unread`, `notification_key`, `seq_no`, plus type-specific fields. Main types: `share_invitation_sent/accepted/rejected`, `user_left_project`, `user_removed_from_project`, `item_assigned`, `item_completed`, `item_uncompleted`, `note_added`, `project_archived`, `karma_level`, `daily_goal_reached`, `weekly_goal_reached`, `workspace_*`.

**Colours** (id, name, hex)

| | | | |
|---|---|---|---|
| 30 `berry_red` #B8255F | 31 `red` #DC4C3E | 32 `orange` #C77100 | 33 `yellow` #B29104 |
| 34 `olive_green` #949C31 | 35 `lime_green` #65A33A | 36 `green` #369307 | 37 `mint_green` #42A393 |
| 38 `teal` #148FAD | 39 `sky_blue` #319DC0 | 40 `light_blue` #6988A4 | 41 `blue` #4180FF |
| 42 `grape` #692EC2 | 43 `violet` #CA3FEE | 44 `lavender` #A4698C | 45 `magenta` #E05095 |
| 46 `salmon` #C9766F | 47 `charcoal` #808080 (default) | 48 `grey` #999999 | 49 `taupe` #8F7A69 |

Project icons: 49 fixed names (`briefcase`, `folder`, `flag`, `house`, ...), full list on API `project-icons`; null = `#`.

### 8.5 Limits enforced by the service

Source: `https://www.todoist.com/help/account-and-billing/plans/usage-limits-in-todoist-e5rcSY`.

300 active tasks and 20 sections per project, 500 active projects, 500 labels, 100 labels per task, 700 time reminders, 300 location reminders (API sample), task name 500, description 16383, date text 150, section name 2048, project name 120, filter name 60, filter query 1024, label name 60, comment 15000 characters. A self-hosted server can drop the count limits but should keep the length limits as validation.

Self-host: yes, the whole API. A Todoist-compatible API shape would let existing tools work if they allow a custom base URL; how many do is UNVERIFIED.

---

## 9. URL schemes

Source: API `url-schemes`.

| Scheme | Mobile | Desktop |
|---|---|---|
| `todoist://`, `inbox`, `today`, `upcoming`, `notifications`, `projects` | yes | yes |
| `task?id=`, `project?id=`, `filter?id=` | yes | yes |
| `label?name=` / `label?id=` | name | id |
| `search?query=` | Android only | yes |
| `profile`, `labels`, `filters`, `teaminbox` | yes | no (`filters-labels` instead) |
| `addtask?content=&date=&priority=` | yes | no |
| `openquickadd?content=&description=` | no | yes |
| `templates`, `templates?id=`, `projects?workspaceId=` | no | yes |

Add links only prefill the form and never save. Web task link: `https://app.todoist.com/app/task/<id>`. Self-host: yes; web links must use the user's own server address.

---

## 10. AI features ("Todoist Assist")

Sources: `HELP/todoist-and-ai/introduction-to-todoist-assist-KgPP22q5O`, `.../dictate-to-add-tasks-with-ramble-P1Raq7vVF`, `.../capture-tasks-from-text-images-and-documents-cAflh0WKe`, `.../connect-todoist-to-an-ai-assistant-xMSzFfHng`.

The older "Task Assist" (suggest sub-tasks, make a task actionable) is no longer listed: the current suite names Filter Assist and Email Assist, plus Ramble and Task Capture Assist. Whether Task Assist still exists somewhere in the app is UNVERIFIED. The similarly named "Task Helper" is a non-AI extension (see 11).

| Feature | Behaviour | Plans | Self-host without keys |
|---|---|---|---|
| **Filter Assist** | "Add filter" > describe in plain language > proposed query > Add filter. English and Spanish only. | all | Only with a language model: a local one (for example Ollama) needs no account. Without it: hide it. |
| **Email Assist** | Rewrites forwarded mails into a clear task name, sets date and time, fills the description with details and links; original mail stays in the comment. One account-wide switch. | Pro, Business | Same: local model. Rule-based markup from section 5 works without any model. |
| **Ramble** | Live speech to tasks, 40+ languages. Preview updates while speaking; spoken corrections ("Actually, I meant...", "Remove that"); ends with "that's all" or the button. Sets name, description, date/time, project, section, priority, label, deadline, duration; no sub-tasks, custom or urgent reminders. "On Thursday" = date, "by Friday" = deadline. Takes over the current project or label; from Today it schedules today. Tasks are saved only on confirm. | all; 10 sessions a month on free | Partly: Whisper (server) or the device's recogniser plus a local model. Dictation into Quick Add with the normal parser needs no model. |
| **Task Capture Assist** (beta) | Quick Add > `+` > "Extract tasks...". Text up to 25000 characters; or one JPEG/PNG/WebP (10 MB, 4000x4000 px) or PDF/MD/TXT (10 MB); optional instructions. Editable preview before saving. Also extracts assignee. | all; shares the 10 sessions | Needs a (vision) model. Fallback without a model: one task per pasted line, which Todoist offers too. |
| **MCP server** | `https://ai.todoist.net/mcp`, streamable HTTP, OAuth with full or read-only access. Read, add, change, complete tasks; manage projects and templates. | all | Yes: the server only exposes tools, the user brings their own assistant. |

A session counts only if at least one task was found; it resets on the 1st of the month (UTC). Todoist runs the models through AWS Bedrock and Google Vertex AI.

**Todoist Automations** (beta, Pro/Business; `https://www.todoist.com/help/automations`): separate product; describe a workflow in chat, it runs on a schedule or on an event in a connected app (for example Gmail). Self-host: not as such; webhooks plus self-hosted n8n cover it.

**Official CLI** `td` (`npm install -g @todoist/cli`): `td add`, `td today`, `td inbox`, `td task list`, `td project list`. Self-host: yes.

---

## 11. Integrations

Sources: `https://www.todoist.com/integrations` (well over 100 listed apps), `HELP/integrations`.

### 11.1 First-party or central

| Integration | What it does | Self-host without third-party accounts or keys |
|---|---|---|
| Browser extension | see 12 | yes |
| Gmail (Chrome extension or Workspace add-on) | toolbar button turns the mail into a task with subject and link; the link works only for the mailbox owner | extension part yes; add-on needs a Google Workspace listing |
| Outlook Mail add-in | "Add to Todoist" / "Add to Inbox" with link to Outlook web; paid: summary, sub-tasks | a sideloaded add-in manifest works without a store listing, but the user needs a Microsoft mailbox; AI part needs a model |
| Google / Outlook Calendar | see 6.2 | no; iCal and CalDAV instead |
| Slack | `/todoist <quick add>`; message action "Add a task"; complete and reassign from Slack | no, needs a Slack app per workspace |
| Microsoft Teams | message to task; bot commands `due`, `project`, `add` | no, needs Microsoft registration |
| Zapier, Make, IFTTT, Pipedream | triggers and actions | no, needs their platforms; plain webhooks and REST replace them |
| n8n | Todoist node | yes with self-hosted n8n, using its HTTP and webhook nodes |
| Export to Google Sheets | choose fields, optionally completed tasks | no; CSV export instead |
| Habit Tracker | counts streaks of recurring tasks; writes progress to the description and history to comments; a missed or postponed date resets | yes, build in natively |
| Task Helper | apply attributes to all sub-tasks; complete and create follow-up; toggle uncompletable (`* ` prefix) | yes, build in natively |
| Conversation Starters | inserts 1:1 questions as tasks | yes, trivial template |
| Templates | gallery and CSV templates | yes |
| Jira, Trello, Zendesk | create tasks from issues, cards or tickets | no, marketplace apps; webhooks instead |
| Notion | embeds the web app in a page | yes, if the server allows framing for that origin |
| Telegram bot "Send to Todoist" (third party) | messages, voice, files to tasks | needs a Telegram bot token |
| Voice assistants (Siri on iOS; Android assistants UNVERIFIED) | add tasks | Android app actions: device-side; cloud assistants: no |

### 11.2 Catalogue by category (examples)

- AI agents: ChatGPT, Claude, Muse, Gemini, Codex, Grok Bot, Microsoft 365 Copilot.
- Automation: Zapier, Make, IFTTT, Pipedream, n8n, Pleexy, Integrately, Pabbly, Albato, Zoho Flow.
- Mail: Gmail, Outlook, Spark, Airmail, Missive, Newton, Mailbutler, Zoho Mail.
- Calendar and planning: Sunsama, Akiflow, Fantastical, Reclaim, BusyCal.
- Time tracking: Toggl Track, Everhour, Clockify, TMetric, TrackingTime, Time Doctor. Most are browser extensions injecting a button into the web app.
- Notes: TaskClone, Evernote via IFTTT, Fireflies, Drafts.
- Project tools: Jira, Trello, Ganttify, Ganttist. Launchers: Raycast.

Self-host, for the whole catalogue: none works out of the box, because they are bound to todoist.com. REST, webhooks, iCal and MCP are the generic replacement.

### 11.3 UI extensions (web and desktop only)

Sources: `HELP/integrations/what-are-ui-extensions-in-todoist-Tu1Vlcn28`, `HELP/integrations/build-your-first-todoist-ui-extension-Tu1aQhceS`.

Three kinds: context menu (project or task), composer (task or comment), settings (max. one per integration). The client posts an action plus context to the integration's URL; the reply contains a `card` (based on Microsoft Adaptive Cards) and/or `bridges` such as `display.notification` or `finished`, or text for the composer. Self-host: yes, but a large effort; candidate for a late phase.

---

## 12. Browser extension

Sources: `HELP/integrations/use-the-todoist-extension-on-your-web-browser-EZERGsoH`, `.../use-google-chrome-with-todoist-nAeS0NRIU`, `.../use-firefox-with-todoist-SZItgdsFz`.

Chrome, Edge, Firefox, Opera, Safari.

- Toolbar icon opens the compact full Todoist UI in a popup.
- "Add website as task" at the end of the list: page title plus URL as the task name.
- Context menu "Add to Todoist" on the page (title + link) or on selected text (text as task name); opens Quick Add. Not in Safari.
- Browser-level shortcuts: activate extension, add to Todoist. No default documented.
- Option: default date Today.
- Gmail: "Add to Todoist" button in the mail toolbar.

Self-host: yes. The extension needs a configurable server URL and optional host permissions requested at run time. Store publication needs the project's own developer accounts; Firefox also requires signing for self-distributed builds.

---

## 13. Security lesson for a self-hosted clone

Source: `HELP/get-started/security-incident-in-november-2026-cG0EIACNU`.

On 2026-11-23 an attacker took old salted-SHA1 password hashes, API tokens in usable form, and mailbox access through the Outlook add-in. For Dump.it: hash passwords with Argon2id, store only hashes of API, refresh, feed and mail tokens, encrypt third-party OAuth tokens at rest, make feed and mail tokens individually revocable, and offer read-only tokens.

---

## 14. Open points (UNVERIFIED)

1. Buttons on the normal Android reminder notification beyond Snooze; list of snooze intervals.
2. Full Windows tray menu, and left-click behaviour.
3. Whether "start minimised" is its own setting.
4. Content of the Android "Quick Actions" widget; default swipe assignment.
5. Exact iCal output (URL, UID, time zones, description).
6. Rate limit for REST calls outside `/sync`.
7. Whether `Shift+V` includes the table layout.
8. Whether "Task Assist" is fully retired.
9. Pages were read, the apps themselves were not run.
