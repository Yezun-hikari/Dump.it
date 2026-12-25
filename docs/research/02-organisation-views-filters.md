# Todoist research 02: organisation, views and filters

State: 2026-12-25. Basis: official help centre, official API v1 docs, official 2026 changelog, plus three CSV files behind Todoist's public template gallery. No Todoist account was used, so nothing here was tested in the live app.

**Markers**

- No marker: stated by an official source listed in that section.
- `CONFLICT`: official sources disagree; both versions are given.
- `UNVERIFIED`: not documented, or inferred. Text after it is a suggestion for Dump.it, not a Todoist fact.

**Source prefixes**

- `HELP` = `https://www.todoist.com/help/todoist`
- `ACC` = `https://www.todoist.com/help/account-and-billing`
- `DE` = `https://www.todoist.com/de/help/todoist`
- `API` = `https://developer.todoist.com/api/v1/`
- `CHANGELOG` = `HELP/product-updates/2026-changelog-HD3jJAtLd`

## 0. Object model overview

```
Account
├─ Inbox (special project; can have sections; cannot be a normal project)
├─ My Projects (personal)
│   └─ project > sub-project > sub-sub-project   (3 levels)
└─ Team workspace(s)
    ├─ folder (one level, holds projects only)
    │   └─ project                               (flat, no sub-projects)
    └─ project
Project > section (flat) > task > sub-task (up to 4 sub-levels)
Labels: personal | shared        Filters: personal | team
View options: per user per view  + project defaults for everybody
```

### Limits

| Item | Limit |
|---|---|
| Active tasks per project, sub-tasks included | 300 |
| Sections per project | 20 |
| Active projects in total (personal + team) | 500 |
| Active personal projects | Beginner 5, Pro 300 |
| Active team projects | Beginner 5, Business 500 |
| People per personal project / team project | 5 / 250 |
| Labels per account / per task | 500 / 100 |
| Personal filters | Beginner 3, Pro 150 |
| Team filters | Beginner 3, Business 150 |
| Templates | 100 |
| Project name / section name | 120 / 2048 characters |
| Filter name / filter query | 60 / 1024 characters |
| Label name | 60 characters |
| Task name / task description | 500 / 16383 characters |
| Project description | 16383 characters (`CONFLICT`: API docs say 1024 and "teams only") |

When a paid plan ends, projects over the limit become frozen (view-only). A self-hosted clone should make limits configurable.

Sources: ACC`/plans/usage-limits-in-todoist-e5rcSY`, HELP`/features/introduction-to-projects-TLTjNftLM`, API

## 1. Projects

### 1.1 Properties

| Property | Values / behaviour |
|---|---|
| name | required, up to 120 characters |
| color | one of 20 names, see 1.2; default `charcoal` |
| icon | one of 49 names or `null` (= `#`), see 1.3 |
| description | Markdown; one-line preview under the name; full text on hover (web) or through the menu (mobile) |
| parent_id | personal projects only |
| folder_id, workspace_id | team projects only |
| order_key | fractional index string, compared lexicographically among siblings |
| is_collapsed | hides sub-projects in the sidebar |
| is_favorite | per user |
| is_archived, is_deleted, is_frozen | state flags |
| view_style | `list`, `board`, `calendar`, `table`; default `list`; stored per project |
| status (team) | `PLANNED`, `IN_PROGRESS`, `PAUSED`, `COMPLETED`, `CANCELED` |
| access.visibility | `restricted`, `team`, `public` |
| access.configuration (public) | `hide_collaborator_details`, `disable_duplication` |
| role | `CREATOR`, `ADMIN`, `READ_WRITE`, `EDIT_ONLY`, `COMPLETE_ONLY` |

### 1.2 Colours (complete list)

Used by projects, labels and filters. The API accepts the ID or the exact lowercase name. An unknown name must be displayed as `charcoal` and must not be written back.

| ID | Name | Hex | | ID | Name | Hex |
|---|---|---|---|---|---|---|
| 30 | berry_red | `#B8255F` | | 40 | light_blue | `#6988A4` |
| 31 | red | `#DC4C3E` | | 41 | blue | `#4180FF` |
| 32 | orange | `#C77100` | | 42 | grape | `#692EC2` |
| 33 | yellow | `#B29104` | | 43 | violet | `#CA3FEE` |
| 34 | olive_green | `#949C31` | | 44 | lavender | `#A4698C` |
| 35 | lime_green | `#65A33A` | | 45 | magenta | `#E05095` |
| 36 | green | `#369307` | | 46 | salmon | `#C9766F` |
| 37 | mint_green | `#42A393` | | 47 | charcoal | `#808080` |
| 38 | teal | `#148FAD` | | 48 | grey | `#999999` |
| 39 | sky_blue | `#319DC0` | | 49 | taupe | `#8F7A69` |

- Projects without a colour, and the Inbox, are shown grey.
- The clients use adjusted dark-mode variants for contrast (changelog, 2026-10-22). Their hex values are `UNVERIFIED`.
- The colour appears beside the name in the sidebar and on calendar tasks when colouring by project.

### 1.3 Icons (new in 2026)

`briefcase`, `folder`, `diagram`, `headset`, `microphone`, `flag`, `bullseye`, `house`, `heart`, `airplane`, `gift`, `pin`, `school_cap`, `lightbulb`, `star`, `command_prompt`, `laptop`, `envelope`, `calendar`, `person`, `sofa`, `cup_and_heat_waves`, `paintpalette`, `broom`, `sun_max`, `moon`, `beach_umbrella`, `pizza`, `checkmark_line_3`, `basketball`, `face_smiling`, `dog`, `dollarsign`, `smartphone`, `person_2`, `chart_line_uptrend_xyaxis_in_square`, `laboratory_flask`, `telescope`, `book`, `document`, `sparkles`, `video`, `paintbrush`, `puzzlepiece_extension`, `clock`, `pills`, `birthday_cake`, `stethoscope`, `apple`

- Click the icon beside the project name: icon grid with search (search on web/desktop only), colours below. Web saves at once.
- Icon and colour are shared with all collaborators.
- Unknown icon name: show `#`, and do not overwrite the stored value.

### 1.4 Actions and exact behaviour

| Action | Behaviour |
|---|---|
| Create | `+` beside My Projects or the team. Switch at the top: Blank or Template. |
| Create several | Pasting several lines into the name field creates one project per line. |
| Nest | Drag right/left. Personal projects only, 3 levels. |
| Reorder | Drag personal projects freely in the sidebar or on the My Projects page. Team projects: Manual (admins only), A-Z or Z-A (everybody). No sort by creation or change date. |
| Copy link | Every project, section, task and view has a link. `Cmd/Ctrl+Shift+C` copies the link of the current view. |
| Duplicate | One project at a time. New name starts with `Copy of`. See table below. |
| Archive | Removes the project and all descendants from active lists after confirmation. The confirmation lists the affected sub-projects. |
| Find archived | My Projects or team page, toggle "Archived projects only". |
| Unarchive | Restores tasks, comments, reminders, attachments and assignments. Ancestors are **not** restored: the project comes back alone, as a root project at the end of the list. |
| Archive shared personal project | Only for the acting person ("Archive for me"). Team project: for everybody. |
| Delete personal | Deletes project, descendants, sections and tasks after confirmation. No undo; recovery only through a backup. |
| Delete team project | Must be archived first. Admins and the project creator only. |
| Shared personal project | The menu shows Leave instead of Delete. |
| Move to team | Choose workspace, access and folder. A parent with children becomes a folder with the parent's name, holding all of them side by side. Outside collaborators become guests. |
| Move out of team | Admins only (API: original creator who is still admin). Never directly between two teams. |

What duplicating copies:

| Included | Not included |
|---|---|
| Name, colour, description | Reminders |
| Layout, sorting, grouping, filtering | Completed tasks, archived sections |
| Active sections, tasks, sub-tasks | Task and project comments |
| Dates, priorities, labels | Favourite state, sharing, sub-projects |

Tasks from archived projects do not appear in Today, Upcoming, filters or search.

### 1.5 View-only and public projects

- **Public project** (experimental): Share > Access > Public. Anyone with the link can view it without an account. Only verified users can publish; for team projects only admins. Personal projects can also be public.
- **Frozen project**: view-only because a plan limit is exceeded. Self-hosted: probably not needed.
- On view-only projects, task-adding controls are disabled, including clicks on empty calendar slots.
- **Restricted project** (team): invited people only. Personal projects are always private until shared. Sharing a parent does not share its sub-projects.

Sources: HELP`/features/introduction-to-projects-TLTjNftLM`, `/features/create-a-sub-project-in-todoist-aTA15C70`, `/features/change-a-project-icon-in-todoist-VSKF7mASE`, `/product-updates/create-a-public-project-in-todoist-ujXTfcIiT`, `/teams/create-a-restricted-project-in-todoist-Z3xRrlNLc`, `/teams/move-a-personal-project-to-your-team-B2boCmG9C`, `/teams/move-a-team-project-to-your-personal-projects-Kw3GqRNlC`, API, CHANGELOG

## 2. Folders

- Team workspaces only, on every plan. Not available for personal projects.
- One level: folders contain projects, never folders.
- Create: name plus optional "Include projects" multi-select. Edit and delete through the folder menu (admins and members).
- Deleting a folder moves its projects back to the project list; nothing is lost.
- Move into folder: project menu > Project actions > Move into folder; several projects at once are possible on the web.
- A-Z / Z-A / Manual applies to projects inside folders too. Folder and project order share one ordering scope (`default_order_key`).
- `CONFLICT`: the folder article says folders cannot be moved. The API, the keyboard article and the 2025 release notes say admins can reorder folders when sorting is Manual.
- A project whose folder no longer exists is shown at the top level.
- Query: `##Folder name` returns tasks of all projects in the folder.

Sources: HELP`/teams/use-folders-to-organize-team-projects-uoElGQdbb`, `/features/move-tasks-with-the-keyboard-in-todoist-rEqeMsjMH`, API, CHANGELOG

## 3. Sections

- Up to 20 per project, one level. The Inbox can have sections.
- Fields: `name`, `description` (one-line preview, all plans), `order_key`, `is_collapsed`, `is_archived`, `archived_at`.
- Sections cannot carry labels, priorities or comments.

| Action | Behaviour |
|---|---|
| Add | Project menu, hover line between tasks (list), end of board, `S`. Not offered while grouping is active, nor in the calendar layout. |
| Collapse | State is stored on the section and shared by list and board. Board: narrow strip with name and task count; dropping a task on the strip appends it to the section. Board collapse is web/desktop only. |
| Cannot collapse | "No Section" column; columns made by grouping. |
| Move inside project | Drag. |
| Move to other project | Menu > Move to. Team sections only within the same team. |
| Duplicate | Copy of the section with its tasks, name starts with `Copy of`. |
| Copy link | Opening it scrolls to the section. |
| Archive | Section and all its tasks go to the archive; the tasks count as completed. |
| Find archived | Display > Completed tasks on: archived sections appear greyed out. |
| Unarchive | The section returns, but its tasks **stay completed**. |
| Uncomplete a task in an archived section | API: ancestors and section are reinstated, placed at the end. |
| Delete | Deletes active **and completed** tasks permanently. |

- Collapse/expand all sections, tasks and folders: `Ctrl+Alt+0` / `Cmd+Option+0`; only without sorting or grouping. The changelog of 2026-10-01 adds `Ctrl+Alt+T` / `Cmd+Option+T`.

Sources: HELP`/features/introduction-to-sections-rOrK0aEn`, `/features/use-the-board-layout-in-todoist-AiAVsyEI`, API, CHANGELOG

## 4. Inbox, Today, Upcoming, Assigned

### 4.1 Inbox

- Default target of each task without a project. Supports sections, sharing options are not documented (`UNVERIFIED`).
- Always grey, never shows calendar events.
- In filter queries the name is localised: `#Inbox`, German `#Eingang`.

### 4.2 Today

- Contents: overdue tasks plus tasks dated today, from all active projects, plus events of connected calendars.
- `CONFLICT`: the Today article says only tasks with a date appear. The changelog (2026-05-28, 2026-11-05) and the sort article treat deadline-only tasks as belonging to Today or Overdue. Suggested rule (`UNVERIFIED`): use the date; if there is none, use the deadline. This is the same rule as `due` in filters.
- "Overdue" is a separate group at the top with a Reschedule button that moves all overdue tasks to one date. Overdue tasks cannot be sorted by hand.
- List layout without sorting or grouping: dragging a task to the bottom postpones it to tomorrow.
- Layouts: list, board, table, calendar (one day). A parent and its sub-task both dated today appear as two entries.
- iOS also shows a summary under the title, for example task count and total duration.
- Today cannot be edited as a filter query.

### 4.3 Upcoming

- Contents: tasks by day, up to two years ahead, plus overdue tasks and calendar events.
- Web: previous/next week arrows, Today button, week strip as date picker. Mobile: week strip, swipe, month title opens a date picker.
- List: one heading per day. Board: one column per day. Drag a task to another day to reschedule it. Board is not available in Upcoming on iOS and Android.
- Add task under a day pre-fills the date.
- Recurring tasks: list and board show the next occurrence only; the calendar can show all with "Future occurrences".
- Shortcuts: `Shift+→` / `Shift+←` next/previous week, `T` or `Shift+Alt+Y` today.

### 4.4 Assigned (iOS and iPadOS)

- Open tasks assigned to me in shared projects, grouped by project; default board. Has its own stored view options (`assigned_to_me`).

Sources: HELP`/get-started/use-the-inbox-in-todoist-HwHvYErS`, `/get-started/plan-your-day-with-the-today-view-UVUXaiSs`, `/get-started/plan-your-week-with-the-upcoming-view-OKOg1mR8`, `/features/introduction-to-the-assigned-tab-rEO2vUHwD`, CHANGELOG

## 5. Labels

| | Personal | Shared |
|---|---|---|
| Origin | created by the user | came with a task in a shared project and no personal label has that exact name |
| Storage | own object (`id`, `name`, `color`, `order_key`, `is_favorite`) | only a string in the task's `labels` array |
| Colour | any of the 20 | always grey |
| Lifetime | until deleted | only while an active task uses it |
| Rename / delete | by the owner | by any project member; affects all active tasks with that label |
| Convert | to shared: delete with `cascade: none` | "Move to personal labels" |

- Tasks store label **names**, not IDs. Renaming a personal label must therefore update tasks.
- Deleting a personal label with `cascade: all` (default) removes it from all tasks, also in shared projects.
- Deleted labels stay on completed tasks. Uncompleting such a task recreates the label.
- Names are case- and accent-sensitive: `Home` and `Homé` are different labels.
- Special characters such as `@ , " ( ) | & !` are allowed in names.
- Creating a label while typing: `@name` in Quick Add, then confirm "Create".
- Opening a label shows all its active tasks; favourites and all layouts are supported.

### Label symbol: `@` or `%`

`CONFLICT`. Both language versions of the filter article are dated 2026-12-16:

- English: `@` is the label symbol. `%` is not mentioned.
- German and French: `%` is the symbol; the German page says `@` still works, also in saved filters, but should be retired around the end of 2026.
- The changelog of 2026-08-20 says Quick Add on all platforms also accepts `%`.

Recommendation for Dump.it: accept both permanently, in Quick Add and in filters.

Sources: HELP`/features/introduction-to-labels-dSo2eE`, HELP and DE`/features/introduction-to-filters-V98wIH`, API, CHANGELOG

## 6. "Filters & Labels" view

- One page. Groups: personal filters, team filters per workspace, personal labels, shared labels. Each group has its own `+`, except shared labels.
- Row actions: open, edit (pencil), favourite (heart), menu, drag to reorder. Shared labels: rename, delete, move to personal.
- Android has "Manage filters" and "Manage labels"; labels can be deleted in bulk there.
- Can be hidden from the sidebar; still reachable with `Ctrl/Cmd+K` or `G` then `V`.

Filter object: `name`, `query`, `description` (Markdown), `color`, `order_key`, `is_favorite`, `is_frozen`.

- The description is shown between the filter name and its results.
- **Team filters** belong to a workspace and sync to everyone. Favourite state is per user. Results differ per person because only projects the person has joined are searched. A new team filter goes to the top of the list, a personal one to the bottom.
- **Filter Assist**: text in English or Spanish is turned into a query by AI. Optional for a clone.
- Invalid queries must show an error, not an empty result. The API error names the unrecognised part (`INVALID_SEARCH_QUERY`, `unrecognized_token`).

Sources: HELP`/features/introduction-to-filters-V98wIH`, `/teams/use-team-filters-with-your-team-P4qR3cwjH`, API, CHANGELOG

## 7. Filter query language

### 7.1 General rules

1. Queries match active tasks only, in projects the user has joined. Completed tasks can never be queried.
2. Keywords are read in the **app language**. After a language change old filters stop working and must be rewritten.
3. Renaming a project breaks filters that name it. (Dump.it could store IDs or rewrite queries; that would be better than the original.)
4. Results are calculated on opening. Relative times do not add tasks while the view is open; pull to refresh or reopen.
5. The same syntax works in search. The Display menu uses pickers, not queries.
6. Keywords are written in mixed case in the official examples (`today`, `Today`, `No priority`, `P1`), so matching is case-insensitive. Whether project and label names are matched case-insensitively is `UNVERIFIED`; an official example uses `##work` for a project named Work.
7. The REST endpoint `GET /tasks/filter` takes `query` (1 to 1024 characters) and `lang`, and does **not** support the comma.

### 7.2 Operators

| Symbol | Meaning | Example | Result |
|---|---|---|---|
| `\|` | OR | `today \| overdue` | tasks of either kind |
| `&` | AND | `today & p1` | tasks matching both |
| `!` | NOT | `!subtask` | parent tasks only |
| `( )` | group, evaluated first | `(today \| overdue) & #Work` | Work tasks due today or overdue |
| `,` | separate lists in one view | `p1 & overdue, p4 & today` | two lists, one below the other |
| `\` | treat next character literally | `#One \& Two`, `#Shopping\ list` | project names containing `&` or a space |
| `*` | wildcard | `@home*` | labels beginning with "home" |
| `@` / `%` | label | `@email` | see section 5 |
| `#` | project | `#Work` | that project only |
| `##` | project with sub-projects, or folder | `##Work` | Work and everything below |
| `/` | section, across all projects | `/Meetings` | sections of that name anywhere |

- Spaces around operators are optional; official examples use both forms.
- Names with spaces also appear **unescaped** in official examples: `##Design team`, `#Welcome *`, `workspace: My projects`. The parser must accept both: read a name up to the next unescaped operator, then trim.
- Operator precedence without parentheses is `UNVERIFIED`. Suggestion: `!`, then `&`, then `|`, then `,`.
- Whether a task that matches two comma lists is shown twice is `UNVERIFIED`. Suggestion: yes, the lists are independent.
- The comma shortcut inside a date (`date: yesterday, today`) means: list 1 = `date: yesterday`, list 2 = `today`.
- Heading of each list: its query text; date queries show date headings (changelog 2026-08-20, iOS).

### 7.3 Date fields: `date`, `deadline`, `due`

| Prefix | Looks at |
|---|---|
| `date` | only the scheduled date |
| `deadline` | only the deadline |
| `due`, or a bare date such as `today` | the date; if the task has none, the deadline |

A task with date tomorrow and deadline today is therefore **not** found by `today`, but is found by `deadline: today`.

Each prefix has the forms `x: <when>`, `x before: <when>`, `x after: <when>`. `before` and `after` exclude the named day, as the official example for "next 7 days" shows: `deadline after: yesterday & deadline before: in 7 days`.

| Query | Result |
|---|---|
| `Jan 3`, `date: Jan 3`, `due: Jan 3` | on 3 January |
| `date before: May 5`, `date before: 5/5` | before 5 May, overdue included |
| `date after: May 5` | after 5 May |
| `date before: +4 hours` | within four hours, plus all overdue |
| `date before: +30 minutes`, `due before: in 1 minute` | same with minutes; seconds are not supported |
| `date before: next week` | before the day set under Settings > General > Next week |
| `date before: sat` | current working week, plus overdue |
| `(date: next week \| date after: next week) & date before: 1 week after next week` | next week |
| `date before: first day` | current calendar month, plus overdue ("first day" = first of next month) |
| `date: today & date before: today at 2pm` | today before 14:00 |
| `date: yesterday, today` | two lists |
| `no date` / `!no date` | without / with a date |
| `no time` | has a date but no time |
| `!no date & !no time` | has date and time |
| `overdue`, `over due`, `od` | overdue |
| `overdue & !no time, date: today & !no time` | two lists, timed tasks only |
| `5 days`, `next 5 days` | due within the next 5 days |
| `-3 days` | in the past 3 days |
| `7 days & @waiting` | next 7 days with label |
| `recurring` / `!recurring` | recurring / everything else, undated included |
| `no time & !recurring` | dated, untimed, not recurring |
| `no deadline` / `!no deadline` | without / with a deadline |
| `deadline: today` | deadline today |
| `deadline before: today` | deadline passed |
| `no date & no deadline` | neither |
| `(due after: sunday & due before: 8 days after sunday)` | the week after the coming Sunday |

Accepted ways to write a date: `10/5/2022`, `Oct 5th 2022`, the same with a time (`10/5/2022 5pm`), `today`, `tomorrow`, `yesterday`, `3 days`, `-3 days`, weekday names and short forms, `next week`, `first day`, `in 7 days`, `+4 weeks`, `+4 hours`, `1 week after next week`, `8 days after sunday`, `today at 2pm`.

Edge cases:

- `date after:` / `due after:` with a time must not return tasks without a time (fixed in Todoist on 2026-04-09).
- Tasks overdue by hours only: the search article says `overdue` looks at dates only, so a task from earlier today is not overdue. The filter article is silent. Suggestion: follow the search article.
- Whether `5 days` includes today is `UNVERIFIED`. Suggestion: today plus the following days, N days in total, without overdue tasks.
- `5/5` follows day/month order of the account setting: `UNVERIFIED`.
- All dates are evaluated in the user's time zone; week-based ones use the settings Week start, Next week and Weekend.

### 7.4 Text, structure, priority, labels

| Query | Result |
|---|---|
| `search: Meeting` | word in the task |
| `search: Meeting \| search: Work` | either word |
| `search: send email` | **all** words, in any order |
| `search: http` | tasks with web links |
| `search: sky*` | wildcard (documented for search) |
| `subtask` / `!subtask` | sub-tasks / parent tasks |
| `p1`, `p2`, `p3`, `p4` | by priority |
| `No priority` | same as `p4`; works in filters, not in Quick Add |
| `priority 1` | appears in API examples only; treat as an alias of `p1` |
| `@email` | label |
| `no labels` | without any label |
| `@home*` | labels starting with "home" |
| `view all`, `All` | every active task |
| `uncompletable` | tasks without a checkbox |

- `search:` with a lone `*` is taken as a literal character, and other words still count (`search: * milk`; changelog 2026-04-30 and 2026-11-12, iOS).
- Whether `search:` also covers descriptions is `UNVERIFIED`; the search article lists descriptions as a search result type.

### 7.5 Projects, sections, workspaces

| Query | Result |
|---|---|
| `#Work` | project without its sub-projects |
| `##Work` | project with sub-projects |
| `##School & !#Science` | School tree without Science |
| `##Design team` | all projects in the folder |
| `#*Work` | projects ending in "work" (Artwork, Network, Work) |
| `#Welcome *` | `*` stands in for an emoji in the name |
| `/Meetings` | sections of that name in all projects |
| `#Work & /Meetings` | that section in Work |
| `/*Work*` | sections containing "Work" |
| `!/*` | tasks outside any section |
| `!/* & !#Inbox` | the same without the Inbox |
| `workspace: My projects` | personal area |
| `(workspace: Doist \| workspace: Halist)` | two workspaces |
| `#Inbox & no date, All & !#Inbox & !no date` | two lists |

`CONFLICT` for `/Bills`: the search article says it finds sections whose name *contains* "Bills" ("Household Bills"). The filter article says "named Meetings" and offers `/*Work*` for "contains". Suggestion: exact match unless a wildcard is used.

### 7.6 Creation, people

| Query | Result |
|---|---|
| `created: Jan 3 2023`, `created: today` | created on that day |
| `created before: -365 days` | created more than 365 days ago |
| `created after: -365 days` | created in the last 365 days |
| `added by: me`, `added by: Becky` | creator |
| `assigned to: me` | assigned to me |
| `assigned to: others` | assigned to anybody else |
| `assigned to: Steve Gray` | full Todoist name or e-mail address |
| `assigned to: m* smith` | wildcard in names |
| `assigned by: me`, `assigned by: Steve Gray` | who assigned it |
| `assigned` / `!assigned` | has / has no assignee |
| `!assigned to: others` | mine and unassigned |
| `shared` | tasks in shared projects |
| `shared & !assigned` | nobody responsible yet |
| `assigned to: Steve Gray, assigned to: John` | one list per person |

Partial names without a wildcard find nothing, according to the search article. The filter article, however, uses first names alone (`assigned to: Becky`). Suggestion: match the full name, e-mail address, or an unambiguous first name.

### 7.7 Explicitly unsupported

`assigned to: nobody` (use `!assigned`), `this week`, comments (existence or content), completed tasks, duration. Anything not listed in the article is unsupported.

### 7.8 German keywords

From the official German article. Dates also follow German natural language.

| English | German | | English | German |
|---|---|---|---|---|
| `today` | `heute` | | `created:` | `erstellt:` |
| `tomorrow` | `morgen` | | `created before:` | `erstellt vor:` |
| `yesterday` | `gestern` | | `created after:` | `erstellt nach:` |
| `overdue` | `überfällig` | | `added by:` | `hinzugefügt von:` |
| `date:` | `Datum:` | | `assigned to:` | `zugewiesen an:` |
| `date before:` | `Datum vor:` | | `assigned by:` | `zugewiesen von:` |
| `date after:` | `Datum nach:` | | `assigned` | `zugewiesen` |
| `due:` | `fällig:` | | `me` (to / by) | `mich` / `mir` |
| `due before:` | `fällig vor:` | | `others` | `andere` |
| `due after:` | `fällig nach:` | | `shared` | `geteilt` |
| `deadline:` | `Deadline:` | | `search:` | `Suche:` |
| `deadline before:` | `Deadline vor:` | | `subtask` | `Unteraufgabe` |
| `deadline after:` | `Deadline nach:` | | `No priority` | `Keine Priorität` |
| `no date` | `kein Datum` | | `p1` to `p4` | `p1` to `p4` |
| `no deadline` | `keine Deadline` | | `no labels` | `Keine Etiketten` |
| `no time` | `keine Zeit` | | `view all` | `alle anzeigen` |
| `recurring` | `wiederkehrend` | | `All` | `Alle` |
| `next week` | `nächste Woche` | | `uncompletable` | `unerledigbar` |
| `first day` | `erster Tag` | | `workspace:` | `Workspace:` |
| `5 days` | `5 Tage` | | `#Inbox` | `#Eingang` |
| `next 5 days` | `in den nächsten 5 Tagen` | | `+4 hours` | `+4 Stunden` |

- Also used on the German page: `überfällige`, `kein Fälligkeitsdatum`, `P1`.
- German examples: `heute um 14 Uhr`, `1 Woche nach nächste Woche`, `8 Tage nach Sonntag`, `-365 Tagen`, `in 7 Tagen`, `Sa`, `3. Januar 2023`, `05.10.2022 17 Uhr`.
- German minutes (`+30 Minuten`) are missing on the German page: `UNVERIFIED`.
- Recommendation: accept the English keywords in every language as a fallback, and store the query language with the filter. Then a language change breaks nothing.

Example, English and German:

| English | German |
|---|---|
| `(today \| overdue) & #Work` | `(heute \| überfällig) & #Arbeit` |
| `shared & !assigned` | `geteilt & !zugewiesen` |
| `created before: -30 days` | `erstellt vor: -30 Tagen` |
| `#Homework & tomorrow & !@languages` | `#Hausaufgaben & morgen & !%Sprachen` |

### 7.9 Parser sketch for Dump.it (own proposal, not from Todoist)

```
query   := list ("," list)*
list    := and ("|" and)*
and     := not ("&" not)*
not     := "!" not | "(" list ")" | term
term    := field | symbolName | keyword | dateExpr
field   := prefix ":" value          ; longest prefix wins ("date before" before "date")
value   := chars up to an unescaped operator, trimmed
symbolName := ("##" | "#" | "/" | "@" | "%") value
```

Test at least: escaped `\&` and `\ `, `##` before `#`, `!/*`, `date before: today at 2pm`, a bare date, an unknown token (error with the token), empty list between commas (error).

Sources: HELP and DE`/features/introduction-to-filters-V98wIH`, HELP`/features/introduction-to-search-fAfiDSAp`, `/teams/manage-team-tasks-in-todoist-S99543QzY`, `https://www.todoist.com/inspiration/todoist-filters`, API, CHANGELOG

## 8. Layouts

| Layout | Where | Plan | Platforms |
|---|---|---|---|
| List | everywhere | all | all |
| Board | everywhere (Upcoming: web/desktop only) | all | all |
| Table | everywhere | Pro, Business | web, desktop. `CONFLICT`: help says not on mobile (shown as list); changelog 2026-11-19 adds it to Android |
| Calendar: day | Today | Pro, Business | all |
| Calendar: week, 3 days, month | projects, filters, labels, Upcoming | Pro, Business | web/desktop: Week, 3 days, Month. iOS: Agenda, Week (3 days portrait, 7 landscape). Android: Agenda, 3-day or Week |

`Shift+V` cycles layouts. The layout choice syncs across devices.

### 8.1 List

Sections as headings, sub-tasks indented and collapsible. In flat views (Today, Upcoming, filters, labels, search, grouped projects) sub-tasks can be expanded inline since 2026-10-15; the expanded state is remembered.

### 8.2 Board

- Projects: one column per section, tasks without a section in "No Section" first. With grouping: one column per group.
- Drag tasks between columns, several at once if selected. Drag columns to reorder sections.
- Adding a task in a grouped column pre-fills that column's value (date, priority, label and so on).
- "Add task above / below" in the task menu; not while sorted or view-only.
- `CONFLICT`: the board article says a layout change applies to everybody in the project. The customise article and the 2025 release notes say personal view changes stay personal until "Save for everyone". Follow the newer model, section 9.3.

| Sub-tasks on cards | Project board | Today, Upcoming, label, filter board |
|---|---|---|
| Default | expanded | collapsed |
| State | stored on the task, shared with list | only this view |
| Collapse/expand all | works | does not work |
| Completed sub-tasks | shown when Completed tasks is on | help: never (`CONFLICT`: changelog 2026-10-15 says yes for list view) |

Sub-tasks cannot be dragged on the board. A sub-task matching the view also appears as its own card.

### 8.3 Table

- One row per task. Columns: Task (always), Assignee, Created by, Created, Date, Deadline, Priority, Project (not in projects), Labels.
- Display > Columns shows/hides columns; under Task details: Comments, Description (off by default), Reminders, Sub-tasks.
- Drag headers to reorder columns. Column widths are stored too (API `property_settings`).
- Click a header for filter and sort; a dot marks a filtered column. No sorting by Created by or Labels.
- Click a cell to edit that value; click the row to open the task.

### 8.4 Calendar

| Function | Behaviour |
|---|---|
| Create | Click a day or slot. Press and hold an empty slot, drag, then type. |
| Reschedule | Drag to another day or time. Holding at the edge pages to the next week or month. |
| Time-block | Drag an all-day or listed task into a slot: gets time and duration. |
| Duration | Drag the lower edge. |
| Several tasks | `Ctrl/Cmd`+click or `Shift` for a range, then drag one: all move to that day and **keep their own times**. Also onto a sidebar project or the No date list. |
| All-day section | tasks without a time, deadline chips, completed tasks |
| Deadlines | shown as chips; cannot be selected or moved |
| Future occurrences | Display toggle; default shows only the next occurrence |
| Past occurrences | shown with Completed tasks on; opening one opens the current task; cannot be uncompleted |
| Month overflow | "+N more", tasks can be dragged out of the list |
| Colouring | Priority (default), Label or Project. In Inbox and projects only Priority or Label. Not in Agenda. |
| Week start | General settings |
| Sorting/grouping | not available |
| External events | Google/Outlook events, read-only, only in Today and Upcoming |

**Two different side panels:**

1. **No date** (projects; button top right): tasks of the project without a date. Drag into the calendar to schedule. Drop a task on the panel to remove its date.
2. **Plan** (Today and Upcoming, web/desktop): overdue, all-day, time-blocked tasks, and undated tasks with a deadline within 7 days. Drag to schedule. Can be narrowed by project or label (since 2026-09-10).

Keyboard move: `Shift+Space` picks up, arrows move (15 minutes, with `Shift` 1 hour; month view: up/down one week), `Space` drops, `Esc` cancels.

Sources: HELP`/features/customize-views-in-todoist-AoHhBxFdZ`, `/features/use-the-list-layout-in-todoist-AMAhHMVRH`, `/features/use-the-board-layout-in-todoist-AiAVsyEI`, `/features/use-the-table-layout-in-todoist-WHCRjI3af`, `/features/use-the-calendar-layout-in-todoist-lPHRQTu0o`, `/get-started/plan-your-week-with-the-upcoming-view-OKOg1mR8`, `/features/move-tasks-with-the-keyboard-in-todoist-rEqeMsjMH`, CHANGELOG

## 9. Display options

### 9.1 Values

| Option | UI and API values |
|---|---|
| Layout | `list`, `board`, `calendar`, `table` |
| Calendar settings | `layout` `WEEK`/`MONTH`; `visible_day_count` 1, 3, 7; `color` `PRIORITY`/`LABEL`/`PROJECT` |
| Completed tasks | on/off |
| Group by | None, `assignee`, `added_date`, `due_date`, `deadline`, `label`, `priority`, `project`, `workspace` |
| Sort by | `manual` or default/Smart, `alphabetically`, `assignee`, `added_date`, `due_date`, `deadline`, `label`, `priority`, `project`, `workspace` |
| Direction | `asc`, `desc`; hidden while sorting is manual/default |
| Filter by | Assignee (me, a person, nobody; also "me and unassigned"), Date, Deadline, Priority, Label, Workspace |

- Group by assignee only makes sense in shared projects; group by project or workspace only in views covering several projects.
- In Today and Upcoming there is no Date filter in the table layout.
- Several filters combine with AND.
- `Reset all` clears sort, group and filter; Undo restores them.
- A filtered project keeps matching sub-tasks under their parents and hides unrelated ones.
- Sort shortcuts: `D` date, `P` priority, `N` name, `R` assignee.

### 9.2 Sorting rules

| View | Default order |
|---|---|
| Today, Upcoming ("Smart") | date and time (or deadline if undated) → priority → deadline → manual order → creation time |
| Label | priority → date and time → deadline → project order → order within project |
| Filter without date query | same as label |
| Filter with date query | same as Today |
| Project | manual order, within each section; new tasks at the end |

- Direction affects only the first criterion; the rest keep their default. Default is ascending, except priority: p1 to p4.
- Sort by date ascending puts undated tasks last; descending puts them first.
- Sorting works inside each section, never across sections.
- Name sorting ignores special characters such as å, ä, ö and logographs.
- **Manual** exists only in projects, Today and Upcoming. Filter and label views cannot be ordered by hand.
- In Smart order, a task can only be dragged among tasks with the same time and priority. Switch to Manual for free order.
- Today/Upcoming keep a personal order separate from the project order: API scope `day`, one key space per user, not shared.
- While grouped, tasks cannot be reordered, and the project's sections are not shown.
- In a grouped list, sub-tasks leave their parent and go to the group matching their own values.
- "Reschedule" for overdue tasks appears in filters and labels only when grouped by Date.
- Sub-tasks are sorted along with tasks; the task's detail view always shows their manual order.

### 9.3 Personal options and project default

- Options are stored per user and per view (`today`, `upcoming`, `assigned_to_me`, `project`, `label`, `filter`, `workspace_filter`) and sync across devices.
- Shared project: "Save for everyone" stores the project default. An orange dot on Display means the personal view differs from it. "Save for everyone" or "Reset all" removes the dot. Guests cannot save defaults; the API requires project admin rights.

### 9.4 Completed tasks

| View | Where they appear |
|---|---|
| Project | at the end of the section or parent |
| Today, Upcoming | end of the list; in the calendar in All day. Web needs Experimental features on; Upcoming is web/desktop only |
| Completed recurring occurrences | Today and Upcoming in any layout; projects only in calendar; filters/labels in calendar on web/desktop |
| Filter, label (list, board) | not available |
| Reporting | everything; Beginner plan 7 days |

Restore: uncomplete in the project. It returns at the end of its parent. Bulk delete only through selection; completed tasks load in batches.

Sources: HELP`/features/customize-views-in-todoist-AoHhBxFdZ`, `/features/sort-or-group-tasks-in-todoist-WFWD0hrb`, `/features/default-sorting-order-in-todoist-mqmgerY7`, `/features/view-completed-tasks-in-todoist-J19h2s`, API, CHANGELOG

## 10. Search, Quick Find and command menu

| Entry | Shortcut |
|---|---|
| Search | `/` or `F` |
| Quick Find / command menu | `Ctrl+K` / `Cmd+K` |
| Shortcut overview | `?` |

**Search**

- Before typing: recent searches (up to five; remove one or all) and recently viewed tasks, projects and views.
- Result groups: Top, Tasks, Task descriptions, Folders, Projects, Sections, Comments, Labels, Filters. iPhone help does not list Filters.
- Filter queries work directly (`p3`, `today & #Work`); normal text matches follow below them.
- `*` for partial words: `search: sky*`.
- "Search completed tasks" is an extra button at the end. Then both kinds are listed, active first. Completed search needs whole words, checks name and description only, not labels. It is not offered when the text is a query such as `@label`.
- Archived projects and their tasks are never found.
- Task results are ordered by priority and project order; comments are grouped by project.

**Command menu**

- Opens any view, also hidden ones, and lists actions with their shortcuts. "Collapse/expand view" is one documented action.
- Finds a task by ID or pasted link.
- A complete official command list was not found: `UNVERIFIED`. Suggestion: offer every action that has a shortcut.

**Navigation shortcuts:** `G` then `I` Inbox, `T` Today, `U` Upcoming, `P` project, `L` label, `/` section, `V` Filters & Labels, `A` Reporting, `H` home. `O` then `S` settings, `T` theme, `P` productivity, `N` notifications, `H` help, `U` profile menu. `M` sidebar.

**URL schemes** (desktop): `todoist://inbox`, `today`, `upcoming`, `project?id=`, `task?id=`, `filters-labels`, `filter?id=`, `label?id=`, `search?query=`, `projects`, `templates`, `notifications`, `openquickadd?content=&description=`.

Sources: HELP`/features/introduction-to-search-fAfiDSAp`, `/features/use-keyboard-shortcuts-in-todoist-Wyovn2`, `https://www.todoist.com/inspiration/todoist-command-menu-keyboard-shortcuts`, API, CHANGELOG

## 11. Templates

### 11.1 Gallery

- Sources: Todoist suggestions, My Templates, one page per team workspace. Search covers all three.
- Two types: **project** templates (77 public ones on 2026-12-25) and **setup** templates (19), which create several projects, labels and filters at once.
- Public category IDs: `popular`, `personal`, `work`, `setups`, `user-setups`, `kanban-board`, `calendar`, `marketing-sales`, `productivity-methods`, `new-year-goals`, `education`, `creators`, `creative`, `management`, `design-product`, `development`, `support`.
- Dump.it must write its own template texts; Todoist's are their content.

### 11.2 Use

| Entry | Result |
|---|---|
| `+` > Browse templates > Use | new project in My Projects or the team |
| Add project > Template | the same, with name and details editable first; layout and sections come from the template |
| Project menu > Apply a template > Import to project | adds the template's tasks and sections to an existing project |

A project created from a template has no further link to it. A team template can only be used in its own team.

### 11.3 Create, edit, share

- Save as template (project menu), blank template (at least one task or section), CSV upload, or through an AI assistant (MCP).
- Two descriptions: "About this template" (required, shown in the gallery, API: 1000 characters) and "Project description" (optional, copied into new projects).
- Further fields: name, colour, access (Private or team), layout.
- Direct editing on web/desktop: tasks, sections, dates, priorities, labels, comments, attachments; "Save as new template" keeps the original. Not on mobile.
- Dates can be kept relative ("in 3 days"), so they are calculated at the time of use.
- Team templates: creator and admins can edit or delete; members can use; guests cannot open. Only the creator changes access. Personal templates lose assignees.
- The link to a template does not make it public.

Sources: HELP`/features/introduction-to-templates-in-todoist-uofJ8i40M`, `/features/use-todoist-setup-templates-bL0Jkmbwo`, API, `https://api.todoist.com/api/v1/templates?template_type=all`

## 12. CSV import and export

Project menu > Import & export, web and desktop. UTF-8, comma-separated. Importing adds to the open project; there is no undo. More than 300 task rows: import fails. A wrong format leaves the project unchanged and shows an error.

### 12.1 Columns

The article documents this set; the actual current header is in 12.2.

| Column | Values | Empty means |
|---|---|---|
| `TYPE` | `task`, `section`, `note`, lowercase, case-sensitive. Files also contain `meta`. | separator row |
| `CONTENT` | task name (labels as `@label` in the text), section name or comment text | |
| `DESCRIPTION` | description of task or section; in the `meta` row, of the project | none |
| `PRIORITY` | `1` = p1 (highest) to `4` = p4 | help says **p1** |
| `INDENT` | `1` = top level, `2` = sub-task, up to `4` | `1` |
| `AUTHOR` | `Name (user ID)` | importing user |
| `RESPONSIBLE` | `Name (user ID)` | nobody |
| `DATE` | natural language, recurring allowed: `every Friday`, `in 28 days at 16:30` | no date |
| `DATE_LANG` | language code | |
| `TIMEZONE` | IANA name, e.g. `Europe/Paris` | detected |
| `DURATION` | number of minutes | none |
| `DURATION_UNIT` | `minute` or `None` | |
| `DEADLINE` | date | none |
| `DEADLINE_LANG` | language code | |
| `IS_COLLAPSED` | `TRUE` / `FALSE`, sections only; real files contain `True` / `False` | expanded |
| `meta` | documented as a column with the value `view_style=board` | list |

Language codes: `cs` (documented for deadlines only), `da`, `de`, `en`, `es`, `fi`, `fr`, `it`, `ja`, `ko`, `nb`, `nl`, `pl`, `pt_BR`, `ru`, `sv`, `zh_CN`, `zh_TW`.

**Warning, priority numbers:** CSV `1` = p1, but in the API `4` = p1. Importing an empty priority as p1 is surprising; Dump.it should use p4 unless full compatibility is wanted.

### 12.2 Real files (three public template files, read on 2026-12-25)

Newest header, 20 columns, with **undocumented** ones (`ICON`, `REMINDER_*`):

```
TYPE,CONTENT,DESCRIPTION,ICON,IS_COLLAPSED,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,DEADLINE,DEADLINE_LANG,REMINDER_TYPE,REMINDER_OFFSET,REMINDER_DATE,REMINDER_DATE_LANG
```

Older headers:

```
TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT
TYPE,CONTENT,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE
```

- `meta` is a **row**, not a column: `TYPE` = `meta`, `CONTENT` = `view_style=list` (or `calendar`), `DESCRIPTION` = project description. It is the first row after the header, or missing.
- Blank rows separate sections. Some files begin with a byte order mark.
- The column set differs by age, so the importer must map by header name, ignore unknown columns, skip blank rows and strip a BOM.
- The values of `ICON` and `REMINDER_*` are `UNVERIFIED`: these cells were empty in the files read. Names suggest the icon names of 1.3 and the API reminder fields.
- How several `meta` settings, comments with attachments, and grouping or sorting are written is `UNVERIFIED`. A real export from the user's own account would settle this.

### 12.3 What an export contains

- Included: tasks, sections, descriptions, dates, times, comments, attachments (as links).
- Missing: completed tasks; the start date of a recurrence (`every year starting January 31` becomes `every year`).
- API: `GET /templates/file?project_id=` returns the CSV, option `use_relative_dates` (default `true`).
- The Google Sheets extension can export completed tasks, but without labels, deadlines, comments, attachments and reminders.

### 12.4 Personal data export

A ZIP with JSON files, only on request through support; the link is valid for 7 days. Dump.it can offer this as a direct download.

Sources: ACC`/security/import-or-export-a-project-as-a-csv-file-in-todoist-YC8YvN`, HELP`/get-started/open-the-files-in-your-todoist-data-export-b47s6GboN`, `/integrations/use-the-export-to-google-sheets-extension-with-todoist-A0r79pnM5`, API, template files on `d1aspxi4rjqbaz.cloudfront.net` (Jan to Plan, Appointments, Employee Onboarding)

## 13. Backups

- Paid plans. Created at midnight in the user's time zone on days with changes. The 21 newest are kept.
- Manual "Create backup" button in Settings > Backups.
- Format: ZIP with one CSV per active project.
- Included: active projects and tasks, dates, descriptions, durations, deadlines, recurrences (without start date), up to 500 comments per task, links to attachments.
- Missing: completed tasks, archived projects. Filters and personal label settings are not listed as included.
- There is no one-click restore: create a project and import its CSV. Single task: import into a temporary project, move the task, delete the project.
- Web and desktop only; with two-factor login a code is required.

Self-hosted: a complete database backup with real restore should be added; the Todoist format is only an exchange format.

Source: ACC`/security/download-or-restore-backups-in-todoist-ywaJeQbN`

## 14. Print

- Web and desktop: avatar menu > Print, or `Ctrl/Cmd+P`. Option "Include comments".
- Always printed as a list, even if board or calendar is active.
- Sub-tasks print only when expanded. This works in projects, not in Today or Upcoming.
- Single task with details: open it on the web and use the browser's print dialog.
- Everything: open a filter with `view all` and print it.

Source: HELP`/features/print-your-todoist-tasks-rKYJCA`

## 15. Favourites, sidebar, navigation, home view

**Favourites**

- Projects, labels, filters. Synced, separate sidebar section, collapsible.
- Order is fixed: projects, then labels, then filters. Inside each kind it follows the order of the source list. It cannot be changed inside Favourites.

**Sidebar** (Settings > Sidebar)

- Each view can be shown or hidden; task counts on or off. Hidden views: `Ctrl/Cmd+K` or "More".
- `M` or the icon shows/hides the sidebar.
- Tasks can be dropped on sidebar projects (move) and on Today (schedule for today).
- Exact list of switchable views on the web is `UNVERIFIED`. The help names Inbox, Today, Upcoming, Filters & Labels and Search.

**Mobile navigation bar** (iOS, Android)

- 3 to 5 tabs including Browse. Any view, project, filter or label can be a tab, with the item's name.
- Default: Inbox, Today, Upcoming, Browse; Team added for team members.
- Stored per device. Views in the bar disappear from the Browse menu.
- A deleted item leaves a tab with a "Customize tabs" hint.

**Home view**

- Default Today. Any view, project, label or filter. On mobile, "Sync home view" decides whether other devices follow.
- API: `start_page` = `inbox`, `today`, `next7days`, `project?id=`, `label?name=`, `filter?id=`, `workspace_filter?id=`.

**Badge**: the desktop icon shows the number of tasks in Today; switched off through the operating system.

**Windows**: the desktop app opens any view in its own window and can keep it on top.

Sources: HELP`/features/add-a-project-label-or-filter-to-favorites-in-todoist-zezDfvSK`, `/features/customize-the-sidebar-and-navigation-menu-in-todoist-S9JLTYqZV`, `/features/customize-the-todoist-navigation-bar-L4qpkI0xj`, `/features/show-or-hide-the-todoist-task-count-badge-T4A6Ey1he`, ACC`/account/change-your-home-view-OKOgnH4r`, API

## 16. Open points

Settle these with a real account (the user has used Todoist) before building the related part:

1. `&` and `|` precedence, `N days` boundaries, duplicates across comma lists, case sensitivity of names.
2. `overdue` for a timed task from earlier today.
3. Whether `/Name` matches exactly or by "contains".
4. Real CSV export with a comment, attachment, reminder, icon and two `meta` settings.
5. Full command menu list and full list of sidebar switches.
6. Dark-mode colour values.
