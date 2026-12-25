# Self-hosting Dump.it

- [Install](#install)
- [Settings](#settings)
- [HTTPS](#https)
- [E-mail](#e-mail)
- [AI with Ollama](#ai-with-ollama)
- [Address search](#address-search)
- [GitHub](#github)
- [Backup](#backup)
- [Update](#update)
- [Forgotten password without e-mail](#forgotten-password-without-e-mail)
- [Build the image yourself](#build-the-image-yourself)
- [Troubleshooting](#troubleshooting)

## Install

You need Docker with Compose 2.24 or later on a 64-bit system (x86 or ARM). The finished image `ghcr.io/yezun-hikari/dump.it` is downloaded, so you do not need the source code, only one file.

```sh
mkdir dumpit
cd dumpit
curl -fsSLO https://raw.githubusercontent.com/Yezun-hikari/Dump.it/main/compose.yaml
docker compose up -d
```

In Windows PowerShell, write `curl.exe` instead of `curl`. You can also save [compose.yaml](https://raw.githubusercontent.com/Yezun-hikari/Dump.it/main/compose.yaml) with your browser.

Open `http://localhost:8080` and create the first account right away. It becomes the admin, and until it exists anyone who can reach the server can create it. After that, new accounts need an invitation.

Run all commands on this page in the folder that contains `compose.yaml`.

### Image versions

| Tag | Content |
|---|---|
| `latest` | the newest release, used by `compose.yaml` |
| `0.1` | the newest release of the 0.1 series |
| `0.1.0` | exactly this release |

To stay on one version, change the tag in the `image:` line of `compose.yaml`.

## Settings

Everything works without settings. To change something, create a file named `.env` next to `compose.yaml`, with one `NAME=value` per line, and run `docker compose up -d`. [.env.example](../.env.example) is a template with all values.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Port on your machine. `127.0.0.1:8080` makes the server reachable only from the machine itself |
| `PUBLIC_URL` | empty | Address under which the server is reached, such as `https://todo.example.org`. Needed for e-mail |
| `TRUST_PROXY` | `false` | `true` if a reverse proxy is in front. Leave it at `false` without a proxy, otherwise the limit on login attempts can be bypassed |
| `REGISTRATION` | `invite` | `open`: anyone may create an account, `invite`: only with an invitation, `closed`: nobody. The first account can always be created |
| `PUBLIC_PROJECTS` | `true` | Projects may be shown through a public link |
| `MAX_UPLOAD_MB` | `100` | Largest file in MB |
| `ALLOW_PRIVATE_URLS` | `false` | Webhooks, push services, calendar subscriptions and the address search may reach addresses in the private network |
| `SMTP_URL`, `MAIL_FROM` | empty | [Send e-mail](#e-mail) |
| `IMAP_URL`, `MAIL_ADDRESS` | empty | [Create tasks by e-mail](#tasks-by-e-mail) |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TRANSCRIBE_MODEL` | empty | [AI features](#ai-with-ollama) |
| `GEOCODER_URL` | empty | [Address search](#address-search) for reminders at a place |
| `GITHUB_CLIENT_ID` | empty | [Button "Connect with GitHub"](#github) |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `DOMAIN` | empty | Only for `compose.https.yaml` |

If the admin has changed registration or public projects in the app, the value from the app applies.

## HTTPS

Dump.it also runs over `http://`. Nothing is encrypted then, and these features are missing in the browser:

- push notifications
- microphone for voice input
- installing the page as an app and starting it without a connection

Browsers demand this; only `http://localhost` is exempt. The Windows and Android apps show notifications without HTTPS too. A server that is reachable from the internet should only be used over HTTPS.

### With Caddy

You need a domain name that points to the server, and open ports 80 and 443. Caddy gets the certificate by itself. Download the second file:

```sh
curl -fsSLO https://raw.githubusercontent.com/Yezun-hikari/Dump.it/main/compose.https.yaml
```

In `.env`:

```sh
DOMAIN=todo.example.org
COMPOSE_FILE=compose.yaml:compose.https.yaml
```

On Windows, separate the file names with a semicolon instead of the colon. Then run `docker compose up -d`. Port 8080 is no longer open after that.

### With an existing reverse proxy

The proxy forwards to port 8080. It must let WebSockets through and set `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`. In `.env`:

```sh
PORT=127.0.0.1:8080
PUBLIC_URL=https://todo.example.org
TRUST_PROXY=true
```

The proxy must accept uploads up to `MAX_UPLOAD_MB`. In nginx, `client_max_body_size` controls this.

### With Tailscale

This works without a domain of your own and without open ports. All devices must be in your Tailscale network.

```sh
tailscale serve --bg 8080
```

The command prints the address. Enter it as `PUBLIC_URL`, and set `PORT` and `TRUST_PROXY` as for a reverse proxy.

## E-mail

Without e-mail everything works except sending: you copy the links for invitations and new passwords from the app and send them yourself.

```sh
PUBLIC_URL=https://todo.example.org
SMTP_URL=smtps://user:password@mail.example.org:465
MAIL_FROM="Dump.it <todo@example.org>"
```

`smtps://` belongs to port 465, `smtp://` to port 587. Special characters in user and password must be encoded, `@` becomes `%40`. Without `PUBLIC_URL` the server sends nothing. If sending fails, `docker compose logs dumpit` shows the reason.

### Tasks by e-mail

The server needs a mailbox of its own, which it reads through `IMAP_URL`. `MAIL_ADDRESS` is the address of this mailbox. Do not use your personal one, because the server marks all messages as read.

```sh
IMAP_URL=imaps://user:password@mail.example.org:993
MAIL_ADDRESS=todo@example.org
```

The mail server must deliver `todo+anything@example.org` to the same mailbox.

## AI with Ollama

Dump.it works with any API that is compatible with OpenAI. With [Ollama](https://ollama.com) the data stays on your machine:

```sh
AI_BASE_URL=http://host.docker.internal:11434/v1
AI_MODEL=name-of-the-model
```

`ollama list` shows the installed models. If Ollama runs directly on a Linux server, containers must be able to reach it: set `OLLAMA_HOST=0.0.0.0` for the Ollama service and block port 11434 from the outside in your firewall.

Voice input also needs an API that offers `/audio/transcriptions`; `AI_TRANSCRIBE_MODEL` is the model for it. With an external provider, the texts and recordings you enter are sent to that provider, together with the names of projects, sections, labels and people.

## Address search

A reminder at a place needs coordinates. `GEOCODER_URL` makes it possible to search for an address instead. Without the value there is no search, and nothing is requested.

```sh
GEOCODER_URL=https://nominatim.openstreetmap.org
```

**Privacy:** every address that is searched goes to the operator of this service, together with the language and the IP address of your server. The name, e-mail address and IP address of the person searching are not sent. The search only runs when the button is pressed, not while typing.

The public OpenStreetMap service allows [at most one request per second](https://operations.osmfoundation.org/policies/nominatim/) and is only meant for a few users. With your own [Nominatim](https://nominatim.org) the addresses stay with you. If it is in the private network, it also needs `ALLOW_PRIVATE_URLS=true`, which then applies to webhooks and calendar subscriptions as well.

## GitHub

People can connect their GitHub account and work on issues in Dump.it, see the [guide](guide/github.md). A personal access token works without any setup. The button "Connect with GitHub" needs an OAuth app that you register once for your server:

1. On GitHub, open **Settings → Developer settings → OAuth apps** and click **New OAuth App** (**Register a new application** if it is your first one). For an app that belongs to an organisation, start in the settings of the organisation.
2. Fill in the form. People see the name and the homepage when they connect.
   - **Application name:** such as `Dump.it`
   - **Homepage URL:** the address of your server
   - **Authorization callback URL:** the same address. GitHub requires it, but Dump.it does not use it. If the address should stay private, enter `http://localhost:8080` in both fields.
3. Tick **Enable Device Flow**.
4. Click **Register application** and copy the **Client ID**. You do not need a client secret.
5. Add the ID to `.env` and run `docker compose up -d`:

```sh
GITHUB_CLIENT_ID=your-client-id
```

The app may issue [expiring tokens](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#expiring-access-tokens) or not, both work. Dump.it renews expiring ones by itself; a connection made with the button then only ends after six months without use.

The server needs outgoing access to `github.com` and `api.github.com`. GitHub never calls your server, so this also works in a home network without a public address.

**Access:** the app asks for the scope `repo`, which allows reading and writing in all repositories the person can access, including code. OAuth apps have no narrower scope that covers private issues. Organisations may have to [approve the app](https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions) first.

**Storage:** the tokens are encrypted in the database. The key is the file `/data/github.key`, which the server creates itself. Whoever can read both can use the tokens. What this means for backups is described [below](#github-connections-in-backups).

## Backup

On every day with changes, the server creates a backup in `/data/backups` and keeps the latest 21. Admins can create more in the app and download them as a ZIP. Download one regularly, because the backups are on the same disk as the data.

### Restore a backup

This replaces the current data. The downloaded file is in the current folder and is called `dumpit.zip` here:

```sh
docker compose stop dumpit
docker compose run --rm -v "${PWD}:/backup:ro" dumpit node src/main.ts restore /backup/dumpit.zip --force
docker compose up -d
```

For a backup on the server, use `/data/backups/<name>` instead of the ZIP file. The previous data stays in `/data/before-restore-<time>` and can be deleted once everything works.

Afterwards everyone has to log in again and create new API tokens, otherwise tokens revoked since the backup would be valid again. Passwords, public links and open invitations are those of the backup: whatever you have revoked since then, you must revoke again.

### Copy the whole volume

Database and files are in the volume `dumpit_data`. Stop the server while copying so that the copy is complete:

```sh
docker compose stop dumpit
docker run --rm -v dumpit_data:/data:ro -v "${PWD}:/backup" alpine tar czf /backup/dumpit-backup.tar.gz -C /data .
docker compose start dumpit
```

Keep the file on another device. It contains all data unencrypted, and with `github.key` also the key to the GitHub tokens.

### Restore the copy of the volume

This replaces everything on the server. The file must be called `dumpit-backup.tar.gz` and be in the current folder. The first command creates the volume on a new server.

```sh
docker compose create
docker compose stop dumpit
docker run --rm -v dumpit_data:/data -v "${PWD}:/backup:ro" alpine sh -c "tar tzf /backup/dumpit-backup.tar.gz > /dev/null && find /data -mindepth 1 -delete && tar xzf /backup/dumpit-backup.tar.gz -C /data"
docker compose up -d
```

`docker compose down -v` deletes the volume and with it all data. Without `-v` the data is kept.

### GitHub connections in backups

The backups in `/data/backups` and the downloaded ZIP contain the encrypted tokens, but not `/data/github.key`.

- **Restored on the same server:** connections with a personal access token or a token that does not expire keep working. Those removed since the backup are back too, unless the token was revoked on GitHub. Connections with [expiring tokens](#github) usually have to be made again, because the tokens in the backup have been renewed since.
- **Restored on a new server, or the key is lost:** everybody connects to GitHub again.
- **Copy of the whole volume:** contains the key, so the same applies as on the same server, also on a new one.

## Update

Make a backup first: a new version may convert the database, and the old version cannot start with it afterwards.

```sh
docker compose pull
docker compose up -d
```

The [release notes](https://github.com/Yezun-hikari/Dump.it/releases) list the changes. The Windows and Android apps do not update themselves: install the new version over the old one.

## Forgotten password without e-mail

The admin creates a link in the user administration of the app and passes it on. It is valid for 24 hours.

If the admin has forgotten their own password, this command creates a link that is valid for one hour. Put the e-mail address of the account at the end:

```sh
docker compose exec dumpit node --input-type=module -e "import { loadConfig } from './src/config.ts'; import { Db } from './src/db.ts'; import { AppContext } from './src/context.ts'; import { createResetLink } from './src/routes/auth.ts'; const app = new AppContext(loadConfig(), new Db('/data')); const user = app.db.get('SELECT id FROM user WHERE email = ?', process.argv[1]); console.log(user ? createResetLink(app, user.id, app.config.publicUrl ?? 'http://localhost:8080', 1) : 'No account with this address')" admin@example.org
```

Without `PUBLIC_URL` the link starts with `http://localhost:8080`. Replace that with the address of your server if necessary.

## Build the image yourself

Only needed if you want to change the code:

```sh
git clone https://github.com/Yezun-hikari/Dump.it.git
cd Dump.it
docker compose up -d --build
```

To update, run `git pull` and the last command again.

## Troubleshooting

- `docker compose ps` shows whether the container is running and `healthy`.
- `docker compose logs dumpit` shows error messages.
- The port is already in use: set another one in `.env`, such as `PORT=8090`.
- On a phone, `localhost` is the phone itself. Enter the address of the server, such as `http://192.168.1.10:8080`.
- The container runs as user 1000. If you use a folder of your own instead of the volume, this user needs write access to it.
- Keep the data folder on a local disk. SQLite is not reliable on network drives.
