# HTTP API: files, activity, productivity, import, templates, backups

Supplement to [API.md](API.md); same base path, errors and tokens. Uploads are `multipart/form-data` with one file; the name of the field does not matter. `204` answers have no body.

## Files

| Endpoint | Request | Response |
|---|---|---|
| `POST /files` | file, at most `MAX_UPLOAD_MB` | 201 `{ id, name, size, mime }` |
| `GET /files/:id` | `Range`, login by header or `?token=` | the file |
| `GET /files/:id/token` | | `{ token, expires_at }`, valid for one hour and this file |
| `GET /public/:token/files/:id` | no login | files of comments that the public page shows |
| `PUT /me/avatar`, `DELETE /me/avatar` | JPG, PNG or WebP, at most 4 MB | `user` |
| `PUT /workspaces/:id/logo` | the same, team admins | the workspace. Remove with `workspace_update { logo_file_id: null }` |

- Flow: upload, then `comment_add` with `file` = the answer, plus `duration_s` for a recording. The server replaces `name`, `size` and `mime` by its own data, so only `id` and `duration_s` matter.
- `<img>`, `<audio>`, `<video>` and downloads cannot send a header: fetch a token first. The Android app can load pictures with the header instead, see [Platform interface](PLATFORM.md#how-a-shell-connects). The token stops working at once when the person loses access.
- A file belongs to the comment, person or team that uses it; before that only its uploader can read it. Files that nothing uses are deleted after 24 hours.
- PNG, JPEG, GIF, WebP, AVIF, BMP, audio, video and PDF are sent `inline`, everything else (also SVG and HTML) as a download of type `application/octet-stream`.
- Too large: 400 `limit`.
- The comments in `GET /public/:token` contain `file`.

## Activity

`GET /activity`, paged, newest first: `{ results, next_cursor }`. Only projects the caller can see now; in addition `project.deleted` for its former members.

Entry: `{ id, at, event, object_id, project_id, task_id, user_id, user_name, client, name, project_name, task_name?, parent_id?, priority?, is_occurrence?, member_id?, from_project_id?, changes? }`. All names are those of that moment. `changes` is `{ field: [before, after] }`. `task_id` is the task itself or the task of a comment. `client`: `web`, `desktop`, `android`, `api`, `email`, `server`.

| Parameter | Meaning |
|---|---|
| `event` | `task`, `comment`, `project`, `section` or exactly, such as `task.completed` |
| `project_id`, `user_id`, `workspace_id`, `client`, `task_id` | |
| `from`, `to` | time, `from` inclusive, `to` exclusive |
| `preset` | `all`, `my_completed`, `my_favorites`, `recently_added`, `recently_completed`; combined with the other filters |

Several values are separated by commas (`a,b`), a leading `!` negates the whole list (`!a,b` = neither a nor b).

Events: task `added, updated, deleted, completed, uncompleted, moved`; comment `added, updated, deleted`; project `added, updated, deleted, archived, unarchived, moved, left, member_removed`; section `added, updated, deleted, archived, unarchived`. Task updates are logged only for name, description, date, deadline and assignee, project updates only for the name. Changes of labels are not logged.

`GET /activity/export`: the complete result of the same filters as Markdown, grouped by day, in the language and time zone of the user.

## Productivity

`GET /productivity`:

```
{ enabled, paused, joined_at, completed_total,
  karma: { points, level, level_min, level_next, trend: "up" | "down" | "steady",
           graph: [{ day, points, reasons: [{ reason, points }] }] },            // 7 days, points at the end of the day
  daily:  { goal, done, streaks: { current, last, longest }, repairable, bars: [bar] },     // 7 days, today is the last one
  weekly: { goal, done, streaks: { current, last, longest }, repairable, bars: [bar] } }    // 4 weeks
bar = { from, to, total, projects: [{ project_id, count, name | null, color }] }
streak = { count, start | null, end | null }
```

`POST /productivity/reset` (not with API tokens): 204. Points, graph and streaks start again, the numbers of completed tasks stay.

`POST /productivity/repair-streak` `{ kind: "day" | "week" }` (not with API tokens): 204. Joins `streaks.last` with the current streak; the missed days neither count nor give points. Only for the most recent break, otherwise 409 `conflict`; `repairable` tells beforehand.

- A completion that arrives late from an offline device belongs to the day on which it happened: the graph rises from that day on.
- Points: `POINTS` and `LEVELS` in `packages/shared/src/karma.ts`. `level` is a key of `LEVELS`, `next: null` means the highest level. Reopening a task takes back its points and a goal that is no longer reached.
- Goals are checked when a task is completed. A goal of 0 is switched off. Days follow the time zone, weeks the first day of the week in the settings.
- Overdue: once a day, for tasks assigned to me, or added by me and not assigned.
- While karma is paused (status) or switched off, completed tasks are counted but give no points.
- A new level creates the notification `karma_level`; `text` is the key of the level.

## Project insights

`GET /projects/:id/insights` and `GET /workspaces/:id/insights` also contain `overdue_count` and `postponed_count` (postponed three times or more), the reasons for `health`. A task can be in both.

## CSV and Todoist

| Endpoint | Request | Response |
|---|---|---|
| `GET /projects/:id/export` | `?relative_dates=true` | CSV |
| `POST /projects/:id/import` | CSV, at most 5 MB and 10,000 rows | report |
| `POST /import/todoist` | backup ZIP (at most 50 MB, also unpacked) or a single CSV | `{ projects: [{ name, project_id \| null, error \| null, ...report }], skipped: [{ file, reason }] }` |
| `GET /export` | | ZIP: `data.json` with everything the user can see, own activity and karma, and `projects/<name>.csv`. Attachments are not included |

report = `{ tasks, sections, comments, problems: [{ line, message }], problem_count }`; `problems` has at most 200 entries. An import into one project is all or nothing. A Todoist backup is imported project by project; `Inbox` goes to the own inbox. Missing labels are created.

## Templates

| Endpoint | Request | Response |
|---|---|---|
| `GET /templates/gallery` | `?lang=de\|en` | `{ results: [{ id, kind: "project" \| "setup", category, name, about, color, layout, projects: [{ name, color, layout, csv }], labels, filters: [[name, query]] }] }` |
| `POST /templates/use` | `gallery_id` with `lang?`, or `template_id`; for a new project `name?, color?, workspace_id?, parent_id?`, for an existing one only `project_id` | 201 (existing project: 200) `{ projects: [{ project_id, ...report }] }` |
| `POST /projects/:id/template` | `name, about?, workspace_id?` | 201, the template |
| `POST /templates/:id/edit` | | 201 `{ project_id, ...report }`: a restricted project with the content of the template and its `template_id` |
| `PUT /projects/:id/template` | | 204; writes such a project back to its template (name, description, color, icon, layout, content; open tasks only) and deletes the project, both or nothing |

`category`: `personal`, `work`, `education`, `home`, `setups`. A setup creates several projects, labels and filters and takes neither `name`, `color` nor `project_id`. Own and team templates arrive through `/sync`; change them with the `template_*` commands. Team templates can only be used in their team; assignees are kept only there.

## Backups (server admins)

| Endpoint | Response |
|---|---|
| `GET /backups` | `{ results: [{ id, created_at, size, files }] }`, newest first |
| `POST /backups` | 201, the new backup |
| `GET /backups/:id` | ZIP. Login by header or `?token=` |
| `GET /backups/:id/token` | `{ token, expires_at }` for a download by link, one hour |

A backup is a folder in `DATA_DIR/backups` with a consistent copy of the database and all files; unchanged files need no additional space. One is made each day (UTC) on which tasks, projects or settings have changed, the newest 21 are kept, including the ones made by hand. Backups contain everything, also the data of accounts that were deleted later, and lie on the same disk: download them regularly.

Restoring, with the server stopped:

```sh
node src/main.ts restore <backup.zip or DATA_DIR/backups/id> [--force]
```

The command checks the backup before it changes anything, refuses to replace data without `--force`, refuses while the server is running, and moves the old data to `DATA_DIR/before-restore-<time>`. Afterwards all clients load everything again. All sessions, API tokens and push devices are gone, because some may have been revoked after the backup; passwords, public links and open invitations are those of the backup.
