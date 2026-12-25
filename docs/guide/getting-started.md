# Getting started

From nothing to the first task in a few minutes. If you only want to look around, open the [demo](https://yezun.de/Dump.it/demo/).

## 1. Start the server

You need Docker with Compose on a 64-bit system, for example a PC, a NAS or a Raspberry Pi 4 with a 64-bit OS.

```sh
mkdir dumpit
cd dumpit
curl -fsSLO https://raw.githubusercontent.com/Yezun-hikari/Dump.it/main/compose.yaml
docker compose up -d
```

In Windows PowerShell, write `curl.exe` instead of `curl`.

## 2. Create the first account

Open `http://localhost:8080` and create an account **right away**. The first account manages the server, and until it exists, anyone who can reach the server can create it. After that, new people need an invitation.

## 3. Connect your devices

| Device | What to do |
|---|---|
| Browser | Open the address of your server |
| Windows | Install the [Windows app](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-Setup.exe) and enter the address of your server |
| Mac | Install the [macOS app](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.dmg), [allow it once](apps.md#macos) and enter the address of your server |
| Android | Install the [APK](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.apk) and enter the address of your server |
| Wear OS | Install the [watch app](apps.md#wear-os) with ADB |

`localhost` always means the device itself. On a phone, use the address of the server in your network, such as `http://192.168.1.10:8080`. More under [Apps](apps.md).

## 4. Bring your tasks along

Coming from Todoist? Download a backup there, then open **Settings → Import & export → Import from Todoist** and choose the ZIP file or the CSV file of a single project. Every import creates new projects.

## 5. Add a task

Press <kbd>Q</kbd> and type:

```text
Take out the bins every Tuesday 7pm p2
```

Date, repetition and priority are recognised while you type. [Tasks and dates](tasks.md) shows everything you can write.

## Next steps

- [HTTPS](../SELF-HOSTING.md#https), before you use the server over the internet
- [E-mail](../SELF-HOSTING.md#e-mail) for invitations, new passwords and reminders
- [Backup](../SELF-HOSTING.md#backup), because the automatic backups are on the same disk as the data
