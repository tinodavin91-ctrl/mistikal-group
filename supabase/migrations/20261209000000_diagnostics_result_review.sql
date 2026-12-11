create table public.diagnostic_staff_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in (
    'branch_staff',
    'lab_technician',
    'result_verifier',
    'inventory_manager',
    'administrator'
  )),
  branch_id text not null check (branch_id in ('accra', 'kumasi', 'tema', 'takoradi', 'tamale')),
  granted_by uuid,
  created_at timestamptz not null default now(),
  primary key (user_id, role, branch_id)
);

insert into public.diagnostic_staff_roles (user_id, role, branch_id)
select user_id, 'branch_staff', branch_id
from public.diagnostic_branch_staff
on conflict (user_id, role, branch_id) do nothing;

alter table public.diagnostic_staff_roles enable row level security;
revoke all on public.diagnostic_staff_roles from anon, authenticated;
grant select on public.diagnostic_staff_roles to authenticated;
grant all on public.diagnostic_staff_roles to service_role;

create policy "Staff can view their own diagnostic roles"
  on public.diagnostic_staff_roles
  for select
  to authenticated
  using (user_id = (select auth.uid()));

alter table public.diagnostic_bookings
  add column pending_result_path text,
  add column result_uploaded_by uuid,
  add column result_uploaded_at timestamptz,
  add column result_verified_by uuid,
  add column result_verified_at timestamptz,
  drop constraint diagnostic_bookings_status_check,
  add constraint diagnostic_bookings_status_check
    check (status in ('pending', 'approved', 'rejected', 'result_pending_review', 'results_ready')),
  add constraint diagnostic_bookings_pending_result_check
    check ((status = 'result_pending_review') = (pending_result_path is not null));

revoke select on public.diagnostic_bookings from authenticated;

create table public.diagnostic_booking_audit_events (
  id bigint generated always as identity primary key,
  booking_id uuid references public.diagnostic_bookings (id) on delete restrict,
  actor_user_id uuid,
  actor_type text not null check (actor_type in ('patient', 'staff', 'system')),
  action text not null check (char_length(action) between 2 and 80),
  from_status text,
  to_status text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

alter table public.diagnostic_booking_audit_events enable row level security;
revoke all on public.diagnostic_booking_audit_events from anon, authenticated;
grant all on public.diagnostic_booking_audit_events to service_role;

create table public.diagnostic_booking_qc_runs (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.diagnostic_bookings (id) on delete cascade,
  branch_id text not null check (branch_id in ('accra', 'kumasi', 'tema', 'takoradi', 'tamale')),
  status text not null check (status in ('passed', 'failed')),
  instrument_name text not null check (char_length(instrument_name) between 2 and 120),
  control_lot text not null check (char_length(control_lot) between 1 and 120),
  performed_by uuid not null,
  created_at timestamptz not null default now()
);

alter table public.diagnostic_booking_qc_runs enable row level security;
revoke all on public.diagnostic_booking_qc_runs from anon, authenticated;
grant all on public.diagnostic_booking_qc_runs to service_role;

with requeued_results as (
  update public.diagnostic_bookings
  set status = 'result_pending_review',
      pending_result_path = result_path,
      result_path = null
  where status = 'results_ready'
  returning id
)
insert into public.diagnostic_booking_audit_events (
  booking_id,
  actor_type,
  action,
  from_status,
  to_status
)
select id, 'system', 'result_requeued_for_verification', 'results_ready', 'result_pending_review'
from requeued_results;

alter table public.diagnostic_bookings
  add constraint diagnostic_bookings_verified_result_check
  check (
    status <> 'results_ready'
    or (result_path is not null and result_verified_by is not null and result_verified_at is not null)
  );

create or replace function public.transition_diagnostic_booking(
  p_booking_id uuid,
  p_branch_id text,
  p_action text,
  p_actor_user_id uuid,
  p_result_path text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.diagnostic_bookings%rowtype;
  v_expected_status text;
  v_next_status text;
begin
  case p_action
    when 'approve' then
      v_expected_status := 'pending';
      v_next_status := 'approved';
    when 'reject' then
      v_expected_status := 'pending';
      v_next_status := 'rejected';
    when 'submit_result' then
      v_expected_status := 'approved';
      v_next_status := 'result_pending_review';
      if p_result_path is distinct from (p_branch_id || '/' || p_booking_id::text || '/report.pdf') then
        raise exception 'The report path is invalid.';
      end if;
      if not coalesce((
        select qc.status = 'passed'
        from public.diagnostic_booking_qc_runs qc
        where qc.booking_id = p_booking_id
          and qc.branch_id = p_branch_id
        order by qc.created_at desc, qc.id desc
        limit 1
      ), false) then
        raise exception 'A passing quality-control run is required before submitting a result.';
      end if;
    when 'resubmit_result' then
      v_expected_status := 'result_pending_review';
      v_next_status := 'result_pending_review';
      if p_result_path is distinct from (p_branch_id || '/' || p_booking_id::text || '/report.pdf') then
        raise exception 'The report path is invalid.';
      end if;
      if not coalesce((
        select qc.status = 'passed'
        from public.diagnostic_booking_qc_runs qc
        where qc.booking_id = p_booking_id
          and qc.branch_id = p_branch_id
        order by qc.created_at desc, qc.id desc
        limit 1
      ), false) then
        raise exception 'A passing quality-control run is required before submitting a result.';
      end if;
    when 'verify_result' then
      v_expected_status := 'result_pending_review';
      v_next_status := 'results_ready';
    else
      raise exception 'The requested booking action is invalid.';
  end case;

  update public.diagnostic_bookings
  set status = v_next_status,
      pending_result_path = case
        when p_action in ('submit_result', 'resubmit_result') then p_result_path
        when p_action = 'verify_result' then null
        else pending_result_path
      end,
      result_uploaded_by = case when p_action in ('submit_result', 'resubmit_result') then p_actor_user_id else result_uploaded_by end,
      result_uploaded_at = case when p_action in ('submit_result', 'resubmit_result') then now() else result_uploaded_at end,
      result_path = case when p_action = 'verify_result' then pending_result_path else result_path end,
      result_verified_by = case when p_action = 'verify_result' then p_actor_user_id else result_verified_by end,
      result_verified_at = case when p_action = 'verify_result' then now() else result_verified_at end
  where id = p_booking_id
    and branch_id = p_branch_id
    and status = v_expected_status
    and (
      p_action <> 'verify_result'
      or (pending_result_path is not null and result_uploaded_by is distinct from p_actor_user_id)
    )
    and (
      p_action <> 'verify_result'
      or coalesce(
        (
          select qc.status = 'passed'
            and result_uploaded_at is not null
            and result_uploaded_at >= qc.created_at
          from public.diagnostic_booking_qc_runs qc
          where qc.booking_id = p_booking_id
          order by qc.created_at desc, qc.id desc
          limit 1
        ),
        false
      )
    )
  returning * into v_booking;

  if not found then
    raise exception 'The booking changed or is not eligible for this action.';
  end if;

  insert into public.diagnostic_booking_audit_events (
    booking_id,
    actor_user_id,
    actor_type,
    action,
    from_status,
    to_status
  )
  values (
    v_booking.id,
    p_actor_user_id,
    'staff',
    p_action,
    v_expected_status,
    v_next_status
  );

  return v_next_status;
end;
$$;

revoke all on function public.transition_diagnostic_booking(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.transition_diagnostic_booking(uuid, text, text, uuid, text) to service_role;

create or replace function public.record_diagnostic_booking_qc(
  p_booking_id uuid,
  p_branch_id text,
  p_status text,
  p_instrument_name text,
  p_control_lot text,
  p_actor_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
  v_booking_status text;
begin
  if p_status not in ('passed', 'failed')
    or p_instrument_name is null
    or p_control_lot is null
    or char_length(trim(p_instrument_name)) not between 2 and 120
    or char_length(trim(p_control_lot)) not between 1 and 120 then
    raise exception 'The quality-control details are invalid.';
  end if;

  select status into v_booking_status
  from public.diagnostic_bookings
  where id = p_booking_id
    and branch_id = p_branch_id;

  if not found or v_booking_status not in ('approved', 'result_pending_review') then
    raise exception 'This booking is not eligible for a quality-control run.';
  end if;

  insert into public.diagnostic_booking_qc_runs (
    booking_id,
    branch_id,
    status,
    instrument_name,
    control_lot,
    performed_by
  )
  values (
    p_booking_id,
    p_branch_id,
    p_status,
    trim(p_instrument_name),
    trim(p_control_lot),
    p_actor_user_id
  )
  returning id into v_run_id;

  insert into public.diagnostic_booking_audit_events (
    booking_id,
    actor_user_id,
    actor_type,
    action,
    from_status,
    to_status,
    metadata
  )
  values (
    p_booking_id,
    p_actor_user_id,
    'staff',
    'quality_control_recorded',
    v_booking_status,
    v_booking_status,
    jsonb_build_object('qc_status', p_status, 'instrument_name', trim(p_instrument_name))
  );

  return v_run_id;
end;
$$;

revoke all on function public.record_diagnostic_booking_qc(uuid, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.record_diagnostic_booking_qc(uuid, text, text, text, text, uuid) to service_role;

create or replace function public.log_diagnostic_booking_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.diagnostic_booking_audit_events (
    booking_id,
    actor_type,
    action,
    to_status
  )
  values (new.id, 'patient', 'booking_created', new.status);
  return new;
end;
$$;

create trigger diagnostic_booking_created_audit
  after insert on public.diagnostic_bookings
  for each row execute function public.log_diagnostic_booking_created();

create or replace function public.can_upload_diagnostic_booking_report(
  p_object_name text,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id = (select auth.uid())
    and p_object_name ~ '^(accra|kumasi|tema|takoradi|tamale)/[0-9a-f-]{36}/report\.pdf$'
    and exists (
      select 1
      from public.diagnostic_staff_roles staff
      join public.diagnostic_bookings booking
        on booking.branch_id = staff.branch_id
       and booking.id::text = split_part(p_object_name, '/', 2)
       and (
         booking.status = 'approved'
         or (
           booking.status = 'result_pending_review'
           and (
             booking.result_uploaded_by is null
             or exists (
               select 1
               from public.diagnostic_booking_qc_runs latest_qc
               where latest_qc.booking_id = booking.id
                 and latest_qc.status = 'passed'
                 and booking.result_uploaded_at is not null
                 and latest_qc.created_at > booking.result_uploaded_at
                 and not exists (
                   select 1
                   from public.diagnostic_booking_qc_runs newer_qc
                   where newer_qc.booking_id = latest_qc.booking_id
                     and (newer_qc.created_at, newer_qc.id) > (latest_qc.created_at, latest_qc.id)
                 )
             )
           )
         )
       )
      where staff.user_id = p_user_id
        and staff.branch_id = split_part(p_object_name, '/', 1)
        and staff.role in ('lab_technician', 'administrator')
    );
$$;

revoke all on function public.can_upload_diagnostic_booking_report(text, uuid) from public, anon;
grant execute on function public.can_upload_diagnostic_booking_report(text, uuid) to authenticated;

drop policy if exists "Assigned branch staff can upload approved booking reports" on storage.objects;
drop policy if exists "Assigned branch staff can view their branch report files" on storage.objects;
drop policy if exists "Assigned branch staff can replace reports before publishing" on storage.objects;

create policy "Assigned lab technicians can upload pending booking reports"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'diagnostic-results'
    and public.can_upload_diagnostic_booking_report(name, (select auth.uid()))
  );

create policy "Assigned lab technicians can replace pending booking reports"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'diagnostic-results'
    and public.can_upload_diagnostic_booking_report(name, (select auth.uid()))
  )
  with check (
    bucket_id = 'diagnostic-results'
    and public.can_upload_diagnostic_booking_report(name, (select auth.uid()))
  );
