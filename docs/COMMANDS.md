# Commands of the engine

Exact arguments of `execute(store, { uuid, type, args, at? }, ctx)` in `packages/shared/src/engine`. Specs live in `commands.ts`; keep both in step.

`?` = optional, `|null` = null allowed. Unknown fields are rejected. `undefined` counts as absent.

## Conventions

- **New ids** (`id` of `*_add`, values of `new_ids`): `[A-Za-z0-9_-]`, 1 to 64 characters, no colon. Command `uuid`: at most 64 characters on the server. Existing ids may contain colons.
- **Derived ids** (contain the command uuid, so client and server get the same): completion and automatic reminder `<uuid>:<task_id>`, folder made by a move `<uuid>:folder`, copies missing in `new_ids` `<uuid>:<old_id>`. Membership, preference, day-order and view-option ids are described in `types.ts`.
- **Texts** are trimmed where they must not be empty (names, task content).
- **order_key** is optional everywhere; without it the object goes to the end (new team filters: to the top).
- **Errors**: `not_found` (also for everything in projects and teams the user is not in), `forbidden` (role too low), `invalid`, `limit`, `conflict` (id or name taken, task completed, section or project archived, last member or admin), `unknown_command`.
- **Atomic**: a command that throws has written nothing.
- `Due`: `date` all-day, floating or `...Z` (then `timezone` is required, otherwise it must be null). With `is_recurring` the `string` must be a rule the date parser understands.

## Roles

| Role | May |
|---|---|
| `complete_only` | see, comment, complete and reopen, own reminders, own view options, own project preferences, duplicate the project for themselves, leave |
| `edit_only` | also change, assign, reorder, postpone tasks and move them inside the project; collapse sections |
| `read_write` | also add, delete, duplicate tasks, move them to other projects; sections; name, colour, icon, description; view for everyone |
| `admin` | also members, access, archiving (team) |
| `creator` | also delete, move between personal and team |

In personal projects `read_write` counts as `admin`. Team admins count as `admin` in every project of the team they have joined. `projectRole(store, project_id, user_id)` returns the effective role, `can(role, action)` answers for the actions `view, comment, complete, edit_task, add_task, delete_task, manage_sections, edit_project, manage_members, manage_project, delete_project`.

## Tasks

| Command | Arguments | Notes |
|---|---|---|
| `task_add` | `id, content, project_id?, section_id?\|null, parent_id?\|null, order_key?, description?, priority?, labels?, due?\|null, deadline?\|null, duration?\|null, assignee_id?\|null, is_collapsed?` | No target = Inbox. A parent or section decides the project; if more than one is given they must fit together |
| `task_update` | `id, content?, description?, priority?, labels?, due?\|null, deadline?\|null, duration?\|null, assignee_id?\|null, is_collapsed?` | Open tasks only. Assignees must be members, and the project shared or in a team |
| `task_move` | `id`, exactly one of `project_id`, `section_id`, `parent_id`; `order_key?` | Takes all sub-tasks along. Not out of a team |
| `task_reorder` | `items: [{ id, order_key }]` | |
| `task_day_reorder` | `items: [{ id, order_key\|null }]` | `id` = task. null removes the manual position |
| `task_complete` | `id, due_date?\|null, completed_at?, reset_subtasks?, forever?` | `completed_at` later than now becomes now. A completed task is left as it is. `due_date` is the `due.date` the client saw: if a recurring task has another date by now, nothing happens (completed on another device). Clients always send it, null without a date; `forever` ignores it. Recurring: next date, completion row `<uuid>:<id>` with `is_occurrence` |
| `task_uncomplete` | `id, order_key?` | Also reopens ancestors and an archived section. Removes the completion row |
| `task_postpone` | `id` | Recurring and not overdue: next occurrence; otherwise the day after the later of today and its date |
| `restore_occurrence` | `id, completion_id, subtask_ids?` or `id, due` | First form: undo of a completed occurrence, the date comes from the completion (a `due` sent along is ignored). Second form: undo of `task_postpone` |
| `task_delete` | `id` | With sub-tasks, comments, completions, reminders |
| `task_duplicate` | `id, new_ids: { old_id: new_id }` | `new_ids` must contain the task itself. Open sub-tasks only, no comments or custom reminders |

## Sections

| Command | Arguments | Notes |
|---|---|---|
| `section_add` | `id, project_id, name, description?, order_key?, is_collapsed?` | |
| `section_update` | `id, name?, description?, is_collapsed?` | |
| `section_move` | `id, project_id, order_key?` | |
| `section_reorder` | `items: [{ id, order_key }]` | |
| `section_archive`, `section_unarchive` | `id` | Archiving completes the open tasks; they stay completed |
| `section_delete` | `id` | Including completed tasks |
| `section_duplicate` | `id, new_ids` | Section and task ids in one map |

## Projects

| Command | Arguments | Notes |
|---|---|---|
| `project_add` | `id, name, color?, icon?\|null, description?, parent_id?\|null, order_key?, is_favorite?, workspace_id?\|null, folder_id?\|null, access?, public_token?, template_id?` | Creates the creator's member and preference rows, and those of the team's default collaborators |
| `project_update` | `id, name?, color?, icon?\|null, description?, folder_id?\|null, order_key?, status?\|null, access?, public_token?, hide_collaborator_details?, disable_duplication?, collaborator_role_default?` | `folder_id`, `order_key`, `status`, access `team`: team projects only. `order_key` and publishing: team admins. Inbox: description only. A new name also changes the user's own filters (see below) |
| `project_pref_update` | `id, parent_id?\|null, order_key?, is_favorite?, is_collapsed?` | Own tree and order |
| `project_archive`, `project_unarchive` | `id` | Personal: only for the acting user (`project_pref.is_archived`), archiving includes sub-projects, unarchiving puts the project alone at the end of the root. Team: `project.is_archived` |
| `project_delete` | `id` | Personal: creator, with own sub-projects. Team: archived first, by team admin or creator. A project with `template_id` needs no archiving, and its sub-projects stay |
| `project_duplicate` | `id, new_ids` | Project, section and task ids in one map |
| `project_move_to_workspace` | `id, workspace_id, access?` (`restricted`, `team`)`, folder_id?\|null` | With sub-projects a folder is created, `folder_id` is then invalid |
| `project_move_to_personal` | `id` | Team admin who is also the creator |
| `project_join`, `project_leave` | `id` | Join: team projects with access other than `restricted`. The last member cannot leave. Leaving, being removed or losing the rights deletes the open invitations somebody may no longer send (server only); the same applies to teams |
| `project_member_add` | `id, user_id` | Team projects only, for members of the team who are not guests. They get `collaborator_role_default`. Everybody else is invited, see `POST /projects/:id/invite` |
| `project_member_update` | `id, user_id, role` | `id` = project. Not `creator` |
| `project_member_remove` | `id, user_id` | Not the creator, not oneself |

`public_token`: 32 to 64 random characters from the client, required when `access` becomes `public`; sending a new one replaces the link.

## Comments, labels, filters, reminders, folders, templates

| Command | Arguments | Notes |
|---|---|---|
| `comment_add` | `id`, `task_id` or `project_id`, `content, file?\|null, notify_user_ids?` | Content may be empty with a file. Recipients who are not members are dropped |
| `comment_update` | `id, content?, file?\|null, notify_user_ids?` | Author only |
| `comment_delete` | `id` | Author only |
| `comment_react`, `comment_unreact` | `id, emoji` | |
| `label_add` | `id, name, color?, order_key?, is_favorite?` | Names are unique per user, case-sensitive |
| `label_update` | `id, name?, color?, order_key?, is_favorite?` | A new name reaches all open tasks the user may edit, the user's own filters, `home_view`, `nav_bar` and the view options |
| `label_delete` | `id, cascade?` | Default true: also removed from open tasks. false: becomes a shared label |
| `label_rename_shared` | `name, new_name` | Same reach as `label_update` |
| `label_delete_shared` | `name` | |
| `filter_add` | `id, name, query, lang?, description?, color?, order_key?, is_favorite?, workspace_id?\|null` | `invalid` if `parseFilter` cannot read the query |
| `filter_update` | `id, name?, query?, lang?, description?, color?, order_key?, is_favorite?` | Checks a new query as well. Team filters: `is_favorite` changes `favorite_user_ids` of the user |
| `filter_delete` | `id` | |
| `reminder_add` | `id, task_id, type, minute_offset` or `due` or `location, is_urgent?, user_id?` | The detail must fit the type. `relative` needs a task with a time |
| `reminder_update` | `id, minute_offset?, due?, location?, is_urgent?` | Own reminders; the type is fixed |
| `reminder_delete` | `id` | |
| `folder_add` | `id, workspace_id, name, order_key?` | |
| `folder_update` | `id, name?, order_key?` | `order_key`: team admins |
| `folder_delete` | `id` | Projects move to the top level |
| `template_add` | `id, name, csv, about?, project_description?, color?, icon?\|null, layout?, workspace_id?\|null` | |
| `template_update` | `id`, any of these fields | Creator and team admins; `workspace_id` only the creator |
| `template_delete` | `id` | |

Renaming in filters: only personal filters of the acting user, only the conditions `@name`, `%name`, `#name`, `##name` without a wildcard (upper and lower case are equal, as in the filter itself). Filters stay unchanged while the old name still finds another own label or project; `##name` also while a team folder has that name.

## Personal

| Command | Arguments | Notes |
|---|---|---|
| `view_options_set` | `view, everyone?, layout?, group_by?, sort_by?, sort_dir?, show_completed?, filter?, calendar?, table?` | `everyone: true` = project default. `filter`, `calendar` and `table` are replaced as a whole |
| `view_options_reset` | `view, everyone?` | |
| `settings_update` | any field of `UserSettings` except ids and times | Nested objects are replaced as a whole |
| `notification_read`, `notification_unread` | `id` | |
| `notification_read_all` | none | |

## Teams

| Command | Arguments | Notes |
|---|---|---|
| `workspace_add` | `id, name, description?, logo_file_id?\|null, default_access?, allow_guests?` | |
| `workspace_update` | `id`, these fields, `default_collaborator_ids?, invite_token?\|null` | Admins. Token: 32 to 64 random characters |
| `workspace_delete` | `id` | Admins. Deletes all projects |
| `workspace_member_update` | `id, user_id, role` (`admin`, `member`) | |
| `workspace_member_remove` | `id, user_id` | Projects nobody else is in go to the oldest admin. Sets `invite_token` to null unless the person was a guest, because they know the link; an admin can create a new one |
| `workspace_leave` | `id` | Not the last admin. Otherwise like `workspace_member_remove` |

## Undo

`inverse(store, command, ctx)`, called before `execute`, returns the commands that undo it (uuids `<uuid>-u0`, `<uuid>-u1` ...) for: all `*_update` except member roles, `task_complete`, `task_uncomplete`, `task_move`, `task_reorder`, `task_day_reorder`, `task_postpone`, `section_move`, `section_reorder`, `project_pref_update`, `settings_update`, `view_options_set`, `view_options_reset`, `label_delete`, `label_delete_shared`. Everything else returns `[]`.

## Events

- `extra.root_id`: the task was completed or deleted together with this ancestor. `extra.section_id`: completed by archiving the section.
- `task.completed` of an occurrence: `extra = { is_occurrence: true, completion_id, reset_ids }`. Its undo is `task.uncompleted` with `is_occurrence`.
- `task.updated` with `extra.postponed` true or false (undone).
- `project.archived` and `project.unarchived` with `extra.for_user_id`: only for that person.
- `project.left`, `project.member_removed`, `workspace.member_removed`: `extra.user_id`. `project.deleted`, `workspace.deleted`: `extra.member_ids`.
- Deleting a project or section emits no events for the tasks inside.
- Shared labels: `object_id` is the name, `extra = { shared: true, name, new_name?, tasks }`.

## CSV

- `exportProjectCsv(store, project_id, { users?, relative_to?, file_url? }): string`
- `csvToCommands(csv, { project_id }, { now, lang, newId, members? }): { commands, problems: [{ line, message }], layout, description, labels }`
- Not exported: completed tasks, archived sections, reminders, the current date of a recurring task (only its rule). Spaces in label names become `_`.
