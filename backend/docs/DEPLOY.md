# Installing the product

One machine runs everything: the database (PostgreSQL) and the server, which also hands out the screens. People open it in a browser.

**State of this guide:** the commands of the "Without Docker" section, and the Docker image with `docker-compose.yml` (the three services, a backup and a restore), were run and tested on a Mac with Docker Desktop. Nothing here was run on a Linux server yet, and e-mail was only sent to a mail catcher on that Mac, never through a real mail provider: the first install should be done by someone who can read its output.

## With Docker (recommended)

Needs a machine with Docker Engine and the Compose plugin. Everything for Docker is in `backend/deploy`: `docker-compose.yml`, the image, its `.env`, and the scripts in `ops`. **Every `docker compose` command of this guide is run in that folder.** On a server reached through a tunnel, `bash backend/deploy/ops/server.sh install <address>` does all of this by itself (see the last sections). By hand, from the top of the repository:

```bash
cd backend/deploy
cp .env.example .env && chmod 600 .env
```

Open `backend/deploy/.env` and set:

- `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`: two database passwords, each `openssl rand -hex 24`. The first is the owner's, used at start to update the tables; the second is the role the server then works as (`madar_app`), which cannot change the tables' shape nor change or erase the audit trail.
- `SECRET_KEY`: `openssl rand -hex 32`. It seals the authenticator keys of two-step sign-in in the database. Keep a copy of `.env` somewhere safe, **apart from the backups**: a backup without this key does not give away anyone's second step.
- `ADMIN_PASSWORD`: the first password of the first administrator, at least 12 characters. It works for three days and must be replaced at the first sign-in.

Then:

```bash
docker compose up -d --build
```

The site is on `http://127.0.0.1:8787`, on this machine only: a tunnel or a proxy on the same machine brings it to people over https (below). To open it to the lab's closed network instead, on plain http, set `PORT=<this machine's address on that network>:8787` and `COOKIE_SECURE=false` on purpose.

1. Sign in as `admin` (or the `ADMIN_USERNAME` you set) with `ADMIN_PASSWORD`. The product asks at once for a password of your own, then for an authenticator app (see Security).
2. Open the menu under your name, then **Accounts**, and create one account per person: name, username, role, and a first password to give them. Each person replaces it at their first sign-in; a first password not used within three days stops working, and the administrator gives another.
3. The first administrator has the role of lab manager. Make the real lab manager an administrator, then switch the first account off if nobody uses it.

`ADMIN_PASSWORD` is only read while the database has no account at all. After the first sign-in, remove it from `.env`.

## https

Without https, passwords cross the network readable. That is acceptable only on a closed network of the lab. As soon as the site is reachable from elsewhere, put it behind a reverse proxy that holds the certificate (Caddy, nginx, Traefik) and set in `.env`:

```
COOKIE_SECURE=true
TRUST_PROXY=true
```

then `docker compose up -d`. With `COOKIE_SECURE=true` the browser only sends the session over https, so sign-in stops working over plain http: that is the intent.

## Security

What the product does by itself, and what is left to the people who run it.

- **Two-step sign-in.** With `TWO_FACTOR=admins` (the default) every administrator signs in with their password and then a six-digit code from an authenticator app on their phone (Google Authenticator, Microsoft Authenticator, Aegis, 1Password…); nothing opens before the app is set up. `TWO_FACTOR=all` asks it of everyone, `none` of nobody; anyone may switch it on for themselves from the menu under their name. Setting it up gives ten recovery codes, each good once, to keep on paper.
- **A lost phone.** Another administrator opens **Accounts**, the person's **Edit**, and **Reset two-step sign-in**; the person sets the app up again at the next sign-in. The only administrator, without their recovery codes: from the server itself, `docker compose exec app node dist/cli.js reset-two-factor --username <name>`.
- **`SECRET_KEY` lost or changed.** The server refuses to start without it once apps are set up, and with another key no code is accepted: reset each person's two-step sign-in as above (or put the old key back).
- **Proving it again.** Giving a password, making someone an administrator, switching an account back on or resetting someone's two-step sign-in asks the administrator's own password (and code) again when they signed in more than ten minutes ago.
- **Sessions.** A session ends after `SESSION_IDLE_HOURS` (12) without activity and after `SESSION_MAX_DAYS` (7) in any case. Changing one's password ends every other session of that person; switching an account off, changing its role or its administrator right ends that person's sessions at once.
- **Guessing.** Eight wrong passwords from one place lock that name there for fifteen minutes; twenty from anywhere lock it everywhere, except in the browsers where that person signed in before, so that nobody can lock a colleague out from outside. Five wrong codes in a day lock the second step until the next day or a reset. Every refusal is in the audit trail.
- **Passwords.** At least 12 characters; the commonest passwords, simple runs (`123456789012`, `aaaaaaaaaaaa`), the product's name and the person's own name or username are refused. They are stored with scrypt, never readable.
- **The audit trail.** The server works as the database role `madar_app` (with `APP_DB_PASSWORD`), which can add lines to `audit_log` and read them, never change, delete or empty them, and cannot change the tables. Only the owner (`POSTGRES_PASSWORD`) can, from the server's command line.
- **Left to you:** keep the server's system up to date (`unattended-upgrades` on Ubuntu), keep `.env` readable by its owner only (`backend/deploy/ops/server.sh` does), copy the backups off the server, and put Cloudflare Access in front of the address (below).

## Backups

Everything is in the database, certificates included; one file holds all of it. The `backup` service of Docker Compose writes that file by itself: at start (on a new installation, as soon as the server has made its tables), then every `BACKUP_EVERY_HOURS` (24), into `BACKUP_DIR` (`./backups`), named `madar-<date>-<time>.dump`. Before a copy is kept its table of contents is read back, so a copy cut short is never kept; only putting one back proves it whole (see "Check a copy" below). Copies older than `BACKUP_KEEP_DAYS` (30) are removed, never the newest.

- **Copy that folder to another machine** (rsync, a network drive, a cloud bucket). A backup on the same disk as the database does not survive the disk.
- **A copy holds every account and record.** The files are readable by the server's owner only (`0600`). Where they leave the server, keep them encrypted (an encrypted disk, or `gpg --symmetric` / `age` before uploading to a cloud bucket) and never with `.env`. The second-step keys inside are sealed with `SECRET_KEY`; the passwords are scrypt hashes.
- `docker compose ps` shows the service as unhealthy when no copy was made for two intervals. `docker compose logs backup` shows each copy.
- One more copy now, for example before an update: `docker compose exec backup /bin/sh /ops/backup.sh once`

To put a copy back (the database is emptied, then filled from the copy: it holds what it held when the copy was made, and what was recorded since is lost):

```bash
docker compose stop app
docker compose run --rm --entrypoint sh backup /ops/restore.sh /backups/madar-20261213-220120.dump
docker compose start app
```

**Check a copy**, once a month and after any change to the server: put the newest copy back into a database of its own, beside the real one, and look at it.

```bash
docker compose exec db createdb -U madar madar_check
docker compose run --rm -e PGDATABASE=madar_check --entrypoint sh backup /ops/restore.sh /backups/madar-20261213-220120.dump
docker compose exec db psql -U madar -d madar_check -c "select count(*) as receipts, max(created_at) as newest from receipts"
docker compose exec db dropdb -U madar madar_check
```

The restore runs in one transaction: if anything fails on the way, the database stays exactly as it was. A file that cannot be read is refused before anything is touched. Start the server afterwards (`docker compose start app`): it gives its working role its rights on the restored tables again. Try it once on a second machine before relying on it.

## Alerts by e-mail

Every alert of the bell can also be sent by e-mail to the people it is for. It is off until the server is given a mail server to send through (any provider that offers SMTP: the lab's own mail, Google Workspace, Microsoft 365, Brevo, Mailgun, Amazon SES…). In `.env`:

```
SMTP_URL=smtp://user:password@smtp.example.com:587
MAIL_FROM="Madar Labs <lab@example.com>"
PUBLIC_URL=https://lab.example.com
```

then `docker compose up -d`. `docker compose logs app` says `[mail] alerts are also sent by e-mail, from …` when the mail server answered, or why it did not.

1. In **Accounts**, the line above the list says whether e-mail is on, and from which sender.
2. Open **Edit** on a person and enter their address. Save, open it again and press **Send a test e-mail**: the page says whether the mail server took it, and its own words when it refused.
3. Each person can switch their own e-mails off and on from the menu under their name. The bell is not affected.

How it behaves:

- A letter holds what the alert in the bell says, in the language the person uses the product in (`MAIL_LANG` until their first sign-in), with a button that opens the record. It never holds more than that person's role may see.
- It waits `MAIL_DELAY_SECONDS` (60) before it leaves. A result typed wrongly and put right in that time is never sent; a correction made later is sent to whoever received the first letter.
- Nobody is written to about a step they did themselves, and an account that is switched off, has no address or has switched its e-mails off receives nothing.
- A letter the mail server does not take is tried again after 1, 5 and 15 minutes, then 1, 3, 6 and 12 hours, and given up after that. Alerts in the product do not depend on it.
- The password and the address of the mail server are only in `.env`. Whether letters reach the inbox and not the spam folder depends on the sender's domain (SPF, DKIM), which the mail provider explains.
- Letters leave encrypted: `smtps://` from the start, `smtp://` only after switching to TLS (STARTTLS), or not at all. A mail server on the same machine is the exception; a mail catcher elsewhere is allowed with `?requireTLS=false` at the end of `SMTP_URL`.
- SMS is not part of the product.

To try it without sending anything, point `SMTP_URL` at a mail catcher on the machine, for example [Mailpit](https://mailpit.axllent.org): `SMTP_URL=smtp://127.0.0.1:1025` (from inside a container of Docker Desktop: `smtp://host.docker.internal:1025?requireTLS=false`), and read the letters on its page, `http://localhost:8025`.

## Updating

```bash
git pull
docker compose pull db backup && docker compose build --pull && docker compose up -d
```

The server brings the database up to date by itself when it starts (`backend/migrations`). Take a backup first. `backend/deploy/ops/server.sh update` does all of it, the backup included.

## Settings

All in `.env`, read at start (`docker compose up -d` after a change).

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | 127.0.0.1:8787 | Where the site listens: this machine only. An address of the lab's network opens it there, on purpose. |
| `APP_DB_PASSWORD` | none | The password of `madar_app`, the role the server works as. Without it the server works as the owner, and says so in its log. |
| `SECRET_KEY` | none | 64 hex characters: seals the authenticator keys. Without it they are stored readable, and the log says so. |
| `TWO_FACTOR` | admins | Who must give a code from an authenticator app too: `admins`, `all` or `none`. |
| `SESSION_MAX_DAYS` | 7 | Days after which everyone signs in again, however active. |
| `RELEASE_DELAY_SECONDS` | 10 | Time between a final result and telling the warehouse and Purchasing. The step can be undone until then. |
| `SESSION_IDLE_HOURS` | 12 | Time without activity before a person is signed out. |
| `COOKIE_SECURE` | true in Docker | The session travels over https only. `false` only on a closed network of the lab without https. See https. |
| `TRUST_PROXY` | false | `true` behind a proxy on the same machine or the private network (the tunnel, nginx, Caddy, a host's load balancer): the visitor's address is then read from it, for the sign-in limits and the audit log. Or the proxies' own addresses, separated by commas. Never trusted from anywhere else. |
| `RECENT_DAYS` | 30 | Days a finished receipt stays in the list every screen loads. Older ones are in the archive and the reports. |
| `BACKUP_EVERY_HOURS`, `BACKUP_KEEP_DAYS`, `BACKUP_DIR` | 24, 30, `./backups` | See Backups. |
| `SMTP_URL`, `MAIL_FROM` | off | The mail server and the sender: see Alerts by e-mail. Both are needed. |
| `PUBLIC_URL` | none | The address people open the product at; each letter links to its record under it. |
| `MAIL_DELAY_SECONDS` | 60 | Time a letter waits before it leaves. |
| `MAIL_LANG` | ar | Language of a letter to someone who has not signed in yet (`ar`, `fr`, `en`). |
| `DEMO_ON_EMPTY`, `DEMO_PASSWORD` | off | A trial only: see "Trying it with invented data". |

## When something goes wrong

- **Nobody can sign in as administrator any more.** Create another one from the machine itself:
  ```bash
  docker compose exec -it app node dist/cli.js create-admin --username secours --name "Administrateur de secours"
  ```
  It asks for a password twice, without showing it (never from `.env`); it works for three days and must be replaced at the first sign-in.
- **An administrator lost their phone.** See Security: another administrator resets it, or `reset-two-factor` from the machine.
- **A person forgot their password.** An administrator gives a new one from **Accounts**.
- **"Too many wrong attempts".** The name is locked for fifteen minutes from where the guesses came; the person can still sign in from a browser they used before. A new password from an administrator unlocks it at once.
- **What happened to a record.** Every change is in the table `audit_log` (who, when, what). The server's role can only add to it; the database refuses to change, delete or empty its rows for anyone but its owner.
  ```bash
  docker compose exec db psql -U madar -d madar -c "select at, actor, action, target from audit_log order by id desc limit 50"
  ```
- **A person receives no e-mail.** In **Accounts**: is e-mail on (the line above the list), does the person have an address, are their e-mails switched on, does the test e-mail arrive? What the mail server answered for each letter is kept for thirty days:
  ```bash
  docker compose exec db psql -U madar -d madar -c "select created_at, kind, receipt_id, attempts, sent_at, gave_up_at, last_error from mail_outbox order by created_at desc limit 20"
  ```
- **The archive's search misses a record.** Its lines are written again from the records themselves (also useful after putting a copy back): `docker compose exec app node dist/cli.js reindex`
- **Logs.** Each service keeps at most five log files of 10 MB, so the logs cannot fill the disk: `docker compose logs app --since 24h`.
- **Is it up?** `http://<this machine>:8787/api/health` answers `{"ok":true}` when the server reaches its database. `docker compose logs app` shows the rest.

## Trying it with invented data

Never on the installation the lab works in: this **erases every account and every record** and loads the demo's invented lab.

```bash
docker compose exec -e DEMO_PASSWORD=<12 characters or more, for the demo accounts> app node dist/cli.js seed-demo --force
```

The accounts are listed in the [README](../../README.md).

On a host with no command line, set `DEMO_ON_EMPTY=true` and `DEMO_PASSWORD` instead: at start, a database that holds no account and no record at all receives the demo. It never erases anything, and does nothing once the database holds something. Do not set it on the lab's own installation: `backend/deploy/ops/server.sh` refuses it there unless run with `MADAR_TRIAL=1`.

## A trial on the internet (Render)

`backend/deploy/render.yaml` describes the whole product on Render's free plan: the Docker image as a web service, a PostgreSQL database reachable only from it, https, the restricted database role, and an empty database with one administrator. What is entered there is real: no invented data.

1. Push the branch to GitHub.
2. In the Render dashboard: **New → Blueprint**, choose the repository and the branch, set **Blueprint Path** to `backend/deploy/render.yaml`, and enter `ADMIN_PASSWORD` (at least 12 characters) when asked. Render makes `SECRET_KEY` and the restricted role's password itself.
3. A few minutes later the site is on `https://<name>.onrender.com`; `/api/health` answers `{"ok":true}`. Sign in as `admin`: the screen asks for a new password and sets up the authenticator app. Then create the lab's accounts under **Accounts**, and remove `ADMIN_PASSWORD` from the service's **Environment** (it is no longer used once an account exists).
4. On the lab's domain, in Cloudflare (Render's guide: [Configuring Cloudflare DNS](https://render.com/docs/configure-cloudflare-dns)): in Render, **Settings → Custom Domains → Add**, e.g. `labo.<domain>`. In Cloudflare, **SSL/TLS → Overview: Full**, then **DNS → Add record**: CNAME, name `labo`, target `<name>.onrender.com`, proxy status **DNS only**. Once Render shows the certificate as issued, the record may be switched to **Proxied**.

What the free plan means: the service sleeps after fifteen minutes without a visit and takes about a minute to wake (open the site a minute before showing it); the free database is deleted thirty days after it was made (fourteen more days to move it to a paid plan) and has no backups; free services cannot reach a mail server, so alerts stay in the bell; with 512 MB of memory and a tenth of a processor, the password check is lighter (`SCRYPT_LOG_N=15`). It is a trial, not a place for the lab's records. For those, use paid plans there (and Render's own database backups), or the lab's server as described above.

To show the demo's invented lab there instead, replace the three `ADMIN_*` settings with `DEMO_ON_EMPTY=true` and a `DEMO_PASSWORD` of 12 characters or more, before the first start. Check either one from a developer machine with `LIVE_URL=https://<address> LIVE_PASSWORD=<that password> npm run e2e:live` (its checks use the demo's accounts).

The server sends its pages and answers already compressed (brotli or gzip), so a proxy in front needs no compression of its own. Behind any such host or proxy: `COOKIE_SECURE=true` and `TRUST_PROXY=true`, and the proxy must pass `/api/events` on line by line (the live updates are one long answer). Render, Caddy and Traefik do; nginx is told to by the server itself (`X-Accel-Buffering: no`), but its `proxy_read_timeout` must stay above 30 seconds, which is the default. The screens trust that link only while its signs of life arrive (one as it opens, then one every 25 seconds); behind a proxy that holds them back, or without the link, they ask again by themselves and follow each other within fifteen seconds.

## A temporary public link from one machine

To show the product to someone far away without any hosting account: run it with Docker on a machine, then open a [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) to it.

```bash
cd backend/deploy
# in .env: TRUST_PROXY=true, and for a trial DEMO_ON_EMPTY=true with a DEMO_PASSWORD of your own (12 characters or more)
docker compose up -d --build
cloudflared tunnel --no-autoupdate --url http://localhost:8787    # prints https://<random words>.trycloudflare.com
```

The link is https, changes each time the tunnel starts, and works only while that machine and the tunnel run. Anyone who has the link reaches the sign-in page, so choose a demo password nobody could guess. It is for a trial, not for the lab's records. A new link can take a minute before every network can find it. Quick tunnels hold the live-update stream back, so through such a link another person's step shows within fifteen seconds instead of at once; everything else behaves as on a real host.

## The lab's own host on the internet: a rented server behind a Cloudflare Tunnel

The chosen setup for daily work: a rented Linux server (a Hostinger VPS, KVM 2) that runs the product with Docker exactly as above, reached through a Cloudflare Tunnel on the lab's own domain. The server opens no port to the internet for the product, and Cloudflare holds the https certificate. Two scripts do the work: `backend/deploy/ops/ship.sh` sends the code from a developer's machine, and `backend/deploy/ops/server.sh` installs or updates it on the server.

### What the lab provides

- **The server**: a Hostinger VPS with Ubuntu and Docker (Hostinger offers Docker ready-made among its system templates; on plain Ubuntu, install Docker with its compose plugin first). The server also needs `git`: `apt-get install -y git` if it is missing. At the order, give Hostinger the developer's public SSH key, so that `ssh` needs no password.
- **The domain** on Cloudflare (the free plan is enough), and a Cloudflare account.
- **A mailbox** that sends the alerts, for example Hostinger Email.

### Installing, once

1. On the developer's machine, a name for the server in `~/.ssh/config`:

   ```
   Host madar-lab
     HostName <the server's IP address, from Hostinger>
     User root
     IdentityFile ~/.ssh/<the key given to Hostinger>
   ```

2. Send the code: `bash backend/deploy/ops/ship.sh madar-lab`. It goes to `/opt/madar-labs` on the server (another folder can follow the host's name). Only committed work travels.
3. On the server, start it: `ssh madar-lab`, then `cd /opt/madar-labs && bash backend/deploy/ops/server.sh install labo.<domain>`. It asks the first administrator's password without showing it, writes `.env` readable by its owner only (two database passwords and a `SECRET_KEY` of its own, https, and `PORT=127.0.0.1:8787` so that the site is reachable from the server itself only), starts everything, waits until the site answers, then removes that first password from `.env`. It refuses settings that would open the site beyond the server (`PORT` without `127.0.0.1:`, `COOKIE_SECURE=false`) unless run with `MADAR_LAN=1`, and the demo (`DEMO_ON_EMPTY`) unless run with `MADAR_TRIAL=1`. If port 8787 is already used on that server, it says so: run it again with `MADAR_PORT=<a free port>` in front, and use that port below.
4. The tunnel: in Cloudflare One, **Networks → Tunnels → Create a tunnel → Cloudflared**, choose Debian, and run on the server the commands it shows. The last one, `sudo cloudflared service install <token>`, keeps the tunnel running through restarts; the token is a secret, so it goes on the server only. Then, in the tunnel, **Routes → Add route → Published application**: the hostname `labo.<domain>`, and the service `http://localhost:8787`.
5. Open `https://labo.<domain>`, sign in as `admin` with the first password, choose your own, and set up the authenticator app (keep the recovery codes on paper). Then make the accounts of the lab (Accounts, in the person's menu).
6. E-mail alerts: in `/opt/madar-labs/backend/deploy/.env`, `SMTP_URL` and `MAIL_FROM` (see "Alerts by e-mail"; Hostinger Email is `smtps://<mailbox>:<password>@smtp.hostinger.com:465`), then, in that folder, `docker compose up -d`.

### Updating

From the developer's machine: `bash backend/deploy/ops/ship.sh madar-lab`. It sends the last commit of the branch, once it is pushed to the shared repository (`ALLOW_UNPUSHED=1` sends it anyway), and on the server makes one more backup copy, refreshes the database image, builds the new version on a fresh base image, starts it and waits until the site answers. A file removed from the code is removed on the server too; `.env` and the backups stay as they are.

- **No copy, no update.** If the backup fails, or less than 2 GB is free on the disk, nothing is changed and the script says why. Images of earlier versions are removed after a good update.
- **Going back.** The version that ran before is kept on the server. On the server: `cd /opt/madar-labs && bash backend/deploy/ops/server.sh rollback`. That brings back the code, not the records: if the new version must be undone with what it recorded, also put back the copy made just before the update (see Backups).

### Then

- **Backups**: the host's own copies of the server are not enough (Hostinger's free one is weekly). Keep the product's daily copy, and copy the `backend/deploy/backups` folder off the server every day, for example from a computer of the lab, onto an encrypted disk. Not as `root`: give that computer an account of its own on the server that can only read that folder, for example with `rrsync` (`command="rrsync -ro /opt/madar-labs/backend/deploy/backups",restrict ssh-ed25519 …` in that account's `~/.ssh/authorized_keys`, and the folder readable by that account), then `rsync -a madar-backup@madar-lab:/ ~/madar-backups/`.
- **Strongly advised**: Cloudflare Access in front of the address (free up to 50 people), so that only the lab's own e-mail addresses reach the sign-in page at all. Then nobody else on the internet can even try a password.
- **The server itself**: SSH by key only (`PasswordAuthentication no`), the firewall open for SSH alone (`ufw allow OpenSSH && ufw enable`: the tunnel needs no open port), and security updates applied automatically (`unattended-upgrades`).
- **Live updates**: through a quick tunnel they came up to fifteen seconds late. Through this tunnel, check it once with two people signed in: if one person's step shows on the other screen within a second, the tunnel passes them on as they come.

## Without Docker

Needs Node 22 or newer and PostgreSQL 14 or newer with an empty database.

```bash
npm ci && npm run build:live                 # the screens, into backend/public
cd backend
npm ci && npm run build                      # the server, into backend/dist
cp .env.example .env && chmod 600 .env      # set DATABASE_URL, ADMIN_PASSWORD (12+), SECRET_KEY; COOKIE_SECURE unset (https in front)
NODE_ENV=production node dist/index.js
```

Keep it running with the machine's service manager (systemd, pm2).
