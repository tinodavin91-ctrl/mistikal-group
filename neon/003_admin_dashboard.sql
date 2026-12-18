-- Prime owner admin dashboard (Neon Managed Better Auth + Data API + RLS)
-- Run in the Neon SQL Editor on the production branch, after 001 and 002.
--
-- Owner access is tied to the verified Neon Auth JWT email claim:
--   ntiriaddoemmanuel@gmail.com
--   tinodavin91@gmail.com
-- Any other signed-in user is blocked by RLS even if they open admin.html manually.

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

-- ---------------------------------------------------------------------------
-- Starter data (only inserted when each table is empty)
-- ---------------------------------------------------------------------------
insert into public.business_products (business, name, category, description, price, stock, is_active)
select * from (values
  ('pharmacy', 'Paracetamol 500mg', 'Pain relief', 'Pack of Paracetamol 500mg tablets.', 18.00, 180, true),
  ('pharmacy', 'Vitamin C 1000mg', 'Vitamins & supplements', 'Bottle of Vitamin C 1000mg tablets.', 42.50, 74, true),
  ('pharmacy', 'Amoxicillin 500mg', 'Antibiotics', 'Prescription antibiotic pack.', 58.00, 24, true),
  ('pharmacy', 'Cetirizine 10mg', 'Allergy relief', 'Antihistamine tablets for allergy relief.', 48.00, 60, true),
  ('pharmacy', 'Cough mixture 100ml', 'Cough & cold', 'Soothing cough syrup, 100ml bottle.', 72.00, 36, true),
  ('retail', 'Hand sanitiser 500ml', 'Personal care', 'Alcohol-based hand sanitiser, 500ml.', 39.00, 16, true),
  ('retail', 'Examination gloves (box)', 'Health essentials', 'Box of disposable examination gloves.', 42.00, 63, true),
  ('retail', 'Adhesive bandages (pack)', 'First aid', 'Assorted adhesive bandages.', 13.00, 110, true),
  ('retail', 'Digital thermometer', 'Health devices', 'Fast-read digital thermometer.', 95.00, 28, true),
  ('wholesale', 'Paracetamol 500mg (500 Tablets Box)', 'Wholesale medicine', 'Bulk carton for clinics and pharmacies.', 8.50, 400, true),
  ('wholesale', 'Amoxicillin 500mg (1000 Capsules Box)', 'Wholesale medicine', 'Bulk box for partner pharmacies.', 15.00, 250, true),
  ('wholesale', 'Disposable Face Masks (50pcs Box)', 'Wholesale supplies', 'Box of 50 disposable masks.', 2.20, 600, true),
  ('wholesale', 'ORS Powder (100 Sachets Box)', 'Wholesale supplies', 'Oral rehydration salts, 100 sachets.', 5.50, 320, true)
) as seed(business, name, category, description, price, stock, is_active)
where not exists (select 1 from public.business_products);

insert into public.diagnostics_branches (name, city, address, phone, hours, is_active)
select * from (values
  ('Accra - Main Laboratory', 'Accra', 'Main Laboratory, Accra', '+233 594 381 777', 'Mon-Sat, 7:00 AM - 8:00 PM', true),
  ('Kumasi - Ashanti Branch', 'Kumasi', 'Ashanti Branch, Kumasi', '+233 594 381 777', 'Mon-Sat, 7:00 AM - 7:00 PM', true),
  ('Tema - Harbour Diagnostics', 'Tema', 'Harbour Diagnostics, Tema', '+233 594 381 777', 'Mon-Fri, 7:30 AM - 6:00 PM', true),
  ('Takoradi - Western Branch', 'Takoradi', 'Western Branch, Takoradi', '+233 594 381 777', 'Mon-Fri, 8:00 AM - 5:30 PM', true),
  ('Tamale - Northern Branch', 'Tamale', 'Northern Branch, Tamale', '+233 594 381 777', 'Mon-Fri, 8:00 AM - 5:00 PM', true)
) as seed(name, city, address, phone, hours, is_active)
where not exists (select 1 from public.diagnostics_branches);

insert into public.diagnostics_tests (code, name, department, sample_type, turnaround, price, description, is_active)
select * from (values
  ('FBC', 'Full Blood Count (FBC)', 'Haematology', 'Blood', 'Same Day', 80.00, 'Evaluates red blood cells, white blood cells, haemoglobin, PCV, and platelets for anaemia and infection.', true),
  ('LFT', 'Liver Function Test (LFT)', 'Clinical Chemistry', 'Blood', '1-2 Days', 120.00, 'Assesses liver enzymes and proteins to check liver health.', true),
  ('DIAB', 'Diabetes Screening (FBS & HbA1c)', 'Endocrinology', 'Blood', '1-2 Days', 150.00, 'Screens for diabetes and monitors blood sugar control.', true),
  ('MAL', 'Malaria Parasite', 'Parasitology', 'Blood', 'Same Day', 45.00, 'Detects malaria parasites in the blood.', true),
  ('KFT', 'Basic Kidney Function Tests', 'Clinical Chemistry', 'Blood', '1-2 Days', 110.00, 'Checks kidney function and electrolyte balance.', true),
  ('URIN', 'Routine Urinalysis', 'Urinalysis', 'Urine', 'Same Day', 40.00, 'Screens urine for infection, glucose, protein, and other markers.', true),
  ('BG', 'Blood Grouping', 'Blood Banking', 'Blood', 'Same Day', 50.00, 'Determines ABO and Rhesus blood group.', true),
  ('PREG', 'Pregnancy Test', 'Serology', 'Blood / Urine', 'Same Day', 35.00, 'Detects hCG to confirm pregnancy.', true),
  ('STOOL', 'Stool Microscopy', 'Microbiology', 'Stool', 'Same Day', 45.00, 'Checks stool for parasites and infection.', true)
) as seed(code, name, department, sample_type, turnaround, price, description, is_active)
where not exists (select 1 from public.diagnostics_tests);

insert into public.business_orders (order_code, channel, customer_name, customer_phone, customer_email, items_summary, total_amount, status, payment_status, branch, notes, created_at)
select * from (values
  ('R#20261211-001', 'pharmacy', 'Adwoa Boateng', '+233 20 000 1001', '', '2 x Paracetamol 500mg, 1 x Vitamin C 1000mg', 90.28, 'pending', 'unpaid', 'Mistikal Pharmacy - Kumasi Branch', '', now() - interval '2 hours'),
  ('P#20261211-002', 'pharmacy', 'Kwame Owusu', '+233 24 000 1002', '', '2 x Amoxicillin 500mg, 1 x Cetirizine 10mg', 142.60, 'pending', 'unpaid', 'Mistikal Pharmacy - Kumasi Branch', '', now() - interval '90 minutes'),
  ('W#20261211-003', 'wholesale', 'Sample Care Clinic', '+233 30 000 1003', '', '20 x Examination gloves (box), 20 x Hand sanitiser 500ml', 1564.00, 'processing', 'unpaid', 'Mistikal Pharmacy - Kumasi Branch', 'Bulk replenishment order.', now() - interval '1 hour'),
  ('R#20261211-004', 'retail', 'Efua Asante', '+233 50 000 1004', '', '1 x Cough mixture 100ml', 82.80, 'ready', 'paid', 'Mistikal Pharmacy - Kumasi Branch', '', now() - interval '35 minutes'),
  ('W#20261211-005', 'wholesale', 'Sample Health Centre', '+233 27 000 1005', '', '100 x Paracetamol 500mg (wholesale pack)', 2415.00, 'completed', 'paid', 'Mistikal Pharmacy - Kumasi Branch', '', now() - interval '5 hours')
) as seed(order_code, channel, customer_name, customer_phone, customer_email, items_summary, total_amount, status, payment_status, branch, notes, created_at)
where not exists (select 1 from public.business_orders);

insert into public.diagnostics_bookings (reference, patient_name, phone, email, test_name, branch, appointment_date, status, notes, created_at)
select * from (values
  ('DIA-20261218-001', 'Ama Mensah', '+233 20 100 2001', 'ama.mensah@example.com', 'Full Blood Count (FBC)', 'Accra - Main Laboratory', current_date + 1, 'pending', '', now() - interval '3 hours'),
  ('DIA-20261218-002', 'Kofi Asare', '+233 24 100 2002', 'kofi.asare@example.com', 'Liver Function Test (LFT)', 'Kumasi - Ashanti Branch', current_date + 2, 'approved', '', now() - interval '1 day'),
  ('DIA-20261217-003', 'Akosua Danso', '+233 55 100 2003', 'akosua.danso@example.com', 'Malaria Parasite', 'Tema - Harbour Diagnostics', current_date - 1, 'ready', 'Ready for collection at the front desk.', now() - interval '2 days')
) as seed(reference, patient_name, phone, email, test_name, branch, appointment_date, status, notes, created_at)
where not exists (select 1 from public.diagnostics_bookings);

insert into public.site_content (key, page, label, value)
values
  ('home.hero.title', 'home', 'Home hero heading', 'WELCOME TO MISTIKAL GROUP: BUILDING THE FUTURE, TOGETHER.'),
  ('home.hero.subtitle', 'home', 'Home hero subheading', 'A diversified group delivering trusted healthcare, diagnostics, pharmacy, retail, and enterprise solutions.'),
  ('gateway.welcome.title', 'home', 'Gateway welcome heading', 'One group. Two ways to connect.'),
  ('gateway.choose.title', 'home', 'Gateway choice heading', 'Where would you like to go?'),
  ('contact.phone', 'contact', 'Contact phone number', '+233 594 381 777'),
  ('contact.email', 'contact', 'Contact email address', 'Mistikalgroup@gmail.com'),
  ('contact.country', 'contact', 'Contact country', 'Ghana'),
  ('contact.slogan', 'contact', 'Corporate slogan', 'Building Excellence. Creating Legacies.'),
  ('diagnostics.hero.title', 'diagnostics', 'Diagnostics hero heading', 'Find. Book. Get Results.'),
  ('diagnostics.popular.title', 'diagnostics', 'Popular tests heading', 'Popular Diagnostic Tests'),
  ('pharmacy.hero.title', 'pharmacy', 'Pharmacy hero heading', 'Your Trusted Pharmacy Partner'),
  ('retail.hero.title', 'retail', 'Retail hero heading', 'Everyday essentials, thoughtfully curated.')
on conflict (key) do nothing;
