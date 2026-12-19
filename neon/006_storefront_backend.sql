-- Public storefront backend (Neon Data API + RLS)
-- Run in the Neon SQL Editor on the production branch after 001-005.
-- Safe to run more than once.
--
-- Public visitors get a short-lived Neon Auth anonymous token. The anonymous
-- role can only read active catalogue rows. Orders and diagnostics bookings
-- are created through validated SECURITY DEFINER functions, never by direct
-- table inserts. Signed-in customers can read their own order/booking rows.

grant usage on schema public to anonymous;

-- ---------------------------------------------------------------------------
-- Link online orders and bookings to a signed-in customer when available
-- ---------------------------------------------------------------------------
alter table public.business_orders
  add column if not exists user_id text;

alter table public.diagnostics_bookings
  add column if not exists user_id text,
  add column if not exists appointment_time text not null default '',
  add column if not exists collection_type text not null default 'branch',
  add column if not exists collection_address text not null default '';

create index if not exists business_orders_user_idx
  on public.business_orders (user_id, created_at desc);

create index if not exists diagnostics_bookings_user_idx
  on public.diagnostics_bookings (user_id, created_at desc);

create unique index if not exists business_orders_order_code_key
  on public.business_orders (upper(order_code));

create unique index if not exists diagnostics_bookings_reference_key
  on public.diagnostics_bookings (upper(reference));

-- ---------------------------------------------------------------------------
-- Public read-only catalogue
-- ---------------------------------------------------------------------------
grant select on public.business_products to anonymous;
grant select on public.diagnostics_branches to anonymous;
grant select on public.diagnostics_tests to anonymous;
grant select on public.site_content to anonymous;

drop policy if exists business_products_public_read on public.business_products;
create policy business_products_public_read
  on public.business_products
  for select
  to anonymous, authenticated
  using (is_active = true);

drop policy if exists diagnostics_branches_public_read on public.diagnostics_branches;
create policy diagnostics_branches_public_read
  on public.diagnostics_branches
  for select
  to anonymous, authenticated
  using (is_active = true);

drop policy if exists diagnostics_tests_public_read on public.diagnostics_tests;
create policy diagnostics_tests_public_read
  on public.diagnostics_tests
  for select
  to anonymous, authenticated
  using (is_active = true);

drop policy if exists site_content_public_read on public.site_content;
create policy site_content_public_read
  on public.site_content
  for select
  to anonymous, authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Signed-in customers can read their own orders and bookings
-- ---------------------------------------------------------------------------
drop policy if exists business_orders_customer_read on public.business_orders;
create policy business_orders_customer_read
  on public.business_orders
  for select
  to authenticated
  using (
    user_id is not null
    and user_id = nullif(public.request_jwt_claims() ->> 'sub', '')
  );

drop policy if exists diagnostics_bookings_customer_read on public.diagnostics_bookings;
create policy diagnostics_bookings_customer_read
  on public.diagnostics_bookings
  for select
  to authenticated
  using (
    user_id is not null
    and user_id = nullif(public.request_jwt_claims() ->> 'sub', '')
  );

-- ---------------------------------------------------------------------------
-- Create an online order from the pharmacy / retail / wholesale storefront
-- ---------------------------------------------------------------------------
create or replace function public.create_public_order(
  channel text,
  customer_name text,
  customer_phone text default '',
  customer_email text default '',
  organization_name text default '',
  delivery_address text default '',
  delivery_city text default '',
  notes text default '',
  items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel text := lower(btrim(coalesce(channel, '')));
  v_name text := btrim(coalesce(customer_name, ''));
  v_phone text := btrim(coalesce(customer_phone, ''));
  v_email text := lower(btrim(coalesce(customer_email, '')));
  v_org text := btrim(coalesce(organization_name, ''));
  v_addr text := btrim(coalesce(delivery_address, ''));
  v_city text := btrim(coalesce(delivery_city, ''));
  v_notes text := btrim(coalesce(notes, ''));
  v_user text;
  v_item jsonb;
  v_product public.business_products%rowtype;
  v_qty integer;
  v_total numeric(12, 2) := 0;
  v_summary text := '';
  v_count integer := 0;
  v_code text;
  v_order_id uuid;
begin
  if v_channel = 'retail_pharmacy' then
    v_channel := 'retail';
  end if;
  if v_channel not in ('pharmacy', 'retail', 'wholesale') then
    raise exception 'Choose a valid store.' using errcode = '22023';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Enter your full name.' using errcode = '22023';
  end if;
  if char_length(v_phone) < 7 or char_length(v_phone) > 30 then
    raise exception 'Enter a valid phone number.' using errcode = '22023';
  end if;
  if v_email <> '' and (
    char_length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if items is null or jsonb_typeof(items) <> 'array' then
    raise exception 'Your order has no items.' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Your order contains an invalid item.' using errcode = '22023';
    end if;
    begin
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      v_qty := 0;
    end;
    if v_qty is null or v_qty < 1 or v_qty > 999 then
      raise exception 'Each item quantity must be between 1 and 999.' using errcode = '22023';
    end if;

    select * into v_product
    from public.business_products
    where id::text = coalesce(v_item ->> 'product_id', v_item ->> 'id', '')
      and business = v_channel
      and is_active = true
    limit 1;
    if not found then
      raise exception 'A product in your cart is no longer available. Refresh the page and try again.'
        using errcode = '22023';
    end if;

    v_count := v_count + 1;
    if v_count > 100 then
      raise exception 'Your order has too many different items.' using errcode = '22023';
    end if;
    v_total := v_total + (v_product.price * v_qty);
    v_summary := v_summary || case when v_summary = '' then '' else ', ' end
      || v_qty || ' x ' || v_product.name;
  end loop;

  if v_count = 0 then
    raise exception 'Your order has no items.' using errcode = '22023';
  end if;

  v_user := nullif(public.request_jwt_claims() ->> 'sub', '');
  if v_user = 'anonymous' then
    v_user := null;
  end if;

  v_code := 'MKT-' || to_char(now(), 'YYYYMMDD') || '-'
    || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  v_notes := concat_ws(E'\n', nullif(v_notes, ''),
    case when v_org <> '' then 'Organization: ' || v_org end,
    case when v_addr <> '' then 'Delivery address: ' || v_addr end,
    case when v_city <> '' then 'City/Town: ' || v_city end);
  v_notes := left(v_notes, 1000);

  insert into public.business_orders (
    order_code, channel, customer_name, customer_phone, customer_email,
    items_summary, total_amount, status, payment_status, branch, notes, user_id
  ) values (
    v_code, v_channel, v_name, left(v_phone, 30), left(v_email, 254),
    left(v_summary, 1000), v_total, 'pending', 'unpaid',
    case when v_channel = 'wholesale' then 'Wholesale desk' else 'Online store' end,
    v_notes, v_user
  )
  returning id into v_order_id;

  return jsonb_build_object(
    'reference', v_code,
    'order_id', v_order_id,
    'total', v_total,
    'status', 'pending'
  );
end;
$$;

grant execute on function public.create_public_order(
  text, text, text, text, text, text, text, text, jsonb
) to anonymous, authenticated;

-- Look up an order by reference plus the phone/email used at checkout.
create or replace function public.lookup_public_order(
  reference text,
  contact text
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reference', o.order_code,
    'channel', o.channel,
    'status', o.status,
    'payment_status', o.payment_status,
    'items_summary', o.items_summary,
    'total_amount', o.total_amount,
    'branch', o.branch,
    'notes', o.notes,
    'created_at', o.created_at
  )
  from public.business_orders o
  where upper(o.order_code) = upper(btrim(coalesce(reference, '')))
    and (
      lower(btrim(coalesce(contact, ''))) = lower(btrim(o.customer_phone))
      or (
        o.customer_email <> ''
        and lower(btrim(coalesce(contact, ''))) = lower(btrim(o.customer_email))
      )
    )
  limit 1;
$$;

grant execute on function public.lookup_public_order(text, text)
  to anonymous, authenticated;

-- ---------------------------------------------------------------------------
-- Create a diagnostics booking from the public diagnostics page
-- ---------------------------------------------------------------------------
create or replace function public.create_public_booking(
  patient_name text,
  test_name text,
  patient_phone text default '',
  patient_email text default '',
  branch text default '',
  appointment_date date default null,
  appointment_time text default '',
  collection_type text default 'branch',
  collection_address text default '',
  notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(patient_name, ''));
  v_phone text := btrim(coalesce(patient_phone, ''));
  v_email text := lower(btrim(coalesce(patient_email, '')));
  v_test text := btrim(coalesce(test_name, ''));
  v_branch text := btrim(coalesce(branch, ''));
  v_time text := btrim(coalesce(appointment_time, ''));
  v_collection text := lower(btrim(coalesce(collection_type, 'branch')));
  v_address text := btrim(coalesce(collection_address, ''));
  v_notes text := btrim(coalesce(notes, ''));
  v_user text;
  v_reference text;
  v_booking_id uuid;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Enter the patient''s full name.' using errcode = '22023';
  end if;
  if char_length(v_phone) < 7 or char_length(v_phone) > 30 then
    raise exception 'Enter a valid phone number.' using errcode = '22023';
  end if;
  if v_email <> '' and (
    char_length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if char_length(v_test) < 2 or char_length(v_test) > 140 then
    raise exception 'Choose a diagnostic test.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.diagnostics_tests
    where name = v_test and is_active = true
  ) and v_test not in ('Free Home Sample Collection', 'Home Sample Collection') then
    raise exception 'Choose an available diagnostic test.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.diagnostics_branches
    where name = v_branch and is_active = true
  ) then
    raise exception 'Choose an available diagnostics branch.' using errcode = '22023';
  end if;
  if appointment_date is null then
    raise exception 'Choose an appointment date.' using errcode = '22023';
  end if;
  if appointment_date < current_date then
    raise exception 'Choose a date from today onward.' using errcode = '22023';
  end if;
  if v_collection not in ('branch', 'home') then
    raise exception 'Choose a valid collection option.' using errcode = '22023';
  end if;
  if v_collection = 'home' and char_length(v_address) < 3 then
    raise exception 'Enter the home collection address.' using errcode = '22023';
  end if;

  v_user := nullif(public.request_jwt_claims() ->> 'sub', '');
  if v_user = 'anonymous' then
    v_user := null;
  end if;

  v_reference := 'MDG-' || to_char(now(), 'YYYY') || '-'
    || upper(substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 32));

  v_notes := concat_ws(E'\n', nullif(v_notes, ''),
    case when v_time <> '' then 'Time slot: ' || v_time end,
    case when v_collection = 'home' then 'Home collection: ' || v_address end);
  v_notes := left(v_notes, 1000);

  insert into public.diagnostics_bookings (
    reference, patient_name, phone, email, test_name, branch,
    appointment_date, appointment_time, collection_type, collection_address,
    status, notes, user_id
  ) values (
    v_reference, v_name, left(v_phone, 30), left(v_email, 254), v_test, v_branch,
    appointment_date, left(v_time, 60), v_collection, left(v_address, 250),
    'pending', v_notes, v_user
  )
  returning id into v_booking_id;

  return jsonb_build_object(
    'reference', v_reference,
    'booking_id', v_booking_id,
    'status', 'pending',
    'test_name', v_test,
    'branch', v_branch,
    'appointment_date', appointment_date,
    'appointment_time', v_time,
    'collection_type', v_collection,
    'collection_address', v_address
  );
end;
$$;

grant execute on function public.create_public_booking(
  text, text, text, text, text, date, text, text, text, text
) to anonymous, authenticated;

-- Look up a booking status by its private reference code.
create or replace function public.lookup_public_booking(reference text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reference', b.reference,
    'status', b.status,
    'test_name', b.test_name,
    'branch', b.branch,
    'appointment_date', b.appointment_date,
    'appointment_time', b.appointment_time,
    'collection_type', b.collection_type,
    'collection_address', b.collection_address,
    'notes', b.notes,
    'created_at', b.created_at
  )
  from public.diagnostics_bookings b
  where upper(b.reference) = upper(btrim(coalesce(reference, '')))
  limit 1;
$$;

grant execute on function public.lookup_public_booking(text)
  to anonymous, authenticated;
