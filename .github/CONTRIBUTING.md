# Contributing

Thank you for helping. English and German are both fine in issues and pull requests; code, comments and documentation are in English.

## Issues

Use the [templates](https://github.com/Yezun-hikari/Dump.it/issues/new/choose). For larger changes, open an issue before you write code, so that we can agree on the direction.

## Set up

You need Node 26.

```sh
npm ci
npm run build -w @dumpit/web
DATA_DIR=./data node apps/server/src/main.ts   # Bash, http://localhost:8080
npm run dev -w @dumpit/web                     # http://localhost:5173 with live reload, needs the server
```

| What | Command |
|---|---|
| Tests and types | `npm test`, `npm run typecheck` |
| Demo page | `npm run build:demo -w @dumpit/web` |
| Documentation | in `site`: `npm ci`, then `npm run dev` |

The Windows and Android apps have their own instructions: [platform interface](../docs/PLATFORM.md), [Android](../apps/mobile/README.md).

## Rules

- Read [Architecture](../docs/ARCHITECTURE.md) first. Every change of data is a command in `packages/shared`.
- New logic comes with tests.
- Texts of the interface exist in English and German (`apps/web/src/i18n`).
- Do not copy texts, logos or code from Todoist.
- One topic per pull request.
