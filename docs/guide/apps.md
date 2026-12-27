# Apps

All apps need the address of your Dump.it server at the first start. They keep working without a connection and send changes later. The [watch app](#wear-os) can do less.

## Web

Open the address of your server in a browser. Over HTTPS the page can be installed as an app and receives push messages. iPhone and iPad use this way.

Over plain `http://`, browsers offer no installation, no push messages and no microphone. See [HTTPS](../SELF-HOSTING.md#https).

## Windows

| Download | |
|---|---|
| [Installer](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-Setup.exe) | the usual way |
| [ZIP](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-portable.zip) | without installation |

The files are not signed, so SmartScreen shows a warning: choose “More info”, then “Run anyway”.

Under **Settings → Desktop app** you set shortcuts that add a task or open Dump.it while another program is in front, and whether it starts with the computer.

## macOS

Download the [disk image](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.dmg), open it and drag Dump.it into the Applications folder. It runs on macOS 13 or later, on Apple and Intel processors.

The app is not signed by Apple, so macOS blocks the first start:

1. Open Dump.it and close the warning.
2. Open **System Settings → Privacy & Security** and scroll down.
3. Next to the message about Dump.it, choose **Open Anyway** and enter your password. The button is there for about an hour after the attempt.

Expect the same after installing a new version. macOS may then also ask again for these permissions:

- **Local network:** needed when your server is in your home network
- **Notifications:** needed for reminders. To keep them on the screen, choose the persistent style in the system settings
- **Microphone:** only for dictating and voice comments

Closing the window keeps Dump.it running in the menu bar. **Settings → Desktop app** works as on Windows. The shortcuts are <kbd>Cmd</kbd>+<kbd>Ctrl</kbd>+<kbd>K</kbd> for adding a task, <kbd>R</kbd> instead of <kbd>K</kbd> for dictating and <kbd>O</kbd> for opening Dump.it. If macOS refuses the automatic start, add Dump.it yourself under **System Settings → General → Login Items**.

## Android

Download the [APK](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it.apk) and allow the installation from this source. You need Android 8.0 or later.

- **Widgets** for a task list, for adding a task and for your daily goal
- **Tile** in the quick settings for adding a task
- **Share** text, links and files from other apps as a task or comment
- **Reminders** without Google services. Urgent ones ring like an alarm; choose the device for them under **Settings → Reminders**

If the server address is an IP address with `http://`, such as `http://192.168.1.10:8080`, recordings and videos in comments do not play inside the app. Tap the file to open it in the browser, or use [HTTPS](../SELF-HOSTING.md#https).

## Wear OS

The watch app shows overdue tasks and those of today, completes them and adds new ones by voice or keyboard. Tasks added without a connection are sent the next time you open the app. The watch talks to your server directly and needs neither the phone app nor Google Play.

It has no reminders of its own: the watch shows those of the Android app on your phone. Urgent ones only ring on the phone.

You need a watch with Wear OS 3 or later, a computer with [ADB](https://developer.android.com/tools/releases/platform-tools) in the same Wi-Fi, and the [APK](https://github.com/Yezun-hikari/Dump.it/releases/latest/download/Dump.it-wear.apk).

1. On the watch, open **Settings → About watch → Versions** and tap **Build number** seven times. The path differs slightly between manufacturers.
2. In the new **Developer options**, turn on **ADB debugging** and **Wireless debugging**.
3. Under **Wireless debugging**, choose **Pair new device**. Enter the address, port and code it shows:

   ```sh
   adb pair 192.168.1.20:37123
   ```

4. Connect with the address and port on the page **Wireless debugging** itself; the port is a different one. Then install the app:

   ```sh
   adb connect 192.168.1.20:41234
   adb install -r Dump.it-wear.apk
   ```

5. In the web app, create a token with the access “Read and change” under **Settings → Integrations → API tokens**.
6. Send the address of your server and the token to the watch, so that you do not have to type them there:

   ```sh
   adb shell am start -n app.dumpit.wear/.MainActivity --es server https://todo.example.org --es token da_...
   ```

7. Turn **Wireless debugging** off again. It drains the battery.

You can also enter both on the watch. To change them later, choose **Disconnect** at the end of the list first. If the watch is lost, delete the token in the web app.

## Updates

The apps do not update themselves. Install the new version over the old one. New versions are listed under [Releases](https://github.com/Yezun-hikari/Dump.it/releases).

## Calendars

- **Tasks in your calendar:** create an iCal address under **Settings → Calendars** and subscribe to it in your calendar app. Whoever knows the address can read the tasks.
- **Events in Dump.it:** add the iCal address of another calendar on the same page.

Each direction is read-only.

## AI assistants

Dump.it is an MCP server. Create a token under **Settings → Integrations** and enter the address shown there in your assistant. Details: [AI and MCP](../API-ASSISTANT.md#mcp).
