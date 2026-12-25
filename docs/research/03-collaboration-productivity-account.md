# 03 - Collaboration, Productivity, Account (Todoist, state of December 2026)

Research input for Dump.it. Subscriptions, billing and refunds are out of scope.

**How to read this document**

- Sources are the official help center (`H` = `https://www.todoist.com/help`), the official API reference (`API` = `https://developer.todoist.com/api/v1/`) and the pricing page. All were read on 2026-12-25. Each section lists its sources.
- **UNVERIFIED** means no official source states it. **INFERRED** means it follows from official data but is not stated.
- **CONFLICT** means official sources disagree. A recommendation for the clone follows.
- **CLONE** marks a recommendation for Dump.it, not a Todoist fact.
- API names are quoted because they reveal the data model. The clone does not have to copy the API.

---

## 1. Sharing personal projects

Sources: `H/todoist/features/collaborate-with-friends-or-family-in-todoist-tzkGUy`, `H/account-and-billing/teams/work-with-others-in-todoist-WOpFVjup7`, `H/todoist/product-updates/create-a-public-project-in-todoist-ujXTfcIiT`, API "Sharing"

### 1.1 Behaviour

| Topic | Behaviour |
|---|---|
| Entry point | Share button at the top right of a project. On mobile: "add person" icon while unshared, "group" icon once shared. |
| Invite | By name (known collaborators) or email. Mobile can pick from the phone contacts. |
| Invitee without account | Receives an email with an option to sign up. |
| Copy link | Always available, but the link only opens for people who are invited, unless the project is public. |
| Access level (personal) | *Restricted* (only invited people, they can edit) or *Public* (anyone with the link can view, no account needed). |
| Rights | Everyone in a shared personal project has the same rights: tasks, comments, files, assigning, adding people, removing people. |
| Sub-projects | Sharing a parent does **not** share its sub-projects. Each needs its own invitation. |
| Collaborator limit | 5 people per personal project on every plan. |
| Remove a person | Share dialog, click the role, "Remove from project", confirm. |
| Leave | Project menu, Leave, confirm. The project disappears from the list; only a new invitation brings it back. |
| Tasks of a removed person | Become unassigned and stay visible to the others. Their comments stay, shown with a generic initials avatar. |
| Plan mixing | Features depend on each user's own plan. Irrelevant for the clone because everyone gets everything. |

A user whose email is unverified cannot share projects or accept project invitations (API `verification_status`).

### 1.2 Invitation lifecycle

- A collaborator entry has the state `invited` or `active` and an `is_deleted` flag.
- The invitation has an ID and a secret. State: `invited`, then `accepted` or `rejected`. The sender can also delete it.
- An existing user receives an in-app notification (`share_invitation_sent`) plus email. The sender is notified about acceptance or rejection.
- Inviting someone who is already invited or already a member does nothing and does not change the role.
- **Auto accept project invites**: Settings > General > Advanced. It covers people whose invitation you accepted before and members of your team.
- **CONFLICT**: one help article says there is no decline option and the invitation should be left open. The notification list and the API both have "invite declined". CLONE: offer Accept and Decline.

### 1.3 Public projects (labelled experimental)

- Share > Access > Public. Also selectable while creating the project.
- Only verified users can publish. For team projects only team admins can.
- View-only, no account needed.
- API access configuration for public projects: `hide_collaborator_details`, `disable_duplication`.
- CLONE: self-hosters need a server-wide switch to forbid public projects.

---

## 2. Assigning tasks

Sources: `H/todoist/features/collaborate-with-friends-or-family-in-todoist-tzkGUy`, `H/todoist/teams/how-to-collaborate-with-your-team-in-todoist-L45gVyFhV`, `H/todoist/teams/manage-team-tasks-in-todoist-S99543QzY`, `H/todoist/features/introduction-to-the-assigned-tab-rEO2vUHwD`, `H/todoist/teams/troubleshoot-common-team-problems-in-todoist-VS3j0jbWX`

- Exactly **one assignee** per task. Suggested workarounds: sub-tasks or duplicates.
- Only in shared projects. The Inbox and unshared projects have no assignee field. Self-assignment ("Me") is allowed.
- Quick Add: type `+` and a name, then pick from the list. Typing a first name offers suggestions and does not silently assign the first match. Full names are shown when short names collide.
- Existing tasks: assignee icon on the row, assignee field in the task view, or multi-select toolbar ("Assign to..."). Unassign with "Unassigned".
- In team projects the menu can offer to invite a person who is not in the project yet.
- Moving a task to a project the assignee is not in makes it **unassigned**.
- Both assignee and assigner are stored (`responsible_uid`, `assigned_by_uid`), because filters and notifications use both.
- Today and Upcoming show only tasks assigned to me **and unassigned tasks**, not tasks assigned to others.
- Project "Display" menu: group by assignee, sort by assignee, filter by assignee (everyone / no one / only me / selected people).
- Filter queries: `assigned to: NAME`, `assigned to: me`, `assigned to: others`, `!assigned to: me`, `assigned by: me`, `workspace: NAME`, `##Folder`.
- Reminders can be assigned to a specific collaborator.

**Assigned view** (documented for iOS and iPadOS only): all open tasks assigned to me across shared projects, always grouped by project. Default is board with one column per project; list is available. Sort: default, name, date, added date, deadline, priority. Filter: date, deadline, priority, label, workspace. Adding a task there puts it in that project and assigns it to me. Display choices sync.

---

## 3. Comments

Sources: `H/todoist/features/add-comments-or-files-to-tasks-in-todoist-CwiA50`, `H/todoist/features/record-audio-comments-in-a-todoist-task-pAMLZF`, `H/todoist/features/add-emoji-in-todoist-oBoOZmO8`, `H/todoist/features/format-text-in-a-todoist-task-e5dHw9`, `H/todoist/features/use-the-task-view-to-manage-tasks-in-todoist-eDeRDO0C`, `H/account-and-billing/plans/usage-limits-in-todoist-e5rcSY`, `H/todoist/product-updates/2026-changelog-HD3jJAtLd`, API "Comments", "File Attachments"

### 3.1 Core rules

| Topic | Rule |
|---|---|
| Targets | Tasks and projects. Project comments open from the project menu or with key `C` (with a task selected, `C` opens that task's comments). |
| Order | Chronological, cannot be changed. Long threads load the newest first with "Load older comments". |
| Length | 15,000 characters |
| Attachments | Exactly **one file per comment** |
| Edit | Via the comment menu. That only the author can edit is INFERRED from the delete rule. Esc while editing asks before discarding. |
| Delete | **Only the author**, not even a team admin. |
| Delete a file only | Web: edit the comment and remove the file. |
| Threads / replies | Not documented; comments are a flat list. |
| Links | A comment has its own URL. |
| By email | "Add comments via email" creates an address per task; there is also one for project comments (API object type `project_comments`). |
| On completed tasks | Comments remain readable. |

### 3.2 Formatting

- Web and desktop use a rich editor that converts Markdown while typing. It cannot be turned off.
- Comments and descriptions: bold, italic, strikethrough (`~~`), H1, H2, quote, inline code and code block, bulleted and numbered lists, links. Android additionally gained Markdown **table** rendering in 2026.
- Task names: bold, italic, strikethrough, code, link only.
- Backticks around a URL prevent auto-linking. Shift+Enter inserts a new line.
- `:` plus at least two letters opens emoji autocomplete in comments (web/desktop). Arrow keys, Enter and Esc work. The Unicode emoji is stored, not the shortcode.

### 3.3 Attachments

Fields: file name, size in bytes, MIME type, URL, upload state (`pending` / `completed`). Images: thumbnails at 96, 288 and 528 px. Audio: duration in seconds.

Supported file types according to help: csv, docx, fodg, fodp, fods, fodt, gif, gz, ips, jpeg, jpg, json, key, log, md, msg, mov, mp4, numbers, odf, odp, ods, odt, pages, pdf, png, pptx, txt, xls, xlsx, webm, webp, zip. Audio formats are missing from that list although recordings are attached; the recording format is UNVERIFIED.

Size limits: 5 MB free. **CONFLICT** for Pro: the pricing page says 100 MB, the plan FAQ says 25 MB. Business: 100 MB. CLONE: 100 MB default, configurable by the server admin.

Files require a login with access to the project. Without access the user gets a "Forbidden" error. CLONE: never serve uploads from public guessable URLs.

### 3.4 Voice notes

Microphone icon, Record, Stop, optional Retake, Attach, then post. Works for task and project comments. It is an ordinary file attachment played with an audio player. Not supported in the macOS app. No transcription and no maximum length is documented (UNVERIFIED).

### 3.5 Reactions

- Emoji reactions on task and project comments. Data: map of emoji to list of user IDs.
- Add and remove are idempotent. A user can only remove their own reaction. A reaction is 1 to 64 characters.
- The picker has search and a skin-tone selector (default plus five tones), and the choice is remembered. Multi-person emoji always use the default tone.
- No notification type for reactions exists in the documented lists.

### 3.6 Who gets notified

1. Typing `@` in the comment opens a name list; Enter or Tab picks. The person is tagged in the text and notified.
2. The "Notify" control picks people without tagging them in the text, or **Everyone**.
3. First comment on a task with nobody selected: task creator, assignee and assigner are notified.
4. Later comments: the people notified initially are notified again (the selection is sticky). A chip shows who will be notified.

The stored field is `uids_to_notify` on the comment. CLONE: compute the default recipients in the client, show them as chips, let the server validate that they are project members, and never notify the author. Default recipients for project comments are not documented (UNVERIFIED).

---

## 4. Notifications

Sources: `H/todoist/features/manage-your-notifications-in-todoist-QxQGXkMu`, `H/todoist/troubleshooting/troubleshoot-notifications-not-received-from-todoist-OKO3ezsK`, `H/todoist/features/introduction-to-reminders-9PezfU`, `H/todoist/features/set-a-status-in-todoist-ArHa3oer9`, API "Live notifications", "Update Notification Setting", "User settings"

### 4.1 Notification inbox

- Tabs **Unread** and **All**. Web, desktop: opens on Unread. Mobile: opens on the last used tab.
- Mark one read, mark one unread, mark all read (checkmark icon).
- Fields: id, type, created time, initiating user, unread flag, sequence number and type-specific data (project name, invitation id/secret/state, removed user, workspace).
- Invitations are accepted or rejected directly from the entry.

### 4.2 Event types

| API type | Recipient (API reference) | In settings |
|---|---|---|
| `share_invitation_sent` | Invitee | not listed in help |
| `share_invitation_accepted` | Inviter | yes |
| `share_invitation_rejected` | Inviter | yes |
| `user_left_project` | Everyone in the project | yes |
| `user_removed_from_project` | Everyone in the project | yes |
| `project_archived` | Collaborators (API: team projects only) | yes |
| `project_moved` | Not described. Help says the user is notified when a large project move is finished | no |
| `item_assigned` | Assignee, and also the task creator if a third person assigned it | yes |
| `item_completed` | Assigner, and the assignee if someone else completed it | yes |
| `item_uncompleted` | Same logic as completed | yes |
| `note_added` | See 3.6. The API text says all members, help says selected people. Follow help. | yes ("Comments for you") |
| `workspace_invitation_created` | Invitee with an account | no |
| `workspace_invitation_accepted` | Inviter, plus admins of paid teams | yes |
| `workspace_invitation_rejected` | Inviter | yes |
| `removed_from_workspace` | Removed user | yes |
| `workspace_deleted` | All admins, members and guests | yes |
| `workspace_user_joined_by_domain` | Recipient not stated (INFERRED: admins) | yes |
| `karma_level` | User who reached a new level | no |

Billing types and `share_invitation_blocked_by_project_limit` are skipped because the clone has no plans.

### 4.3 Channels and settings

Settings > Notifications:

- **Desktop and web notifications**: one global on/off switch, independent of the other channels. When on, it covers all shared-project events even if email and push are off for them.
- **Email** and **push** checkboxes per event type (matrix) for all rows marked "yes" above.
- A list of registered devices from which a phone can be removed.
- Mobile only: Morning overview (time selectable, number of tasks today), Evening review (time selectable, what is left), Onboarding assistant, Goal celebrations.
- Email lists: Daily digest (productivity stats plus today's tasks, every morning), What's new, Tips and tricks, New login alert, Experimentalist.
- No SMS.

Settings > Reminders is a separate page: channels push, desktop and email; automatic reminder lead time or "No default reminder"; snooze interval (mobile); buttons **Test web / Test desktop / Test mobile**.

Defaults: mobile notifications are on. The changelog says all options are preselected in onboarding. A per-row default matrix for email versus push is not documented (UNVERIFIED).

### 4.4 Status with "Pause notifications" (new in late 2026)

| Field | Rule |
|---|---|
| Emoji, message | At least one is required. Message up to 80 characters. Suggestions such as "Focusing" prefill both. |
| End | Optional date and time, must be in the future. Without it the status stays until cleared. |
| Pause notifications | Stops push, email and browser notifications about shared work. Entries still land in the inbox. **Task reminders and critical notices still arrive.** |
| Pause Karma | See 7.6 |
| Visibility | People in shared projects see the emoji on the avatar and can read the message. |

Clearing the status, or its expiry, ends both pause effects.

---

## 5. Reporting (formerly "Activity Log")

Sources: `H/todoist/features/view-reporting-in-todoist-oOra6D`, `H/todoist/get-started/deletion-of-todoist-activity-history-from-before-2019-HsKlfHJ8f`, `H/todoist/product-updates/a-clearer-picture-of-your-teams-work-apr-23-2026-tUh7Nsstf`, API "Activity"

Renamed to **Reporting** in 2026. Opens from the avatar menu, for a project (menu > View activity) and for a task (menu > View activity).

### 5.1 Events

Shown in the official clients: tasks added, edited, completed, uncompleted, deleted; comments added, deleted.

Stored in addition and available through the API:

| Object | Events |
|---|---|
| Task (`item`) | added, updated, deleted, completed, uncompleted, moved |
| Comment (`note`) | added, updated, deleted |
| Project | added, updated, deleted, archived, unarchived, shared, left |
| Section | added, updated, deleted |

"Updated" is logged for tasks only when name, description, date or assignee changes; for projects only the name; for comments the text (or the file name when there is no text). `moved` and sections appear in the filter reference and the history article but not in the older event list.

Never logged: label changes. Not shown in the client: project add, edit, archive, delete.

Entry fields: id, event time (UTC), event type, object type, object id, parent project, parent task, initiator, extra data (for example task or project name; storing old values is a CLONE recommendation). Hovering over the timestamp shows the origin: mobile app, desktop app, web or integration, so the **client source must be stored**. A completed task shows the priority it had at completion, so entries are snapshots.

### 5.2 Rules

- Read-only. Entries cannot be edited or deleted.
- Deleting a project deletes its tasks without individual "deleted task" entries.
- Deleting a completed task is logged as a deletion.
- Free plan 7 days, paid full history. CLONE: full history.

### 5.3 Filters, presets, export

- Filters web/desktop: project, person, event type, workspace, date range. Mobile: project, person, event type.
- The API additionally supports negation, several projects or people, and `date_from` (inclusive) / `date_to` (exclusive), with cursor pagination (50 default, 200 maximum).
- Presets (web/desktop, menu in the page header); the last chosen one becomes the default:

| Preset | Content |
|---|---|
| All activity | Everything, everywhere |
| My completed tasks | Tasks I completed (initial default) |
| My favorites | Activity in favourite projects |
| Recently added tasks | Added by anyone |
| Recently completed tasks | Completed by anyone |

- **Export** to a Markdown file, web/desktop only. It exports only entries already loaded on the page. CLONE: export the full filtered result.
- Layout: entries grouped by day.

---

## 6. Team workspaces

Sources: `H/todoist/teams/introduction-to-teams-PfkfqRjIX`, `H/account-and-billing/teams/team-roles-and-access-uGkyLrJQz`, `H/account-and-billing/teams/manage-security-options-for-your-todoist-team-6H2dDlOfr`, `H/account-and-billing/teams/invite-or-remove-people-from-your-todoist-team-fAfiZjRb`, `H/account-and-billing/teams/teams-faq-lQhBHo0y6`, `H/todoist/teams/use-folders-to-organize-team-projects-uoElGQdbb`, `H/todoist/teams/create-a-restricted-project-in-todoist-Z3xRrlNLc`, `H/account-and-billing/account/manage-your-todoist-account-and-team-settings-mDlnmZyjq`, API "Workspace"

### 6.1 Roles

| Action | Admin | Member | Guest |
|---|---|---|---|
| Browse, preview, join visible projects | yes | yes | no |
| Create projects | yes | yes | no |
| Delete projects | any | own only | no |
| Invite people to the team | yes | yes | no |
| Remove people, change roles, manage guests | yes | no | no |
| Team settings, delete team | yes | no | no |
| Edit folders | yes | yes | no |
| Set the manual project order | yes | no | no |
| Move a team project to personal | yes | no | no |
| Make a team project public | yes | no | no |
| Save a project view for everyone | yes | yes | no |
| Use shared templates | yes | yes | no |
| View Insights | yes | yes | no |

- The creator is admin. In a free team everyone is admin; the member role needs Business. CLONE: always offer all three roles, default role for new people = member.
- A guest is an outsider in individual projects and sees nothing else.
- Admin or member cannot be downgraded to guest. Remove the person and invite them as guest to projects.
- The last admin cannot leave, and cannot delete their account, until another admin exists.
- Admin access does **not** include personal projects of others.

### 6.2 Project access levels

| Level | Meaning |
|---|---|
| Team (default) | Everyone on the team can find, preview, join and edit |
| Restricted | Only invited people can see and open it. Lock icon. Others get "project doesn't exist". |
| Public | Anyone with the link can view. Admins only. |

- **Preview before join**: visible projects open in a preview with a banner and a Join button. The project appears in the sidebar only after joining. The People tab article confirms that tasks in unjoined projects cannot be edited but can be commented on.
- The project list has filters for all, joined, unjoined, active, archived.
- Limits: 250 people per team project, 1,000 people per team.

### 6.3 Per-project roles

The API defines `CREATOR`, `ADMIN`, `READ_WRITE` (default), `EDIT_ONLY`, `COMPLETE_ONLY`, plus `collaborator_role_default` per project. The creator role cannot be given to anyone else. Someone inviting others cannot grant a role above their own. Help mentions choosing a role on invitation but does not explain these levels. The exact action list per role comes from `GET /api/v1/projects/permissions`, whose documentation shows only a placeholder, so the matrix is **UNVERIFIED**.

**CONFLICT** - removing people from a team project: help says anyone in the project except guests can; the API says only workspace admins and project admins/creators. CLONE: use the stricter API rule.

### 6.4 Folders

- Only in teams; personal projects use sub-projects instead. Team projects are flat inside folders.
- Folders cannot be nested. Deleting a folder moves its projects back to the top level and does not delete them.
- Everyone sees the same structure. Each user can sort A-Z, Z-A or Manual; only admins define the manual order.
- **CONFLICT**: help says "all plans", pricing says Business only. Irrelevant for the clone.

### 6.5 Moving projects

- Personal to team: choose workspace, access and folder. Collaborators outside the team are added as guests if guests are allowed. A parent project becomes a **folder of the same name** that contains the parent and all sub-projects, now flat.
- Team to personal: admins only. **CONFLICT**: the API additionally requires that the admin is the original project creator.
- Not possible: between two teams, or single tasks out of a team project into a personal project.
- Large moves run in the background and end with a notification.
- A team project must be **archived before it can be deleted**.

### 6.6 Joining and team settings

- Invite by email (several, comma separated, with role), or by invite link that can be disabled and regenerated. Pending invitations can be resent and cancelled.
- **Team Discovery**: people with the same verified email domain see "Join the team" in the sidebar. Off by default for new teams. Requires a linked corporate domain and a verified admin; generic mail domains are excluded. One domain can belong to only one team.
- Settings (General): logo, name, default access level (team or restricted), default collaborators (added automatically to new projects), team domain, Team Discovery, Prohibit external guests. Danger zone: leave, delete.
- Deleting a team removes all its data immediately and permanently.
- Removing a person: their tasks become unassigned, their comments stay. Reassign tasks first.

### 6.7 Team visibility

**People tab** (`H/todoist/teams/see-what-your-team-is-working-on-with-the-people-tab-x0OGlJ92i`): columns name, role, assigned count, overdue count; sortable and searchable. Clicking a number opens that person's tasks grouped by project, sorted by priority, then date. Clicking a name opens a side panel. Only tasks from projects the viewer may see are listed. **CONFLICT** on who sees it: admins only; or everyone, with overdue counts for admins only. CLONE: everyone, overdue for admins.

**Insights** (`H/todoist/features/introduction-to-insights-mK9DieWyP`): per project.

| Widget | Scope | Content |
|---|---|---|
| Progress | personal and team | Completed versus open as a bar, in real time |
| Completed | personal and team | Recently completed tasks |
| At risk | personal and team | Warning signals; exact criteria not documented |
| Assigned | team | Active tasks per person, people without tasks |
| Health | team | Excellent, On Track, At Risk, Critical or Pending, with a short explanation. Recalculated daily or manually. Uses completions, overdue tasks, postponements, project and section descriptions. Algorithm not documented. |

The overview of all projects shows completed, open and progress. CLONE: Health needs a simple documented rule or can come later.

**Team filters** (`H/todoist/teams/use-team-filters-with-your-team-P4qR3cwjH`): filters shared with the team. Results differ per person because each sees only accessible projects.

**Shared templates** (`H/todoist/features/introduction-to-templates-in-todoist-uofJ8i40M`): private or shared with the team. Creator and admins can edit; only the creator changes access. Assignees are kept.

**Project views**: sort, group and filter are personal. "Save for everyone" sets the default; an orange dot marks a deviation. The **layout** itself is shared by all people in a project. Source: `H/todoist/features/customize-views-in-todoist-AoHhBxFdZ`.

There is no Team Inbox any more (removed in 2023).

---

## 7. Karma

Sources: `H/todoist/features/introduction-to-karma-OgWkWy`, `H/todoist/features/use-the-productivity-view-in-todoist-6S63uAa9`, `https://www.todoist.com/karma`, API "Get Productivity Stats", archived API v9 reference `https://web.archive.org/web/2023/https://developer.todoist.com/sync/v9/`

### 7.1 Levels

| Points | Level |
|---|---|
| 0 - 499 | Beginner |
| 500 - 2,499 | Novice |
| 2,500 - 4,999 | Intermediate |
| 5,000 - 7,499 | Professional |
| 7,500 - 9,999 | Expert |
| 10,000 - 19,999 | Master |
| 20,000 - 49,999 | Grand Master |
| 50,000 and more | Enlightened |

Reaching Enlightened unlocks a "mystery theme" (API flag `gold_theme`, theme "Gold").

### 7.2 What changes the score

Earn: adding tasks; completing tasks on time; using advanced features (labels, recurring dates, reminders; the marketing page adds filters); reaching the daily or weekly goal (bonus); continuing streaks. Setup-card steps for new users also give points. Points become harder to earn at higher levels.

Lose: having tasks that are **five or more days overdue**.

**Exact point values are not published.** Todoist documents categories only, so any table of points per action found elsewhere is UNVERIFIED. Known facts: the default or reset score is 50 points, and the points arrive during the day.

Reason codes (archived v9 reference; current responses still use such numbers but no longer explain them):

| Code | Reason |
|---|---|
| 1 | Tasks added |
| 2 | Tasks completed |
| 3 | Advanced features used |
| 4 | Using Todoist (the initial 50 points in the example) |
| 5 | Beta sign-up |
| 6 | Support section used |
| 7 | Pro subscriber |
| 8 | Getting started guide task completed |
| 9 | Daily goal reached |
| 10 | Weekly goal reached |
| 50 | Tasks overdue by more than x days |
| 52 | Inactive for a longer period |

Each update log entry holds: time, new score, positive points with reasons, negative points with reasons.

### 7.3 CLONE proposal for points (own design, not Todoist's)

Keep the values in one place and show them openly in the app:

| Event | Points at Beginner level |
|---|---|
| Start value | 50 |
| Task added | +1, at most 10 per day |
| Task completed on time or without date | +3 |
| Task completed late | +1 |
| Advanced feature used on a task (label, recurrence, reminder) | +1 per task, at most 5 per day |
| Daily goal reached | +10 |
| Weekly goal reached | +25 |
| Each task at least 5 days overdue | -1 per day, at most -10 per day |

Higher levels multiply gains by a falling factor (for example 1.0 down to 0.5). The score never goes below 0. Reverse the points when a task is uncompleted, so that toggling cannot farm points.

### 7.4 Goals

- Daily goal default **5**, weekly goal default **25**. A goal of 0 turns that goal off (always met). The API rejects out-of-range values; the range is UNVERIFIED.
- Goal celebrations (confetti) can be switched off. The switch is under Productivity and linked from Notifications.
- The weekly goal follows the user's week start day. Days follow the user's time zone.
- The avatar has a ring that fills with daily progress.

### 7.5 Streaks and days off

- A streak is the number of consecutive days or weeks in which the goal was met. Current, last and longest are stored for days and weeks, each with count, start and end date.
- Goals are evaluated **when a task is completed**. Lowering the goal during the day without completing another task does not save the streak.
- **Days off**: default Saturday and Sunday. Missing the daily goal on those days does not break the daily streak. Whether a met goal on a day off extends the streak is UNVERIFIED. CLONE: yes.
- API day numbers are 1 = Monday to 7 = Sunday; one response sample shows 0 for Sunday. Use ISO 1-7.
- Broken streaks can be restored by support only (most recent one). Karma reset is support only as well. CLONE: offer both as self-service with confirmation.

### 7.6 Pause and off

- **Vacation mode is retired.** The setting is visible only for accounts where it was already on. The replacement is the status option **Pause Karma** (4.4): points do not change and streaks stay intact until the status ends. CLONE: build only this.
- Karma can be turned off entirely. The API describes this as disabling Karma and goal tracking together.

### 7.7 Karma Trend

Line graph of the last week, updated automatically, below the level. Four symbols mark the causes: added tasks, completed tasks, advanced features, goal reached. Data: one average value per day plus the trend (`up` or `down`).

---

## 8. Productivity view

Source: `H/todoist/features/use-the-productivity-view-in-todoist-6S63uAa9`

Open: click the avatar and then the name (web), tap the avatar (mobile).

| Area | Content |
|---|---|
| Header | Total completed tasks, join date, link to all completed tasks |
| Daily tab | Completed today versus goal, "Edit goals" link, current and longest daily streak, bars for the **last 7 days** |
| Weekly tab | Same for weeks, bars for the **last 4 weeks** |
| Karma tab | Level, points, trend graph |

Bars are stacked by project colour. A vertical grey line marks the goal, so the bars are horizontal. All plans have it.

Settings > Productivity: Karma on/off, daily goal, weekly goal, goal celebrations, days off.

A separate "Goals" feature (beta) was removed on 2026-07-13. Do not build it.

---

## 9. Completed tasks

Source: `H/todoist/features/view-completed-tasks-in-todoist-J19h2s`

- There is no standalone archive page. Completed tasks appear through Display > **Completed tasks** in a project, in Today and Upcoming, in Reporting, and as completed sub-tasks in the task view.
- In projects they are listed at the bottom of their section or parent. In calendar layouts of Today and Upcoming they sit in the all-day area.
- In Today and Upcoming the option needs "Experimental features" on web. Upcoming is documented for web/desktop only.
- Restore: uncheck the task in the project. Not possible from Reporting.
- Deleting completed tasks works by multi-select only. They load in batches.
- **Recurring tasks**: each completed occurrence shows in Today, Upcoming and the calendar layout of projects (not in list or board). Clicking it opens the current task. An occurrence cannot be uncompleted. So occurrences need their own completion records.
- Filter queries cannot include completed tasks. Search over completed tasks does not match labels.

---

## 10. Themes and appearance

Sources: `H/account-and-billing/account/change-your-todoist-color-theme-zD0N5K`, API "Theme preferences", `H/todoist/product-updates/2026-changelog-HD3jJAtLd`

Current user-facing list, free for everyone since 2026. Every theme has a light and a dark version.

| API ID | Theme | Note |
|---|---|---|
| 0 | Todoist | default (red) |
| 2 | Moonstone | |
| 3 | Tangerine | |
| 5 | Kale | |
| 6 | Blueberry | |
| 8 | Lavender | |
| 12 | Raspberry | |
| 10 | Gold | reward for Enlightened; help calls it a "mystery theme" |
| 11 | Dark | retired as a theme; use the appearance setting |
| 16 | Aquamarine | experiment, not in help |

Legacy themes map to current ones: Noir (1) and Graphite (9) to Moonstone, Sunflower (4) to Tangerine, Sky (7) and Royal blue (13) to Blueberry. The pricing page still says 4 themes free and 8 paid, which is outdated.

- **Appearance** is independent of the theme: Light, Dark, System. iOS also offers a dark background "Dim" (default) or "Lights out" (pure black), stored per device.
- **Sync theme** switch: same theme on all devices, or one per device.
- Hex colour values are not documented (UNVERIFIED). CLONE: use own colours and names; do not copy the Todoist brand.
- App icons: selectable on iOS and Android, free. Not on Windows or web.

---

## 11. General settings

Sources: `H/account-and-billing/account/change-languages-in-todoist-EJZMow`, `H/account-and-billing/account/change-your-home-view-OKOgnH4r`, `H/todoist/features/turn-smart-date-recognition-on-or-off-63WfIr`, `H/todoist/features/set-a-fixed-time-or-floating-time-for-a-task-YUYVp27q`, `H/todoist/get-started/todoist-glossary-cA60laWMH`, API "User", "User settings"

| Setting | Values | Notes |
|---|---|---|
| Language | 19: English, Chinese (Simplified, Traditional), Czech, Danish, Dutch, Finnish, French, German, Italian, Japanese, Korean, Norwegian, Polish, Portuguese (Brazil), Russian, Spanish, Swedish, Turkish | Detected at sign-up. May differ per platform. Date recognition uses this language only, English as fallback. No date recognition for Czech and Turkish. |
| Time zone | Named zones | A mismatch with the device triggers a prompt. Searchable by city and UTC offset. |
| Time format | 24 h / 12 h | |
| Date format | DD-MM-YYYY / MM-DD-YYYY | |
| Week start | Monday - Sunday | Also drives weekly goals, Upcoming and calendar |
| Next week | Any weekday | Target day for "next week" scheduling |
| Weekend | Any weekday | Target day for "weekend" scheduling |
| Home view | Inbox, Today (default), Upcoming, any project, label, filter | Mobile: "Sync home view" switch |
| Smart date recognition | on (default) / off | Off: dates only through the scheduler. Single matches can be dismissed by click or Backspace. |
| Reset sub-tasks when a recurring task completes | on / off | |
| Completion sound | on / off, desktop and mobile separately | |
| Auto accept project invites | on / off | Advanced |
| Experimental features | on / off | Advanced, syncs |

Labels and defaults of "Next week" and "Weekend" come from API fields (`next_week`, `weekend_start_day`). The API sample shows 1 (Monday) and 6 (Saturday). Help does not describe them in detail, so the defaults are UNVERIFIED.

Language, time zone, time format and date format moved to a separate account page (account.todoist.com > Preferences) in late 2026. CLONE: keep everything in one settings dialog.

Other settings pages:

| Page | Content | Source |
|---|---|---|
| Sidebar | Show/hide views, show task counts | `H/todoist/features/customize-the-sidebar-and-navigation-menu-in-todoist-S9JLTYqZV` |
| Navigation bar (mobile) | 3 to 5 tabs including Browse; any project, filter or label; per device. Default Inbox, Today, Upcoming, Browse | `H/todoist/features/customize-the-todoist-navigation-bar-L4qpkI0xj` |
| Quick Add | Show/hide and reorder actions, show labels, show description; syncs | `H/todoist/features/customize-quick-add-in-todoist-eqRRlZJNN` |
| Swipe actions (mobile) | Left and right: complete, schedule, delete, reminders (iOS), select (Android) | `H/todoist/features/how-to-change-your-swipe-actions-D5DQOQz6` |
| Desktop | Launch at startup | `H/todoist/features/open-the-todoist-desktop-app-at-startup-rzvJH2F3I` |
| Backups | Up to 21 ZIP files with CSV per active project, created on days with changes, manual "Create backup", 2FA code to open | `H/account-and-billing/security/download-or-restore-backups-in-todoist-ywaJeQbN` |

Times on tasks are floating by default; a fixed time zone can be set per task (own zone, or keep the one a collaborator set).

---

## 12. Account and security

Sources: `H/account-and-billing/account/set-up-your-todoist-account-N6PSTd4CH`, `.../change-your-password-NHt5WA`, `.../change-your-email-address-OgNcgI`, `.../set-up-two-factor-authentication-for-your-todoist-account-Nd4X4PFl9`, `.../troubleshoot-two-factor-authentication-issues-in-todoist-dCeqYAQ6F`, `.../troubleshoot-login-code-issues-in-todoist-NFKje7lWy`, `.../change-your-name-or-avatar-photo-pPt111AI`, `H/account-and-billing/security/delete-your-todoist-account-luq3xH`, `H/account-and-billing/security/todoist-privacy-and-security-LYvNRupva`, API "Update user's properties"

### 12.1 Sign-up and verification

- Email and password, Google or Apple. Facebook only for existing accounts.
- The verification link is valid 24 hours. After 7 days without verification access is blocked until a new mail is requested.
- CLONE: many self-hosters have no mail server. Verification, invitations and password reset need a path without SMTP (invite link, admin reset).

### 12.2 Password

- At least 8 characters, not on a list of common passwords, not containing the email address.
- Checked against Have I Been Pwned at login, sign-up and reset. A hit forces a reset by email. CLONE: optional, because it is an outside request.
- Change needs the current password, and the 2FA code if 2FA is on. Other devices lose their trusted state.
- Social accounts can add a password. One is required before disconnecting the provider or changing the email.

### 12.3 New-device login code and alert

Password login on a new device without 2FA requires a **6-digit code sent by email**: resend after 30 seconds, 5 codes per hour, only the newest works. Not used for social login. A "New login alert" email exists as well. CLONE: only active when SMTP is configured, otherwise users are locked out.

### 12.4 Two-factor authentication

- TOTP, 6 digits, QR code or manual secret. Requires a verified account. Security keys are not supported.
- After setup, recovery codes are shown (8 alphanumeric characters, single use).
- Checkbox **"Log out of all other devices"**, on by default. It also creates a new API token.
- Code required for: login, turning 2FA off, changing the email, changing the password, opening backups, deleting the account, viewing recovery codes.
- After a password reset the browser used for it is logged in without a code; 2FA stays on. CLONE: do not copy this; ask for the code.

### 12.5 Sessions

Help documents **no session list**. Ending all sessions works by issuing a new API token (Settings > Integrations > Developer) or through the 2FA checkbox. CLONE: a simple list with "log out" per session is a cheap improvement.

Logging out with unsynced changes shows a warning, because these changes are lost.

### 12.6 Profile, email

- Name and avatar (JPG or PNG, up to 4 MB). Only the first name is shown next to the avatar.
- Email change: new address twice plus password (and 2FA code), then a verification mail to the **new** address. The app is unusable until it is confirmed. A typo can be corrected on that screen.

### 12.7 Delete account

- Needs a verified email, password, and 2FA code. A reason is optional.
- Blocked while the user is the last admin of a team: promote someone or delete the team first.
- Immediate and irreversible, no grace period. The email address is free again at once.
- What happens to the user's tasks and comments in projects of others is not described in detail (UNVERIFIED). CLONE: keep them and show "Deleted user".

---

## 13. Onboarding

Sources: `H/todoist/get-started/get-started-with-todoist-OgNNJR`, `H/todoist/features/use-todoist-setup-templates-bL0Jkmbwo`, `H/todoist/product-updates/2026-changelog-HD3jJAtLd`, API "User"

- Questions during sign-up. API values: use case (personal, work, education, teamwork, solo, teamcreator, simple, teamjoiner), role (leader, founder, ic), level (beginner, intermediate, pro). The exact screens and their order are UNVERIFIED.
- Notification step with all options preselected. Optional step to create a team and invite people.
- A **setup card** in the app: welcome video, a flower that grows with each step, Karma points for finishing. API flags name dated tasks created, tasks completed, mobile used and desktop used.
- The task name field shows example tasks as placeholder until 15 tasks have been completed.
- "Setups": ready-made bundles of projects, filters and labels from the template gallery, copied as a whole.
- CLONE minimum: language and time zone detection, a small checklist, placeholder examples and an optional sample project.

---

## 14. Plans: what is restricted at Todoist

Sources: `https://www.todoist.com/pricing`, `H/account-and-billing/plans/todoist-plans-pricing-and-billing-faq-Vq2z0HWL6`, `H/account-and-billing/plans/usage-limits-in-todoist-e5rcSY`

CLONE: everyone gets the right-hand maximum. The table doubles as a checklist of features that must exist.

| Feature | Beginner | Pro | Business |
|---|---|---|---|
| Personal projects | 5 | 300 | 300 per member |
| Team projects | 5 | 5 | 500 |
| People per personal project | 5 | 5 | 5 |
| Filters | 3 | 150 | 150 per member |
| Team filters | 3 | 3 | 150 |
| Calendar layout, table layout | no | yes | yes, also team projects |
| Deadlines, durations | no | yes | yes |
| Automatic reminders | yes | yes | yes |
| Custom, recurring, location reminders | no | yes | yes |
| Upload size | 5 MB | 25 or 100 MB (conflict) | 100 MB |
| Reporting history | 7 days | full | full, also team |
| Backups | no | yes | yes |
| Email to task | no (pricing page) | yes | yes |
| Insights | no | Progress, At risk, Completed | plus Health, Assigned |
| Voice/text/image capture (Ramble, Task Capture) | 10 per month | unlimited | unlimited |
| Todoist Assist (AI) | no | yes | yes |
| Automations (beta) | no | yes | yes |
| Connected calendars | 1 | 3 | 3 |
| Folders, People tab, member role, shared templates | no / admin only | no / admin only | yes |
| Comments, files, sharing, assigning, labels, sections, sub-tasks, board layout, Karma, themes | yes | yes | yes |

Technical limits on all plans, useful as validation values:

| Item | Limit |
|---|---|
| Active tasks per project | 300 |
| Sections per project | 20 |
| Active projects in total | 500 |
| Labels per account / per task | 500 / 100 |
| Task name | 500 characters |
| Task description | 16,383 |
| Date text | 150 |
| Section name | 2,048 |
| Project name | 120 |
| Filter name / query | 60 / 1,024 |
| Label name | 60 |
| Comment | 15,000 |
| Templates | 100 |
| Reminders | 700 time-based, 300 location-based (API) |
| Backups kept | 21 |

CLONE: keep the text lengths, drop or raise the count limits, and make them configurable.

---

## 15. Data model checklist for the clone

- `project_member`: project, user, role, state (`invited`/`active`), invitation secret, invited by
- `workspace`, `workspace_member` (role), `workspace_invitation`, `folder`, project `access` (`restricted`/`team`/`public`)
- `task.assignee_id`, `task.assigned_by_id`, `task.created_by_id`
- `comment`: task or project, author, Markdown text, one attachment, `notify_user_ids`, reactions
- `notification`: recipient, type, actor, payload, unread, sequence; `notification_setting`: type, email, push; one user-level desktop/web switch
- `activity_event`: append-only snapshot incl. client source
- `completion`: one record per completion incl. recurring occurrences, project and colour reference
- `karma_event`: time, delta, reasons, new score; `streak`: day/week with current, last, maximum
- `user_status`: emoji, message, ends at, pause notifications, pause Karma
- user settings of section 11, plus sessions, TOTP secret, recovery codes (hashed), registered push devices

## 16. Open points

1. Karma points per action: unpublished.
2. Per-project role matrix (`EDIT_ONLY`, `COMPLETE_ONLY`): documentation is a placeholder.
3. Default email/push matrix for notifications.
4. Health and "At risk" algorithm.
5. Theme colour values.
6. Exact onboarding screens. The app itself was not opened; everything here comes from documentation.
