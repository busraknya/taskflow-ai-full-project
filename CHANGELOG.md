# Changelog

All notable changes to TaskFlow are listed here. Versions follow [Semantic Versioning](https://semver.org/): MAJOR.MINOR.PATCH.

- **PATCH** (1.0.1): bug fixes only.
- **MINOR** (1.1.0): new features, no breaking changes.
- **MAJOR** (2.0.0): changes that need extra steps when you upgrade.

Upgrade steps for each version, if any, are written under that version.

## [1.0.0] — Initial release

### Team and tasks
- Workspaces with roles (Owner, Admin, Member, Viewer). Each workspace's data is kept separate.
- Projects and Kanban board with status columns, search, filters (assignee, priority) and "Load more" paging.
- Tasks with priority, assignee, due date, comments, editing and deletion.
- Email invitations with resend and revoke. Only the invited email address can accept. If email is not working, the inviter is told so and gets the link to share; invited people without an account can sign up from the sign-in page.
- Activity log for workspace changes.
- CSV import of existing tasks and their history, with a preview before anything is saved.
- Deleting a project also deletes its tasks. Removing a member unassigns their open tasks (recorded in the task history).
- Transfer ownership to another member, leave a workspace, and delete a workspace (the owner types its name to confirm).
- Delete your own account from the account settings (or `npm run user:delete` for the server administrator): personal data is removed, comments stay as "Deleted user".
- Export tasks as CSV, in the same columns the import reads.
- Task assignment emails link to the task.
- Profile, project and workspace settings, including the workspace time zone.

### Operations
- `npm run db:check`: ten read-only SQL data-quality checks (workspace boundaries, task history consistency, timestamps, risk predictions, invitations, owners).
- Container logs rotate (3 × 10 MB per service). Branded "page not found" and error pages.

### Delay risk (machine learning)
- Early warnings from the first day (for example "due in 2 days and not started yet", "due soon and nobody is assigned", "no updates for 7 days").
- A delay-risk model per workspace that trains itself on that workspace's own history once there is enough data, and retrains as the data grows. A new model goes live only if it beats simple baselines; otherwise no prediction is shown.
- The main reasons behind each prediction are shown next to it.
- Optional, clearly labelled "Demo data" workspace with a model trained on synthetic data, so you can see predictions right away.

### Accounts and security
- Sign-up, sign-in and password reset by email (or a reset link from the command line when email is off).
- Invitation-only sign-up by default (`REGISTRATION_MODE=invite`): after the first account, only invited people can create an account. Set `REGISTRATION_MODE=open` to let anyone sign up.
- The first account on a new server needs the setup code (`SETUP_CODE` in `.env`), so nobody who finds a fresh install can take it over.
- Secure sessions: HttpOnly refresh cookie on the web, encrypted token storage on Android, instant sign-out of all sessions on password change.
- Rate limits and failed-login limits, security headers (Helmet/CSP), required strong secrets in production.
- New passwords are limited to 72 bytes (bcrypt's limit), so a longer password is refused instead of silently cut; names, emails and workspace names have length limits.

### Apps
- Web app (Next.js) with light and dark themes.
- Android app (Kotlin, Jetpack Compose): board, task details, comments, risk, task creation and editing, offline queue for board moves.

### Deployment
- Docker Compose setup: PostgreSQL, Valkey (open-source, Redis-compatible), backend, web, ML service.
- Optional built-in HTTPS proxy (Caddy) with automatic Let's Encrypt certificates.
- Health checks, automatic database migrations and non-root containers.
- Optional development mail inbox (Mailpit).
- Live demo mode (`DEMO_MODE=true`) for public demo servers: one-click demo accounts, restricted settings, nightly reset command.
