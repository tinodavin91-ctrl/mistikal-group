-- Prime owner admin dashboard (Neon Managed Better Auth + Data API + RLS)
-- Run in the Neon SQL Editor on the production branch, after 001 and 002.
--
-- Owner access is tied to the verified Neon Auth JWT email claim:
--   ntiriaddoemmanuel@gmail.com
--   tinodavin91@gmail.com
-- Owner-only tables and actions stay blocked by RLS for any non-owner account,
-- even if they open admin.html or staff.html manually. Scoped staff access is in 008/009.

-- ---------------------------------------------------------------------------
-- Owner check used by every policy below
-- ---------------------------------------------------------------------------
create or replace function public.is_owner_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select lower(coalesce(public.request_jwt_claims() ->> 'email', '')) in (
    'ntiriaddoemmanuel@gmail.com',
    'tinodavin91@gmail.com'
  );
$$;

grant execute on function public.is_owner_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Owner access to all customer profiles and saved addresses
-- ---------------------------------------------------------------------------
drop policy if exists customer_profiles_owner on public.customer_profiles;
create policy customer_profiles_owner
  on public.customer_profiles
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

drop policy if exists customer_addresses_owner on public.customer_addresses;
create policy customer_addresses_owner
  on public.customer_addresses
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

-- ---------------------------------------------------------------------------
-- Owner-only customer directory (joins Neon Auth user emails with profiles)
-- ---------------------------------------------------------------------------
drop view if exists public.admin_customers;
create view public.admin_customers
with (security_barrier = true) as
select
  u.id::text as user_id,
  u.email,
  u.name as auth_name,
  u."emailVerified" as email_verified,
  u."createdAt" as account_created_at,
  p.full_name,
  p.phone,
  p.created_at as profile_created_at,
  p.updated_at as profile_updated_at,
  (
    select count(*)::int
    from public.customer_addresses a
    where a.user_id = u.id::text
  ) as address_count
from neon_auth."user" u
left join public.customer_profiles p on p.user_id = u.id::text
where public.is_owner_admin();

grant select on public.admin_customers to authenticated;

-- ---------------------------------------------------------------------------
-- Business tables
-- ---------------------------------------------------------------------------
create table if not exists public.business_products (
  id uuid primary key default gen_random_uuid(),
  business text not null default 'pharmacy' check (business in ('pharmacy', 'retail', 'wholesale')),
  name text not null check (char_length(btrim(name)) between 2 and 140),
  category text not null default 'General' check (char_length(btrim(category)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 600),
  price numeric(12, 2) not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.business_orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null check (char_length(btrim(order_code)) between 2 and 60),
  channel text not null default 'pharmacy' check (channel in ('pharmacy', 'retail', 'wholesale')),
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 120),
  customer_phone text not null default '' check (char_length(customer_phone) <= 30),
  customer_email text not null default '' check (char_length(customer_email) <= 254),
  items_summary text not null default '' check (char_length(items_summary) <= 1000),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  currency text not null default 'GHS' check (char_length(currency) = 3),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'ready', 'dispatched', 'completed', 'cancelled')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid', 'refunded')),
  branch text not null default '' check (char_length(branch) <= 160),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.diagnostics_branches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 140),
  city text not null default '' check (char_length(city) <= 100),
  address text not null default '' check (char_length(address) <= 250),
  phone text not null default '' check (char_length(phone) <= 40),
  hours text not null default '' check (char_length(hours) <= 120),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.diagnostics_tests (
  id uuid primary key default gen_random_uuid(),
  code text not null default '' check (char_length(code) <= 40),
  name text not null check (char_length(btrim(name)) between 2 and 140),
  department text not null default 'General' check (char_length(department) <= 80),
  sample_type text not null default 'Blood' check (char_length(sample_type) <= 60),
  turnaround text not null default 'Same Day' check (char_length(turnaround) <= 60),
  price numeric(12, 2) not null default 0 check (price >= 0),
  description text not null default '' check (char_length(description) <= 600),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.diagnostics_bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null check (char_length(btrim(reference)) between 2 and 60),
  patient_name text not null check (char_length(btrim(patient_name)) between 2 and 120),
  phone text not null default '' check (char_length(phone) <= 30),
  email text not null default '' check (char_length(email) <= 254),
  test_name text not null check (char_length(btrim(test_name)) between 2 and 140),
  branch text not null default '' check (char_length(branch) <= 140),
  appointment_date date,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'sample_collected', 'processing', 'ready', 'completed', 'cancelled')),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.site_content (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9._-]{1,79}$'),
  page text not null default 'home' check (char_length(page) <= 60),
  label text not null default '' check (char_length(label) <= 120),
  value text not null default '' check (char_length(value) <= 4000),
  updated_at timestamptz not null default now()
);

-- Keep updated_at fresh using the trigger function created in 001.
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'business_products',
    'business_orders',
    'diagnostics_branches',
    'diagnostics_tests',
    'diagnostics_bookings',
    'site_content'
  ]
  loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', tbl, tbl);
    execute format(
      'create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_customer_account_updated_at()',
      tbl,
      tbl
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Grants + owner-only RLS for every admin-managed table
-- ---------------------------------------------------------------------------
alter table public.business_products enable row level security;
grant select, insert, update, delete on public.business_products to authenticated;
drop policy if exists business_products_owner on public.business_products;
create policy business_products_owner
  on public.business_products
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

alter table public.business_orders enable row level security;
grant select, insert, update, delete on public.business_orders to authenticated;
drop policy if exists business_orders_owner on public.business_orders;
create policy business_orders_owner
  on public.business_orders
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

alter table public.diagnostics_branches enable row level security;
grant select, insert, update, delete on public.diagnostics_branches to authenticated;
drop policy if exists diagnostics_branches_owner on public.diagnostics_branches;
create policy diagnostics_branches_owner
  on public.diagnostics_branches
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

alter table public.diagnostics_tests enable row level security;
grant select, insert, update, delete on public.diagnostics_tests to authenticated;
drop policy if exists diagnostics_tests_owner on public.diagnostics_tests;
create policy diagnostics_tests_owner
  on public.diagnostics_tests
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

alter table public.diagnostics_bookings enable row level security;
grant select, insert, update, delete on public.diagnostics_bookings to authenticated;
drop policy if exists diagnostics_bookings_owner on public.diagnostics_bookings;
create policy diagnostics_bookings_owner
  on public.diagnostics_bookings
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

alter table public.site_content enable row level security;
grant select, insert, update, delete on public.site_content to authenticated;
drop policy if exists site_content_owner on public.site_content;
create policy site_content_owner
  on public.site_content
  for all
  to authenticated
  using (public.is_owner_admin())
  with check (public.is_owner_admin());

-- Admin tables intentionally start empty; add real records from admin.html.
