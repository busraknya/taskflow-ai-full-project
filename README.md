# TaskFlow

TaskFlow is a self-hosted project and task management app for small and medium-sized teams. It includes a web app, an Android app and a delay-risk model that each workspace trains on its own task history. Everything runs on your own server with Docker; no paid or external services are needed.

## Features

- **Workspaces and roles:** Owner, Admin, Member and Viewer. Each workspace's data is kept separate.
- **Projects and Kanban boards:** status columns, search, filters and paging.
- **Tasks:** priority, assignee, due date, comments, editing and deletion, with a full change history.
- **Team:** email invitations (resend, revoke), invitation-only sign-up by default, and an activity log.
- **CSV import** of existing tasks, with a preview before anything is saved.
- **Delay risk:** early warnings from day one, and a per-workspace model that goes live only after it beats simple baselines on that workspace's own data. Each prediction shows its main reasons.
- **Android app:** board, task details, comments, risk, task creation and editing, offline queue for board moves.
- **Security:** secure sessions, rate limits, failed-login limits, security headers and required strong secrets.
- **Deployment:** Docker Compose with PostgreSQL and Valkey, optional built-in HTTPS (Caddy, automatic Let's Encrypt certificates), health checks and automatic database migrations.

## Getting started

Follow the [Installation Guide](docs/INSTALL.md). It takes you from the download to a running site with HTTPS, and covers email, the Android app, upgrades and troubleshooting.

## Documentation

| Document | What it covers |
|---|---|
| [docs/INSTALL.md](docs/INSTALL.md) | Installation, configuration, upgrades and troubleshooting |
| [Technical reference](#self-hosted-setup-and-technical-reference) (below) | Configuration details, security controls, API notes |
| [ml-service/MODEL_CARD.md](ml-service/MODEL_CARD.md) | How the delay-risk model is trained, evaluated and shown |
| [CHANGELOG.md](CHANGELOG.md) | Version history and upgrade notes |
| [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Licence terms and third-party components |

## Project structure

| Folder | Contents |
|---|---|
| `backend/` | API server (NestJS, Prisma, PostgreSQL) |
| `frontend/` | Web app (Next.js, TypeScript, Tailwind CSS) |
| `android/` | Android app (Kotlin, Jetpack Compose) |
| `ml-service/` | Delay-risk service (FastAPI, scikit-learn) |
| `deploy/` | HTTPS proxy configuration (Caddy) |
| `docs/` | Installation guide |
| `tools/` | Load test and the validation scripts behind the model card |

---

## Self-hosted setup and technical reference

**Installing TaskFlow on your own server?** Follow the step-by-step [Installation Guide](docs/INSTALL.md). The sections below are the technical reference.

## What is included

- **Web application:** Next.js, TypeScript, and Tailwind CSS.
- **Backend API:** NestJS, Prisma, and PostgreSQL.
- **Background jobs:** Redis and BullMQ.
- **ML service:** FastAPI and scikit-learn. No model is shipped: the service starts without one, `GET /health` reports `"model_loaded": false`, and `POST /predict` / `POST /predict/batch` return `503 MODEL_UNAVAILABLE`. The backend computes risk asynchronously through a BullMQ queue (after task and comment changes, and for all open tasks daily at 02:00 UTC), so task requests never wait for the ML service. Inputs follow the versioned feature contract in `ml-service/feature_spec.json`. Each workspace can have its own model, trained on its own history and activated only after it passes an evaluation gate, stored under `MODELS_DIR` with rollback; see `ml-service/MODEL_CARD.md`.
- **Android client:** Kotlin and Jetpack Compose, with Room-backed offline operation.

The Docker Compose stack starts PostgreSQL, Redis, the ML API, the backend API, and the web frontend. Database migrations run through a dedicated one-shot Compose service before the backend starts.

## Prerequisites

- Docker Engine with the Docker Compose v2 plugin
- Git
- OpenSSL (for generating secrets)

For local development outside Docker, install the versions required by the relevant subproject (Node.js 22 for web/backend, Python 3.11 for ML, and JDK/Android SDK for Android).

## Quick start (Docker)

This section is a local trial on your own computer. To install on a server with your domain and HTTPS, follow [docs/INSTALL.md](docs/INSTALL.md) instead.

1. Unpack the downloaded ZIP and enter its folder (the one that contains `docker-compose.yml`):

   ```bash
   unzip taskflow-*.zip
   cd taskflow-*/
   ```

2. Create your local environment file:

   ```bash
   cp .env.example .env
   ```

3. Generate unique secrets. Do not use the sample values from `.env.example` in a deployed environment:

   ```bash
   openssl rand -hex 32   # POSTGRES_PASSWORD (and the password part of DATABASE_URL)
   openssl rand -hex 32   # JWT_SECRET
   openssl rand -hex 32   # REDIS_PASSWORD
   openssl rand -hex 32   # ML_SERVICE_TOKEN
   openssl rand -hex 32   # SETUP_CODE (entered once, to create the first account)
   ```

   The first four are required: the backend refuses to start without a strong `JWT_SECRET` or, in production mode, without `REDIS_PASSWORD`, and the ML service refuses to start without `ML_SERVICE_TOKEN`. Use unique values for each installation. Keep `.env` private and out of version control.

4. Review every value in `.env`. In particular:
   - `DATABASE_URL` must point to the Compose PostgreSQL service (`postgres:5432`) and use the same credentials as `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`.
   - `CORS_ORIGINS` must contain the exact browser origin(s) that will access the web app, comma-separated.
   - `NEXT_PUBLIC_API_URL` is compiled into the browser frontend. Set it to the API URL reachable by users' browsers, including `/api/v1`. The default is for local access only.
   - `TRUST_PROXY_HOPS` must stay `0` while the backend is reached directly (the default Compose setup). See [Reverse proxy and client IP](#reverse-proxy-and-client-ip) before putting a proxy in front of it.
   - `FRONTEND_URL` is the public web-app URL used in invitation emails.
   - `REDIS_PASSWORD` can stay empty locally; set it for any deployed environment.
   - Configure SMTP values only if email delivery is required (see "Email delivery" below). Without them no email is sent and invitation links are shared manually.

5. Build and start the stack:

   ```bash
   docker compose up --build --detach --wait
   ```

6. Check service status and logs:

   ```bash
   docker compose ps
   docker compose logs --tail=200 backend frontend ml-service migrate
   ```

7. Open the frontend at [http://localhost:3000](http://localhost:3000). The API is exposed locally at [http://localhost:4000/api/v1](http://localhost:4000/api/v1). Both ports are bound to `127.0.0.1` only (change them with `FRONTEND_PORT` and `BACKEND_PORT`); other machines reach the app through the HTTPS proxy described in [Production deployment](#production-deployment-notes).

The `migrate` service applies committed Prisma migrations before the backend starts. If migration fails, inspect its logs before retrying:

```bash
docker compose logs migrate
```

## Stopping and data persistence

Stop containers without deleting database data:

```bash
docker compose down
```

PostgreSQL and Redis data are stored in named Docker volumes. **This command permanently deletes those volumes and their data; use it only when you intentionally want a clean reset:**

```bash
docker compose down --volumes
```

Back up persistent data before upgrades or destructive maintenance; a Docker volume is not a backup. The backup and restore commands (database and `ml-models` volume) are in [docs/INSTALL.md](docs/INSTALL.md#9-backup-and-restore). Test a restore on your own hosting environment once.

## Production deployment notes

The Compose file includes an optional HTTPS reverse proxy ([Caddy](https://caddyserver.com/)) that serves the web app and the API from one domain and obtains certificates automatically. Production installs must use HTTPS: the web session cookie is `Secure`, so sign-in does not survive a page reload over plain HTTP.

### HTTPS with the built-in proxy (recommended)

1. Point a DNS `A`/`AAAA` record for your domain (for example `tasks.example.com`) at the server and allow inbound ports 80 and 443.
2. Set these values in `.env`:

   ```bash
   TASKFLOW_DOMAIN=tasks.example.com
   NEXT_PUBLIC_API_URL=https://tasks.example.com/api/v1
   CORS_ORIGINS=https://tasks.example.com
   FRONTEND_URL=https://tasks.example.com
   TRUST_PROXY_HOPS=1
   REDIS_PASSWORD=<openssl rand -hex 32>
   ```

3. Build and start with the proxy profile:

   ```bash
   docker compose --profile proxy up --build --detach --wait
   ```

4. Open `https://tasks.example.com`. The API is at `https://tasks.example.com/api/v1`; use that URL (with a trailing `/`) for Android release builds. Certificates are stored in the `caddy_data` volume and renewed automatically.

The frontend and backend ports stay bound to `127.0.0.1`, so clients cannot bypass the proxy. To use your own reverse proxy on the same host instead, forward `/api/` to `127.0.0.1:4000` and everything else to `127.0.0.1:3000`, keep one domain for both, and set `TRUST_PROXY_HOPS` to the number of proxies in front of the backend. For a quick local HTTPS check, start the profile with `TASKFLOW_DOMAIN=localhost`; Caddy then uses its own local certificate authority, which browsers do not trust.

### Hardening checklist

- Set `CORS_ORIGINS` and `NEXT_PUBLIC_API_URL` to the real HTTPS origin, then rebuild the frontend after changing its public API URL.
- Use unique, strong database and JWT secrets; do not commit `.env` or share secrets in support requests. `JWT_SECRET` must be at least 32 bytes, and the backend refuses to start if it is shorter, if it is the sample value from `.env.example` or another known placeholder, if it contains a template marker such as `replace_with`, `change_me` or `your-secret`, or if it is a trivially weak repetition such as `aaaa…`. These checks cannot recognise every guessable value, so always generate the secret with `openssl rand -hex 32`.
- Restrict database and Redis access to the private container network. Do not publish their ports publicly.
- Configure SMTP credentials through the deployment's secret-management mechanism.
- Establish tested database backup, restore, update, and rollback procedures.
- Monitor container health, logs, disk usage, and background-job failures.

### Reverse proxy and client IP

Rate limits are keyed by client IP. The backend takes the client IP from Express `request.ip`, which honours `X-Forwarded-For` only for the number of hops set in `TRUST_PROXY_HOPS` (integer 0–10, validated at startup):

| Topology | `TRUST_PROXY_HOPS` |
|---|---|
| Backend reached directly (default Compose, local use) | `0` |
| Built-in `proxy` profile (Caddy) | `1` |
| One reverse proxy that appends the client IP to `X-Forwarded-For` | `1` |
| CDN in front of a load balancer, each appending to the header | `2` |

- Too low behind a proxy: every user shares the proxy's IP, so the per-IP authentication limits apply to all users together.
- Too high, or the backend port still reachable without the proxy: clients can spoof `X-Forwarded-For` and evade or poison per-IP limits. When a proxy is used, the backend port must only be reachable from the proxy.

### HTTPS and the refresh cookie

The web app keeps the refresh token in an `HttpOnly`, `SameSite=Strict` cookie that is marked `Secure` when `NODE_ENV=production` (the Compose backend runs in production mode).

- Browsers do not store `Secure` cookies received over plain HTTP; most browsers treat `http://localhost` as a secure-context exception. Without HTTPS, web sessions cannot be refreshed and users are signed out when the 15-minute access token expires.
- Because of `SameSite=Strict`, the web app and the API must be served from the same site (for example `app.example.com` and `api.example.com`). Different registrable domains break the silent refresh.

### Frontend API URL and Content Security Policy

`NEXT_PUBLIC_API_URL` is compiled into the frontend at build time. It sets both the API base URL and the `connect-src` origin of the frontend Content Security Policy. Rebuild the frontend image for each environment; changing the variable at runtime has no effect. If the API URL uses `https:`, the CSP also adds `upgrade-insecure-requests`. Pages are rendered per request so that a fresh CSP nonce can be applied.

### Redis

Redis backs the background-job queue and all rate-limit counters, so it is a production dependency. The Compose stack runs [Valkey](https://valkey.io/) 8.1, an open-source (BSD-3-Clause), Redis-compatible server; the `REDIS_*` variables and the `redis` service name are unchanged. You can point `REDIS_HOST` at Redis 7.2+ or Valkey 8+ instead.

- Set `REDIS_PASSWORD` (Compose then starts the server with `requirepass`); with an empty value it runs without authentication.
- If Redis is unavailable, login, registration, password change, password reset and invitations return `503` (they must stay rate limited); refreshing and ending sessions keep working, and other API requests continue. Plan Redis availability and monitoring accordingly.
- **Upgrading from a release that used the `redis:7-alpine` image:** Valkey cannot read data files written by Redis 7.4+, so Compose now stores this data in a new `valkey_data` volume. The data is temporary (queued jobs and rate-limit counters; accounts and tasks live in PostgreSQL), so nothing needs to be moved. After the upgrade you can delete the old `<project>_redis_data` volume with `docker volume rm`.

### Health checks

The backend exposes two unauthenticated health endpoints. They are excluded from rate limiting so that probes never depend on the limiter.

| Endpoint | Purpose | Responses |
|---|---|---|
| `GET /api/v1/health/live` | Liveness: the backend process is running and serving HTTP. Does not contact PostgreSQL or Redis. | `200 {"status":"ok"}` |
| `GET /api/v1/health/ready` | Readiness: PostgreSQL (`SELECT 1`) and Redis (`PING`) are reachable. Both checks run in parallel with a 2-second timeout each. | `200 {"status":"ok","checks":{"database":"up","redis":"up"}}` or `503` with code `SERVICE_NOT_READY` and `details.checks` showing which dependency is `down` |

- `GET /api/v1` is kept for existing monitors and returns the same response as liveness.
- Responses only report `up` or `down` per dependency; connection errors are logged on the server without hosts or credentials and are never returned to clients.
- The ML service is not part of readiness: when it is unavailable or has no model, tasks still work and no risk assessment is stored.
- The Compose backend health check uses the readiness endpoint, so `docker compose up --wait` and the frontend's `depends_on` wait until PostgreSQL and Redis are reachable. Docker does not restart unhealthy containers automatically; when using an orchestrator such as Kubernetes, use `/health/live` for liveness probes and `/health/ready` for readiness probes.

### Email delivery

Email is **off** until `SMTP_HOST` is set; TaskFlow never falls back to a third-party mail server. While it is off, the backend logs one warning at startup, no email is sent, and owners/admins copy invitation links from the Members page instead.

To enable it, set `SMTP_HOST`, `SMTP_PORT` (default `587`; `465` uses implicit TLS), `SMTP_USER`/`SMTP_PASSWORD` if your server requires authentication, and `SMTP_FROM`. At startup the backend verifies the connection and logs `SMTP connection verified.` or the reason it failed.

For local testing, an optional [Mailpit](https://mailpit.axllent.org/) container (MIT licence) catches all email without delivering it: run `docker compose --profile dev-mail up -d`, set `SMTP_HOST=mailpit`, `SMTP_PORT=1025` and `SMTP_FROM=noreply@taskflow.local`, and open http://localhost:8025. Do not use this profile in production.

### Password reset

People who forgot their password use **Forgot password?** on the web or Android sign-in screen (`POST /auth/password-reset/request`).

- **The link:** a single-use link, `<FRONTEND_URL>/reset-password#<token>`, valid for 1 hour. Only the token's SHA-256 hash is stored, and requesting a new link invalidates older ones. Setting a new password signs the account out on every device.
- **No account enumeration:** the response is the same for every address. At most five reset emails per address are sent per hour; further requests get the same answer but no email.
- **Without email delivery:** an operator creates a link on the server and sends it to the user through a trusted channel:

  ```bash
  docker compose exec backend npm run user:reset-link -- someone@example.com
  ```

### Invitations

Owners and admins invite people by email address, whether or not the address has an account (Members page or `POST /workspaces/:workspaceId/members/invite`).

- **The link:** each invitation is a single-use link, `<FRONTEND_URL>/invite#<token>`, valid for 7 days. Only the token's SHA-256 hash is stored. The token sits after `#`, so browsers never send it to a server and it stays out of logs and `Referer` headers.
- **Delivery:** the link is emailed when email delivery is enabled, and is always shown to the inviter so it can be shared directly.
- **Accepting:** the recipient opens the link, signs in or creates an account, and joins with the invited role. The link also allows creating an account when sign-up is invitation-only (`REGISTRATION_MODE=invite`, the default). The link is what authorises joining, because TaskFlow does not verify email addresses: share links only with the intended person.
- **Managing:** owners and admins see pending invitations, can resend (which issues a new link and invalidates the old one) and can revoke. Admins cannot invite or manage admin invitations.
- **No account enumeration:** the invite response and the pending list are the same for addresses with and without an account.
- **Upgrading:** invitations created by earlier versions (pending memberships of registered users) can still be accepted from the Workspaces page.
- **`FRONTEND_URL`:** this is the base of invitation links. It defaults to `http://localhost:3000`, so set it to the public HTTPS web-app URL.

### Upgrading: one-time sign-in after the session-security migration

The migration `20261126120000_session_security` marks all existing refresh tokens as revoked because they cannot be used with the new token format. After deploying it, every web and Android user must sign in once.

## Security controls

A short reference of the implemented controls.

**Sessions and tokens**

- Access token: JWT, 15 minutes, with a `tokenType: 'access'` claim and the session id (`sid`). API requests are rejected for other token types, deleted or disabled accounts, tokens issued before the last password change, and sessions that were logged out or revoked: an access token stops working the moment its session ends.
- Refresh token: opaque 32-byte random value, stored only as a SHA-256 hash, valid for 30 days and rotated on every use. Each login starts a token family (session).
- Absolute session lifetime: a session ends `SESSION_MAX_AGE_DAYS` (default 90, 1–365) after sign-in, however often it is refreshed.
- Reuse detection: presenting an already-rotated token revokes its whole family. Within 10 seconds of a rotation it is treated as a benign parallel request (`REFRESH_TOKEN_ROTATED`) and nothing is revoked.
- Password change revokes all sessions of the user and issues a fresh session to the caller.
- Logout revokes the session family of the presented refresh token; without a usable cookie (or with another user's cookie) all sessions of the user are revoked.
- Refresh, login, logout, password change and reuse revocation run under a per-user PostgreSQL row lock (`SELECT ... FOR UPDATE`) so concurrent requests cannot leave a revoked session active.

**Sign-up** (`REGISTRATION_MODE`)

- `invite` (default): only people with a valid invitation can create an account, and only with the invited email address (`POST /auth/register` with `invitationToken`). While the server has no account at all, the first person may sign up if they send `setupCode` equal to `SETUP_CODE` from `.env` (at least 16 characters; compared in constant time), so whoever finds a fresh install before its owner cannot claim it. Without a usable `SETUP_CODE` the first sign-up is refused with `SETUP_CODE_NOT_CONFIGURED`, a wrong code with `SETUP_CODE_INVALID`. A PostgreSQL advisory lock lets only one concurrent sign-up become that first account. Everyone else gets `403 REGISTRATION_CLOSED`, also for addresses that already have an account, so a closed server does not reveal registered addresses.
- `open`: anyone who can reach the server can create an account and their own workspaces.
- `GET /auth/registration` returns `{ "mode", "open", "setupCode" }`; the web and Android sign-in screens hide the sign-up link when `open` is false, and the web sign-up form asks for the setup code when `setupCode` is true. The Android app leaves the first account to the web. Android has no invitation screen: invited people sign up from the link in their invitation (web), then sign in on Android.

**Rate limiting** (Redis, atomic fixed window, shared across backend instances)

| Policy | Limit | Key | If Redis is unavailable |
|---|---|---|---|
| Baseline, every route except the health endpoints (`GET /api/v1`, `/api/v1/health/live`, `/api/v1/health/ready`) | 600 / minute | client IP | allowed, logged |
| Authenticated reads (`GET`, `HEAD`, `OPTIONS`) | 300 / minute | user | allowed, logged |
| Authenticated writes | 120 / minute | user | allowed, logged |
| Auth endpoints (register, password reset) and invitation creation | 10 / minute per route | client IP | `503` |
| Web and mobile login | 30 / minute | client IP (offices often share one address) | `503` |
| Web and mobile refresh | 30 / minute | client IP | allowed, logged |
| Web and mobile logout | 10 / minute | client IP | allowed, logged |
| Web and mobile login, failed attempts | 10 / 15 minutes | client IP + account | `503` |
| Web and mobile login, failed attempts | 100 / hour | account (email), all sources | `503` |
| Password change | 5 / 15 minutes | user | `503` |
| Invitation creation | 30 / hour | user | `503` |

Exceeded limits return `429` with a `Retry-After` header and error code `RATE_LIMITED`. Login limits count only wrong passwords, and a successful login clears that source's counter, so someone guessing from elsewhere cannot lock the real user out with a few attempts; only sustained guessing from many addresses (100 failures in an hour) pauses logins for that account. Behind a reverse proxy, set `TRUST_PROXY_HOPS` so the client IP is correct.

**Security headers**

- API (Helmet): `Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-site`, `Cross-Origin-Opener-Policy: same-origin`; `Strict-Transport-Security` in production only; `X-Powered-By` removed.
- Web app: per-request nonce-based CSP from `frontend/src/proxy.ts` (production: no `'unsafe-inline'` for scripts or styles; development adds `'unsafe-eval'` and inline styles for the Next.js dev tools). `frontend/next.config.ts` adds `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Permissions-Policy`, and production-only HSTS.

**Docker build contexts**

Each build context (`backend/`, `frontend/`, `ml-service/`) has its own `.dockerignore` that keeps `.env*` files, keys, local dependencies, build output, tests, and development tooling out of the images. The repository-root `.dockerignore` applies only to builds that use the root as context.

## Authentication API contract

All paths are relative to `/api/v1`. Web clients use the refresh cookie; mobile clients send the refresh token in the request body and store it securely.

| Endpoint | Request | Success response | Notes |
|---|---|---|---|
| `POST /auth/register` | `email`, `password`, `fullName` | `201` `{ message, user }` | No tokens issued |
| `POST /auth/login` | `email`, `password` | `200` `{ accessToken, user }` | Sets the refresh cookie |
| `POST /auth/refresh` | refresh cookie | `200` `{ accessToken }` | Rotates the refresh cookie |
| `POST /auth/logout` | Bearer token + refresh cookie | `201` `{ message }` | Clears the cookie |
| `POST /auth/mobile/login` | `email`, `password` | `200` `{ accessToken, refreshToken, user }` | No cookie |
| `POST /auth/mobile/refresh` | `{ refreshToken }` | `200` `{ accessToken, refreshToken }` | Rotates the refresh token |
| `POST /auth/mobile/logout` | `{ refreshToken }` | `200` `{ message }` | No access token required |
| `PATCH /users/me/password` | Bearer token, `currentPassword`, `newPassword` | `200` `{ message, accessToken }` | Other sessions revoked; sets a new refresh cookie |
| `GET /users/me` | Bearer token | `200` `{ id, email, fullName, avatarUrl }` | The signed-in profile |
| `POST /auth/password-reset/request` | `{ email }` | `200` `{ message }` | Same answer for every address |
| `POST /auth/password-reset/confirm` | `{ token, newPassword }` | `200` `{ message }` | `400 INVALID_RESET_TOKEN` for used, expired or unknown links; all sessions revoked |
| `POST /workspaces/:workspaceId/members/invite` | Bearer token (owner/admin), `email`, `role` | `201` `{ message, invitationId, email, role, invitationExpiresAt, acceptUrl, emailDelivery }` | Same response whether or not the address has an account; `emailDelivery` is `queued`, `failing` (SMTP is set but the server refused the last check or send) or `disabled` |
| `GET /workspaces/:workspaceId/invitations` | Bearer token (owner/admin) | `200` open invitations | Includes expired ones (`expired: true`) until renewed or revoked |
| `POST /workspaces/:workspaceId/invitations/:id/resend` | Bearer token (owner/admin) | `201` new `acceptUrl` | The previous link stops working |
| `DELETE /workspaces/:workspaceId/invitations/:id` | Bearer token (owner/admin) | `200` | The link stops working |
| `POST /invitations/preview` | `{ token }` (no sign-in) | `200` `{ status, email, role, workspaceName, inviterName, expiresAt }` | `404 INVITATION_NOT_FOUND` for unknown links |
| `POST /invitations/accept` | Bearer token, `{ token }` | `200` `{ workspace, role }` | `410 INVITATION_USED` / `INVITATION_EXPIRED`, `409 ALREADY_MEMBER` |
| `POST /workspaces/:workspaceId/members/:membershipId/transfer-ownership` | Bearer token (owner) | `201` `{ ownerMembershipId, previousOwnerRole }` | The target (an active member) becomes the owner; the caller becomes an admin |
| `POST /workspaces/:workspaceId/leave` | Bearer token (any member) | `201` `{ left: true }` | The member's open tasks become unassigned; `409 LAST_OWNER_PROTECTION` for the only owner |
| `DELETE /workspaces/:workspaceId` | Bearer token (owner), `{ confirmName }` | `200` `{ deleted: true }` | Deletes the workspace and all of its data; `400 WORKSPACE_NAME_MISMATCH` unless `confirmName` is the workspace name; its models are removed by the nightly model cleanup |
| `GET /workspaces/:workspaceId/exports/tasks` | Bearer token (any member), optional `?projectId=` | `200` `text/csv` | Live tasks in the CSV import's columns, plus `Project`; cells that could run as spreadsheet formulas are prefixed with `'` |
| `DELETE /users/me` | Bearer token, `{ password }` | `200` `{ message }` | Leaves every workspace (open tasks unassigned), ends all sessions, replaces name and email; comments stay as "Deleted user". `409 SOLE_OWNER` while the caller is the only owner of a workspace |

| Error code | Status | Meaning |
|---|---|---|
| `INVALID_CREDENTIALS` | 401 | Wrong email/password, or a deleted/disabled account |
| `NO_REFRESH_TOKEN` | 401 | Web refresh without a usable cookie |
| `INVALID_REFRESH_TOKEN` | 401 | Unknown refresh token (including access tokens and pre-migration tokens) |
| `REFRESH_TOKEN_EXPIRED` | 401 | Refresh token past its 30-day lifetime, or the session past its absolute lifetime |
| `REFRESH_TOKEN_ROTATED` | 401 | Token was rotated by a parallel request within 10 seconds; retry with the current token |
| `REFRESH_TOKEN_REUSED` | 401 | Rotated token presented again; the session family was revoked |
| `INVALID_CURRENT_PASSWORD` | 401 | Password change with a wrong current password |
| `INVALID_RESET_TOKEN` | 400 | Password reset link is used, expired, replaced by a newer one or unknown |
| `RATE_LIMITED` | 429 | Rate limit exceeded; see `Retry-After` |
| `LAST_OWNER_PROTECTION` | 409 | The only owner cannot be removed, demoted or leave |
| `SOLE_OWNER` | 409 | Account deletion while the caller is the only owner of a workspace (`details.workspaces` lists them) |
| `WORKSPACE_NAME_MISMATCH` | 400 | Workspace deletion without the exact workspace name |
| `OWNERSHIP_TRANSFER_TO_SELF` / `MEMBER_NOT_ACTIVE` | 400 / 409 | Ownership can go only to another active member |
| — | 503 | Rate limiter unavailable on a fail-closed endpoint |

## Input length limits

The API rejects longer values with `400 Bad Request` (code `Bad Request`); the offending field is listed in `details.fields`, for example `title must be shorter than or equal to 200 characters`.

| Field | Maximum length | Applies to |
|---|---|---|
| Task title | 200 characters | Task create and update |
| Task description | 10,000 characters | Task create and update |
| Project name | 100 characters | Project create |
| Comment body | 5,000 characters | Comment create |
| Password (new) | 72 bytes (UTF-8), at least 8 characters with a digit | Sign-up, password reset, password change. bcrypt ignores everything after 72 bytes, so longer passwords are refused rather than silently cut |
| Password (sign-in, current password) | 256 characters | Compared only; older long passwords keep working |
| Full name | 100 characters | Sign-up, profile |
| Email | 254 characters | Sign-up, sign-in, invitation |
| Workspace name / URL | 100 / 60 characters | Workspace create and settings |

Lengths are counted as JavaScript string length, so some characters such as emoji count as two.

## Task due dates, workspace time zone and task history

- `dueDate` on task create/update accepts either a calendar date (`YYYY-MM-DD`) or an ISO 8601 date-time. A calendar date is stored as UTC midnight with `dueDateIsDateOnly: true` and is due at the end of that day in the workspace time zone; a date-time is an exact deadline. Send `null` to clear the due date.
- Each workspace has a `timezone` (IANA name such as `Europe/Istanbul`, default `UTC`). It can be set on `POST /workspaces` and changed by owners and admins with `PATCH /workspaces/:workspaceId` `{ timezone }`; other members receive `403`.
- Task changes (status, due date, assignee, priority) and comment additions/deletions are recorded in an append-only `TaskEvent` history in the same database transaction as the change. Offline Android changes include the device time as `clientOccurredAt`; the server time remains authoritative. The history is the foundation for workspace-local model training and is not exposed through the API yet.
- Upgrading: the migration treats existing due dates as calendar dates and backfills history from audit records plus one snapshot per task.

## Data-quality checks

`prisma/data-quality/` (in `backend/`) holds ten SQL checks. Each file is one `SELECT` that returns the rows breaking one rule (the first comment line states the rule, the next lines why it matters); no rows means the rule holds. They cover what the schema cannot enforce on its own: tasks, events and assignees staying inside their workspace, `DONE` matching `completedAt`, timestamps in a possible order, each task equal to the replay of its `TaskEvent` history, no live tasks in deleted projects, valid stored risk probabilities, consistent invitation states, and an active owner in every workspace.

- `docker compose exec backend npm run db:check` runs them in a `READ ONLY` transaction and prints each rule as `OK` or `FAIL` with up to five offending rows. Exit code 0 = all pass, 1 = a rule is broken, 2 = the checks could not run.
- `test/data-quality.e2e-spec.ts` drives the app through the API (status changes, reassignments, comments, CSV import, removing a member, deleting a project), expects all ten checks to pass, then breaks the data once per rule and expects that check to report it.

## Delay-risk model (per workspace)

No model is shipped. Each workspace can learn delay risk from its own task history, on your server, after an owner or admin turns training on.

| Endpoint (relative to `/api/v1`) | Who | Purpose |
|---|---|---|
| `GET /workspaces/:workspaceId/risk-model` | Any member | Training on/off, data readiness, active model summary, last training run |
| `PATCH /workspaces/:workspaceId/risk-model` `{ trainingEnabled }` | Owner, admin | Turn training on or off. Turning it off stops predictions immediately and deactivates the model. |
| `POST /workspaces/:workspaceId/risk-model/train` | Owner, admin | Queue a training run now (`202`); refused with `409` while disabled or while a run is in progress |
| `POST /workspaces/:workspaceId/risk-model/rollback` | Owner, admin | Reactivate the previous model (`409` if there is none) |

- **Readiness** is checked every night at 03:00 UTC for every workspace, and right after training is enabled. A workspace is ready when all of these hold (defaults, configurable through the `RISK_*` variables in `.env.example`):
  - at least 300 tasks with a known outcome, including at least 50 in the smaller outcome group (at least 5% of all);
  - at least 90 days of history;
  - at least 250 such tasks in the last 30 days, of which at least 20 are in the smaller group;
  - at least 3 assignees or projects.

  The 250-task evaluation period follows the measured power of the evaluation gate. With far fewer recent tasks, a real signal is rarely confirmed; see `ml-service/MODEL_CARD.md`.
- **Training** runs automatically when a workspace with training enabled is ready, for the first time and then at most monthly once outcome-known tasks have grown by 20%. A model is activated only if it passes the evaluation gate, otherwise the current state is kept. Every run, including rejected ones, is recorded.
- **Predictions** are recomputed after task and comment changes and daily at 02:00 UTC. The web app and Android app show the same states: collecting data (with progress), no validated model yet, the level from the workspace's model (marked low confidence when it is not calibrated), or why there is no prediction for a task.
- **After a new model is activated** its predictions are computed right away for the whole workspace, not at the next nightly run.
- **Reasons:** each Medium or High prediction lists up to three reasons in plain words, for example "Assignee has 14 other open tasks" or "No updates in the last 7 days". They come from the workspace's own model: every feature is set, one at a time, to its typical value in that workspace, and the features whose real value raises the risk most are shown. Models trained before this feature show no reasons until they are retrained.
- **Early warnings (every workspace, from day one):** before a model exists, and alongside it, each open task with a future due date can show up to three plain-rule warnings, labelled "not a prediction": due within 48 hours and not started; due within 72 hours and nobody assigned; no updates for 7 days; waiting in review for 10 days. Each rule was checked on 9,202 real issue histories: tasks it flags ended late more often than others (see `tools/validation/README.md`). They use the same task history as the model and are refreshed after task changes and every night. The thresholds are in `backend/src/ai/risk-warnings.ts`.
- **Importing past work (CSV):** owners and admins can import tasks under **Settings → Import tasks** (`POST /workspaces/:workspaceId/imports/tasks`, multipart `file` + `projectId`, `?dryRun=true` to preview). Columns: `title` (required), `status`, `priority`, `assignee` (email of a workspace member; others are imported unassigned), `due date`, `created`, `started`, `completed`, `description`; common names from other tools (Summary, Resolved, Deadline…) are recognised, dates are `YYYY-MM-DD` or ISO 8601. The created, started and completed dates become the task's history (events marked `IMPORT`), so a team with enough past work can train its delay-risk model right away. Only dates in the file are used; changes the file does not record (due-date moves, reassignments, comments) are not invented. Limits: 5,000 rows and 2 MB per file; the import is all-or-nothing and audited (`TASKS_IMPORTED`).
- **Tested on real work:** the pipeline was run on 9,202 due-dated issues from public Jira servers (Apache, Atlassian, MariaDB, MongoDB). No project had enough recent due-dated work to pass readiness, and in a research setting the gate rejected every candidate it could not confirm, so no unverified prediction would have been shown. Method, data and results: `tools/validation/README.md`.
- **Demo data workspace (optional):** to see predictions on a new installation, run `docker compose exec backend npm run demo:create -- you@example.com`. It adds a workspace marked "Demo data" to that account, with five sample teammates (they cannot sign in), two projects and about five months of synthetic history, and trains its model through the normal pipeline and gates; predictions appear when training finishes, usually within a minute. Every screen of that workspace says the data is generated and that it says nothing about accuracy on your own work. Remove it with `npm run demo:remove -- <workspace slug>`; real workspaces cannot be removed this way.
- **Storage:** models are stored in the `ml-models` Docker volume. Include it in backups if you want to keep trained models; without it, models are retrained from task history on the next scheduled run. Models of deleted workspaces are removed nightly.

## Live demo mode (public demo servers only)

Use this only for a public demo that anyone can open. **Never enable it on a real installation.**

It is off by default and a normal installation needs no change. All of its server code is in `backend/src/demo/` (the restricted routes are listed in `demo-mode.ts`); the only other piece is the demo panel on the sign-in page, which appears only when demo mode is on.

1. Set `DEMO_MODE=true` in `.env` and start the stack.
2. Build the demo data: `docker compose exec backend npm run demo:reset -- --yes`. This **deletes all data** and creates three shared accounts (Owner, Member, Viewer; password `Sample-Team-Tour-26`, emails `owner@demo.test`, `member@demo.test`, `viewer@demo.test`) and a "Demo data" workspace with synthetic history. Its risk model trains within about a minute. The command refuses to run unless `DEMO_MODE=true`.
3. Reset every night with cron on the server, for example at 03:00:
   ```
   0 3 * * * cd /path/to/taskflow && docker compose exec -T backend npm run demo:reset -- --yes
   ```

In demo mode the sign-in page shows one-click buttons for the three accounts. Actions that would lock other visitors out or break the shared demo are refused with `403 DEMO_RESTRICTED`: changing the profile or password, password reset, workspace settings, changing or removing members, deleting projects, and changing, training or rolling back the risk model. Tasks, comments, projects, invitations and CSV import work normally. Sign-up follows `REGISTRATION_MODE` (invitation-only by default); accounts created by visitors are removed by the nightly reset. Turn off email (`SMTP_HOST` empty) on a demo server.

Visitors share the demo accounts, so they also share the per-user rate limits (300 reads and 120 writes per minute per account).

## Design system

The web and Android apps share one design system: the same colour tokens (light and dark, following the device setting), type scale, radii and wording. The tokens live in `frontend/src/app/globals.css` and `android/app/src/main/java/com/taskflowai/taskflowai/presentation/ui/theme/Color.kt`; change both together. Every text/background pair meets WCAG AA contrast. Dates are shown in English (`Nov 28, 2026`) in the viewer's time zone; date-only due dates never shift between time zones. Admin screens (members, invitations, activity log, risk-model training) are web-only.

## Android client

The Android project is under `android/`. Debug builds use the development API configuration; release builds require an HTTPS API base URL. Configure the release URL using the Gradle property documented in `android/app/build.gradle.kts`, then build and sign release artifacts with your own keystore. Never commit signing keys or passwords.

## Development and verification

An example GitHub Actions workflow is included as `docs/examples/github-ci.yml`; copy it to `.github/workflows/ci.yml` in your own repository to use it. It runs backend tests/type-check/build, frontend lint/type-check/build, ML tests and dependency audit, Android unit/instrumented tests and debug build, and a Docker Compose startup/health-check smoke test followed by browser tests.

**Browser tests** (`browser-tests/`, Playwright, Chromium) drive the main flows on a running stack with an empty database: first account with the setup code, workspace/project/task and moving a task, an invitation followed from its email (sign-up from the sign-in page, then joining without a second click), a read-only viewer, a password reset from its email, sign-out, CSV export, handing over ownership and leaving, deleting an account, deleting a workspace, and the not-found page. Emails are read from Mailpit. To run them locally:

```bash
# Empty database, email to Mailpit, a known setup code
export SETUP_CODE=$(openssl rand -hex 16)
SMTP_HOST=mailpit SMTP_PORT=1025 docker compose -p tf-browser --profile dev-mail up --build --detach --wait
cd browser-tests && npm ci && npx playwright install chromium && npx playwright test
docker compose -p tf-browser --profile dev-mail down --volumes   # removes the test data
```

Run the relevant checks from each subproject when changing code. A passing CI run is useful evidence, but it does not replace staging acceptance tests, a real external HTTPS deployment, backup/restore verification, SMTP delivery checks, or review of tenant isolation and authorization.

## Known limitations

**Not included in 1.0:** changing the email address of an account, editing comments, file attachments, subtasks and labels, email verification at sign-up, due-date reminder emails, languages other than English, automatic backups (manual backup and restore are documented in `docs/INSTALL.md`), and an invitation screen in the Android app (invited people sign up on the web).

- No task-risk model is shipped. A workspace shows risk levels only after an owner or admin enables training and a model trained on that workspace's own history passes evaluation; small or new workspaces see "collecting data" instead. Risk assessments written by the removed demonstration model (`v1`) are hidden by the API.
- Email addresses are not verified at sign-up. An invitation can only be accepted by an account with the invited address, and an emailed link reaches only that mailbox; when email is off and an owner shares the link by hand, it should go only to the intended person. Password reset proves control of the mailbox and gives the real owner back an address someone else registered.
- An attacker guessing passwords from many IP addresses (100 failures within an hour) can still pause logins for that account until the hour ends. Existing sessions are not affected.
- While Redis is unavailable, login, registration, password change, password reset and invitations return `503` (they must stay rate limited); refreshing and ending sessions keep working.
- Email delivery was tested locally with a real provider (Gmail SMTP), not on a live server. Backup/restore was tested between local installs. The main browser journeys run in CI (`browser-tests/`); Android UI journeys are tested only on an emulator.

## License

TaskFlow is sold through Envato Market (CodeCanyon) under the Regular or Extended License you buy with it. See [LICENSE](LICENSE). Third-party components keep their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Version history: [CHANGELOG.md](CHANGELOG.md).
