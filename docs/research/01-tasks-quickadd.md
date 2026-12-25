# Todoist research 01: Tasks and Quick Add

Snapshot: 2026-12-25. Paraphrased from official sources, for the Dump.it clone.

**Evidence tags**

| Tag | Meaning |
|---|---|
| (none) | Stated on the current help page named as source of the section |
| [API] | Todoist API v1 reference, https://developer.todoist.com/api/v1/ |
| [CL] | Official 2026 changelog, https://www.todoist.com/help/todoist/product-updates/2026-changelog-HD3jJAtLd |
| [2023] | Official help page as archived in Oct 2023; dropped from today's page, not re-tested. Very likely still works |
| UNVERIFIED | No official source found. Our assumption or a recommendation |

Nothing was tested in a live Todoist account. All behaviours come from documentation.

Help URL prefix used below: `H/` = `https://www.todoist.com/help/todoist/`. German version of any page: `https://www.todoist.com/de/help/todoist/...` with the same slug.

---

## 1. Task fields

Sources: [API] "Tasks", "Due dates", "Deadlines", "Reminders"; H/features/use-the-task-view-to-manage-tasks-in-todoist-eDeRDO0C; https://www.todoist.com/help/account-and-billing/plans/usage-limits-in-todoist-e5rcSY

| Field | Rules |
|---|---|
| `content` | Required, non-empty, max 500 characters. Inline Markdown only (section 1.1) |
| `description` | Markdown incl. blocks. Max 16,383 characters (limits page) or 16,384 (description page); use 16,383 |
| `priority` | UI p1 (highest) to p4 (default). **The API is inverted: p1 = 4, p4 = 1** |
| `project_id` | Always set; default is Inbox |
| `section_id` | Nullable |
| `parent_id` | Nullable; parent and sub-task share a project |
| `labels` | Array of label **names**, not IDs. Max 100 per task |
| `due` | Object: `date`, `timezone`, `string`, `lang`, `is_recurring` (section 1.3) |
| `deadline` | Object: `date` (YYYY-MM-DD) and `lang`. No time, never recurring |
| `duration` | Object: `amount` (positive integer) + `unit` (`minute` or `day`) |
| `responsible_uid` | One assignee at most; shared projects only |
| `assigned_by_uid` | Who assigned it |
| `child_order` / `order_key` | Order among siblings. `child_order` integers are being replaced by `order_key`, a lexicographic fractional index, so one move updates one row |
| `day_order` | Separate, per-user order in Today/Upcoming; also being replaced by a per-user fractional key |
| `is_collapsed` | Sub-tasks folded in the project view |
| `checked`, `completed_at`, `completed_by_uid`, `added_at`, `added_by_uid`, `updated_at`, `is_deleted` | Bookkeeping |
| `completed_count`, `postponed_count`, `note_count` | Counters returned by the API |

Tasks have no start-date field on purpose. Source: H/troubleshooting/does-todoist-support-start-dates-qhqlgZhk

### 1.1 Text formatting

Source: H/features/format-text-in-a-todoist-task-e5dHw9

| Format | Name | Description / comment |
|---|---|---|
| Bold, italic, inline code, link, `~~strike~~` | yes | yes |
| H1, H2, quote, code block, bulleted and numbered list | no | yes |

- Web/desktop: live editor with a selection toolbar and Markdown shortcuts, e.g. `[text](url)`. It cannot be turned off.
- `Shift+Enter` inserts a line break.
- Bare URLs become links; wrap them in backticks to prevent it.
- iOS: Format menu, with Quote not offered in names. Android: no formatting UI.
- The description shows as a short preview below the name in lists. UNVERIFIED for exact truncation.

### 1.2 Priority

Source: H/features/set-a-priority-in-todoist-Wy82Jp

p1 red, p2 orange, p3 blue, p4 no colour/grey. Names and colours are fixed. In Today and Upcoming, tasks sort by time first, then priority.

### 1.3 Date ("due") model

Sources: H/features/schedule-a-date-and-time-for-your-todoist-tasks-q7VobO; H/features/set-a-fixed-time-or-floating-time-for-a-task-YUYVp27q; [API]

| Kind | Stored `date` | `timezone` |
|---|---|---|
| All-day | `2026-12-25` | null |
| Floating time (**default**) | `2026-12-25T09:00:00`, no `Z` | null |
| Fixed time | `2026-12-25T08:00:00Z` in UTC | IANA name, e.g. `Europe/Berlin` |

- Floating: 09:00 stays 09:00 in every time zone, for every collaborator. Fixed: converted per viewer.
- For a fixed time the user can pick only their current zone, or keep the one a collaborator already set.
- `string` holds the human text and, for recurring tasks, **the rule itself**. `date` holds the current occurrence. `lang` says which grammar parses `string`; keep it per task, since the user may change language later.
- [API] When only a recurring string is sent, the server strips the start date and turns a relative end into an absolute one: `every 3 months starting 16 Nov 2026` comes back as `every 3 months` with `date` = first occurrence. If `date` is sent as well, the string is kept unchanged.
- [API] `lang` values: en, da, pl, zh, ko, de, pt, ja, it, fr, sv, ru, es, nl, fi, nb, tw. The help centre says Czech and Turkish dates are unsupported, but the changelog announced both on 7 May 2026. The sources conflict.
- Date text max 150 characters.

Date colours (fixed):

| Colour | Meaning |
|---|---|
| Red | Overdue |
| Green | Today, time not passed |
| Brown | Tomorrow |
| Purple | In 2 to 7 days |
| None | 8 or more days away |

### 1.4 Deadline

Sources: H/features/introduction-to-deadlines-in-todoist-uMqbSLM6U; https://www.todoist.com/help/todoist/product-updates/whats-new-january-december-2025-LGktDaLpV

- Date = when you plan to work on it. Deadline = hard cutoff. A task may have either, both or neither. Paid feature in Todoist.
- Date only: no time, no recurrence. A task may have a recurring **date** plus a fixed deadline.
- Countdown shown from 7 days before. On the deadline day an open task appears in Today and Upcoming even without a date.
- Deadline picker shortcuts. Task has a date: 3 days / 1 week / 1 month after that date. No date: tomorrow / next week / next month. With a multi-selection on different days they count from today [CL].
- The deadline does not move when a recurring task advances, and does not stop the recurrence. After it passes, it disappears from the task view of the recurring task.
- Filters: `deadline: <date>`, `deadline before:`, `deadline after:`, `no deadline`. `due` in filters means the date, or the deadline when there is no date.

### 1.5 Duration

Sources: H/features/set-a-task-duration-L1kYkZv8d; H/get-started/time-blocking-in-todoist-d6Pf1uTpc

- UI maximum 24 h. The API accepts more, plus unit `day`; clients must preserve such values when only the date changes [API].
- **A duration can exist without date or time** (new in 2026; the German page and the glossary still say otherwise). Removing the date keeps the duration.
- Dropping an all-day task on a calendar slot sets 30 minutes (the outdated German page says 15). Clicking an empty slot opens Quick Add with 30 minutes. Drag the bottom edge to resize.
- A recurring task has one duration for all occurrences. Changing it affects all future ones.

---

## 2. Reminders

Sources: H/features/introduction-to-reminders-9PezfU; H/features/add-an-urgent-reminder-in-todoist-WeBYdY5ra; H/features/use-location-reminders-in-todoist-uGcwH2AJ6; [API]

| Type | Data | Behaviour |
|---|---|---|
| Automatic | `relative`, offset from user setting | Added when a task gets a date **with time**. Setting can be "none" |
| Before task | `relative`, `minute_offset` before the date | Needs a time. Follows the task: fires for every occurrence |
| Date & time | `absolute`, own `due` object | Needs a time. On a recurring task it **fires once only** |
| Recurring | `absolute` with a recurring `due` | Independent of the task's own recurrence, e.g. `every Mon 8:00` |
| Location | name, lat, long, `on_enter`/`on_leave`, radius in metres | Mobile push only; may be created on web |
| Urgent | flag `is_urgent` on a time-based reminder | Full-screen alarm through silent/Do Not Disturb. iOS 26+ and Android; one designated device per account; not for location reminders |

- Several reminders per task (paid). The Beginner plan has only the one at the task's time.
- Channels, set per user: desktop push, mobile push, e-mail.
- Each reminder has a recipient (`notify_uid`), who may be another project collaborator.
- Snooze exists on mobile only, with a configurable default interval.
- Automatic reminders whose time has already passed are skipped, with a notice [CL].
- Reminders of tasks completed on another device must not fire [CL].
- Location UI: search address, choose arrive/leave, drag radius circle. Past places are suggested and can be cleared.
- Limit: 700 time-based reminders per user, automatic and custom combined.

---

## 3. Sub-tasks

Sources: H/features/use-sub-tasks-in-todoist-kMamDo; H/features/reset-a-sub-task-in-todoist-V6SRBGPw0; [API]

- **4 indent levels below the root task**, i.e. 5 levels in total.
- A sub-task is a full task: own date, deadline, priority, labels, assignee, reminders, comments.
- Completing a parent completes all descendants. Deleting it deletes them [API].
- Uncompleting a sub-task also uncompletes its ancestors, and the section if needed. Restored items go to the end of their list; the old order is not kept [API].
- A sub-task moved with "Move to…" into its own project becomes a root task at the bottom.
- Outdenting places the task directly below its former parent [CL].
- Completed sub-tasks are hidden behind "Show completed".
- Today, Upcoming, filters, labels, search: sub-tasks appear as own rows without indent. On web/desktop a parent can also be expanded there; this state is stored per device, separate from the project's collapsed state.
- Grouping flattens sub-tasks into the groups matching their own attributes.
- They count toward the 300 active tasks per project.

**Recurring parent**

| Action | Effect |
|---|---|
| Complete, setting "Reset sub-tasks" on | Parent advances; direct sub-tasks reopen |
| Complete, setting off | Parent advances; completed sub-tasks stay completed |
| "Complete & reset sub-tasks" | Reset for this completion only |
| "Complete forever" | Parent and all sub-tasks completed for good |

Reset covers max 30 sub-tasks and **ignores deeper levels**. Order is not preserved. These look like technical limits, so improving on them is reasonable.

---

## 4. Uncompletable tasks

Source: H/features/create-an-uncompletable-task-in-todoist-QxQosZuF

- Name starts with `* ` (asterisk + space), e.g. `* Flight check-in`. No checkbox. Remove the prefix to revert.
- It still supports comments, files, date, time, assignee and sub-tasks.
- It cannot be completed directly, so a recurring date never advances.
- Completing a normal parent **does** complete an uncompletable sub-task. Todoist offers no way to restore it other than recreating it.
- The prefix is part of `content`; hide it when rendering. UNVERIFIED: exact stored form.

---

## 5. Quick Add

Sources: H/features/use-task-quick-add-in-todoist-va4Lhpzz; H/features/use-keyboard-shortcuts-in-todoist-Wyovn2; [API] "Quick Add"

### 5.1 Symbols

| Token | Field | Example | Notes |
|---|---|---|---|
| date text | date | `Call Mom tomorrow 4pm` | Section 6 |
| `#` | project | `#Work` | Autocomplete; can create a new project |
| `/` | section | `#Work /Admin` | Needs a project (chosen or typed). A lone `/` must not create a nameless section [CL] |
| `@` | label | `@email @errands` | Repeatable; can create a new label |
| `%` | label | `%email` | Alternative symbol on all platforms [CL] |
| `+` | assignee | `+Lucile` | Shared project required; matches first name, surname, short name. A bare first name suggests people rather than assigning the first match [CL] |
| `p1` to `p4`, also `P1` | priority | `p1` | |
| `!!1` to `!!4` | priority | `!!1` | Documented for the API only [API] |
| `!` | reminder | `!14:00`, `!30mb` | Section 5.3; repeatable |
| `!…!` | urgent reminder | `!13:00!`, `!every day 9am!` | Paid; mobile. Conflicts with a naive `!` tokenizer |
| `{…}` | deadline | `{march 30}`, `{next Friday}` | Any one-time date text; `{` opens suggestions |
| `//` | description | `Review PR // check auth` | Documented for the API; must come last [API] |
| `* ` | uncompletable | `* Reading list` | Only at the very start |
| `for 1h30m`, `9-10` | duration | `Write paper for 1h` | Section 6.6 |

**Names with spaces.** Interactive: picking a suggestion ends the token. Plain-text API: escape as `#My\ Project` [API]. Pasted text such as `#work tod` must still match an existing name followed by more text [CL], i.e. longest match against known names. Full-width `＃` and `＋` also open suggestions [CL].

**Example**

`Submit report tomorrow 4pm for 45m #Work /Urgent @important p1 {Friday} !30mb // Include Q3`

Result: content "Submit report"; date tomorrow 16:00; duration 45 min; project Work; section Urgent; label important; p1; deadline Friday; reminder 30 min before; description "Include Q3". (Combined example is ours; each token is documented.)

### 5.2 Behaviour

- Recognised text is highlighted while typing and removed from the name on save.
- Clicking/tapping a highlight, or `Backspace` right after recognition, turns it back into plain text (`Create monthly report`).
- "Smart date recognition" can be switched off per account. Then **neither dates nor `{deadline}` are parsed** and only the scheduler works. Source: H/features/turn-smart-date-recognition-on-or-off-63WfIr
- If a token cannot be parsed, the task is still created and the text stays in the name [API].
- Defaults come from the current view: Today adds today's date, a project adds the project, a group heading adds its attribute [CL]. `no date` cancels the default date.
- The 2026 redesign starts empty; action chips appear once typing begins. `↓` opens the description, `Shift+↓` the More actions menu.
- Action chips (date, deadline, assignee, priority, reminders, labels, location, attachment) can be hidden and reordered; settings sync. Project can be moved but not hidden. Toggles: "Show action labels", "Show description". Source: H/features/customize-quick-add-in-todoist-eqRRlZJNN
- One attachment per new task, by picker, paste or drag; stored as the first comment. Source: H/features/attach-files-when-creating-tasks-in-todoist-JkTC1kJXh
- Pasting a file into a project (web) creates a task named after the file.
- **Pasting several lines** asks "Add X tasks?": cancel, one task, or X tasks. Chosen date, priority, labels and project apply to all; attachments do not. Also works for sub-tasks. Source: H/features/add-or-manage-multiple-tasks-in-todoist-PcPoskdUp
- Warn before exceeding 300 tasks and keep the draft [CL].
- Mobile: drag the round add button into the list to insert at that position; slightly right makes a sub-task; a special drop zone makes a section. Source: H/features/use-the-dynamic-add-button-in-todoist-ysybl2M1

| Key | Action |
|---|---|
| `Q` | Quick Add in the app |
| `Ctrl+Space` (Windows), `Option+Space` (macOS) | Global Quick Add; configurable; not on Linux |
| `A` / `Shift+A` | Add task at bottom / top of list |
| `Enter` | Save new task and open another below |
| `Shift+Enter` | On an existing task: save and add one below |
| `Ctrl+Enter` | Save and add one above; in the description field: save |

`Shift+Enter` is also documented as line break (1.1). The context rule is UNVERIFIED.

### 5.3 Reminder shorthand

Sources: H/features/introduction-to-reminders-9PezfU and its German version

| English | German | Result |
|---|---|---|
| `!30m`, `!2h`, `!2h30m` | same | That long **from now** |
| `!30mb`, `!30m before`, `!30min before` | `!30mv`, `!30m vorher`, `!30 min vorher` | Before the task's time |
| `!1hb`, `!1h before` | `!1hv`, `!1h vorher`, `!1 Stunde vorher` | 1 h before. **Task without time: 1 h from now** |
| `!0mb`, `!0min before` | `!0mv`, `!0min vorher` | At the task's time |
| `!later` | `!später` | About 4 h from now, rounded down to the full hour |
| `!tomorrow` | `!morgen` | Tomorrow 09:00 |
| `!6pm`, `!11am` | `!18 Uhr`, `!11 Uhr`, `!14:00` | Next time the clock shows this |
| `!tmr 3pm` | `!mor 15 Uhr` | Tomorrow 15:00 |
| `!Mon 9am` | `!Mo 9 Uhr` | Next Monday 09:00 |
| `!every 5pm` | `!jeden 17 Uhr` | Daily 17:00 |
| `!every sat 9am` | `!jeden Sa 9 Uhr` | Weekly |
| `!every 2 hours` | `!alle 2 Stunden` | Every 2 hours |

**Conflict:** the API reference describes `!30m` as 30 minutes *before*; the user help pages, in both languages, say *from now*. Follow the help pages. Any normal date expression is also valid after `!`.

---

## 6. Date grammar: one-time dates

Sources: H/features/schedule-a-date-and-time-for-your-todoist-tasks-q7VobO (EN and DE versions); H/features/introduction-to-filters-V98wIH (extra offsets). Matching is case-insensitive in the documented examples.

### 6.1 Relative days

| English | German | Result |
|---|---|---|
| `today`, `tod` | `heute`, `heu` | Today |
| `tomorrow`, `tom`, `tmr` | `morgen`, `mor` | Tomorrow |
| `yesterday` | `gestern` | Documented for filters only |
| UNVERIFIED | `übermorgen` | Today + 2. Support it; every German user expects it |
| `Friday`, `Fri` | `Freitag`, `Fr`, `Fr.` | Next Friday to occur |
| `next Friday` | `nächster Freitag`, `nächsten Freitag` | See 6.2 |
| `next week` | `nächste Woche` | Next Monday; weekday configurable |
| `this weekend` | `dieses Wochenende` | Coming Saturday; day configurable |
| `next weekend` | `nächstes Wochenende` | Saturday after that |
| `next month` | `nächsten Monat` | Same day next month |
| `next year` | `nächstes Jahr` | 1 January |
| `later this week` | `später in dieser Woche` | A later day this week, depending on today. Exact mapping UNVERIFIED |
| `someday` | `irgendwann` | Two months later |
| `in 5 days`, `+5 days` | `in 5 Tagen`, `+5 Tage` | Today + 5 |
| `in 3 weeks` | `in 3 Wochen` | Today + 21 |
| `in 2 hours` | `in 2 Stunden` | Now + 2 h, with time |
| `no date`, `no due date` | `kein Datum`, `kein Fälligkeitsdatum` | Removes or suppresses the date |

### 6.2 "next <weekday>" / "nächster <Wochentag>"

- Weekday still ahead in this week: take the one in the following week.
- Weekday already past this week: take the next occurrence.
- Documented example: Monday 20 Oct + `next Tuesday` = 28 Oct, not 21 Oct.
- The table on the same page says simply "the second Friday to occur", which differs from the rule above when the day has passed. Use the detailed rule.
- UNVERIFIED: whether the current week follows the "start of week" setting, and the result when today is that weekday.

### 6.3 Calendar dates

| English | German | Result |
|---|---|---|
| `jan 27`, `27 jan`, `27/1` | `27. Jan`, `27.01.`, `27.1.`, `27/1` | Next 27 January |
| `01/27/2023`, `27/01/2023`, `2023/01/27`, `2023-01-27` | `27/01/2026`, `27.01.2026`, `2026/01/27`, `27-01-2026` | That date |
| `27th` | `27.` | 27th of the current month |
| `mid January` | `Mitte Januar` | 15 January |
| `end of month` | `Monatsende` | Last day of this month |
| `3rd friday jan` | `dritter Freitag im Januar` | Third Friday of the next January |

- Ambiguous numbers (`5/6`): the user has a date-format setting, DD-MM or MM-DD [API]. Using it as tie-breaker is UNVERIFIED but sensible.
- UNVERIFIED: `27th` when the 27th has passed. Recommendation: next month.
- `first day` / `erster Tag` works in filters and means the first of the next month.

### 6.4 Offsets from another date

| English | German | Result |
|---|---|---|
| `50 days before new year's eve` | `50 Tage vor Silvester` | 11 November |
| `6 weeks before 21 Jul` | `6 Wochen vor dem 21. Juli` | 9 June |
| `28 days after 21 July` | `28 Tage nach dem 21. Juli` | 18 August |
| `1 week after next week` | `1 Woche nach nächste Woche` | Documented in filters |

Holidays:

| English | German | Date |
|---|---|---|
| `new year day` | `Neujahrstag` | 1 January |
| `valentine`, `Valentine's Day` | `Valentin`, `Valentinstag` | 14 February |
| `halloween` | `Halloween` | 31 October |
| `new year eve`, `new year's eve` | `Silvester` | 31 December |

The recurring-dates page lists these keywords. Whether a bare keyword recurs yearly or is one-time is UNVERIFIED. No other holidays are documented (Christmas/Weihnachten: UNVERIFIED).

### 6.5 Times

| English | German | Result |
|---|---|---|
| `6pm`, `at 10`, `at 16:00` | `18 Uhr`, `um 10`, `um 16:00`, `um 19 Uhr` | Bare time = today, or tomorrow if passed |
| `Fri 7pm`, `Fri at 7pm`, `Fri at 19:00` | `Fr 19 Uhr`, `Fr. um 19 Uhr`, `Fr um 19:00` | Friday 19:00 |
| `in the morning` | `morgens` | 09:00 |
| `in the afternoon`, `at noon` | `nachmittags`, `mittags`, `mittag` | **12:00** |
| `in the evening` | `abends` | 19:00 |
| `night` | `Nacht` | 22:00 |
| `tom morning`, `tommorning` | `mor morgens`, `morgen früh` | Tomorrow 09:00 |
| `tom afternoon`, `tomafternoon` | `mor mittags`, `morgen mittags` | Tomorrow 12:00 |
| `tom evening`, `tomevening` | `mor am Abend`, `mor Abend` | Tomorrow 19:00 |
| `tom night`, `tomnight` | `mor in der Nacht`, `mor Nacht` | Tomorrow 22:00 |

- [2023] German also listed `Fr @ 19 Uhr`, `Freitag @ 19`, `Fr um 1900`. Beware: `@` collides with labels.
- The scheduler's *Time field* rejects `1300`; a colon is required. Free text after a weekday accepted `1900` [2023].
- One-digit minutes such as `21:0` parse in recurring times [CL].
- German trap: `morgen` = tomorrow, `morgens` = 09:00, `jeden Morgen` = daily 09:00, `morgen früh` = tomorrow 09:00.

### 6.6 Duration in text

Source: H/features/set-a-task-duration-L1kYkZv8d and German version

| English | German | Result |
|---|---|---|
| `Write paper for 1h` | `für 1h` (analogous, UNVERIFIED without a date) | 1 h, no date |
| `Today 21:00 for 2h` | `Heute 21:00 für 2h` | 21:00, 2 h |
| `Tomorrow 13:00 for 10m` | `Morgen 13:00 für 10m` | 10 min |
| `Every Monday at 16:00 for 1h15m` | `Jeden Montag um 16:00 für 1h15m` | 75 min, recurring |
| `for 25 minutes`, `for 90 minutes` | UNVERIFIED: `für 25 Minuten` | Long units documented in English |
| `from 21:00 to 22:00`, `9:30-10:00`, `tomorrow 9-10` | UNVERIFIED: `von 21:00 bis 22:00`, `9-10 Uhr` | Start and duration |

`for 45min` is not shown literally; accept `m`, `min`, `mins`, `minute(s)` and `h`, `hr`, `hour(s)`.

**Ambiguity of `for` / `für`:** with hours/minutes it is a duration; with days/weeks/months after a recurrence it limits the series (`every day for 3 weeks`). `August 25 for 5 days` is explicitly unsupported; the documented workaround is `every day starting Aug 25 for 5 days`.

---

## 7. Date grammar: recurring dates

Sources: H/features/introduction-to-recurring-dates-YUYVJJAV (EN and DE versions). [2023] rows: https://web.archive.org/web/20231022141611/https://todoist.com/help/articles/set-a-recurring-due-date-YUYVJJAV and https://web.archive.org/web/20231015184549/https://todoist.com/de/help/articles/set-a-recurring-due-date-YUYVJJAV

### 7.1 Keywords

| Function | English | German |
|---|---|---|
| Fixed schedule | `every`, `ev` | `jeden`, `jede`, `jedes`, `jed`, `alle` |
| From completion | `every!`, `after N …` | `jeden!`, `jede!`, `alle!`, `nach N …` |
| Every second | `every other` | `jeden zweiten`, `jede zweite`, `alle zwei` |
| Start | `starting`, `starting on`, `starting at`, `from` | `ab`, `ab dem`, `vom` |
| End, inclusive | `ending`, `until` | `bis`, `bis zum` |
| Length of series | `for`, `ending in 6 months` | `für` |
| Workday | `workday`, `weekday` | `Werktag`, `Werktage` |
| Last | `last` | `letzten` |

`jeder` is not documented: accept it anyway (UNVERIFIED). Accept `jeden/jede/jedes` regardless of grammatical gender.

### 7.2 Basic patterns

| English | German | Meaning |
|---|---|---|
| `every day`, `daily`, `everyday` | `jeden Tag`, `täglich` | Daily from today |
| `every weekday`, `every workday` | `jeden Werktag` | Monday to Friday |
| `every week`, `weekly` | `jede Woche`, `wöchentlich` | Weekly from today |
| `every weekend` | `jedes Wochenende` | Every Saturday [2023]; still used on current pages |
| `every month`, `monthly` | `jeden Monat`, `monatlich` | Monthly from today |
| `every quarter`, `quarterly` | `jedes Quartal`, `vierteljährlich` | Every 3 months from today |
| `every year`, `yearly` | `jedes Jahr`, `jährlich` | Yearly from today |
| `every hour` | `jede Stunde` | Hourly from now |
| `every morning` | `jeden Morgen` | Daily 09:00 [2023] |
| `every afternoon` | `jeden Nachmittag` | Daily 12:00 [2023] |
| `every evening` | `jeden Abend` | Daily 19:00 [2023] |
| `every night` | `jede Nacht` | Daily 22:00 [2023] |

### 7.3 Intervals

| English | German | Meaning |
|---|---|---|
| `every 3 days` | `alle 3 Tage` | From today |
| `every 2 weeks`, `every 14 days` | `alle 2 Wochen`, `alle 14 Tage` | From today |
| `every 3 months` | `alle 3 Monate` | From today |
| `every 12 hours starting at 9pm` | `alle 12 Stunden ab 21 Uhr` | 09:00 and 21:00 |
| `every 3 workday`, `every 2 workdays` | `alle 3 Werktage` | Every 3rd (2nd) workday, counting Mon to Fri |
| `every other day` | `jeden zweiten Tag`, `alle zwei Tage` | From today |
| `every other week` | `jede zweite Woche`, `alle zwei Wochen` | From today |
| `every other month` | `jeden zweiten Monat`, `alle zwei Monate` | From today |
| `every other year` | `alle zwei Jahre` | From today |
| `every other fri` | `jeden zweiten Freitag` | **Starts with the second Friday from now** |
| `every 6 weeks at 09:00 starting jan 3` | `alle 6 Wochen um 9 Uhr ab 3. Jan` | [2023] |

### 7.4 Days in week, month, year

| English | German | Meaning |
|---|---|---|
| `every monday, friday`, `ev mon, fri` | `jeden Montag, Freitag`, `jeden Mo, Fr` | Both days |
| `every mon, tues, wed, and fri` | `jeden Mo, Di, Mi und Fr` | "and"/"und" allowed |
| `every 27th`, `every 27` | `jeden 27.`, `jeden 27` | 27th of each month [2023] |
| `every 2, 15, 27` | `jeden 2., 15., 27.` | Several month days |
| `every last day` | `jeden letzten Tag` | Last day of the month [2023] |
| `every 3rd friday`, `every 4th Saturday` | `jeden dritten Freitag`, `jeden 3. Freitag` | Ordinal weekday of the month |
| `every last Friday` | `jeden letzten Freitag` | Last Friday of the month (German by analogy) |
| `every first workday`, `every last workday` | `jeden ersten Werktag`, `jeden letzten Werktag` | First/last Mon to Fri day of the month |
| `every 15th workday, first workday, last workday` | `jeden 15. Werktag, ersten Werktag, letzten Werktag` | Ordinal workdays of the month |
| `every jan 27th`, `every July 19` | `jeden 27. Januar` | Yearly |
| `every 14 jan, 14 apr, 15 jun, 15 sep` | `jeden 14. Jan., 14. Apr., 15. Jun., 15. Sep.` | Four dates a year |
| `every 1st wed jan, 3rd thu jul` | `jeden 1. Mi Jan, 3. Do Jul` | Ordinal weekday in given months |
| `every 1st Friday of Jan, 1st Friday of Apr` | `jeden 1. Freitag im Jan, 1. Freitag im Apr` | Same with "of"/"im" |

Traps:

- English: `every 3 workday` is an interval, `every 7th workday` is the 7th workday of the month.
- German: `jeden zweiten Freitag` = every other Friday, but `jeden dritten Freitag` = 3rd Friday of the month. `jeden 2. Freitag` is undocumented; recommendation: treat the digit form as ordinal of the month and show the interpretation.
- German `jeden 3. Werktag` was documented as an interval [2023], while `jeden 15. Werktag` is a day of the month. The current page only uses `alle 3 Werktage` for intervals. Recommendation: `alle N` = interval, `jeden N.` = ordinal.
- Workdays are Mon to Fri; public holidays are not considered (none documented).

### 7.5 Time, start, end

| English | German | Meaning |
|---|---|---|
| `every mon, fri at 20:00` | `jeden Mo, Fr um 20 Uhr` | One time for all days |
| `every fri at noon` | `jed fri mittag` | Friday 12:00 (the German page really uses `fri`) |
| `every last workday at 3pm` | `jeden letzten Werktag um 15 Uhr` | |
| `every mon in the morning`, `in the evening every weds` | `jed mo morgens`, `jed mi abends` | 09:00 / 19:00; time may come first [2023] |
| `everyday starting on aug 3`, `from aug 3` | `jeden Tag ab 3. Aug`, `ab dem 3. Aug` | Start |
| `everyday ending aug 3`, `until aug 3` | `jeden Tag bis 3. Aug`, `bis zum 3. Aug` | End, inclusive |
| `everyday from 10 May until 20 May` | `jeden Tag vom 10. Mai bis 20. Mai` | Both, inclusive |
| `everyday for 3 weeks` | `jeden Tag für 3 Wochen`, `täglich für 3 Wochen` | Ends after 3 weeks |
| `every Wednesday, Friday, Saturday ending Saturday` | `jeden Mittwoch, Freitag, Samstag, bis Samstag` | This week's three days only |
| `every 3rd Tuesday starting Aug 29 ending in 6 months` | `jeden 3. Dienstag ab dem 25. August für 6 Monate` | Combined |
| `every other Tues 7am starting 1 Nov` | `jeden zweiten Dienstag 7 Uhr ab 1. Nov` | Recommended order: rule, time, start |

### 7.6 Completion-based

| English | German | Meaning |
|---|---|---|
| `every! 3 hours` | `alle! 3 Stunden` | 3 h after the completion time |
| `every! day`, `every! week` | `jeden! Tag`, `jede! Woche` | Counted from the completion day |
| `every! 2 months` | `alle! 2 Monate` | First occurrence today, then 2 months after completion |
| `after 10 days` | `nach 10 Tagen` | Rewritten to `every! 10 days` / `alle! 10 Tage` |
| `after 10 days starting 1 Aug` | `nach 10 Tagen ab 1. Aug` | Same, from 1 August [2023] |

### 7.7 Explicitly unsupported

| Input | Use instead |
|---|---|
| `every mon at 8pm, tue at 9pm` (different times) | Two tasks |
| `every Monday every 1 hour` (two rules) | Not possible |
| `every X months on the first Friday` | `every 1st Friday of Jan, 1st Friday of Apr, …` |
| `every Nth except weekends` | `every 7th workday` |
| `every day except …` | List the wanted days |

---

## 8. Recurrence behaviour

Sources: H/features/complete-a-task-with-a-recurring-date-dmI6SVqdP; H/features/introduction-to-recurring-dates-YUYVJJAV

A recurring task always has a date. The first occurrence is today unless a start or a specific day says otherwise; this includes `every!`.

### 8.1 Next date on completion

| Rule type | Next date |
|---|---|
| Fixed to days (`every Tue`, `every 15th`, `every Dec 10`) | First matching day after the task's **current** date that is in the future |
| Interval (`every week`, `every 12 days`) | Current (possibly rescheduled) date + interval; must be in the future |
| `every!` | Completion day/time + interval |
| Monthly ordinal weekday (`every 4th Saturday`) | Always in a **later month** than the task's current date, even if this month still has one ahead |

Test cases from the documentation:

| Rule | Current date | Completed | Next |
|---|---|---|---|
| `every day` | yesterday | today | tomorrow, not today |
| `every week` | Mon | Tue | following Mon |
| `every! week` | Mon | Tue | following Tue |
| `every 3 months` | 10 Jan | few days late | 10 Apr |
| `every! 3 months` | any | 20 Jan | 20 Apr |
| `every Dec 10` | 2026-12-10 moved to 2027-01-15 | then | 2027-12-10 |
| `every Dec 10` | 2026-12-10 moved to 2027-12-20 | then | 2028-12-10 |
| `every Dec 10` | 2026-12-10 | 2027-12-15 | 2028-12-10 |
| `every 4th Saturday` | Oct 24 moved to Tue Nov 3 | then | Sat Dec 26 (skips Nov 28) |

- UNVERIFIED: phase when a long-overdue interval skips several steps. Recommendation: add the interval repeatedly until the date is in the future.
- UNVERIFIED: `every 31st` in short months. Recommendation: last day of the month.
- After the last occurrence of a bounded series, completing the task completes it normally. It can be restored with its rule intact [CL].

### 8.2 Editing

| Action | Effect |
|---|---|
| Edit the text in the date field | Changes the whole rule |
| Pick a calendar date or a Time | Changes only the next occurrence; the rule continues afterwards |
| Change duration | All future occurrences |
| Type a new date into the task name | Replaces the rule; recurrence is lost |
| Postpone | Moves to the next occurrence; if overdue, to tomorrow |

So store rule and current occurrence separately (`string` + `date`).

### 8.3 Completion record

- The task stays in place and is not listed among the project's completed tasks. Each occurrence is logged in Reporting.
- With "Completed tasks" shown, past occurrences appear in Today and Upcoming (all layouts) and in the project calendar only. They are read-only: no reopen, reschedule or reorder.
- "Future occurrences" is a display option of the calendar layout, off by default.
- Undo works only while the pop-up is visible (a few seconds). Later there is no way back for an occurrence.
- "Complete forever": task menu, or `Shift`+click on the checkbox.

### 8.4 Scheduler dialog

- Text field on top, date shortcuts, calendar with a per-day load bar, then Time (with duration and time zone) and Repeat.
- Repeat offers presets plus Custom: based on scheduled date or completion date, frequency (incl. weekdays), end date or endless.
- "No date" appears only if a date exists.
- Settings "Next week" and "Weekend" define the day used by both text and shortcuts. Sources: schedule page; [API] `next_week`, `weekend_start_day`, `start_day`, `date_format`, `time_format`, `auto_reminder`.

---

## 9. Voice and AI capture

Sources: H/todoist-and-ai/dictate-to-add-tasks-with-ramble-P1Raq7vVF; H/todoist-and-ai/capture-tasks-from-text-images-and-documents-cAflh0WKe

### 9.1 Ramble (voice)

- Opens from the waveform icon in Quick Add or sidebar, `Shift+Q`, or globally `Alt+Shift+R` (Windows) / `Option+Shift+R` (macOS).
- Works **live**: task cards appear in a preview while speaking. Nothing is saved until confirmed by button or by saying "that's all".
- Spoken corrections: "Actually, I meant…", "Remove that", "Scratch that…".
- Detects: name, description, date/time, deadline, duration, project, section, label, priority. The 2025 "What's new" page also lists recurrence. Not supported: sub-tasks, custom reminders, urgent reminders.
- "by Friday" means deadline; "on Friday" means date. "remind me to X at 9" creates a dated task, not a reminder.
- Started in a project or label, that context applies; otherwise Inbox.
- The add button stays disabled until a task is found. Lost connection shows an error with resume [CL].
- About 40 languages incl. German, more than the date grammar. Internet required; not in browser extensions.
- Beginner plan: 10 sessions a month, shared with 9.2; only sessions that find a task count.
- Uses LLMs on Todoist's servers. For self-hosting this needs a configurable speech + LLM provider, and must be hidden when none is configured.

### 9.2 Task capture (text, image, file)

- Quick Add `+` menu, "Extract tasks…". Input: up to 25,000 characters; JPEG/PNG/WebP up to 10 MB and 4000x4000 px; PDF/MD/TXT up to 10 MB; one file at a time, plus optional instructions.
- Editable preview before saving. Same fields as Ramble plus assignee.
- iOS additionally scans text with the camera into the task field (Live Text).

---

## 10. Task actions

Source: H/features/introduction-to-tasks-080OAXric; H/features/use-the-task-view-to-manage-tasks-in-todoist-eDeRDO0C

| Action | Behaviour |
|---|---|
| Complete | Removed from the list, logged, counts for Karma. Optional sound, separate setting for mobile and web/desktop |
| Uncomplete | Show completed tasks, click the circle. A completed task must be reopened before editing or moving |
| Duplicate | Copy directly below, with open sub-tasks. **Not copied:** comments, custom reminders, completed sub-tasks. Description is copied |
| Move to… | Project or section, with search. Lands at the end [API] |
| Copy link | `https://app.todoist.com/app/task/<id>` |
| Copy as text | Markdown: name as heading plus description. No labels, dates, priority, sub-tasks |
| Add comments via email | Generates an address; mails become comments |
| View activity | Per-task history; 7 days on the free plan |
| Print, Open in new window (desktop) | |
| Delete | Confirmation; deletes sub-tasks; **no undo**, recovery only from backup |
| Postpone | Recurring: next occurrence, or tomorrow if overdue. Any task in Today (list, no sorting/grouping): drag to the bottom moves it to tomorrow |
| Reschedule overdue | One button moves all overdue tasks in Today |

**Convert.** No official native "convert task to project/section/comment" was found; a third-party integration does task to project. The native conversions are task to sub-task and back, completable to uncompletable, and pasted lines to tasks.

### 10.1 Undo

Source: H/features/use-keyboard-shortcuts-in-todoist-Wyovn2

- Pop-up at the bottom left with an Undo button; `Ctrl+Z` does the same, **only while the pop-up is visible**. No history.
- Covers completing, moving, drag & drop, reordering and view-option reset [CL]. Not deletion.
- Undo must not change completion statistics (`from_undo` flag) [API].

### 10.2 Multi-select

Source: H/features/add-or-manage-multiple-tasks-in-todoist-PcPoskdUp

- Web/desktop: `Ctrl/Cmd`+click single, `Shift`+click range, `X` toggles the focused task. Also in the calendar.
- Mobile: menu "Select tasks", long press, or swipe. iOS has Select all.
- Toolbar: Date, Move to, Labels, Delete. More menu: Priority, Assign to, Deadline, Complete (or Uncomplete when only completed tasks are selected), Duplicate, Copy links (one per line), Copy as text (Markdown checklist, nested), Open in new window.
- Move is disabled if the tasks come from different workspaces.
- Pasted or selected lists beyond the project limit are rejected with a message [CL].

### 10.3 Drag & drop

Sources: H/features/sort-or-group-tasks-in-todoist-WFWD0hrb; H/features/default-sorting-order-in-todoist-mqmgerY7; H/features/move-tasks-with-the-keyboard-in-todoist-rEqeMsjMH

- Manual order works in projects, Today and Upcoming with Sorting = Manual and Grouping = None. Never in filters or labels.
- Under the default Smart sort in Today, a task moves only among tasks with equal time and priority. Overdue tasks cannot be ordered.
- Horizontal drag changes the indent, in the project list layout only.
- Drag to the sidebar moves to a project; onto Today sets today.
- In the calendar, dragging several tasks changes the day and each keeps its time.
- Keyboard: `Shift+Space` pick up, arrows or `H J K L` move, `F6` to the sidebar, `Space`/`Enter` drop, `Esc` cancel. In the week calendar up/down = 15 min, with `Shift` 1 h.
- Swipe left/right on mobile is configurable: Complete, Schedule, Reminders, Delete, Select (Android). Source: H/features/how-to-change-your-swipe-actions-D5DQOQz6

### 10.4 Task keyboard shortcuts (web/desktop)

| Key | Action | Key | Action |
|---|---|---|---|
| `E` | Complete | `Shift`+click checkbox | Complete forever |
| `Enter` | Open | `Ctrl+E`, `Alt`+click | Edit |
| `T` / `Shift+T` | Set / remove date | `D` | Deadline for the selection [CL]; the help page lists `D` as sort by date |
| `1` to `4` | Priority | `Y` | Change priority |
| `L` | Labels | `Shift+R` | Assign |
| `V` | Move to | `C` | Comment |
| `.` | More actions | `,` | Focus multi-select toolbar |
| `X` | Select | `Shift+Delete` | Delete |
| `Ctrl+]` / `Ctrl+[` | Indent / outdent | `Shift+E` | Show/hide sub-tasks |
| `Shift+Ctrl+C` | Copy link | `J`/`K`, arrows | Move focus |

The indent keys do not work on layouts without direct `[` `]` keys, which includes German QWERTZ. Offer an alternative.

---

## 11. Limits

Source: https://www.todoist.com/help/account-and-billing/plans/usage-limits-in-todoist-e5rcSY (11 Nov 2026)

| Item | Limit |
|---|---|
| Active tasks per project, incl. sub-tasks and recurring | 300 |
| Sections per project | 20 |
| Active projects in total | 500 (personal: 5 free / 300 Pro) |
| Labels per account / per task | 500 / 100 |
| Task name / description | 500 / 16,383 characters |
| Date text | 150 characters |
| Comment | 15,000 characters, 1 attachment each |
| Section / project / label / filter name | 2,048 / 120 / 60 / 60 characters |
| Filter query | 1,024 characters |
| Reminders | 700 per user |
| Attachment size | 5 MB free, 100 MB paid |
| Duration | 24 h in the UI |
| Sub-task depth | 4 levels below the root |
| Sub-task reset | 30, direct children only |

These protect Todoist's sync engine and pricing. Dump.it should accept at least these sizes, and can make the limits configurable.

---

## 12. Open points to test in a real account

1. `übermorgen`, `jeder`, `jeden 2. Freitag`, `jeden 3. Werktag`, `Weihnachten`, `von 9 bis 10 Uhr`, `für 45 Minuten`.
2. `27th`/`27.` after the 27th; `every 31st` in short months.
3. `next Friday` typed on a Friday, and with the week starting on Sunday.
4. `later this week` for each weekday.
5. Bare holiday keyword: one-time or yearly.
6. Whether English keywords work while the app language is German. The `jed fri mittag` example suggests partial tolerance. Filters do need the app language.
7. Text with two dates: which one wins. Not documented.
8. Which of `!!1` and `//` work in the apps, not only in the API.
