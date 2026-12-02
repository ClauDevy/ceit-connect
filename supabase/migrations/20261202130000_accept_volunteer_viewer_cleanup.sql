-- Allow public.accept_task_volunteer to remove the accepted volunteer from
-- allowed_viewers in the same atomic UPDATE that adds them to assist_assignees.
-- Keep guard_task_assignee_writes and log_task_activity untouched, and keep all
-- other access/update guard paths at least as strict as before.

create or replace function public.guard_task_access_writes()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_writer text := coalesce(
    pg_catalog.current_setting('ceit_connect.task_access_writer', true), ''
  );
  v_assignee_writer text := coalesce(
    pg_catalog.current_setting('ceit_connect.task_assignee_writer', true), ''
  );
  v_trusted boolean := current_user = 'postgres'
    and coalesce(v_writer, '') in (
      'set_task_confidentiality',
      'create_active_event_task',
      'edit_active_event_task'
    );
  v_accept_volunteer_cleanup boolean := false;
  v_actor uuid := auth.uid();
  v_new_viewers uuid[];
begin
  if tg_op = 'INSERT' then
    if (
      new.is_confidential is true
      or pg_catalog.cardinality(new.allowed_viewers) > 0
    ) and not v_trusted then
      raise exception using
        errcode = '42501',
        message = 'Task access must be written through an approved function.';
    end if;
    v_new_viewers := new.allowed_viewers;
  elsif new.is_confidential is distinct from old.is_confidential
     or new.allowed_viewers is distinct from old.allowed_viewers then
    v_new_viewers := array(
      select x
      from pg_catalog.unnest(new.allowed_viewers) as x
      where not x = any(old.allowed_viewers)
    );
    v_accept_volunteer_cleanup := current_user = 'postgres'
      and v_writer = 'accept_task_volunteer'
      and v_assignee_writer = 'accept_task_volunteer'
      and new.is_confidential is not distinct from old.is_confidential
      and pg_catalog.cardinality(v_new_viewers) = 0
      and not exists (
        select 1
        from pg_catalog.unnest(new.allowed_viewers) as viewer(user_id)
        where viewer.user_id is null
      )
      and not exists (
        select 1
        from pg_catalog.unnest(old.allowed_viewers) as removed(user_id)
        where not removed.user_id = any(new.allowed_viewers)
          and not (
            removed.user_id = any(new.assist_assignees)
            and not removed.user_id = any(
              old.primary_assignees || old.assist_assignees
            )
          )
      );
    if not v_trusted and not v_accept_volunteer_cleanup then
      raise exception using
        errcode = '42501',
        message = 'Task access must be written through an approved function.';
    end if;
  else
    return new;
  end if;

  if v_actor = any(v_new_viewers)
     or exists (
       select 1
       from pg_catalog.unnest(v_new_viewers) as x
       where x = any(new.primary_assignees)
          or x = any(new.assist_assignees)
     )
     or exists (
       select 1
       from public.task_volunteers as v
       where v.task_id = new.id
         and v.user_id = any(v_new_viewers)
     ) then
    raise exception using
      errcode = 'CCP01',
      message = 'The selected person is already covered by this task.';
  end if;

  return new;
end;
$$;

alter function public.guard_task_access_writes() owner to postgres;
revoke all on function public.guard_task_access_writes()
from public, anon, authenticated;

create or replace function public.restrict_assignee_task_updates()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_writer text := pg_catalog.current_setting(
    'ceit_connect.task_assignee_writer', true
  );
begin
  if current_user = 'postgres' then
    if v_writer = 'edit_event_with_tasks' then
      if (
        pg_catalog.to_jsonb(new)
          - 'title' - 'description' - 'committee_id' - 'phase'
          - 'priority' - 'task_type' - 'due_date' - 'call_time'
          - 'end_time' - 'primary_assignees'
      ) is distinct from (
        pg_catalog.to_jsonb(old)
          - 'title' - 'description' - 'committee_id' - 'phase'
          - 'priority' - 'task_type' - 'due_date' - 'call_time'
          - 'end_time' - 'primary_assignees'
      ) then
        raise exception 'The Edit Event writer attempted an out-of-scope task update.';
      end if;
      return new;
    elsif v_writer = 'edit_active_event_task' then
      if (
        pg_catalog.to_jsonb(new)
          - 'title' - 'description' - 'committee_id' - 'phase'
          - 'priority' - 'task_type' - 'due_date' - 'call_time'
          - 'end_time' - 'primary_assignees' - 'assist_assignees'
          - 'is_confidential' - 'allowed_viewers' - 'status' - 'sort_order'
      ) is distinct from (
        pg_catalog.to_jsonb(old)
          - 'title' - 'description' - 'committee_id' - 'phase'
          - 'priority' - 'task_type' - 'due_date' - 'call_time'
          - 'end_time' - 'primary_assignees' - 'assist_assignees'
          - 'is_confidential' - 'allowed_viewers' - 'status' - 'sort_order'
      ) then
        raise exception 'The Active-event task editor attempted an out-of-scope update.';
      end if;
      return new;
    elsif v_writer = 'accept_task_volunteer' then
      if (
        pg_catalog.to_jsonb(new) - 'assist_assignees' - 'allowed_viewers'
      ) is distinct from (
        pg_catalog.to_jsonb(old) - 'assist_assignees' - 'allowed_viewers'
      ) then
        raise exception 'The volunteer acceptance writer attempted an out-of-scope task update.';
      end if;
      return new;
    elsif coalesce(
      pg_catalog.current_setting('ceit_connect.task_access_writer', true), ''
    ) = 'set_task_confidentiality' then
      if (
        pg_catalog.to_jsonb(new) - 'is_confidential' - 'allowed_viewers'
      ) is distinct from (
        pg_catalog.to_jsonb(old) - 'is_confidential' - 'allowed_viewers'
      ) then
        raise exception 'The task confidentiality writer attempted an out-of-scope update.';
      end if;
      return new;
    elsif (
      pg_catalog.to_jsonb(new) - 'status' - 'sort_order'
        - 'depends_on_task_id' - 'primary_assignees'
        - 'assist_assignees' - 'request_backup'
    ) is distinct from (
      pg_catalog.to_jsonb(old) - 'status' - 'sort_order'
        - 'depends_on_task_id' - 'primary_assignees'
        - 'assist_assignees' - 'request_backup'
    ) then
      raise exception
        'Privileged task writers may update only status, sort_order, depends_on_task_id, primary_assignees, assist_assignees, and request_backup.';
    end if;
    return new;
  end if;

  if public.my_role() = 'Admin'
     or (
       public.my_role() = 'Co-Admin'
       and public.my_committee_id() = new.committee_id
     ) then
    return new;
  end if;

  if (pg_catalog.to_jsonb(new) - 'status') is distinct from
     (pg_catalog.to_jsonb(old) - 'status') then
    raise exception 'Assignees can only update a task''s status.';
  end if;
  return new;
end;
$$;

alter function public.restrict_assignee_task_updates() owner to postgres;
revoke all on function public.restrict_assignee_task_updates()
from public, anon, authenticated;

create or replace function public.accept_task_volunteer(
  p_task_id uuid,
  p_user_id uuid
)
returns table(
  out_task_id uuid,
  out_user_id uuid,
  out_assist_assignees uuid[],
  out_outcome text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_caller_id uuid := auth.uid();
  v_caller_role text;
  v_event_id uuid;
  v_task_event_id uuid;
  v_event_status text;
  v_task_status text;
  v_primary_assignees uuid[];
  v_assist_assignees uuid[];
  v_request_backup boolean;
  v_target_offer_exists boolean;
  v_volunteer_is_active boolean;
  v_affected integer;
begin
  if p_task_id is null or p_user_id is null then
    raise exception using
      errcode = '22023',
      message = 'Task and volunteer IDs are required.';
  end if;

  select user_row.role into v_caller_role
  from public.users user_row
  where user_row.id = v_caller_id and user_row.is_active is true;
  if v_caller_id is null or not found then
    raise exception using
      errcode = '42501',
      message = 'An active profile is required.';
  end if;
  if v_caller_id = p_user_id then
    raise exception using
      errcode = 'CCB11',
      message = 'You cannot accept your own volunteer offer.';
  end if;

  if v_caller_role not in ('Admin', 'Co-Admin')
     and (
       public.task_content_access(p_task_id) <> 'real'
       or not exists (
         select 1
         from public.tasks task_row
         where task_row.id = p_task_id
           and v_caller_id = any(task_row.primary_assignees)
       )
     ) then
    raise exception using
      errcode = '42501',
      message = 'You cannot accept volunteers for this task.';
  end if;

  perform public.lock_task_assignee_users(array[p_user_id]::uuid[]);
  select task_row.event_id into v_event_id
  from public.tasks task_row
  where task_row.id = p_task_id;
  if not found then
    raise exception using
      errcode = 'CCB01',
      message = 'The task is unavailable.';
  end if;

  select event_row.status into v_event_status
  from public.events event_row
  where event_row.id = v_event_id
  for share;
  if not found then
    raise exception using
      errcode = '40001',
      message = 'The task changed. Refresh and try again.';
  end if;

  select
    task_row.event_id,
    task_row.status,
    task_row.primary_assignees,
    task_row.assist_assignees,
    task_row.request_backup
  into
    v_task_event_id,
    v_task_status,
    v_primary_assignees,
    v_assist_assignees,
    v_request_backup
  from public.tasks task_row
  where task_row.id = p_task_id
  for update;
  if not found then
    raise exception using
      errcode = 'CCB01',
      message = 'The task is unavailable.';
  end if;
  if v_task_event_id is distinct from v_event_id then
    raise exception using
      errcode = '40001',
      message = 'The task changed. Refresh and try again.';
  end if;
  if public.task_content_access(p_task_id) <> 'real'
     or not (
       v_caller_role in ('Admin', 'Co-Admin')
       or v_caller_id = any(v_primary_assignees)
     ) then
    raise exception using
      errcode = '42501',
      message = 'You cannot accept volunteers for this task.';
  end if;
  if v_event_status <> 'Active' then
    raise exception using
      errcode = 'CCB02',
      message = 'Volunteers can be accepted only for Active events.';
  end if;
  if v_task_status = 'Completed' or not v_request_backup then
    raise exception using
      errcode = 'CCB05',
      message = 'This task is not accepting volunteers.';
  end if;

  perform 1
  from public.task_volunteers volunteer_row
  where volunteer_row.task_id = p_task_id
  order by volunteer_row.user_id
  for update;
  select exists (
    select 1
    from public.task_volunteers volunteer_row
    where volunteer_row.task_id = p_task_id
      and volunteer_row.user_id = p_user_id
  ) into v_target_offer_exists;
  if not v_target_offer_exists then
    raise exception using
      errcode = 'CCB06',
      message = 'The volunteer offer is no longer pending.';
  end if;

  select user_row.is_active into v_volunteer_is_active
  from public.users user_row
  where user_row.id = p_user_id;
  delete from public.task_volunteers volunteer_row
  where volunteer_row.task_id = p_task_id
    and (
      volunteer_row.user_id = any(v_primary_assignees)
      or volunteer_row.user_id = any(v_assist_assignees)
      or not exists (
        select 1
        from public.users user_row
        where user_row.id = volunteer_row.user_id
          and user_row.is_active is true
      )
    );

  if not coalesce(v_volunteer_is_active, false) then
    out_task_id := p_task_id;
    out_user_id := p_user_id;
    out_assist_assignees := v_assist_assignees;
    out_outcome := 'inactive_removed';
    return next;
    return;
  end if;
  if p_user_id = any(v_primary_assignees)
     or p_user_id = any(v_assist_assignees) then
    out_task_id := p_task_id;
    out_user_id := p_user_id;
    out_assist_assignees := v_assist_assignees;
    out_outcome := 'already_assigned_removed';
    return next;
    return;
  end if;
  if pg_catalog.cardinality(v_primary_assignees)
     + pg_catalog.cardinality(v_assist_assignees) >= 100 then
    raise exception using
      errcode = 'CCB10',
      message = 'A task cannot have more than 100 assignees.';
  end if;

  -- The selected offer must be gone before the guarded task update. If the
  -- update fails, transaction rollback restores this row automatically.
  delete from public.task_volunteers volunteer_row
  where volunteer_row.task_id = p_task_id
    and volunteer_row.user_id = p_user_id;

  perform pg_catalog.set_config(
    'ceit_connect.task_assignee_writer', 'accept_task_volunteer', true
  );
  perform pg_catalog.set_config(
    'ceit_connect.task_access_writer', 'accept_task_volunteer', true
  );
  update public.tasks task_row
  set assist_assignees = pg_catalog.array_append(
        task_row.assist_assignees, p_user_id
      ),
      allowed_viewers = pg_catalog.array_remove(
        task_row.allowed_viewers, p_user_id
      )
  where task_row.id = p_task_id
    and task_row.event_id = v_event_id
    and not p_user_id = any(task_row.primary_assignees)
    and not p_user_id = any(task_row.assist_assignees)
  returning task_row.id, task_row.assist_assignees
  into out_task_id, out_assist_assignees;
  get diagnostics v_affected = row_count;
  perform pg_catalog.set_config('ceit_connect.task_assignee_writer', '', true);
  perform pg_catalog.set_config('ceit_connect.task_access_writer', '', true);
  if v_affected <> 1 then
    raise exception using
      errcode = '40001',
      message = 'The assignment changed. Refresh and try again.';
  end if;
  out_user_id := p_user_id;
  out_outcome := 'accepted';
  return next;
exception
  when others then
    perform pg_catalog.set_config('ceit_connect.task_assignee_writer', '', true);
    perform pg_catalog.set_config('ceit_connect.task_access_writer', '', true);
    raise;
end;
$$;

alter function public.accept_task_volunteer(uuid, uuid) owner to postgres;
revoke all on function public.accept_task_volunteer(uuid, uuid)
from public, anon, authenticated;
grant execute on function public.accept_task_volunteer(uuid, uuid)
to authenticated;
