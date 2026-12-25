# Apps

All apps need the address of your Dump.it server at the first start. They keep working without a connection and send changes later.

## Web

Open the address of your server in a browser. Over HTTPS the page can be installed as an app and receives push messages. iPhone, iPad and Mac use this way.

Over plain `http://`, browsers offer no installation, no push messages and no microphone. See [HTTPS](../SELF-HOSTING.md#https).

## Windows

| Download | |
|---|---|
| [Installer](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-Setup.exe) | the usual way |
| [ZIP](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-portable.zip) | without installation |

The files are not signed, so SmartScreen shows a warning: choose “More info”, then “Run anyway”.

Under **Settings → Desktop app** you set shortcuts that add a task or open Dump.it while another program is in front, and whether it starts with the computer.

## Android

Download the [APK](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.apk) and allow the installation from this source. You need Android 8.0 or later.

- **Widgets** for a task list, for adding a task and for your daily goal
- **Tile** in the quick settings for adding a task
- **Share** text, links and files from other apps as a task or comment
- **Reminders** without Google services. Urgent ones ring like an alarm; choose the device for them under **Settings → Reminders**

## Updates

The Windows and Android apps do not update themselves. Install the new version over the old one. New versions are listed under [Releases](https://github.com/Yezun-hikari/Dump.it/releases).

## Calendars

- **Tasks in your calendar:** create an iCal address under **Settings → Calendars** and subscribe to it in your calendar app. Whoever knows the address can read the tasks.
- **Events in Dump.it:** add the iCal address of another calendar on the same page.

Each direction is read-only.

## AI assistants

Dump.it is an MCP server. Create a token under **Settings → Integrations** and enter the address shown there in your assistant. Details: [AI and MCP](../API-ASSISTANT.md#mcp).
