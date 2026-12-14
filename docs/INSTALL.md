# TaskFlow — Installation Guide

This guide takes you from the downloaded ZIP to a running TaskFlow on your own server with HTTPS. It assumes basic Linux command-line skills. For deeper technical details, see [README.md](../README.md).

**Contents**

1. [What you need](#1-what-you-need)
2. [Install Docker](#2-install-docker)
3. [Upload and configure](#3-upload-and-configure)
4. [Start TaskFlow with HTTPS](#4-start-taskflow-with-https)
5. [First sign-in](#5-first-sign-in)
6. [Email (optional)](#6-email-optional)
7. [Android app](#7-android-app)
8. [Upgrading to a new version](#8-upgrading-to-a-new-version)
9. [Backup and restore](#9-backup-and-restore)
10. [Everyday commands](#10-everyday-commands)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. What you need

- **A Linux server** (Ubuntu 22.04/24.04 or Debian 12 recommended) with a public IP address.
  - Minimum: 2 CPU cores, 4 GB RAM, 20 GB disk. Building the images is the most memory-hungry step.
- **A domain or subdomain**, for example `tasks.example.com`, whose DNS `A` record points to the server's IP address.
- **Ports 80 and 443 open** to the internet, both on the server firewall and in your cloud provider's firewall/security group. They are needed for the HTTPS certificate and for visitors.
- **Optional:** an SMTP account (any email provider) if you want TaskFlow to send invitation and password-reset emails.
- **Optional:** Android Studio, if you want to build the Android app.

TaskFlow does not use any paid or external service. Everything runs on your server.

## 2. Install Docker

Install Docker Engine with the Compose plugin by following the official guide for your distribution: <https://docs.docker.com/engine/install/>

To run `docker` without `sudo`, add your user to the `docker` group and sign in to the server again:

```bash
sudo usermod -aG docker $USER
```

Check it works:

```bash
docker --version
docker compose version
```

Both commands must print a version. `docker compose` (with a space) is required; the old `docker-compose` command is not supported.

## 3. Upload and configure

1. Upload the ZIP to the server and unpack it into a folder you will keep, for example `/opt/taskflow`:

   ```bash
   sudo mkdir -p /opt/taskflow
   sudo unzip taskflow-*.zip -d /opt/taskflow
   sudo chown -R "$USER": /opt/taskflow
   cd /opt/taskflow
   ```

   The `chown` line makes the folder yours, so the next steps work without `sudo`.

   If the ZIP contains a single top-level folder, `cd` into it: the folder that contains `docker-compose.yml` is the one to work in.

2. Create your settings file from the example:

   ```bash
   cp .env.example .env
   ```

3. Generate five secrets. Run this command five times and copy each result:

   ```bash
   openssl rand -hex 32
   ```

4. Open `.env` in an editor (for example `nano .env`) and set these values. Replace `tasks.example.com` with your domain and each `<secret>` with one of the values you generated:

   ```bash
   POSTGRES_PASSWORD=<secret 1>
   DATABASE_URL=postgresql://taskflow:<secret 1>@postgres:5432/taskflow?schema=public
   JWT_SECRET=<secret 2>
   REDIS_PASSWORD=<secret 3>
   ML_SERVICE_TOKEN=<secret 4>
   SETUP_CODE=<secret 5>

   TASKFLOW_DOMAIN=tasks.example.com
   NEXT_PUBLIC_API_URL=https://tasks.example.com/api/v1
   CORS_ORIGINS=https://tasks.example.com
   FRONTEND_URL=https://tasks.example.com
   TRUST_PROXY_HOPS=1
   ```

   - The database password appears twice (`POSTGRES_PASSWORD` and inside `DATABASE_URL`). Both must be the same.
   - Remove the `#` in front of `TASKFLOW_DOMAIN` so the line is active.
   - `SETUP_CODE` is what you type on the sign-up page to create the first account (section 5). It stops anyone else who finds your new site from taking it over first.
   - Leave `DEMO_MODE` off. It is only for public demo servers and lets anyone sign in with shared accounts.
   - Keep `.env` private. Never send it in a support request.

The other values in `.env` can stay as they are. Each one is explained by the comment above it.

## 4. Start TaskFlow with HTTPS

From the folder that contains `docker-compose.yml`:

```bash
docker compose --profile proxy up --build --detach --wait
```

The first run builds the images and can take 5–15 minutes. It finishes when every service is healthy. Then check:

```bash
docker compose ps
```

Every service should show `Up`, most of them with `(healthy)`. The `migrate` service is not listed: it updates the database once and stops, which is normal.

Open `https://tasks.example.com` in your browser. The HTTPS certificate is issued automatically by Let's Encrypt the first time; this can take up to a minute. It is renewed automatically.

## 5. First sign-in

Create your own account after installing. On a new server only the first account can be created without an invitation, and only by someone who enters the setup code from `.env`. After that, sign-up is closed to everyone without an invitation.

1. Open your site and choose **Create an account**. Enter your name, email, a password and, as **Setup code**, the `SETUP_CODE` value from your `.env`.
2. Create a workspace with **New workspace** and invite your team from the **Members** page. Each invited person signs up from the link in their invitation.

**Who can sign up** is set by `REGISTRATION_MODE` in `.env`:

- `invite` (default): only people you invite. This is the right choice for a company or team server.
- `open`: anyone who can open your site can create an account and their own workspaces. They cannot see other workspaces unless invited.

After changing it, apply the change with `docker compose --profile proxy up --detach --wait`.

**Delay-risk predictions:** TaskFlow does not ship a pre-trained model. Each workspace trains its own model from its own task history once it has enough data (an owner or admin opens **Delay-risk model** on the board and chooses **Turn on training**). Until then the app shows "collecting data". This is expected; see [ml-service/MODEL_CARD.md](../ml-service/MODEL_CARD.md).

**Importing existing tasks:** owners and admins can import tasks from a CSV file under **Settings → Import tasks**.

## 6. Email (optional)

Without email settings TaskFlow works normally, but sends no emails. Invitation links are shown on the Members page so you can share them yourself, and password-reset links are created on the server:

```bash
docker compose exec backend npm run user:reset-link -- someone@example.com
```

To send emails, add your provider's SMTP details to `.env`:

```bash
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_USER=your-smtp-username
SMTP_PASSWORD=your-smtp-password
SMTP_FROM=TaskFlow <noreply@example.com>
```

Use port `587` (STARTTLS) or `465` (TLS), whichever your provider supports. Apply the change and check the result:

```bash
docker compose --profile proxy up --detach --wait
docker compose logs backend | grep -i smtp
```

`SMTP connection verified.` means email works. Otherwise the log line says why the connection failed.

## 7. Android app

The Android project is in the `android/` folder. The app must be built with your server's address, because the address is compiled into it.

1. Open the `android/` folder in Android Studio and let it finish syncing.
2. Add this line to `android/gradle.properties`, with your domain and the trailing `/`:

   ```
   TASKFLOW_API_BASE_URL=https://tasks.example.com/api/v1/
   ```

   The address must start with `https://`; the release build stops with an error otherwise.
3. Choose **Build → Generate Signed App Bundle / APK**, create or select your own signing key, and pick the **release** build.

Keep your signing key and its passwords safe and out of any shared folder: you need the same key for every future update of the app.

To publish under your own name, change the app name and package id first (`android/app/src/main/res/values/strings.xml` and `applicationId` in `android/app/build.gradle.kts`).

## 8. Upgrading to a new version

1. Back up your data first (section 9).
2. Unpack the new ZIP into a new folder and copy your existing `.env` into it. Keep `.env` unchanged: it holds `COMPOSE_PROJECT_NAME`, which connects the new version to your existing data.
3. Read `CHANGELOG.md` for any upgrade notes.
4. Stop the old version, then start the new one from the new folder:

   ```bash
   cd /opt/taskflow-old && docker compose --profile proxy down
   cd /opt/taskflow-new && docker compose --profile proxy up --build --detach --wait
   ```

Database changes are applied automatically by the `migrate` service. Never run `docker compose down --volumes` during an upgrade: it deletes all data.

## 9. Backup and restore

A backup is two files: the database (all accounts, workspaces, tasks and comments) and the trained delay-risk models. Run the commands from the folder that contains `docker-compose.yml`, while TaskFlow is running.

**Back up**

```bash
mkdir -p backups
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > backups/database-$(date +%F).dump
docker compose exec -T ml-service tar -czf - -C /app/models . > backups/ml-models-$(date +%F).tar.gz
```

This creates two dated files in `backups/`, for example `database-2026-12-05.dump` and `ml-models-2026-12-05.tar.gz`. TaskFlow keeps running while you back up.

- Copy the files to another place (your computer or another server). A backup that stays only on the same server is lost with the server.
- Keep a copy of your `.env` in a safe place too. The backup files do not contain it.

**Restore**

Restoring **replaces all current data** on this installation with the backup. To move to a new server, first install TaskFlow there (sections 3 and 4), then copy the two backup files into its `backups/` folder.

Replace the dates in the file names with the date of your backup:

```bash
docker compose --profile proxy down
docker compose up --detach --wait postgres
docker compose exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SET client_min_messages = warning; DROP SCHEMA public CASCADE; CREATE SCHEMA public;" && pg_restore --no-owner --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/database-2026-12-05.dump
docker compose run --rm --no-deps -T ml-service sh -c 'find /app/models -mindepth 1 -delete && tar -xzf - -C /app/models' < backups/ml-models-2026-12-05.tar.gz
docker compose --profile proxy up --detach --wait
```

When the last command finishes, sign in with an account from the backup. Passwords are the same as when the backup was taken. If a command prints an error, stop and do not continue with the next one.

A backup from an older version can be restored into a newer version: the last command brings the database up to date automatically.

## 10. Everyday commands

Run these from the folder that contains `docker-compose.yml`.

| What | Command |
|---|---|
| Status | `docker compose ps` |
| Logs (last 200 lines) | `docker compose logs --tail=200 backend frontend` |
| Stop (data is kept) | `docker compose --profile proxy down` |
| Start again | `docker compose --profile proxy up --detach --wait` |
| Apply `.env` changes | `docker compose --profile proxy up --build --detach --wait` |
| Health check | `curl https://tasks.example.com/api/v1/health/ready` |
| Check the data for problems (read-only) | `docker compose exec backend npm run db:check` |
| Delete a person's account and personal data (for example after an erasure request) | `docker compose exec backend npm run user:delete -- someone@example.com` |

Your data lives in Docker volumes and survives stops, restarts and server reboots. Container logs rotate automatically (three files of 10 MB per service), so they cannot fill the disk. TaskFlow starts automatically after a reboot.

## 11. Troubleshooting

**`docker compose up` stops with "Set … in .env"**
A required value is missing in `.env`. Fill it in (section 3) and run the command again.

**The backend does not start, and the log says `FATAL: JWT_SECRET …`**
`JWT_SECRET` is too short or is a sample value. Generate a new one with `openssl rand -hex 32`.

**The site does not open, or the browser shows a certificate error**
- Check that the domain's `A` record points to this server: `ping tasks.example.com`.
- Check that ports 80 and 443 are open in the server and cloud firewalls.
- Read the proxy log: `docker compose logs proxy`. It shows why a certificate could not be issued.
- If DNS was changed recently, wait a few minutes and restart the proxy: `docker compose --profile proxy restart proxy`.

**I am signed out every time I reload the page**
The site is being used over `http://` instead of `https://`. Always open it with `https://`.

**Sign-in fails with a network or CORS error after changing the domain**
`NEXT_PUBLIC_API_URL`, `CORS_ORIGINS`, `FRONTEND_URL` and `TASKFLOW_DOMAIN` must all use the same domain. The web app reads `NEXT_PUBLIC_API_URL` only when it is built, so rebuild after changing it:

```bash
docker compose --profile proxy up --build --detach --wait
```

**The `migrate` service failed**
Read its log: `docker compose logs migrate`. A wrong database password in `DATABASE_URL` is the most common cause; it must match `POSTGRES_PASSWORD`.

**Building the images stops or the server freezes**
The server is out of memory. Use a server with at least 4 GB RAM, or add swap space.

**Login, registration or invitations return "service unavailable"**
The Redis/Valkey container is down. Check `docker compose ps` and `docker compose logs redis`.

**The first sign-up says the setup code is missing or not correct**
Copy the `SETUP_CODE` value from `.env` exactly. If you added or changed it after starting TaskFlow, apply it with `docker compose --profile proxy up --detach --wait` and try again. It must be at least 16 characters long.

**"Sign-up on this server is by invitation only"**
This is the default (`REGISTRATION_MODE=invite`). Invite the person from the **Members** page and send them the link. To let anyone sign up, set `REGISTRATION_MODE=open` in `.env` and apply it (section 5).

**Emails are not sent**
See section 6 and check `docker compose logs backend | grep -i smtp`. The log says what to fix, for example a wrong username or password, or a host or port that cannot be reached. With Gmail, use an app password, not your normal password. While email is not working, the Members page says so and shows the invitation link to send yourself.

When asking for support, include the output of `docker compose ps`, `docker compose exec backend npm run db:check` and the relevant logs. Remove any passwords or secrets first.
