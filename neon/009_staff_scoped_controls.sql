-- Role/area-scoped staff controls for the staff workspace (admin.html).
-- Run in the Neon SQL Editor on the production branch after 001-008.
-- Safe to run more than once.
--
-- Prime admin owners (public.is_owner_admin()) keep full CRUD on every table
-- through the owner policies in neon/003_admin_dashboard.sql.
-- Active staff are read-only outside their area and can only write where their
-- role allows. This file tightens the staff SELECT policies from 008 and adds
-- scoped write policies for operational tables only:
--
--   role          read scope                              write scope
--   ------------  --------------------------------------  --------------------------
--   manager       orders, products, diagnostics           orders, products (all
--                                                         channels) + diagnostics
--   operations    orders, products                        orders, products (all
--                                                         channels)
--   pharmacist    pharmacy orders, pharmacy products      pharmacy orders/products
--   retail        retail orders, retail products          retail orders/products
--   laboratory    diagnostics (bookings, tests, branches) diagnostics
--   support       orders, products, diagnostics           none (read-only)
--
-- Owners still manage patients/addresses, activity, site content and staff
-- accounts only; staff have no policies for those tables.

-- ---------------------------------------------------------------------------
-- Current staff role from the verified JWT email claim
-- ---------------------------------------------------------------------------
create or replace function public.current_staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select staff.role
  from public.staff_members staff
  where staff.status = 'active'
    and lower(btrim(staff.email)) = lower(btrim(coalesce(public.request_jwt_claims() ->> 'email', '')))
  limit 1;
$$;

revoke all on function public.current_staff_role() from public, anonymous;
grant execute on function public.current_staff_role() to authenticated;

-- ---------------------------------------------------------------------------
-- Scoped read helpers
-- ---------------------------------------------------------------------------
create or replace function public.staff_can_read_channel(p_channel text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case public.current_staff_role()
    when 'manager' then true
    when 'operations' then true
    when 'support' then true
    when 'pharmacist' then lower(btrim(coalesce(p_channel, ''))) = 'pharmacy'
    when 'retail' then lower(btrim(coalesce(p_channel, ''))) = 'retail'
    else false
  end;
$$;

revoke all on function public.staff_can_read_channel(text) from public, anonymous;
grant execute on function public.staff_can_read_channel(text) to authenticated;

create or replace function public.staff_can_read_diagnostics()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_staff_role() in ('manager', 'laboratory', 'support');
$$;

revoke all on function public.staff_can_read_diagnostics() from public, anonymous;
grant execute on function public.staff_can_read_diagnostics() to authenticated;

-- ---------------------------------------------------------------------------
-- Scoped read policies (replace the broad staff reads from 008)
-- ---------------------------------------------------------------------------
drop policy if exists business_orders_staff_read on public.business_orders;
create policy business_orders_staff_read
  on public.business_orders
  for select
  to authenticated
  using (public.staff_can_read_channel(channel));

drop policy if exists business_products_staff_read on public.business_products;
create policy business_products_staff_read
  on public.business_products
  for select
  to authenticated
  using (public.staff_can_read_channel(business));

drop policy if exists diagnostics_bookings_staff_read on public.diagnostics_bookings;
create policy diagnostics_bookings_staff_read
  on public.diagnostics_bookings
  for select
  to authenticated
  using (public.staff_can_read_diagnostics());

drop policy if exists diagnostics_tests_staff_read on public.diagnostics_tests;
create policy diagnostics_tests_staff_read
  on public.diagnostics_tests
  for select
  to authenticated
  using (public.staff_can_read_diagnostics());

drop policy if exists diagnostics_branches_staff_read on public.diagnostics_branches;
create policy diagnostics_branches_staff_read
  on public.diagnostics_branches
  for select
  to authenticated
  using (public.staff_can_read_diagnostics());

-- ---------------------------------------------------------------------------
-- Scoped write helpers
-- ---------------------------------------------------------------------------
create or replace function public.staff_can_write_channel(p_channel text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case public.current_staff_role()
    when 'manager' then true
    when 'operations' then true
    when 'pharmacist' then lower(btrim(coalesce(p_channel, ''))) = 'pharmacy'
    when 'retail' then lower(btrim(coalesce(p_channel, ''))) = 'retail'
    else false
  end;
$$;

revoke all on function public.staff_can_write_channel(text) from public, anonymous;
grant execute on function public.staff_can_write_channel(text) to authenticated;

create or replace function public.staff_can_manage_diagnostics()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_staff_role() in ('manager', 'laboratory');
$$;

revoke all on function public.staff_can_manage_diagnostics() from public, anonymous;
grant execute on function public.staff_can_manage_diagnostics() to authenticated;

-- ---------------------------------------------------------------------------
-- Scoped staff write policies (orders + products)
-- ---------------------------------------------------------------------------
drop policy if exists business_orders_staff_write on public.business_orders;
create policy business_orders_staff_write
  on public.business_orders
  for all
  to authenticated
  using (public.staff_can_write_channel(channel))
  with check (public.staff_can_write_channel(channel));

drop policy if exists business_products_staff_write on public.business_products;
create policy business_products_staff_write
  on public.business_products
  for all
  to authenticated
  using (public.staff_can_write_channel(business))
  with check (public.staff_can_write_channel(business));

-- ---------------------------------------------------------------------------
-- Scoped staff write policies (diagnostics)
-- ---------------------------------------------------------------------------
drop policy if exists diagnostics_bookings_staff_write on public.diagnostics_bookings;
create policy diagnostics_bookings_staff_write
  on public.diagnostics_bookings
  for all
  to authenticated
  using (public.staff_can_manage_diagnostics())
  with check (public.staff_can_manage_diagnostics());

drop policy if exists diagnostics_tests_staff_write on public.diagnostics_tests;
create policy diagnostics_tests_staff_write
  on public.diagnostics_tests
  for all
  to authenticated
  using (public.staff_can_manage_diagnostics())
  with check (public.staff_can_manage_diagnostics());

drop policy if exists diagnostics_branches_staff_write on public.diagnostics_branches;
create policy diagnostics_branches_staff_write
  on public.diagnostics_branches
  for all
  to authenticated
  using (public.staff_can_manage_diagnostics())
  with check (public.staff_can_manage_diagnostics());
