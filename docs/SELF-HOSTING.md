# Dump.it selbst betreiben

Alle Befehle laufen im Ordner mit der `compose.yaml`.

## Einstellungen

Ohne Einstellungen läuft alles. Zum Ändern `.env.example` nach `.env` kopieren, Werte eintragen und `docker compose up -d` ausführen.

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `8080` | Port auf deinem Rechner. `127.0.0.1:8080` macht den Server nur auf dem Rechner selbst erreichbar |
| `PUBLIC_URL` | leer | Adresse, unter der der Server erreichbar ist, etwa `https://todo.example.org`. Nötig für E-Mails |
| `TRUST_PROXY` | `false` | `true`, wenn ein Reverse Proxy davor steht. Ohne Proxy auf `false` lassen, sonst lässt sich die Begrenzung der Anmeldeversuche umgehen |
| `REGISTRATION` | `invite` | `open`: jeder darf ein Konto anlegen, `invite`: nur mit Einladung, `closed`: niemand. Das erste Konto geht immer |
| `PUBLIC_PROJECTS` | `true` | Projekte dürfen über einen öffentlichen Link gezeigt werden |
| `MAX_UPLOAD_MB` | `100` | größte Datei in MB |
| `ALLOW_PRIVATE_URLS` | `false` | Webhooks und Kalender-Abos dürfen Adressen im privaten Netz aufrufen |
| `SMTP_URL`, `MAIL_FROM` | leer | E-Mails verschicken |
| `IMAP_URL`, `MAIL_ADDRESS` | leer | Aufgaben per E-Mail anlegen |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TRANSCRIBE_MODEL` | leer | KI-Funktionen |
| `GEOCODER_URL` | leer | Adresssuche für Erinnerungen an einem Ort, siehe [unten](#adresssuche) |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` oder `error` |
| `DOMAIN` | leer | nur für `compose.https.yaml` |

Hat der Admin die Registrierung oder öffentliche Projekte in der App geändert, gilt der Wert aus der App.

## HTTPS

Dump.it läuft auch über `http://`. Dann ist nichts verschlüsselt, und im Browser fehlen:

- Push-Benachrichtigungen
- Mikrofon für die Spracheingabe
- Installation als App und Start ohne Verbindung

Das verlangen die Browser so, nur `http://localhost` ist ausgenommen. Die Apps für Windows und Android zeigen Benachrichtigungen auch ohne HTTPS. Aus dem Internet sollte der Server nur über HTTPS erreichbar sein.

### Mit Caddy

Du brauchst einen Domainnamen, der auf den Server zeigt, und die offenen Ports 80 und 443. Das Zertifikat holt Caddy selbst.

In `.env`:

```sh
DOMAIN=todo.example.org
COMPOSE_FILE=compose.yaml:compose.https.yaml
```

Unter Windows steht zwischen den Dateinamen ein Semikolon statt des Doppelpunkts. Danach `docker compose up -d`. Port 8080 ist dann nicht mehr offen.

### Mit einem vorhandenen Reverse Proxy

Der Proxy leitet auf Port 8080 weiter, muss WebSockets durchlassen und `X-Forwarded-For`, `X-Forwarded-Proto` und `X-Forwarded-Host` setzen. In `.env`:

```sh
PORT=127.0.0.1:8080
PUBLIC_URL=https://todo.example.org
TRUST_PROXY=true
```

Der Proxy darf keine Uploads ablehnen, die kleiner als `MAX_UPLOAD_MB` sind. Bei nginx ist das `client_max_body_size`.

### Mit Tailscale

Das geht ohne eigene Domain und ohne offene Ports. Alle Geräte müssen in deinem Tailscale-Netz sein.

```sh
tailscale serve --bg 8080
```

Der Befehl zeigt die Adresse an. Trage sie als `PUBLIC_URL` ein, dazu `PORT` und `TRUST_PROXY` wie beim Reverse Proxy.

## E-Mail

Ohne E-Mail funktioniert alles außer dem Versand: Links für Einladungen und neue Passwörter kopierst du aus der App und verschickst sie selbst.

```sh
PUBLIC_URL=https://todo.example.org
SMTP_URL=smtps://benutzer:passwort@mail.example.org:465
MAIL_FROM="Dump.it <todo@example.org>"
```

`smtps://` gehört zu Port 465, `smtp://` zu Port 587. Sonderzeichen in Benutzer und Passwort werden kodiert, aus `@` wird `%40`. Ohne `PUBLIC_URL` verschickt der Server nichts. Schlägt der Versand fehl, steht der Grund in `docker compose logs dumpit`.

Für Aufgaben per E-Mail braucht der Server ein eigenes Postfach, das er über `IMAP_URL` abruft. `MAIL_ADDRESS` ist die Adresse dieses Postfachs. Nimm nicht dein persönliches.

## KI mit Ollama

Dump.it spricht mit jeder Schnittstelle, die zu OpenAI kompatibel ist. Mit [Ollama](https://ollama.com) bleiben die Daten auf deinem Rechner:

```sh
AI_BASE_URL=http://host.docker.internal:11434/v1
AI_MODEL=name-des-modells
```

`ollama list` zeigt die installierten Modelle. Läuft Ollama unter Linux direkt auf dem Server, muss es auch für Container erreichbar sein: `OLLAMA_HOST=0.0.0.0` für den Ollama-Dienst setzen und Port 11434 in der Firewall nach außen sperren.

Für Spracheingabe muss die Schnittstelle zusätzlich `/audio/transcriptions` anbieten, `AI_TRANSCRIBE_MODEL` ist das Modell dafür. Bei einem fremden Anbieter gehen die eingegebenen Texte und Aufnahmen an diesen Anbieter.

## Adresssuche

Eine Erinnerung an einem Ort braucht Koordinaten. Mit `GEOCODER_URL` lässt sich stattdessen eine Adresse suchen. Ohne den Wert gibt es die Suche nicht, und es wird nichts abgefragt.

```sh
GEOCODER_URL=https://nominatim.openstreetmap.org
```

**Datenschutz:** Jede gesuchte Adresse geht an den Betreiber dieses Dienstes, zusammen mit der Sprache und der IP-Adresse deines Servers. Name, E-Mail-Adresse und IP-Adresse der Person, die sucht, gehen nicht mit. Gesucht wird nur auf Knopfdruck, nicht schon beim Tippen.

Der öffentliche Dienst von OpenStreetMap erlaubt [höchstens eine Anfrage pro Sekunde](https://operations.osmfoundation.org/policies/nominatim/) und ist nur für wenige Nutzer gedacht. Mit einem eigenen [Nominatim](https://nominatim.org) bleiben die Adressen bei dir. Steht es im privaten Netz, braucht es zusätzlich `ALLOW_PRIVATE_URLS=true`. Das gilt dann auch für Webhooks und Kalender-Abos.

## Backup

Der Server legt jeden Tag, an dem sich etwas geändert hat, selbst ein Backup in `/data/backups` an und behält die letzten 21. Admins können in der App weitere anlegen und als ZIP herunterladen. Lade regelmäßig eins herunter, denn die Backups liegen auf derselben Platte wie die Daten.

So stellst du ein heruntergeladenes Backup wieder her. Die Datei liegt im aktuellen Ordner, hier heißt sie `dumpit.zip`:

```sh
docker compose stop dumpit
docker compose run --rm -v "${PWD}:/backup:ro" dumpit node src/main.ts restore /backup/dumpit.zip --force
docker compose up -d
```

Für ein Backup auf dem Server nimmst du `/data/backups/<Name>` statt der ZIP-Datei. Die bisherigen Daten bleiben in `/data/before-restore-<Zeit>` und können gelöscht werden, wenn alles läuft. Danach müssen sich alle neu anmelden und API-Tokens neu anlegen, denn sonst würden auch seither gesperrte wieder gelten. Es gelten die Passwörter, Freigabelinks und offenen Einladungen von damals: Was du seither gesperrt hast, musst du noch einmal sperren.

### Kopie des ganzen Volumes

Datenbank und Dateien liegen im Volume `dumpit_data`. Halte den Server für die Kopie an, damit sie vollständig ist:

```sh
docker compose stop dumpit
docker run --rm -v dumpit_data:/data:ro -v "${PWD}:/backup" alpine tar czf /backup/dumpit-backup.tar.gz -C /data .
docker compose start dumpit
```

Bewahre die Datei auf einem anderen Gerät auf. Sie enthält alle Daten unverschlüsselt.

### Kopie des Volumes wiederherstellen

Das ersetzt alles, was gerade auf dem Server liegt. Die Datei muss `dumpit-backup.tar.gz` heißen und im aktuellen Ordner liegen. Der erste Befehl legt auf einem neuen Server das Volume an.

```sh
docker compose create
docker compose stop dumpit
docker run --rm -v dumpit_data:/data -v "${PWD}:/backup:ro" alpine sh -c "tar tzf /backup/dumpit-backup.tar.gz > /dev/null && find /data -mindepth 1 -delete && tar xzf /backup/dumpit-backup.tar.gz -C /data"
docker compose up -d
```

`docker compose down -v` löscht das Volume und damit alle Daten. Ohne `-v` bleiben sie erhalten.

## Update

Vorher ein Backup machen: Eine neue Version stellt die Datenbank um, danach startet die alte Version nicht mehr damit.

```sh
git pull
docker compose pull
docker compose up -d
```

Hast du das Image selbst gebaut, nimm statt der letzten beiden Befehle `docker compose up -d --build`.

## Passwort vergessen, ohne E-Mail

Der Admin erzeugt in der App in der Verwaltung der Benutzer einen Link und gibt ihn weiter. Er gilt 24 Stunden.

Hat der Admin selbst das Passwort vergessen, erzeugt dieser Befehl einen Link, der eine Stunde gilt. Am Ende steht die E-Mail-Adresse des Kontos:

```sh
docker compose exec dumpit node --input-type=module -e "import { loadConfig } from './src/config.ts'; import { Db } from './src/db.ts'; import { AppContext } from './src/context.ts'; import { createResetLink } from './src/routes/auth.ts'; const app = new AppContext(loadConfig(), new Db('/data')); const user = app.db.get('SELECT id FROM user WHERE email = ?', process.argv[1]); console.log(user ? createResetLink(app, user.id, app.config.publicUrl ?? 'http://localhost:8080', 1) : 'Kein Konto mit dieser Adresse')" admin@example.org
```

Ohne `PUBLIC_URL` beginnt der Link mit `http://localhost:8080`. Ersetze das bei Bedarf durch die Adresse deines Servers.

## Fehlersuche

- `docker compose ps` zeigt, ob der Container läuft und `healthy` ist.
- `docker compose logs dumpit` zeigt Fehlermeldungen.
- Der Container läuft als Benutzer 1000. Nimmst du statt des Volumes einen eigenen Ordner, braucht dieser Benutzer dort Schreibrechte.
- Der Datenordner gehört auf eine lokale Platte, SQLite arbeitet auf Netzlaufwerken nicht zuverlässig.
