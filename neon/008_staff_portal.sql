-- Staff workspace accounts and scoped operational access.
-- Run in the Neon SQL Editor on the production branch after 001-007.
-- Safe to run more than once.
--
-- The prime admin owners (public.is_owner_admin()) manage staff from admin.html.
-- Active staff can sign in with their Neon Auth account and open staff.html.
-- Staff access and role/area scopes are enforced by RLS, not only page routing.
-- Scoped staff write policies live in neon/009_staff_scoped_controls.sql.

-- ---------------------------------------------------------------------------
-- Staff accounts
-- ---------------------------------------------------------------------------
create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(btrim(email)) between 5 and 254),
  full_name text not null default '' check (char_length(full_name) <= 120),
  role text not null default 'operations'
    check (role in ('manager', 'pharmacist', 'laboratory', 'retail', 'operations', 'support')),
  department text not null default '' check (char_length(department) <= 80),
  phone text not null default '' check (char_length(phone) <= 30),
  status text not null default 'active'
    check (status in ('active', 'inactive')),
  notes text not null default '' check (char_length(notes) <= 500),
  created_by text not null default '' check (char_length(created_by) <= 254),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists staff_members_email_key
  on public.staff_members (lower(btrim(email)));

create index if not exists staff_members_status_idx
  on public.staff_members (status);

drop trigger if exists staff_members_set_updated_at on public.staff_members;
create trigger staff_members_set_updated_at
  before update on public.staff_members
  for each row execute function public.set_customer_account_updated_at();

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_staff_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_members staff
    where staff.status = 'active'
      and lower(btrim(staff.email)) = lower(btrim(coalesce(public.request_jwt_claims() ->> 'email', '')))
  );
$$;

revoke all on function public.is_staff_member() from public, anonymous;
grant execute on function public.is_staff_member() to authenticated;

-- ---------------------------------------------------------------------------
-- Staff account RLS: owners manage, active staff can read the directory
-- ---------------------------------------------------------------------------
alter table public.staff_members enable row level security;
revoke all on public.staff_members from public, anonymous, authenticated;
grant select, insert, update, delete on public.staff_members to authenticated;

drop policy if exists staff_members_owner_all on public.staff_members;
create policy staff_members_owner_all
  on public.staff_members
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

drop policy if exists staff_members_staff_read on public.staff_members;
create policy staff_members_staff_read
  on public.staff_members
  for select
  to authenticated
  using (public.is_staff_member());

-- ---------------------------------------------------------------------------
-- Read-only operational data for the staff dashboard
-- ---------------------------------------------------------------------------
drop policy if exists business_orders_staff_read on public.business_orders;
create policy business_orders_staff_read
  on public.business_orders
  for select
  to authenticated
  using (public.is_staff_member());

drop policy if exists diagnostics_bookings_staff_read on public.diagnostics_bookings;
create policy diagnostics_bookings_staff_read
  on public.diagnostics_bookings
  for select
  to authenticated
  using (public.is_staff_member());

drop policy if exists business_products_staff_read on public.business_products;
create policy business_products_staff_read
  on public.business_products
  for select
  to authenticated
  using (public.is_staff_member());

drop policy if exists diagnostics_tests_staff_read on public.diagnostics_tests;
create policy diagnostics_tests_staff_read
  on public.diagnostics_tests
  for select
  to authenticated
  using (public.is_staff_member());

drop policy if exists diagnostics_branches_staff_read on public.diagnostics_branches;
create policy diagnostics_branches_staff_read
  on public.diagnostics_branches
  for select
  to authenticated
  using (public.is_staff_member());

-- ---------------------------------------------------------------------------
-- Staff changes appear in the owner activity feed
-- ---------------------------------------------------------------------------
create or replace function public.log_staff_member_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb;
  v_old jsonb;
  v_id text := '';
  v_action text := 'staff_updated';
  v_summary text := 'Staff account updated';
  v_metadata jsonb := '{}'::jsonb;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
  end if;

  if tg_op = 'INSERT' then
    v_id := coalesce(v_new ->> 'id', '');
    v_action := 'staff_added';
    v_summary := format('Staff member %s added as %s',
      coalesce(nullif(v_new ->> 'full_name', ''), v_new ->> 'email', 'Staff'),
      coalesce(v_new ->> 'role', 'operations'));
    v_metadata := jsonb_build_object('email', v_new ->> 'email', 'role', v_new ->> 'role', 'status', v_new ->> 'status');
  elsif tg_op = 'UPDATE' then
    v_id := coalesce(v_new ->> 'id', '');
    if coalesce(v_old ->> 'status', '') is distinct from coalesce(v_new ->> 'status', '') then
      v_action := 'staff_status_changed';
      v_summary := format('Staff member %s is now %s',
        coalesce(nullif(v_new ->> 'full_name', ''), v_new ->> 'email', 'Staff'),
        coalesce(v_new ->> 'status', ''));
    elsif coalesce(v_old ->> 'role', '') is distinct from coalesce(v_new ->> 'role', '') then
      v_action := 'staff_role_changed';
      v_summary := format('Staff member %s role changed to %s',
        coalesce(nullif(v_new ->> 'full_name', ''), v_new ->> 'email', 'Staff'),
        coalesce(v_new ->> 'role', ''));
    else
      v_action := 'staff_updated';
      v_summary := format('Staff member %s updated',
        coalesce(nullif(v_new ->> 'full_name', ''), v_new ->> 'email', 'Staff'));
    end if;
    v_metadata := jsonb_build_object('email', v_new ->> 'email', 'role', v_new ->> 'role', 'status', v_new ->> 'status');
  else
    v_id := coalesce(v_old ->> 'id', '');
    v_action := 'staff_removed';
    v_summary := format('Staff member %s removed',
      coalesce(nullif(v_old ->> 'full_name', ''), v_old ->> 'email', 'Staff'));
    v_metadata := jsonb_build_object('email', v_old ->> 'email', 'role', v_old ->> 'role');
  end if;

  perform public.record_activity_event('system', v_action, v_summary, 'staff_members', v_id, v_metadata);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.log_staff_member_activity() from public, anonymous, authenticated;

drop trigger if exists staff_members_activity_log on public.staff_members;
create trigger staff_members_activity_log
  after insert or update or delete on public.staff_members
  for each row execute function public.log_staff_member_activity();
