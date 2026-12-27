<div align="center">

<img src="docs/images/logo.svg" width="88" alt="">

# Dump.it

**The to-do app that belongs to you.**

Tasks, projects and teams on your own server. In the browser, on Windows, macOS, Android and Wear OS.

**[Try the demo](https://yezun.de/Dump.it/demo/)** · **[Documentation](https://yezun.de/Dump.it/)**

[![CI](https://github.com/Yezun-hikari/Dump.it/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Yezun-hikari/Dump.it/actions/workflows/ci.yml) [![Latest version](https://img.shields.io/github/v/release/Yezun-hikari/Dump.it?label=version&color=017c59)](https://github.com/Yezun-hikari/Dump.it/releases/latest)

<a href="https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-Setup.exe"><img src="docs/images/download-windows.svg" height="56" alt="Download Dump.it for Windows"></a> <a href="https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.dmg"><img src="docs/images/download-macos.svg" height="56" alt="Download Dump.it for macOS"></a> <a href="https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.apk"><img src="docs/images/download-android.svg" height="56" alt="Download Dump.it for Android"></a> <a href="https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-portable.zip"><img src="docs/images/download-portable.svg" height="56" alt="Download the portable Windows version"></a> <a href="#quick-start"><img src="docs/images/download-server.svg" height="56" alt="Quick start for the server"></a>

The buttons always download the latest version. The apps need a Dump.it server, see [Quick start](#quick-start).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board.png" alt="Project as a board with the columns Ideas, In progress, Review and Ready to launch">
</picture>

</div>

All data stays in a Docker container on your computer or server. There are no paid plans, everybody gets every feature. The feature set is modelled on Todoist, but the project is not affiliated with Todoist or Doist. The interface is available in English and German.

## A closer look

### Type instead of click

Dump.it recognises date, project, label and priority as you type, in English and German: `Take out the bins every Tuesday 7pm #Home p2`.

<img src="docs/images/quick.png" alt="Quick add with recognised date, project, label and priority">

### Your week at a glance

Tasks with a time and duration appear in the calendar, where you can drag them around. Subscribed iCal calendars are shown next to them.

<img src="docs/images/calendar.png" alt="Week view of the calendar with tasks as time blocks">

### Work together

Share projects, assign tasks, and comment with files and voice messages.

<img src="docs/images/detail.png" alt="Task with sub-tasks, comments and an assignee">

### On the go

The Android app has widgets, sends reminders without Google services and keeps working offline.

<p align="center">
  <img src="docs/images/phone.png" width="270" alt="Today view on a phone">
  &nbsp;&nbsp;
  <img src="docs/images/phone-dark.png" width="270" alt="Project on a phone in the dark theme">
</p>

## Quick start

You need Docker with Compose on a 64-bit system (x86 or ARM, for example a Raspberry Pi 4 with a 64-bit OS). The finished image is downloaded from GitHub, you do not need the source code.

1. Download [compose.yaml](https://raw.githubusercontent.com/Yezun-hikari/Dump.it/main/compose.yaml) into a new folder:
   ```sh
   mkdir dumpit
   cd dumpit
   curl -fsSLO https://raw.githubusercontent.com/Yezun-hikari/Dump.it/main/compose.yaml
   ```
   In Windows PowerShell, write `curl.exe` instead of `curl`.
2. Start the server:
   ```sh
   docker compose up -d
   ```
3. Open `http://localhost:8080` and create an account. The first account manages the server. Everybody else needs an invitation after that.

Create the first account right after starting: until then, anyone who can reach the server can do it.

To update, run `docker compose pull` and then `docker compose up -d`. Settings, HTTPS, e-mail, AI, GitHub and backups are covered in the [self-hosting guide](docs/SELF-HOSTING.md).

## Features

- **Tasks:** sub-tasks, descriptions, priorities, labels, comments with files, due dates, deadlines, durations, recurring dates, reminders
- **Views:** Inbox, Today, Upcoming, projects with sections as list, board, table or calendar, custom filters with a query language, search
- **Collaboration:** shared projects, teams with folders and roles, assignments, notifications, activity log
- **Productivity:** daily and weekly goals, karma
- **Offline:** changes work without a connection and are synchronised later
- **Import and export:** read a Todoist backup or CSV, export your data as JSON or CSV, templates
- **Calendar:** subscribe to your tasks as an iCal feed, show other iCal calendars
- **GitHub:** read and answer issues and pull requests, formatted like on GitHub, turn issues into tasks ([guide](docs/guide/github.md))
- **Interfaces:** [REST API](docs/API.md), [webhooks](docs/API-MESSAGING.md#webhooks), [MCP](docs/API-ASSISTANT.md#mcp)
- **Account:** two-factor authentication, overview of signed-in devices
- **Optional:** place search for reminders, tasks by e-mail, filters and tasks with AI (also locally with Ollama)

### Not included

- Direct connection to Google Calendar and Outlook. iCal replaces it, but only transfers in one direction.
- Add-ons for Slack, Teams, Gmail or Zapier. Use the API, webhooks and MCP instead.
- Sign-in with Google or Apple
- An app for iOS. iPhone and iPad can use the website.
- Interface extensions and a browser extension

## Apps

Enter the address of your server when you start an app for the first time. Older versions are listed under [Releases](https://github.com/Yezun-hikari/Dump.it/releases).

| Platform | Download | Note |
|---|---|---|
| Web | Open the address of your server in a browser | Over HTTPS the page can be installed as an app. |
| Windows | [Installer](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-Setup.exe) or [ZIP without installation](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-portable.zip) | Not signed, so SmartScreen shows a warning: choose “More info”, then “Run anyway”. |
| macOS 13 or later | [Disk image](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.dmg) | Not signed by Apple, so macOS blocks the first start: [allow it once](docs/guide/apps.md#macos). |
| Android 8.0 or later | [APK](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.apk) | Allow installation from this source. |
| Wear OS 3 or later | [APK](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-wear.apk) | Installed with ADB, see the [instructions](docs/guide/apps.md#wear-os). |

`localhost` always means the device itself. On a phone, enter the address of the server, such as `http://192.168.1.10:8080`. With `http://`, passwords and data travel unencrypted, so use it only in your home network.

## Development

You need Node 26.

```sh
npm ci
npm test
npm run typecheck
npm run build -w @dumpit/web
```

Start the server with a local data folder (Bash; the built website then runs on port 8080):

```sh
DATA_DIR=./data node apps/server/src/main.ts
```

| Folder | Content |
|---|---|
| `packages/shared` | logic shared by server and clients |
| `apps/server` | API, database (SQLite), synchronisation |
| `apps/web` | interface for all platforms |
| `apps/desktop` | Windows and macOS app (Electron) |
| `apps/mobile` | Android app (Capacitor) and Wear OS app (Kotlin) |

Structure and rules are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), the HTTP API in [docs/API.md](docs/API.md). [All documentation](https://yezun.de/Dump.it/)

### Release

Set the version in the `package.json` of `apps/server`, `apps/desktop` and `apps/mobile` and push the matching tag, for example `v0.1.0`. GitHub Actions then builds the image, the Windows files, the macOS disk image and both APKs.

The files have the same names in every release, so the download links above always lead to the latest version.

Properly signed APKs need the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Without them only `Dump.it-debug.apk` and `Dump.it-wear-debug.apk` with a test key are built, and the APK links above lead nowhere. Keep a copy of the keystore outside the repository: without it, installed apps can no longer be updated.

## License

[MIT](LICENSE)
