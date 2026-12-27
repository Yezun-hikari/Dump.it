# HTTP API: GitHub

Part of [API.md](API.md); the same base path and errors apply. All endpoints below need a login. API tokens get `403 forbidden`, because they would otherwise give access to GitHub.

The types are in [`packages/shared/src/github.ts`](../packages/shared/src/github.ts). The server calls GitHub with the token of the user for every request and stores no issues. `body_html` is HTML rendered by GitHub and passed on unfiltered, so clients must filter it before they show it. Setup: [Self-hosting](SELF-HOSTING.md#github).

## Connection

| Endpoint | Request | Response |
|---|---|---|
| `GET /github` | | `GithubStatus` |
| `POST /github/device` | | `GithubDevice`. 404 without `GITHUB_CLIENT_ID` |
| `POST /github/device/poll` | | `GithubDevicePoll`. 404 `not_found` without a running attempt, 400 `github_denied` or `github_expired` when it is over. After 429 or 502 the attempt is still running, ask again |
| `POST /github/token` | `token` | `GithubStatus`. 400 `github_token_invalid` when GitHub refuses it |
| `DELETE /github` | | 204. Deletes the token and the chosen repositories. Linked tasks stay |
| `GET /github/repos` | `?q=` | `{ results: GithubRepo[] }`, the most recently used ones, at most 100 |
| `PUT /github/repos` | `repos` | `GithubStatus`. New entries must exist, at most 30 |

## Issues and pull requests

| Endpoint | Request | Response |
|---|---|---|
| `GET /github/items` | `?filter=assigned\|mentioned\|created\|pulls\|repo`, `repo=owner/name` (only and always with `filter=repo`), `type=issue\|pr` (only with `filter=repo`, default `issue`), `state=open\|closed` (default `open`), `q`, `cursor` | `GithubItems`, last changed first. `assigned`, `mentioned` and `created` are issues, `pulls` are pull requests I take part in or am asked to review |
| `POST /github/items` | `GithubNewIssue` | 201 `{ repo, number }`, with the current name if the repository was renamed |
| `GET /github/items/:owner/:repo/:number` | | `GithubDetail` with the latest 50 comments |
| `GET /github/items/:owner/:repo/:number/comments` | `?cursor=` (`older_cursor`) | `GithubComments` |
| `PATCH /github/items/:owner/:repo/:number` | `GithubItemPatch` | `GithubDetail`. 400 for pull requests. Labels, assignees and state are changed in this order; after an error the earlier ones may already be changed, so load the issue again |
| `POST /github/items/:owner/:repo/:number/task` | `project_id?` | `{ task_id }`: 201 for a new task, 200 if there is one already. 400 for pull requests |
| `GET /github/repos/:owner/:repo` | | `GithubRepoDetail` |
| `GET /github/repos/:owner/:repo/people` | `?q=`, `for=mention\|assign` | `{ results: GithubUser[] }`, at most 10 |
| `POST /github/preview` | `GithubPreview`: `text`, `repo?` (the target of short references such as `#1`) | `{ html }`, `text` rendered by GitHub, also unfiltered |

## Comments and reactions

| Endpoint | Request | Response |
|---|---|---|
| `POST /github/comments` | `subject_id`, `body` | 201 `GithubComment` |
| `PATCH /github/comments/:id` | `body` | `GithubComment`. 403 for comments of other people |
| `DELETE /github/comments/:id` | | 204. 403 for comments of other people |
| `POST /github/reactions` | `subject_id`, `content`, `on` (boolean) | `{ reactions: GithubReactions[] }`, all of the subject |

## Unread

| Endpoint | Request | Response |
|---|---|---|
| `GET /github/unread` | | `GithubUnread`. The server asks GitHub at most once a minute per user |
| `POST /github/unread/:thread_id/read` | | 204. Marks it as read on GitHub too |

## Linked tasks

A task made from an issue has the title as its name and the address of the issue as its description. The server looks every five minutes whether linked issues were closed, whatever the reason, and completes their tasks for good, also repeating ones. Closing an issue in Dump.it completes the task at once. Completing, changing or deleting the task never changes the issue. A task that is reopened stays open until the issue is reopened and closed again.

## Errors

Errors of GitHub are never passed on as 401, because a client takes that for the end of its own session.

| Status | Code | Meaning |
|---|---|---|
| 409 | `conflict` | the connection changed while the request was running |
| 409 | `github_not_connected` | no connection |
| 409 | `github_reconnect` | GitHub refuses the stored token, or the server cannot decrypt it |
| 403 | `github_forbidden` | the token or the user lacks the permission, or the organisation does not allow the app |
| 404 | `not_found` | does not exist or is not visible to this user |
| 422 | `github_rejected` | GitHub does not accept the values |
| 429 | `github_rate_limited` | the limit of GitHub is used up |
| 502 | `github_unavailable` | GitHub does not answer or answers with an error, or the device flow is not enabled for `GITHUB_CLIENT_ID` (see the log) |
