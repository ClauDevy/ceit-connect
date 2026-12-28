# CEIT Connect

CEIT Connect is the event management and task-tracking workspace for the **CEIT Student Council of Cavite State University**.

- **Live site:** [ceitconnect.site](https://ceitconnect.site)
- **Access:** Invite-only (there is no public sign-up). Only invited officers and members with an active account can sign in.

## What problem it solves

Student council events involve many committees working on overlapping deadlines. Planning through group chats and scattered spreadsheets makes it easy to lose track of who owns a task, what is overdue, what depends on another task finishing first, or what happened in past terms.

CEIT Connect brings event planning, task assignments, deadlines, comments, and past event records into one shared workspace built specifically around the council's structure.

## Who it is for

CEIT Connect is organized around the council's **12 committees** and **three roles**:

- **Admin:** Oversees the entire council workspace, manages officer and member accounts, archives or deletes events, manages Activity Log retention and backups, and monitors all committees.
- **Co-Admin:** Leads a committee, creates and updates events, manages tasks and members for their committee, reviews leave and volunteer requests, and tracks committee progress.
- **Member:** Views active council events, works on assigned tasks, claims open tasks or volunteers as backup, submits Google Drive work links, and collaborates through task comments.

## Main features

- **Event planning and phases:** Organize events from **Draft** to **Active** to read-only **Archived** records. Split an event into named phases, add a custom event banner, and reuse past archived events as starting templates (confidential tasks are skipped automatically when reusing a template).
- **Visual task boards and deadlines:** Track tasks across **To Do**, **In Progress**, **Completed**, and a **Backlog** using drag-and-drop on desktop or touch-friendly controls on phones. Support both **Deliverable** tasks (with due dates) and **Live Operation** tasks (with duty schedules), plus task prerequisites so dependent tasks stay clear.
- **Confidential tasks:** Mark sensitive tasks as confidential so only authorized viewers can read their title, details, and comments. Everyone else sees a generic `Confidential Task` placeholder instead of private details.
- **Teamwork and personal workspace:** Use the personal workspace (`/workspace`) to check **My Tasks** and browse **Help Wanted** tasks. Members can claim open tasks, volunteer as backup, or request to leave a task when a deadline is close (with approval from leadership).
- **Comments and work links:** Discuss tasks directly on the task page with `@mentions` (clicking a mention notification jumps right to that comment). Instead of uploading heavy documents to the app, members paste **Google Drive** links to attach and preview their work.
- **Executive Dashboard:** Gives Admins and Co-Admins (`/dashboard`) an overview of event progress, committee workloads, upcoming deadlines, items needing attention, and (for Admins) how many members have turned on device alerts.
- **Activity Log and backups:** Gives Admins and Co-Admins (`/activity-log`) a searchable record of task and workspace activity with configurable retention (30 to 730 days) and filtered CSV export. Admins can also prepare monthly or on-demand backups and clear older entries safely.
- **Notifications and installable app:** Stay updated with an in-app notification bell, optional browser/device alerts, and optional email alerts for task assignments and deadline reminders (email and device alerts can be turned on or off in **Settings**). CEIT Connect can also be installed on phones and desktops from the browser, and includes a built-in role-aware **Help** guide (`/help`).
- **Safe account lifecycle:** Invited users sign in with an email link, Google, or a password (restricted to allowed email domains). Accounts are deactivated or anonymized rather than permanently deleted so archived event records stay intact.

---

## Technical overview

### Tech stack

- **Framework & UI:** Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS v4, Base UI, shadcn-style UI primitives (`src/components/ui/`), and Lucide icons
- **State, forms & interactions:** TanStack React Query, `react-hook-form` + Zod, Zustand, `dnd-kit` (Kanban drag-and-drop), `react-mentions`, `react-easy-crop`, and `browser-image-compression`
- **Backend & database:** Supabase (`@supabase/supabase-js` and `@supabase/ssr`) providing PostgreSQL with Row-Level Security (RLS — database-level rules that enforce who can read or change every row), Auth, Storage, and Realtime
- **Notifications & email:** `web-push` 3.6.7 (Web Push API for device notifications) and Resend (important email alerts and Activity Log backup emails)
- **Testing:** Vitest, Testing Library, and Happy DOM
- **Hosting:** Vercel (with separate **Dev** and **Prod** Supabase projects)

### Local setup

1. Install [Node.js](https://nodejs.org/) (v20 or newer recommended).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env.local` and request the real values from the project owner.
4. Start the local development server:
   ```bash
   npm run dev
   ```

Restart `npm run dev` whenever `.env.local` changes. Never commit `.env.local` or share its values. Helper scripts in `scripts/` (`generate-push-secrets.mjs` and `generate-email-secrets.mjs`) can generate secret material when setting up a fresh environment.

### Environment variables

All variables are listed in `.env.example`. Variables marked **server only** must never be exposed to the browser or prefixed with `NEXT_PUBLIC_`.

**Core Supabase & authentication**
- `NEXT_PUBLIC_SUPABASE_URL` — bare Supabase project URL (no trailing path)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase public anonymous key
- `SUPABASE_SERVICE_ROLE_KEY` — **server only**; used strictly inside verified server-side routes via `createServiceRoleClient()`
- `ALLOWED_EMAIL_DOMAINS` — **server only**; comma-separated list of permitted email domains (fails closed when missing or empty, so it must be set in every environment)

**Device notifications (Web Push)**
- `NEXT_PUBLIC_PUSH_VAPID_PUBLIC_KEY` — public VAPID key for browser push subscriptions
- `PUSH_VAPID_PRIVATE_KEY` — **server only**; private VAPID key for signing push payloads
- `PUSH_VAPID_SUBJECT` — **server only**; contact URI (`mailto:...` or `https://...`) for push services
- `PUSH_DB_CAPABILITY` — **server only**; capability token verified by push-worker database RPCs
- `PUSH_WAKE_SECRET` — **server only**; shared secret header checked by `POST /api/push/wake`

**Important email & Activity Log backups**
- `RESEND_API_KEY` — **server only**; Resend API key for sending emails
- `EMAIL_FROM` — **server only**; verified sender address
- `EMAIL_SITE_URL` — **server only**; site origin used in email links (must be HTTPS in production)
- `EMAIL_DB_CAPABILITY` — **server only**; capability token verified by email/backup-worker database RPCs
- `EMAIL_WAKE_SECRET` — **server only**; shared secret header checked by `POST /api/email/wake`

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local Next.js development server |
| `npm run build` | Create a production build and verify Next.js compilation |
| `npm run start` | Run the built production server locally |
| `npm run lint` | Run ESLint across the codebase |
| `npm run test` | Run the Vitest test suite once (`vitest run`) |
| `npx tsc --noEmit` | Run direct TypeScript type checking |

### Testing

Automated tests run with `npm run test` via Vitest (`vitest.config.ts`) and cover:
- Pure unit tests for scheduling, validation, permissions, and formatting helpers
- Rendered UI component tests using Testing Library and Happy DOM
- Source-contract and migration-contract tests that verify critical database migrations, security boundaries, and motion-token parity

Database migrations also include rollback-safe SQL verification guides stored in the historical phase folders under `docs/`.

### Deployment

CEIT Connect deploys on **Vercel** against two separate Supabase projects (**Dev** for development/testing and **Prod** for `ceitconnect.site`):

- Every database schema or RLS change is added as a new tracked SQL file in `supabase/migrations/`. Applied migrations are never edited, and the project owner applies migrations to Dev and Prod.
- Several Supabase dashboard settings (Google OAuth redirect URIs, Auth Site URL and redirect URLs, custom SMTP, and password-reset email templates) do **not** travel with code deploys or migrations — see [docs/GOTCHAS.md](docs/GOTCHAS.md) before configuring an environment.
- Manual database backup and restore-drill procedures are documented in [docs/BACKUP.md](docs/BACKUP.md).

### Project layout

- `src/app/` — Next.js App Router pages (`(dashboard)/`, `/login`, `/terms`, `/privacy`) and server API routes (`api/`, `auth/`)
- `src/components/` — Reusable UI primitives (`ui/`, `shared/`) and feature components (`events/`, `tasks/`, `dashboard/`, `activity-log/`, `notifications/`, `users/`, `settings/`, `help/`, `archives/`, `auth/`, `layout/`, `legal/`)
- `src/hooks/` — Shared client React hooks
- `src/lib/` — Core business logic, Supabase clients, auth guards, notification/email/push workers, and test suites
- `scripts/` — Setup helper scripts for generating push and email secrets
- `supabase/migrations/` — Tracked PostgreSQL schema, function, and RLS migrations
- `public/` — Static assets, app icons, and service worker (`sw.js`)
- `docs/` — Project documentation; start with [docs/README.md](docs/README.md) for a plain-language guide to every document
- `AGENTS.md` — Short contributor and AI-agent working rules

---

## Optional future ideas

These ideas were noted during development and are not built into the current release:

- Default phase created automatically when creating a new event
- Notifying Admins and the committee Co-Admin when a member leaves a task directly (without going through a leave request)
- Archived event CSV export, with a backup step before deletion
- Activity Log backup improvements (longer backup history list, automatic cleanup of leftover files, safer backup emails)
- Read-only history of deleted events and restoring an event from an exported CSV
- Temporary delegated access when an Admin or Co-Admin is offline
- Optional daily digest email and additional email notification types

## Credits

Built by **eduCache.on**.

© 2026 CEIT Student Council, Cavite State University. All rights reserved.

Read the [Terms of Service](https://ceitconnect.site/terms) and [Privacy Policy](https://ceitconnect.site/privacy).

## License

[license to be confirmed]
