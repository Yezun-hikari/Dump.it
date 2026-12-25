# Dump.it

Eine To-do-App mit eigenem Server. Dump.it läuft als Webseite, unter Windows und auf Android. Alle Daten liegen in einem Docker-Container auf deinem Rechner oder Server. Der Funktionsumfang orientiert sich an Todoist, das Projekt hat mit Todoist oder Doist aber nichts zu tun.

## Schnellstart

Du brauchst Docker mit Compose auf einem 64-Bit-System (x86 oder ARM, zum Beispiel ein Raspberry Pi 4 mit 64-Bit-System).

1. Dateien holen:
   ```sh
   git clone https://github.com/Yezun-hikari/Dump.it.git
   cd Dump.it
   ```
2. Starten:
   ```sh
   docker compose up -d
   ```
3. `http://localhost:8080` öffnen und ein Konto anlegen. Das erste Konto verwaltet den Server. Weitere Personen brauchen danach eine Einladung.

Compose lädt das fertige Image. Ist es nicht erreichbar, wird es aus dem Quellcode gebaut, das dauert beim ersten Mal ein paar Minuten.

Lege das erste Konto gleich nach dem Start an: Bis dahin kann das jeder, der den Server erreicht.

HTTPS, E-Mail, KI, Backup und Updates stehen in [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md).

## Funktionen

- **Aufgaben:** Unteraufgaben, Beschreibung, Prioritäten, Labels, Kommentare mit Dateien, Fälligkeit, Deadline, Dauer, Wiederholungen, Erinnerungen
- **Schnelleingabe:** Datum, Projekt, Label und Priorität direkt im Text, zum Beispiel `Müll rausbringen jeden Dienstag 19 Uhr #Haushalt p2`, auf Deutsch und Englisch
- **Ansichten:** Eingang, Heute, Demnächst, Projekte mit Abschnitten als Liste, Board, Tabelle oder Kalender, eigene Filter mit Abfragesprache, Suche
- **Zusammenarbeit:** geteilte Projekte, Teams mit Ordnern und Rollen, Zuweisungen, Benachrichtigungen, Aktivitätsverlauf
- **Auswertung:** Tages- und Wochenziele, Karma
- **Offline:** Änderungen gehen auch ohne Verbindung und werden später abgeglichen
- **Import und Export:** Todoist-Backup oder CSV einlesen, eigene Daten als JSON oder CSV ausgeben, Vorlagen
- **Kalender:** Aufgaben als iCal-Feed abonnieren, fremde iCal-Kalender einblenden
- **Schnittstellen:** REST-API, Webhooks, MCP
- **Konto:** Zwei-Faktor-Anmeldung, Übersicht der angemeldeten Geräte
- **Optional:** Ortssuche für Erinnerungen, Aufgaben per E-Mail, Filter und Aufgaben per KI (auch lokal mit Ollama)

Bezahlstufen gibt es nicht, alle Funktionen sind für alle da.

### Nicht enthalten

- Direkte Anbindung an Google Kalender und Outlook. Ersatz ist iCal, das nur in eine Richtung überträgt.
- Add-ons für Slack, Teams, Gmail oder Zapier. Dafür gibt es API, Webhooks und MCP.
- Anmeldung mit Google oder Apple
- Apps für iOS, macOS und Wear OS. Auf diesen Geräten bleibt die Webseite, außer auf der Uhr.
- Erweiterungen für die Oberfläche und eine Browser-Erweiterung

## Apps

Die Apps hängen an den [Releases](https://github.com/Yezun-hikari/Dump.it/releases). Beim ersten Start gibst du die Adresse deines Servers ein.

- **Web:** im Browser öffnen. Über HTTPS lässt sich die Seite als App installieren.
- **Windows:** `Dump.it-Setup-….exe` ausführen oder die ZIP-Datei entpacken, dann ohne Installation. Beides ist nicht signiert, deshalb warnt Windows SmartScreen: „Weitere Informationen“, dann „Trotzdem ausführen“.
- **Android** (ab 8.0): APK herunterladen und die Installation aus dieser Quelle erlauben. Heißt die Datei `…-debug.apk`, ist sie nur mit einem Testschlüssel signiert. Der wechselt mit jedem Release, vor einem Update musst du die App dann deinstallieren.

`localhost` meint immer das Gerät selbst. Auf dem Handy gehört dort die Adresse des Servers hin, etwa `http://192.168.1.10:8080`. Bei `http://` gehen Passwort und Daten unverschlüsselt durchs Netz, nutze das nur im eigenen Heimnetz.

## Entwicklung

Voraussetzung ist Node 26.

```sh
npm ci
npm test
npm run typecheck
npm run build -w @dumpit/web
```

Server mit lokalem Datenordner starten (Bash, danach läuft die gebaute Webseite unter Port 8080):

```sh
DATA_DIR=./data node apps/server/src/main.ts
```

| Ordner | Inhalt |
|---|---|
| `packages/shared` | gemeinsame Logik von Server und Clients |
| `apps/server` | API, Datenbank (SQLite), Abgleich |
| `apps/web` | Oberfläche für alle Plattformen |
| `apps/desktop` | Windows-App (Electron) |
| `apps/mobile` | Android-App (Capacitor) |

Aufbau und Regeln stehen in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Release

Version in den `package.json` von `apps/server`, `apps/desktop` und `apps/mobile` anpassen und den passenden Tag pushen, zum Beispiel `v0.1.0`. GitHub Actions baut dann das Image, die Windows-Setup-Datei und die APK.

Für eine richtig signierte APK braucht das Repository die Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` und `ANDROID_KEY_PASSWORD`. Sichere den Keystore außerhalb des Repositorys: Ohne ihn lassen sich installierte Apps nicht mehr aktualisieren.
