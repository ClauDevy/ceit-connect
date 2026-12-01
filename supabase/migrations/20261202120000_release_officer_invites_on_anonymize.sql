-- Release live officer_invites rows when a former member is anonymized, and
-- perform a one-time cleanup for existing stale rows linked to already-anonymized
-- profiles so their original email addresses can be re-invited.
--
-- Latest replaced definition copied from:
-- * public.anonymize_former_member(uuid):
--   20261106130000_peer_admin_lifecycle.sql
--
-- Unchanged:
-- * ceit_connect_private.log_officer_invite_activity() (remains intact)
-- * public.cancel_officer_invite(uuid) (CCO07 accepted-invite guard intact)
-- * All RLS policies

do $$
begin
  if current_user <> 'postgres' then
    raise exception
      'This migration must be applied by postgres; current_user is %.',
      current_user;
  end if;
end
$$;

create or replace function public.anonymize_former_member(p_user_id uuid)
returns table (
  out_user_id uuid,
  out_outcome text,
  out_reason_code text,
  out_email text,
  out_anonymized_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_target public.users%rowtype;
  v_eligibility record;
  v_original_email text;
  v_now timestamptz;
  v_affected integer;
begin
  perform public.officer_require_active_admin();
  if p_user_id is null then
    raise exception using errcode = 'CMR02', message = 'A target user ID is required.';
  end if;
  if p_user_id = auth.uid() then
    raise exception using errcode = 'CMR02', message = 'Admins cannot remove themselves.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(public.officer_advisory_lock_key());
  perform public.officer_require_active_admin();
  perform public.lock_task_assignee_users(array[p_user_id]::uuid[]);

  select * into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception using errcode = 'CMR03', message = 'The target profile is unavailable.';
  end if;

  select * into v_eligibility
  from public.former_member_eligibility(p_user_id);

  out_user_id := p_user_id;
  if v_eligibility.out_outcome = 'already_anonymized' then
    out_outcome := 'already_anonymized';
    out_reason_code := 'already_anonymized';
    out_email := v_eligibility.out_email;
    out_anonymized_at := v_eligibility.out_anonymized_at;
    return next;
    return;
  end if;

  if v_eligibility.out_outcome <> 'eligible' then
    out_outcome := 'skipped';
    out_reason_code := v_eligibility.out_reason_code;
    out_email := v_eligibility.out_email;
    out_anonymized_at := v_eligibility.out_anonymized_at;
    return next;
    return;
  end if;

  v_original_email := pg_catalog.lower(pg_catalog.btrim(v_target.email));
  v_now := pg_catalog.clock_timestamp();

  begin
    perform pg_catalog.set_config('ceit_connect.former_member_writer', 'anonymize_former_member', true);
    update public.users as profile
    set email = profile.id::text || '@former.invalid',
        full_name = 'Former member',
        avatar_url = null,
        discord_id = null,
        is_active = false,
        anonymized_at = v_now
    where profile.id = p_user_id
      and profile.anonymized_at is null
      and profile.is_active is false
      and not exists (
        select 1
        from public.tasks as task_row
        join public.events as event_row on event_row.id = task_row.event_id
        where task_row.status in ('To Do', 'In Progress')
          and event_row.status in ('Draft', 'Active')
          and (
            profile.id = any(task_row.primary_assignees)
            or profile.id = any(task_row.assist_assignees)
          )
      );
    get diagnostics v_affected = row_count;
    perform pg_catalog.set_config('ceit_connect.former_member_writer', '', true);
  exception when others then
    perform pg_catalog.set_config('ceit_connect.former_member_writer', '', true);
    raise exception using
      errcode = 'CMR05',
      message = 'Anonymization failed before its invariant could be verified.';
  end;

  if v_affected <> 1 then
    raise exception using
      errcode = 'CMR05',
      message = 'Anonymization could not be completed safely.';
  end if;

  select * into v_target
  from public.users
  where id = p_user_id;

  if v_target.role is distinct from v_eligibility.out_role
     or v_target.anonymized_at is distinct from v_now
     or v_target.is_active is not false
     or v_target.full_name <> 'Former member'
     or v_target.email <> p_user_id::text || '@former.invalid'
     or v_target.avatar_url is not null
     or v_target.discord_id is not null then
    raise exception using
      errcode = 'CMR05',
      message = 'The anonymized profile invariant was not preserved.';
  end if;

  update public.officer_invites as invitation
  set status = 'cancelled',
      reservation_released_at = coalesce(invitation.reservation_released_at, v_now),
      cancelled_at = coalesce(invitation.cancelled_at, v_now)
  where invitation.status in ('preparing', 'sent', 'cleanup_pending')
    and (
      invitation.auth_user_id = p_user_id
      or (
        v_original_email is not null
        and v_original_email <> ''
        and invitation.email = v_original_email
      )
    );

  if exists (
    select 1
    from public.officer_invites as invitation
    where invitation.status in ('preparing', 'sent', 'cleanup_pending')
      and (
        invitation.auth_user_id = p_user_id
        or (
          v_original_email is not null
          and v_original_email <> ''
          and invitation.email = v_original_email
        )
      )
  ) then
    raise exception using
      errcode = 'CMR05',
      message = 'Anonymization could not release the officer invitation safely.';
  end if;

  out_outcome := 'anonymized';
  out_reason_code := 'anonymized';
  out_email := v_target.email;
  out_anonymized_at := v_target.anonymized_at;
  return next;
exception when others then
  perform pg_catalog.set_config('ceit_connect.former_member_writer', '', true);
  raise;
end;
$$;

alter function public.anonymize_former_member(uuid) owner to postgres;
revoke all on function public.anonymize_former_member(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.anonymize_former_member(uuid)
to authenticated;

-- One-time cleanup: release live officer_invites rows linked to profiles that
-- were already anonymized before this migration.
do $$
begin
  perform pg_catalog.pg_advisory_xact_lock(public.officer_advisory_lock_key());

  update public.officer_invites as invitation
  set status = 'cancelled',
      reservation_released_at = coalesce(
        invitation.reservation_released_at,
        profile.anonymized_at,
        pg_catalog.now()
      ),
      cancelled_at = coalesce(
        invitation.cancelled_at,
        profile.anonymized_at,
        pg_catalog.now()
      )
  from public.users as profile
  where invitation.auth_user_id = profile.id
    and profile.anonymized_at is not null
    and invitation.status in ('preparing', 'sent', 'cleanup_pending');
end
$$;
