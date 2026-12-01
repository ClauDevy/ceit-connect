import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  "supabase/migrations/20261202120000_release_officer_invites_on_anonymize.sql",
  "utf8",
).replace(/\r\n/g, "\n");

describe("release officer_invites on anonymize migration contract", () => {
  it("replaces only anonymize_former_member and preserves lock order and grants", () => {
    expect(migration).toContain(
      "create or replace function public.anonymize_former_member(p_user_id uuid)",
    );
    expect(migration).not.toMatch(/function\s+[^\n]*log_officer_invite_activity/i);
    expect(migration).not.toContain("create or replace function public.cancel_officer_invite");
    expect(migration).not.toMatch(/\b(create|drop|alter)\s+policy\b/i);

    const authBeforeLock = migration.indexOf("perform public.officer_require_active_admin();");
    const officerLock = migration.indexOf(
      "perform pg_catalog.pg_advisory_xact_lock(public.officer_advisory_lock_key());",
    );
    const authAfterLock = migration.indexOf(
      "perform public.officer_require_active_admin();",
      officerLock,
    );
    const userLock = migration.indexOf(
      "perform public.lock_task_assignee_users(array[p_user_id]::uuid[]);",
    );
    expect(authBeforeLock).toBeGreaterThan(-1);
    expect(authBeforeLock).toBeLessThan(officerLock);
    expect(officerLock).toBeLessThan(authAfterLock);
    expect(authAfterLock).toBeLessThan(userLock);

    expect(migration).toContain(
      "revoke all on function public.anonymize_former_member(uuid)\nfrom public, anon, authenticated, service_role;",
    );
    expect(migration).toContain(
      "grant execute on function public.anonymize_former_member(uuid)\nto authenticated;",
    );
  });

  it("releases live officer_invites rows safely without modifying email or full_name", () => {
    expect(migration).toContain(
      "v_original_email := pg_catalog.lower(pg_catalog.btrim(v_target.email));",
    );
    expect(migration).toContain("update public.officer_invites as invitation");
    expect(migration).toContain("set status = 'cancelled',");
    expect(migration).toContain(
      "reservation_released_at = coalesce(invitation.reservation_released_at, v_now),",
    );
    expect(migration).toContain(
      "cancelled_at = coalesce(invitation.cancelled_at, v_now)",
    );
    expect(migration).toContain(
      "where invitation.status in ('preparing', 'sent', 'cleanup_pending')",
    );
    expect(migration).toContain(
      "message = 'Anonymization could not release the officer invitation safely.';",
    );
  });

  it("includes a one-time backfill for already-anonymized profiles under the officer lock", () => {
    const fnEnd = migration.indexOf("grant execute on function public.anonymize_former_member");
    const backfill = migration.slice(fnEnd);
    expect(backfill).toContain(
      "perform pg_catalog.pg_advisory_xact_lock(public.officer_advisory_lock_key());",
    );
    expect(backfill).toContain("from public.users as profile");
    expect(backfill).toContain("where invitation.auth_user_id = profile.id");
    expect(backfill).toContain("and profile.anonymized_at is not null");
    expect(backfill).toContain(
      "and invitation.status in ('preparing', 'sent', 'cleanup_pending');",
    );
  });
});
