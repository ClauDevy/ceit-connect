# CEIT Connect — Architecture (condensed from Master System Architecture v3)

Source of truth for *what the system must do*. Where the team deliberately differs from the original document, it is listed under **Approved deviations** at the bottom — follow the deviation, not the original text.

## 1. Stack and storage

- Next.js (App Router) + TypeScript + React Query; Tailwind + shadcn/Base UI + Lucide; dnd-kit (drag and drop); react-mentions (smart tagging). The dashboard layout wraps `AppShell` in a plain session-scoped React Query provider; feature queries own their defaults. Task detail retains its nested provider so its history invalidation stays local to that task surface.
- Supabase: Postgres, Auth, Storage, Realtime, SQL triggers.
- **Zero-cost file storage:** users never upload documents/PDFs. A task's "Your Work" field is a text input where they paste a Google Drive link.
- **Images (client-side only):** reject files > 2 MB, crop with `react-easy-crop`, compress with `browser-image-compression`, upload only the compressed `.webp/.jpeg`. Profile photos < 500 KB; event banners 1–1.5 MB.
- **External:** Google Calendar (static "Add to Calendar" link only, no sync), push notifications, and important email.
- **Environment separation:** separate Supabase projects for Dev and Prod. The service-role key lives only in server-side env vars and every route using it re-verifies the caller's role.

### Google Drive PDF preview (build in Phase 3)

```ts
function toPreviewUrl(shareUrl: string): string | null {
  const match = shareUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  return `https://drive.google.com/file/d/${match[1]}/preview`;
}
// <iframe src={toPreviewUrl(link)} className="w-full h-96 rounded-lg border" />
```
If it returns `null`, show a plain "Open link" button, never a broken iframe. Previews only work when the file is shared as "Anyone with the link can view"; a denied iframe can't be detected, so also show a quiet "Preview unavailable — check sharing settings" note.

## 2. Roles (RBAC)

- **Admin** (Executive Board): everything — all committees, events, invites, task overrides, global dashboard.
- **Co-Admin** (committee head): own committee's tasks, creating tasks inside events, assigning own members, requesting Assists.
- **Member**: view/comment/status-update only on tasks assigned to them.
- Committees: President (Executive Board), CIA, COEXA, COMRECS, COFBUM, CARA, COPI, COPR, COBAP, COSEA, COSCA, COSRAW — stored in a lookup table so renaming/retiring one is a data update, not a migration.
- Co-Admins see/manage only their own committee's members — enforced by RLS, not client filtering.

## 3. User lifecycle

- **No public sign-up.** Admin invites by university email with a role + committee.
- **Offboarding:** never delete users (protects Event Archives). Admin toggles `is_active`; deactivation locks the user out, deletes their avatar file from Storage, and nulls `avatar_url`. Reactivating is the same toggle in reverse (a returning member needs no new invite).

## 4. Modules and navigation

- **Home — Event Kanban and Backlog:** phase tabs reveal three lanes (TO DO, IN PROGRESS, COMPLETED). Unassigned tasks wait in a collapsible Backlog drawer. Admins can filter by committee. Draft events render with a dashed border + grey badge.
- **Workspace:** *My Tasks* (personal feed, closest deadline first) and *Help Wanted* (council-wide tasks flagged "Request Backup").
- **Executive Dashboard** (two-level drill-down bar chart): Level 1 (Admin only) = one bar per committee sized by active tasks. Level 2 = one bar per member of a committee. Admins land on Level 1; Co-Admins land directly on their own committee's Level 2; Members don't see the chart. Names/avatars must be **always visible on the chart** (no hover-only identification — touchscreens). A committee with zero active tasks shows the sleeping-tiger empty state.
- **Event Archives:** completed events frozen read-only (no drag, comment, or edit); historical chat and Drive links stay readable.
- **Activity Log:** immutable audit trail via Postgres triggers on every task INSERT/UPDATE/DELETE. Clients have no direct table privileges or SELECT policy; the authenticated-only fixed-shape `list_activity_log()` reader masks unavailable content and never returns raw `changes`.
- **Notifications:** the bell is backed by persistent rows, not inferred from Realtime. N1/N2/N3 and P1 are live; R1 and R2 are later local batches. R2 adds actorless 24-hour due and two-hour Live Operation call-time reminders for active current assignees of open Active-event tasks, with a private exact-occurrence ledger, silent deployment bootstrap, bounded postgres-only runner, generic push copy, and owner-created Prod schedule. `end_time` is not a reminder target, Dev has no cron job, and no service-role exception exists.

### UI defense in depth
Hiding a nav icon is UX polish, not security. Every UI role check must have a matching RLS policy or server check — a Member can still type `/activity-log` or call an API by hand.

## 5. Events, drafts, templates

- 3-part creation flow: Event Fundamentals → Task Setup (by phase) → Review. "Save as Draft" is available throughout.
- **Draft events** are visible to their creator and every other active Admin or Co-Admin; Members never see Drafts, including by direct URL (RLS-enforced). Any active Admin or Co-Admin may edit any Draft or Active event, and a Co-Admin may launch any Draft by changing it to Active. An Active event cannot return to Draft. Only an Admin may archive or delete an event. Archived events cannot be updated or un-archived.
- **Template Auto-Import:** "Start from Archive Template" duplicates a past event's tasks via a Supabase SQL function. Relative scheduling: `new_task_deadline = new_event_start + (old_task_deadline − old_event_start)`. Assignees are wiped; tasks land in the Backlog.

## 6. Task engine

- **Smart assignment:** assignee dropdown shows workload ("Maria (4 Active Tasks)"), filtered to the Co-Admin's committee. Backlog tasks can be self-claimed ("Claim Task").
- **Assist system:** "Request Backup" flags a task with an orange "Help Wanted" badge, visible council-wide. Any member can "Volunteer"; the creator accepts, adding the volunteer to `assist_assignees` and granting edit rights.
- **Dependencies:** if Task B depends on Task A, B shows a lock icon and "Start Task" is disabled until A is Completed.
- **Confidential tasks:** RLS is row-level and cannot show a masked title while hiding the description, so a `SECURITY DEFINER` function `get_task(p_task_id)` returns either the real data or a masked "Confidential Task" row. Real content is visible to: Admin; Co-Admin of the same committee; primary assignees; assist assignees; and anyone in `allowed_viewers`. The function's own `can_view` logic is the security boundary — keep it simple and never build it from user-supplied text. **The board must always call `get_task`, never a raw select, wherever confidentiality matters.**
- **Status updates:** desktop drag-and-drop (dnd-kit, optimistic updates); mobile circular tap-checkbox → Completed. No drag-to-delete; deletion is a confirmed button on the task page, restricted to active Admins and Co-Admins with real task access. Task creators receive no special deletion right.
- **Priorities:** default Medium; auto-escalates to High 24 hours before due; Critical (flashing red) once overdue.
- **Comments:** per-task thread via react-mentions; `@mention` targets one user; "Heads Up" blasts all assignees.

## 7. Notifications (three channels)

Discord webhooks were cancelled and will not be built. Notifications are in-app, push, and important email:

1. In-app bell (source of truth, `notifications` table).
2. Push notifications (opt-in per device via Web Push with generic lock-screen copy).
3. Important email via Resend for task assignments, due-soon reminders, and Live Operation call-time reminders (can be switched off in Settings; stays under the free-tier daily cap).

## 8. UI/UX and branding

White/slate backgrounds; orange only for primary actions (login buttons, progress bars, Request Backup badges). Empty states use the tiger mascot (sleeping/relaxed for empty lists, confused for errors/404). Avatar fallback = colored circle with initials, including after deactivation.

## 9. Backup and recovery

CEIT Connect does not rely on a managed free-tier backup. A designated Technical Lead follows `/docs/BACKUP.md` to create a private Docker-backed Supabase CLI export of the `public` and `ceit_connect_private` schemas, then compares every exported table count with Prod; weekly is recommended, and the council chooses the frequency. Current free-tier dashboard export availability was not verified offline, so the runbook does not claim or depend on it. Recovery means re-importing the latest verified schema export first and data export second; that outline is untested, and the full restore drill remains a later batch. Supabase Auth sign-ins and Storage are outside this export and are not recoverable from it. A paid plan could add managed daily backups/PITR later.

## 10. Phased build plan

| Phase | Focus | Status |
|---|---|---|
| 0 | Environment, UI foundations, Vercel | Done |
| 1 | Database, security, RLS | Done |
| 2 | Auth, image pipeline, offboarding | Done |
| 3 | Event engine, drafts, relative scheduling, archives | Done |
| 4 | Task engine, Kanban, dependencies, confidentiality UI | Done |
| 4B | Pre-Phase-5 authorization, account, task-rule, and UI changes | Done; A/B/D/14 live on Dev and Prod |
| 5 | Notifications, dashboard wiring, ops handover | N1 live on Dev and Prod; N2 implemented locally and awaiting browser gate |

**Phase 3 gate checks:** auto-import lands relative dates correctly and populates the backlog with no assignees; a valid Drive link renders an inline preview and plain text falls back to a link; active Admins and Co-Admins can see and edit any Draft, while a Member cannot see a Draft even via direct URL; a Co-Admin can launch any Draft but cannot change Active back to Draft or archive one; an Archived event cannot be updated or un-archived.
**Phase 4 gate checks:** blocked task unlocks when its dependency completes; a non-assigned Member sees only "Confidential Task" on the board and task page; drag-and-drop works on desktop and tap-checkbox on a real phone.
**Phase 5 gate checks:** N1, N2, D1, D2, and O1 must all pass. N1 proves a burst of 40+ in-app mentions across at least three comments is inserted set-wise without loss or delay; N2 proves the persistent unread count survives refresh after an offline notification; D1/D2 prove a Co-Admin lands on their own committee with no Level 1 access and a Member has no dashboard link and is blocked server-side; O1 proves the backup export and live row-count comparison.

## Planned changes (Phase 4B)

These are approved plans, not built or live rules. Each batch's own docs step moves its line into the applicable live rules when that batch merges.

- **Run order:** 0, 1, 2, 3, 3P, 3H, 5, 6, 7, 8, 9, 10, 11, 12, 13, 13c, 13e, 13d, 13b, 4, 14, then Phase 5, then 15.
- **Batch 0 — Co-Admin users-UPDATE fix:** remove direct Co-Admin updates to users while preserving own-profile editing; protect the invite route and Users page with the active-profile guard.
- **Batch 7 — Google sign-in:** securely admit only invited, active, matching-profile users on an allowed domain; do not require a password or trust `app_metadata.provider`.
- **Batch 8 — Officers:** Admin is the SC President title and keeps `committee_id = null`; the `President` lookup row remains. The only officer operations are: invite a new Admin/Co-Admin, appoint an active Member as Co-Admin/Admin, return a Co-Admin to Member, move a Member to another committee, cancel an unaccepted officer invite, and Admin self-step-down. The last active Admin is always protected. Private `public.app_settings.enforce_officer_role_caps` starts false for testing; when enabled it limits active-plus-pending seats to 2 Admins and 1 Co-Admin per committee under one advisory lock without rewriting existing over-limit accounts.
- **Batch 9 — Co-Admin user management:** the approved database boundary is applied on Dev and the route/UI layer is implemented locally. Active Co-Admins use the caller-scoped management reader and narrow invite/deactivate/reactivate/name RPCs for ordinary Members in their own committee only. They receive no officer operation, committee move, role change, deletion, or anonymization path; Admin behavior remains separate.
- **Batch 10 — Former-member anonymization:** Admins may anonymize eligible deactivated former members while retaining their UUID and history; accounts are never deleted.
- **Batch 11 — Event and task-page actions:** add Add/Edit Task on the event page, plus Edit and updated-at information on the task page.
- **Batch 11 database contract (merged and applied on Dev and Prod; owner-confirmed):** its three migrations define an opaque `tasks.updated_at` token, a global advisory-lock-backed 200-task cap, exact marker-specific task owner guards, a capacity-aware Edit Event writer, authenticated-only `create_active_event_task` / `edit_active_event_task` boundaries, and the standalone `get_task_stored_priority(uuid)` reader. Active-task phase changes append at the true lane tail; emptying an In Progress task resets it to To Do, while Completed stays Completed. Batch 13b must freeze both new RPCs for completed phases.
- **Batch 11 application contract:** the shared Active Task dialog reads Edit priority only from the restricted stored-priority reader, reads all remaining prefill from restricted detail/capability/options readers, and serves board Add/Edit plus capability-gated task-page Edit. Created and Last updated are absolute Asia/Manila timestamps; every submit settlement refetches authoritative state.
- **Batch 12 — Activity Log visibility:** Admins and Co-Admins receive the searchable masked whole-log page, raw activity-log access is revoked, and current primary/assist Members receive newest-first task History. Both surfaces server-prefetch only default filters, preserve exact cursor strings, use stable-key paging/dedupe, and keep task-page history failures local to that section.
- **Batch 13 — Task leave and picker rules:** preserve immediate Member leave for null deadlines or `due_date > now() + interval '72 hours'`; at/inside the boundary use a requester-cancellable leave request. Authorized leadership can approve/deny at the top of `/workspace` and on task detail. Admin/Co-Admin leave and backup volunteering are automatic; picker exclusions and committee-only Select all apply. Caps are 10 Draft events per creator, 20 pending leave requests per person, and 20 pending volunteer offers per person.
- **Batch 13 local implementation contract:** leave history is deny-by-default and retained as pending/approved/denied/cancelled, with stale pending rows cancelled using a machine-readable reason and task deletion cascading the history. Only pending rows reach the UI; R1 later adds confidential-safe request notifications without adding activity rows. System stale closures remain silent. The actor is excluded only from new assignee/viewer candidates, while a stored chip remains. Draft capacity is creator-owned and serialized: Step 10 sorted user locks → existing event row (edit only) → creator-cap advisory lock → existing event advisory/task locks. Exactly 10 Drafts remains editable; a save retaining Draft is blocked only when the creator is already above 10, while launch/archive/delete remain available.
- **Batch 13 security/locking addendum:** missing writer GUCs are always untrusted; trusted access/assignee markers additionally require a postgres execution identity. The confidentiality definer repeats active-role, Co-Admin committee, real-visibility, and Draft/Active checks before delegating. Leave resolution locks users → event → dependency key → task → request, and volunteer acceptance removes the selected offer before appending the assist assignee.
- **Batch 13c — Draft task visibility:** all active Admins and Co-Admins may read Draft tasks and phases through fixed-shape database readers, with confidential masking retained and writes remaining committee-scoped. Cross-committee cards never enter Edit Event form state or payload; phase mutations that would affect a phase containing read-only tasks are rejected in the database.
- **Batch 13c status:** merged and live on Dev and Prod (owner-confirmed).
- **Batch 13e — Archived-template all-committee import:** Admin creation remains on the ordinary event writer. An active Co-Admin may create from every non-confidential source committee through one narrow atomic definer; own rows remain editable payload, foreign rows are server-derived and may only be excluded by opaque source UUID. Copied rows preserve committee and shifted dates but are `To Do`, unassigned, non-confidential, and later read-only to a non-owning Co-Admin. The reader reports only an aggregate all-committee confidential skip count.
- **Batch 13e status:** merged and live on Dev and Prod (owner-confirmed); source preflight takes `FOR SHARE`, and a missing Archived template retains the fixed safe `CCT02` response.
- **Batch 13d — Draft and Archived event deletion:** one Admin-only management page with a year filter deletes Draft or Archived events, never Active events. One deletion types the event name; bulk types `DELETE <count> EVENTS`; activity history retains task UUIDs without a foreign key.
- **Batch 13d status:** the database migration is applied and its 64/58/47 rollback-safe suites pass on Dev; nothing is applied on Prod. The local Admin-only `/event-management` UI uses the caller session for its Draft/Archived list and two active-Admin-verified POST routes for deletion and cleanup. The deletion route preserves opaque event versions, limits requests to ten, gives pre-existing cleanup an eight-second/20-job pre-pass under a 60-second route maximum, then attempts each newly returned job after its own commit. Raw event DELETE remains closed. The sole service-role RPC is owned by a minimal dedicated `NOLOGIN` executor and creates an unforgeable private transaction context only after a postgres-owned helper verifies the active Admin actor. Orphan activity remains safely masked, displays `Deleted event`, and never links to a missing task page.
- **Batch 13b — Phase completion (database implemented locally; not applied):** a canonical named phase is `coalesce(nullif(btrim(phase), ''), 'Unphased')` and is complete only when it has at least one authoritative task and every task is Completed. `Unphased` never completes. Draft/Active completed phases freeze every normal task, work-link, comment, volunteer, and leave-request write; Archived errors remain stronger and the exact Batch 13d cascade remains usable. Non-completion writers share a phase advisory lock, membership/status writers take it exclusively, and any path already holding a task/child row uses fail-fast advisory acquisition rather than waiting out of order. Edit Event filters semantically unchanged submitted rows before its Step 12 mutator, including the `null`/blank/whitespace/`Unphased` canonical equivalence. `reopen_completed_phase_task(uuid,timestamptz)` is the sole manual exception: any active Admin or the active event-creator Co-Admin with real selected-task access moves one Completed task to the In Progress tail. The later UI must pass the exact reader timestamp string unchanged because JavaScript `Date` loses PostgreSQL microseconds.
- **Batches 3P, 7, and 12 — Paging:** use fetch-21/show-20 Load more for the approved 3P lists and Users. Batch 12 uses 20-row cursor pages in known three-page blocks for the global Activity Log, sequentially prefetching at most two following pages only while the tab is visible; task History retains Load more with no page prefetch. Exact RPC cursor strings are never guessed; keep Kanban fully loaded.
- **Batch 14 — Hardening and gate:** revoke `TRUNCATE`, `REFERENCES`, and `TRIGGER` from `authenticated` on `events`, `tasks`, `notifications`, `users`, and `activity_log`; protect private auto-archive history; deny inactive event readers; enable officer caps; invalidate deactivated users' refreshable sessions; clean up docs and `/sandbox` while retaining the unused legacy sidebar as a list-only item; verify Step 1 cleanup; and update catalog tests and Step 10 allowlists. Production `ALLOWED_EMAIL_DOMAINS` is deferred to the final release checklist after Phase 5.
- **Batch 15 — Dependencies v2:** after Phase 5, add normalized multiple prerequisites and transitive automatic dependent reversion with audit coverage; this is outside the Phase 4B completion gate.

## Approved deviations from the original document

### Batch 13b completed-phase UI contract

Reader additions are normalized immediately so an app deployed before the Prod migration safely treats absent or malformed fields as incomplete and non-reopenable. Complete named phases are collapsed/read-only on Active and Draft surfaces; task detail remains readable but capability-driven mutations disappear. Reopen candidates are server-authoritative and masked-safe, and the selected timestamp stays opaque. Polling may reconcile interactions but never moves focus; only a successful user Reopen expands and focuses the reopened phase. Archived event-list grouped headings intentionally receive no completion styling in this batch.

- **Sign-in methods:** invited accounts may use a magic link, set their own password, or continue with Google. `/auth/callback` retains a session only for a verified Auth email with the same active profile UUID and normalized email on the environment allowlist; it does not inspect provider metadata or require `password_set`. Forgot-password uses a typed 6-digit emailed code, not a link.
- **Email:** `ceitconnect.site` is verified in Resend. Supabase Auth email and the app-owned important-notification sender share the Resend account quota; the app sender uses its own server-only API connection and never exposes the key to the browser. Its content-free queue reserves delivery separately from a send-preparation RPC that re-checks the confirmed Auth address, active profile, current task access, and confidentiality immediately before Resend. Per-project Manila-day and rolling-24-hour attempt caps share the free-plan headroom, and attempt reservations outlive queue deletion for 48 hours.
- **Invites and user management:** Admins retain the all-user/officer surface. Active Co-Admins receive only same-committee Member rows and may invite Members, deactivate/reactivate them, and edit `full_name`; caller-session RPCs enforce every Co-Admin action.
- **`allowed_viewers uuid[]`** was added to `tasks` so an assignee or committee head can grant extra people access to a confidential task (the sixth condition in `get_task`).
- **Invites are limited to approved email domains** via the `ALLOWED_EMAIL_DOMAINS` env var (Dev also allows `gmail.com` for testing; Prod will be tightened to the university domain).
- **Deactivate and Reactivate** are both supported (original described only deactivation).
- **Discord webhooks were cancelled** and will not be built; notifications are in-app, push, and important email (no `discord_id` settings field is shown).
- **Event access:** Drafts are visible to all active Admins and Co-Admins, not only their creator. Any active Admin or Co-Admin may edit or launch any Draft or Active event; Active events cannot return to Draft; only Admins may archive or delete events; `created_by` is immutable; and Archived events cannot be updated or un-archived.
