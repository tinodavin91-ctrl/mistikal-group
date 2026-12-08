create table public.diagnostic_branch_staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  branch_id text not null check (branch_id in ('accra', 'kumasi', 'tema', 'takoradi', 'tamale')),
  created_at timestamptz not null default now()
);

create table public.diagnostic_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code_hash text not null unique check (booking_code_hash ~ '^[0-9a-f]{64}$'),
  patient_name text not null check (char_length(patient_name) between 2 and 120),
  patient_phone text not null check (char_length(patient_phone) between 7 and 24),
  patient_email text check (patient_email is null or char_length(patient_email) <= 254),
  test_name text not null check (char_length(test_name) between 2 and 180),
  branch_id text not null check (branch_id in ('accra', 'kumasi', 'tema', 'takoradi', 'tamale')),
  appointment_date date not null,
  appointment_time text not null check (appointment_time in (
    '08:00 AM – 10:00 AM',
    '10:00 AM – 12:00 PM',
    '12:00 PM – 02:00 PM',
    '02:00 PM – 04:00 PM'
  )),
  collection_type text not null default 'branch' check (collection_type in ('branch', 'home')),
  collection_address text check (collection_address is null or char_length(collection_address) <= 250),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'results_ready')),
  result_path text,
  created_at timestamptz not null default now(),
  check (collection_type <> 'home' or collection_address is not null),
  check ((status = 'results_ready') = (result_path is not null))
);

alter table public.diagnostic_branch_staff enable row level security;
alter table public.diagnostic_bookings enable row level security;

revoke all on public.diagnostic_branch_staff from anon, authenticated;
revoke all on public.diagnostic_bookings from anon, authenticated;
grant select on public.diagnostic_branch_staff to authenticated;
grant select on public.diagnostic_bookings to authenticated;
grant all on public.diagnostic_branch_staff to service_role;
grant all on public.diagnostic_bookings to service_role;

create policy "Staff can view their own branch assignment"
  on public.diagnostic_branch_staff
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Staff can view bookings for their assigned branch"
  on public.diagnostic_bookings
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.diagnostic_branch_staff staff
      where staff.user_id = (select auth.uid())
        and staff.branch_id = diagnostic_bookings.branch_id
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('diagnostic-results', 'diagnostic-results', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['application/pdf'];

create policy "Assigned branch staff can upload approved booking reports"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'diagnostic-results'
    and name ~ '^(accra|kumasi|tema|takoradi|tamale)/[0-9a-f-]{36}/report\.pdf$'
    and exists (
      select 1
      from public.diagnostic_branch_staff staff
      join public.diagnostic_bookings booking
        on booking.branch_id = staff.branch_id
       and booking.id::text = split_part(storage.objects.name, '/', 2)
       and booking.status = 'approved'
      where staff.user_id = (select auth.uid())
        and staff.branch_id = split_part(storage.objects.name, '/', 1)
    )
  );

create policy "Assigned branch staff can view their branch report files"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'diagnostic-results'
    and exists (
      select 1
      from public.diagnostic_branch_staff staff
      where staff.user_id = (select auth.uid())
        and staff.branch_id = split_part(storage.objects.name, '/', 1)
    )
  );

create policy "Assigned branch staff can replace reports before publishing"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'diagnostic-results'
    and name ~ '^(accra|kumasi|tema|takoradi|tamale)/[0-9a-f-]{36}/report\.pdf$'
    and exists (
      select 1
      from public.diagnostic_branch_staff staff
      join public.diagnostic_bookings booking
        on booking.branch_id = staff.branch_id
       and booking.id::text = split_part(storage.objects.name, '/', 2)
       and booking.status = 'approved'
      where staff.user_id = (select auth.uid())
        and staff.branch_id = split_part(storage.objects.name, '/', 1)
    )
  )
  with check (
    bucket_id = 'diagnostic-results'
    and name ~ '^(accra|kumasi|tema|takoradi|tamale)/[0-9a-f-]{36}/report\.pdf$'
    and exists (
      select 1
      from public.diagnostic_branch_staff staff
      join public.diagnostic_bookings booking
        on booking.branch_id = staff.branch_id
       and booking.id::text = split_part(storage.objects.name, '/', 2)
       and booking.status = 'approved'
      where staff.user_id = (select auth.uid())
        and staff.branch_id = split_part(storage.objects.name, '/', 1)
    )
  );
