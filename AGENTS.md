<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:ceit-connect-guide -->

# CEIT Connect — contributor guide

Event management and task-tracking system for the CEIT Student Council of Cavite State University (12 committees, built by eduCache.on). Free-tier only. **Invite-only: there is no public sign-up.**

## Status

The core application is complete and live on Dev and Prod (`ceitconnect.site`). Consult `docs/PROGRESS.md` for current rollout status and open items, and `docs/README.md` for an index of all documentation.

## Stack

Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS v4 (CSS-first config in `src/app/globals.css`), shadcn-style components in `src/components/ui`, Base UI, Supabase (Postgres, Auth, Storage, Realtime, RLS) via `@supabase/ssr`, TanStack React Query, `react-hook-form` + Zod, Zustand, `dnd-kit`, `react-mentions`, Resend, Web Push (`web-push` 3.6.7), and Vitest. Deployed on Vercel. Path alias `@/` = `src/`.

Two separate Supabase projects: **Dev** (local `.env.local` target) and **Prod** (live site).
Roles: `Admin`, `Co-Admin`, `Member`. 12 committees live in the `committees` table (not an enum).

## Commands

- `npm run dev` — local development server (restart after changing `.env.local`)
- `npm run build` — production build (catches Next.js compilation and type issues)
- `npm run lint` — ESLint
- `npm run test` — Vitest suite (`vitest run`)
- `npx tsc --noEmit` — direct TypeScript type check
- `npx supabase migration new <name>` — scaffold a new migration file in `supabase/migrations/`

## Security & golden rules

1. **Never run commands that write to a remote Supabase project.** No `supabase db push`, `link`, `db reset`, or anything touching Prod. Create the migration file and leave applying it to the project owner.
2. Every schema or policy change is a **new tracked file** in `supabase/migrations/`. Never edit an already-applied migration or rely on ad-hoc dashboard SQL.
3. The service-role key is used **only** through `createServiceRoleClient()` in server-only code (route handlers, server actions) — never in a client component, never in a `NEXT_PUBLIC_*` variable. Every route using it must first re-verify the caller itself: logged in, correct role, **and `is_active`**.
4. **RLS is the real security; hiding UI is only UX.** Every role check in the UI needs a matching RLS policy or server-side check.
5. Pages must guard themselves. Call `requireUser()` from `@/lib/auth` (checks logged-in only). For Admin/Co-Admin-only pages and routes, also call `getActiveProfileForRoles([...])` from `@/lib/auth`: it checks role **and `is_active`** and returns `null` when disallowed, so always handle `null` (redirect or 403). Layouts and pages render in parallel, so a layout redirect does not stop the page below it. Never write `user!`.
6. Confidential tasks: read title/description through `supabase.rpc('get_task', { p_task_id })`, never a raw `select` on `tasks`.
7. Never trust client-supplied values for security-relevant fields (`created_by`, `avatar_url`, `role`, ids). Derive them server-side or enforce them in RLS.
8. Never read, print, or commit `.env*` files or secrets. Core env vars include `NEXT_PUBLIC_SUPABASE_URL` (bare project URL, no path), `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), and `ALLOWED_EMAIL_DOMAINS` (server only; fails closed when missing or empty), plus the server-only push and email variables listed in `.env.example`.
9. Users are **never hard-deleted** — only deactivated (`is_active = false`) or anonymized ("Remove former member") so Event Archives stay intact.
10. Check the `error` of every Supabase call (never ignore it). Validate the runtime type of every request body field. Wrap client `fetch` calls in `try/catch/finally` so buttons never get stuck.

## Conventions

- Server Components by default; add `"use client"` only when a file needs hooks or event handlers.
- Reuse before creating: `src/components/ui/*` (Button, Input, FormField, Dialog, Badge, Card, Table, InlineAlert, ...) and `src/components/shared/*` (PageHeader, EmptyState, ConfirmDialog, UserAvatar).
- Colors: use semantic tokens only (`bg-background`, `bg-card`, `bg-primary`, `bg-muted`, `text-muted-foreground`, `text-accent-foreground`, `border`, ...). Never hard-code hex colors; dark mode comes from the same tokens.
- Every form field needs a matching `htmlFor` / `id`.
- **Time zone:** Use Philippine time (`Asia/Manila`, UTC+08:00) only for user-facing schedules and calendar rules.
- **Motion contract:** 520 ms entrances, 450 ms panels/disclosures, 320 ms interactions and exits, and 1100 ms determinate-progress reveals. Use the shared motion kit for every UI surface, keep CSS variables and TypeScript constants covered by parity tests, and preserve the complete reduced-motion fallback; do not add one-off animation timers or animation libraries.
- When one management page serves multiple roles, derive the viewer role in the server guard, pass it explicitly to shared desktop/mobile renderers, and keep both presentations on the same role-aware action inventory. Hidden actions still require route/RPC enforcement.
- New pages go under `src/app/(dashboard)/<route>/`; new API routes at `src/app/api/<name>/route.ts`; file names are kebab-case.
- After a POST form/route, redirect with `NextResponse.redirect(url, 303)`, not 307.
- `events.start_date` / `end_date` are `date` columns — use `yyyy-mm-dd` strings from `<input type="date">`.
- Do not delete, move, rename, or edit files in `docs/phase-3/`, `docs/phase-4/`, `docs/phase-4b/`, or `docs/phase-5/` — automated contract tests read files in `docs/phase-4b/` and `docs/phase-5/`.
- **Session handoff:** After any real code or system change, update `docs/PROGRESS.md` and end your reply with a short **"Progress update"** block (what changed and why) that can be pasted into another session.

## Documentation

Start with `docs/README.md` for a full index of current references and historical records. Key references to read on demand:

- `docs/PROGRESS.md` — current rollout status, recent changes, and open items
- `docs/ARCHITECTURE.md` — system specification, roles, rules, and approved deviations
- `docs/DATABASE.md` — tables, columns, RLS, functions, storage, and migration order
- `docs/DESIGN-SYSTEM.md` — visual tokens, layout, components, and motion guidelines
- `docs/GOTCHAS.md` — manual Supabase/Vercel/auth/email settings and hard-won lessons
- `docs/BACKUP.md` — manual database backup and restore-drill runbook

<!-- END:ceit-connect-guide -->
