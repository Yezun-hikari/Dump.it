# HTTP API: AI and MCP

Part of [API.md](API.md); the same base path, tokens and errors apply.

## AI

Works with any OpenAI-compatible server: `AI_BASE_URL` (with `/v1`), `AI_API_KEY`, `AI_MODEL`, `AI_TRANSCRIBE_MODEL`. The server calls `<base>/chat/completions` and `<base>/audio/transcriptions`.

`GET /info` shows what is available: `features.ai` (filter and capture), `features.ai_transcribe` (recordings). Hide the functions if the flag is false or `settings.ai_enabled` is false. No endpoint saves anything.

| Endpoint | Request | Response |
|---|---|---|
| `POST /ai/filter` | `text` (up to 1000 characters), `lang?` | `{ query, lang }`, a query that `parseFilter` can read. Save it with this `lang` |
| `POST /ai/capture` | JSON `text` (up to 25,000 characters), `instructions?` (up to 2000), `lang?` | `{ tasks: TaskDraft[] }` |
| `POST /ai/capture` | JSON `transcript` (everything said so far, up to 25,000), `tasks?` (the current drafts, also edited ones), `instructions?`, `lang?` | `{ tasks }`, the complete new list |
| `POST /ai/capture` | `multipart/form-data`: `file` (up to 10 MB), `instructions?`, `lang?` | `{ tasks }` |
| `POST /ai/transcribe` | `multipart/form-data`: `file` (audio, up to 25 MB), `lang?` | `{ text }`. Without `lang` the model recognises the language |

`lang` is `de` or `en`; the default for filter and capture is the language of the user.

**TaskDraft**: `content, description, due, deadline, duration, project_id, section_id, labels, priority, assignee_id` in the form `task_add` expects, plus `unresolved`. At most 100. To save one: remove `unresolved`, add an `id`, and leave out ids that are null.

- `project_id: null` = nothing was said. The client then uses the project of the current view or the inbox. The same goes for the label or date of the view.
- `unresolved` maps `date, deadline, project, section, labels, assignee` to words of the model that match nothing or are ambiguous. Show them as a hint. Labels are never created silently.

**Files**: the content decides, not the name. JPEG, PNG and WebP need a model that can see. A PDF is passed on as an OpenAI `file` part, because the server has no PDF reader; models or servers without PDF support give `unsupported`. Text and Markdown must be UTF-8 with at most 200,000 characters.

**Ramble**: transcribe a piece of the recording, append it to the transcript, send the transcript with the current drafts, replace the list with the answer. Wait for an answer before sending the next request.

**Limits**: two running AI requests per user, 120 seconds each. A closed connection ends the request.

| Status | Code | Meaning |
|---|---|---|
| 403 | `forbidden` | switched off in the user's settings, or read-only token |
| 404 | `not_found` | not configured on this server |
| 413 | `invalid` | file too large |
| 415 | `unsupported` | this kind of file cannot be read by the server or the model |
| 429 | `rate_limited` | two requests are already running |
| 502 | `ai_unavailable` | AI server not reachable, too slow or refusing (wrong key, unknown model) |
| 502 | `ai_failed` | no usable answer, even after one correction; for filters also: cannot be expressed |

Names of projects, sections, labels and people go to the AI server together with the text. Material is marked as data, the model gets no tools, and its answer is checked field by field, so a hostile document can at worst suggest wrong drafts.

Inside the server, `cleanUpMail(app, user_id, { subject, text })` from `features/assistant/capture.ts` turns a forwarded mail into one `TaskDraft`, or null if AI is unavailable, switched off or fails.

## MCP

`POST /api/v1/mcp` is a server for the [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28), version `2026-07-28`, over streamable HTTP. Clients that open with `initialize` (`2025-11-25`, `2025-06-18`) work as well. There are no sessions and no event streams; `GET` and `DELETE` answer 405.

Address `https://<server>/api/v1/mcp`, header `Authorization: Bearer da_...`. Create the token under `POST /auth/tokens`. There is no OAuth, so an assistant must allow a fixed header. Example:

```json
{ "mcpServers": { "dumpit": { "type": "http", "url": "https://todo.example.org/api/v1/mcp", "headers": { "Authorization": "Bearer da_..." } } } }
```

| Token | Tools |
|---|---|
| `read` and `write` | `get_overview`, `find_tasks`, `get_task`, `get_completed_tasks`, `get_activity` |
| `write` only | `add_tasks`, `update_task`, `move_task`, `reschedule_task`, `complete_task`, `delete_task`, `add_project`, `add_section`, `add_comment` |

Arguments are described in `tools/list`. Tools call the REST API with the same token, so roles and limits are identical. Mistakes in arguments and refusals come back as a tool result with `isError: true`, for example `not_found: task not found`.

Requests with an `Origin` header are only accepted from `PUBLIC_URL`. At most 120 requests per minute and user.
