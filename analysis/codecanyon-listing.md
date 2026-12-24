# CodeCanyon listing — draft (internal, not shipped)

Text to paste into the Envato upload form. Every claim below matches the
README and CHANGELOG of 1.0.0; keep it that way when editing.

Items marked **[check in the form]** could not be verified: Envato's help
pages refuse automated access. The upload form shows the current limits.

---

## 1. Title

Pick one (shorter is better in search results):

- `TaskFlow - Self-Hosted Project Management with Delay-Risk Prediction`
- `TaskFlow - Team Task Manager (Web + Android) with Delay-Risk Prediction`

## 2. Category and attributes

- Category: **JavaScript** (the main product is a Node.js/Next.js web app).
  [check in the form: subcategory]
- Software / framework fields, if asked: Node.js, Next.js, React, NestJS,
  PostgreSQL, Docker, Kotlin, Android.
- Compatible browsers: only list browsers the app was actually opened in
  (so far only Chrome was tested; check Firefox, Safari and Edge first).
- Documentation: Well Documented (docs/INSTALL.md + README).
- Layout: say "Responsive" only after checking the web app on a phone screen.

## 3. Tags

[check in the form: maximum number of tags]

```
project management, task management, kanban, team, workspace, self-hosted,
docker, nodejs, nextjs, nestjs, postgresql, android, kotlin, machine learning,
delay prediction
```

## 4. Description

> Paste as the item description. Envato's editor accepts headings and lists.
> Replace `DEMO_URL` when the demo server is up; until then, delete the
> "Live demo" block.

---

**TaskFlow** is a self-hosted project and task management app for small and
medium-sized teams. It comes with a web app, an Android app and a delay-risk
model that each workspace trains on its own task history.

Everything runs on your own server with Docker. No paid or external services
are needed, and your data never leaves your server.

### Live demo

**DEMO_URL** — sign in with one click as Owner, Member or Viewer. The demo
resets every night.

### Features

**Team and tasks**
- Workspaces with roles: Owner, Admin, Member and Viewer. Each workspace's data
  is kept separate.
- Projects and Kanban boards with status columns, search, filters and paging.
- Tasks with priority, assignee, due date and comments, with a full change
  history.
- Email invitations (resend, revoke). Sign-up is invitation-only by default;
  open sign-up is one setting away.
- Activity log for workspace changes.
- CSV import of existing tasks, with a preview before anything is saved.

**Delay risk (machine learning)**
- Early warnings from the first day, for example "due in 2 days and not started
  yet", "due soon and nobody is assigned" or "no updates for 7 days".
- Each workspace trains its own model once it has enough history, and
  retrains as the data grows.
- A new model goes live only if it beats simple baselines on that workspace's
  own data. Otherwise no prediction is shown, so the app never shows a guess
  it cannot back up.
- The main reasons behind each prediction are shown next to it.
- An optional, clearly labelled demo workspace with synthetic data lets you see
  predictions right away.

**Android app**
- Board, task details, comments, delay risk, creating and editing tasks.
- Board moves made offline are sent when the connection returns.
- Full Kotlin / Jetpack Compose source; you build it with your own server
  address and your own signing key.

**Security**
- Secure sessions, rate limits, failed-login limits and security headers.
- The server refuses to start with weak or sample secrets.

**Deployment**
- One command with Docker Compose: PostgreSQL, Valkey, API, web app and the
  model service.
- Built-in HTTPS with automatic Let's Encrypt certificates.
- Health checks and automatic database migrations.
- Step-by-step installation guide, including upgrades, backup and restore.

### Requirements

- A Linux server (VPS or cloud) with Docker and Docker Compose.
  Minimum 2 CPU cores, 4 GB RAM, 20 GB disk.
- A domain or subdomain pointing to the server, for HTTPS.
- Optional: an SMTP account for emails; Android Studio for the Android app.

**Not supported:** shared hosting and cPanel-only hosting. TaskFlow needs a
server where you can run Docker.

The user interface is in English.

### What you get

- Full source code: API (NestJS, Prisma), web app (Next.js, TypeScript,
  Tailwind CSS), Android app (Kotlin, Jetpack Compose) and the model service
  (Python, FastAPI, scikit-learn).
- Docker Compose setup with HTTPS.
- Installation guide and technical documentation.

### Changelog

**1.0.0** — Initial release.

---

## 5. Images

[check in the form: exact sizes — the figures below come from forum posts and
third-party guides]

| Asset | Usual requirement | Content idea |
|---|---|---|
| Thumbnail | 80×80 px, JPEG or PNG | App icon on a plain background |
| Inline preview | 590×300 px, JPEG | Board screenshot + name + "Web · Android · Self-hosted" |
| Screenshots | ZIP of PNG/JPG, 3 or more | See the list below |

### Recording setup

Record from a separate local demo install (DEMO_MODE=true, data from
`demo:reset`), never from a real workspace. Browser window 1440×900, zoom
100%, no bookmarks bar, no other tabs. Sign in as `owner@demo.test` unless a
step says otherwise.

### Screenshots (web)

| # | Screen | How to get there | What must be visible |
|---|---|---|---|
| 1 | Sign-in | `/login` | The one-click demo buttons (Owner, Member, Viewer) |
| 2 | Kanban board | Demo workspace → a project | Columns full of tasks, risk badges on cards, assignee and priority filters |
| 3 | Task details | Click a task with a high risk badge | Delay risk, **Main reasons**, **Early warnings**, comments |
| 4 | Delay-risk model | Board → **Delay-risk model** | Readiness checks all passed, active model version, evaluation against the baseline |
| 5 | Members | **Members** page | Roles (Owner, Admin, Member, Viewer) and a pending invitation |
| 6 | Activity log | **Activity** page | Recent changes with who did what |
| 7 | CSV import | Settings → **Import tasks** | The preview table before saving, with a skipped row |
| 8 | Workspaces | `/workspaces` | Workspace cards, **New workspace** |
| 9 | Viewer role | Sign in as Viewer, open a task | Read-only view (no edit buttons) |

### Screenshots (Android)

Emulator or phone, light theme, signed in as Owner against the demo install.

| # | Screen | What must be visible |
|---|---|---|
| A1 | Sign-in | App name and sign-in form |
| A2 | Workspace selection | The demo workspace |
| A3 | Board | Columns and risk badges |
| A4 | Task details | Risk, reasons and comments |
| A5 | Create task | The form filled in |

Use A3 + A4 side by side in one image for the gallery.

### Video (1.5–2 minutes, no voice needed, short captions)

| Time | Shot | Caption |
|---|---|---|
| 0:00–0:08 | Sign-in page → click **Owner** | "Self-hosted project management for teams" |
| 0:08–0:30 | Board: drag a card to another column, use the filters | "Kanban boards, filters, roles" |
| 0:30–0:55 | Open a high-risk task: reasons, early warnings, add a comment | "Delay-risk prediction with the reasons behind it" |
| 0:55–1:10 | **Delay-risk model**: readiness checks and evaluation | "Each workspace trains its own model; it goes live only if it beats simple baselines" |
| 1:10–1:25 | Members: invite someone, show the pending invitation | "Invitation-only sign-up, four roles" |
| 1:25–1:35 | Settings → Import tasks: preview | "Bring your tasks over with CSV" |
| 1:35–1:50 | Android: board and the same task | "Android app included" |
| 1:50–2:00 | Terminal: `docker compose --profile proxy up` finishing | "One command on your own server. HTTPS included." |

Do not show real names, real emails, `.env` contents or secrets in any frame.

## 6. Before submitting

- [ ] Demo server running; DEMO_URL replaced in the description.
- [ ] ZIP built with `tools/package.sh` from the tagged release.
- [ ] Envato author account and tax details filled in.
- [ ] Screenshots contain no real names, emails or data.
