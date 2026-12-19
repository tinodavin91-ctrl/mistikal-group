-- Website activity tracking for the owner admin dashboard.
-- Run in the Neon SQL Editor on the production branch after 001-006.
-- Safe to run more than once.
--
-- Records storefront, customer, portal and admin changes in activity_log via
-- triggers, and public page visits in page_views via track_public_page_view().
-- Both tables are readable only by owner accounts through RLS.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  category text not null default 'system'
    check (category in ('orders', 'bookings', 'products', 'tests', 'branches', 'content', 'customers', 'system')),
  action text not null check (char_length(btrim(action)) between 2 and 80),
  summary text not null default '' check (char_length(summary) <= 1000),
  entity_type text not null default '' check (char_length(entity_type) <= 60),
  entity_id text not null default '' check (char_length(entity_id) <= 200),
  actor_type text not null default 'system'
    check (actor_type in ('guest', 'customer', 'owner', 'system')),
  actor_email text not null default '' check (char_length(actor_email) <= 254),
  actor_user_id text not null default '' check (char_length(actor_user_id) <= 255),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists activity_log_created_idx
  on public.activity_log (created_at desc);

create index if not exists activity_log_category_created_idx
  on public.activity_log (category, created_at desc);

create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  page_path text not null check (char_length(page_path) between 1 and 200),
  page_title text not null default '' check (char_length(page_title) <= 160),
  referrer text not null default '' check (char_length(referrer) <= 200),
  session_id text not null default '' check (char_length(session_id) <= 64)
);

create index if not exists page_views_created_idx
  on public.page_views (created_at desc);

create index if not exists page_views_path_created_idx
  on public.page_views (page_path, created_at desc);

-- ---------------------------------------------------------------------------
-- Owner-only read access. Writes happen through SECURITY DEFINER triggers/RPC.
-- ---------------------------------------------------------------------------
alter table public.activity_log enable row level security;
alter table public.page_views enable row level security;

revoke all on public.activity_log from public, anonymous, authenticated;
revoke all on public.page_views from public, anonymous, authenticated;
grant select on public.activity_log to authenticated;
grant select on public.page_views to authenticated;

drop policy if exists activity_log_owner_read on public.activity_log;
create policy activity_log_owner_read
  on public.activity_log
  for select
  to authenticated
  using (public.is_owner_admin());

drop policy if exists page_views_owner_read on public.page_views;
create policy page_views_owner_read
  on public.page_views
  for select
  to authenticated
  using (public.is_owner_admin());

-- ---------------------------------------------------------------------------
-- Public page view tracking RPC
-- ---------------------------------------------------------------------------
create or replace function public.track_public_page_view(
  p_page_path text,
  p_page_title text default '',
  p_referrer text default '',
  p_session_id text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text := split_part(split_part(btrim(coalesce(p_page_path, '')), '?', 1), '#', 1);
  v_title text := btrim(coalesce(p_page_title, ''));
  v_referrer text := btrim(coalesce(p_referrer, ''));
  v_session text := btrim(coalesce(p_session_id, ''));
begin
  if v_path = '' or v_path not like '/%' or char_length(v_path) > 200 then
    return;
  end if;

  insert into public.page_views (page_path, page_title, referrer, session_id)
  values (
    left(v_path, 200),
    left(v_title, 160),
    left(v_referrer, 200),
    left(v_session, 64)
  );
end;
$$;

revoke all on function public.track_public_page_view(text, text, text, text)
  from public, anonymous, authenticated;
grant execute on function public.track_public_page_view(text, text, text, text)
  to anonymous, authenticated;

-- ---------------------------------------------------------------------------
-- Internal activity logger
-- ---------------------------------------------------------------------------
create or replace function public.record_activity_event(
  p_category text,
  p_action text,
  p_summary text,
  p_entity_type text,
  p_entity_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims jsonb := '{}'::jsonb;
  v_email text := '';
  v_sub text := '';
  v_actor_type text := 'system';
begin
  begin
    v_claims := public.request_jwt_claims();
  exception when others then
    v_claims := '{}'::jsonb;
  end;

  v_email := lower(btrim(coalesce(v_claims ->> 'email', '')));
  v_sub := btrim(coalesce(v_claims ->> 'sub', ''));

  if v_email in ('ntiriaddoemmanuel@gmail.com', 'tinodavin91@gmail.com') then
    v_actor_type := 'owner';
  elsif v_sub <> '' and v_sub <> 'anonymous' then
    v_actor_type := 'customer';
  elsif v_email <> '' then
    v_actor_type := 'customer';
  elsif v_sub = 'anonymous' then
    v_actor_type := 'guest';
  else
    v_actor_type := 'system';
  end if;

  begin
    insert into public.activity_log (
      category, action, summary, entity_type, entity_id,
      actor_type, actor_email, actor_user_id, metadata
    ) values (
      left(coalesce(p_category, 'system'), 30),
      left(coalesce(p_action, 'updated'), 80),
      left(coalesce(p_summary, 'Website activity'), 1000),
      left(coalesce(p_entity_type, ''), 60),
      left(coalesce(p_entity_id, ''), 200),
      v_actor_type,
      left(case when v_actor_type in ('owner', 'customer') then v_email else '' end, 254),
      left(case when v_actor_type in ('owner', 'customer') then v_sub else '' end, 255),
      coalesce(p_metadata, '{}'::jsonb)
    );
  exception when others then
    -- Tracking must never block the underlying storefront, booking or admin action.
    null;
  end;
end;
$$;

revoke all on function public.record_activity_event(text, text, text, text, text, jsonb)
  from public, anonymous, authenticated;

-- ---------------------------------------------------------------------------
-- Signed-in member events (sign in, sign up, sign out)
-- ---------------------------------------------------------------------------
create or replace function public.track_member_event(p_event text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims jsonb := '{}'::jsonb;
  v_email text := '';
  v_sub text := '';
  v_event text := lower(btrim(coalesce(p_event, '')));
  v_actor text := 'customer';
  v_action text;
  v_summary text;
begin
  if v_event not in ('signed_in', 'signed_up', 'signed_out') then
    return;
  end if;

  begin
    v_claims := public.request_jwt_claims();
  exception when others then
    return;
  end;

  v_email := lower(btrim(coalesce(v_claims ->> 'email', '')));
  v_sub := btrim(coalesce(v_claims ->> 'sub', ''));
  if v_sub = '' or v_sub = 'anonymous' then
    return;
  end if;

  if v_email in ('ntiriaddoemmanuel@gmail.com', 'tinodavin91@gmail.com') then
    v_actor := 'owner';
  end if;

  v_action := 'member_' || v_event;
  v_summary := case v_event
    when 'signed_in' then format('%s signed in', initcap(v_actor))
    when 'signed_up' then format('%s created an account', initcap(v_actor))
    else format('%s signed out', initcap(v_actor))
  end;

  begin
    insert into public.activity_log (
      category, action, summary, entity_type, entity_id,
      actor_type, actor_email, actor_user_id, metadata
    ) values (
      'system',
      v_action,
      v_summary,
      'member',
      left(v_sub, 200),
      v_actor,
      left(v_email, 254),
      left(v_sub, 255),
      jsonb_build_object('event', v_event)
    );
  exception when others then
    null;
  end;
end;
$$;

revoke all on function public.track_member_event(text)
  from public, anonymous, authenticated;
grant execute on function public.track_member_event(text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Owner dashboard summary (uses exact counts regardless of recent-row limits)
-- ---------------------------------------------------------------------------
create or replace function public.get_activity_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today timestamptz := date_trunc('day', now());
  v_week timestamptz := now() - interval '7 days';
  v_live timestamptz := now() - interval '5 minutes';
  v_top_pages jsonb;
begin
  if not public.is_owner_admin() then
    raise exception 'Owner access required.' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'page_path', t.page_path,
        'page_title', t.page_title,
        'views', t.views
      )
      order by t.views desc
    ),
    '[]'::jsonb
  )
  into v_top_pages
  from (
    select
      pv.page_path,
      coalesce(max(nullif(pv.page_title, '')), '') as page_title,
      count(*)::int as views
    from public.page_views pv
    where pv.created_at >= v_week
    group by pv.page_path
    order by count(*) desc
    limit 6
  ) t;

  return jsonb_build_object(
    'page_views_total', (select count(*) from public.page_views),
    'page_views_today', (select count(*) from public.page_views where created_at >= v_today),
    'page_views_7d', (select count(*) from public.page_views where created_at >= v_week),
    'visitors_today', (
      select count(distinct session_id) from public.page_views
      where created_at >= v_today and session_id <> ''
    ),
    'live_visitors', (
      select count(distinct session_id) from public.page_views
      where created_at >= v_live and session_id <> ''
    ),
    'activity_total', (select count(*) from public.activity_log),
    'activity_today', (select count(*) from public.activity_log where created_at >= v_today),
    'orders_today', (select count(*) from public.business_orders where created_at >= v_today),
    'bookings_today', (select count(*) from public.diagnostics_bookings where created_at >= v_today),
    'top_pages', v_top_pages
  );
end;
$$;

revoke all on function public.get_activity_summary()
  from public, anonymous, authenticated;
grant execute on function public.get_activity_summary()
  to authenticated;

-- ---------------------------------------------------------------------------
-- Table change triggers
-- ---------------------------------------------------------------------------
create or replace function public.log_website_table_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb;
  v_old jsonb;
  v_id text := '';
  v_entity text := tg_table_name;
  v_category text := 'system';
  v_action text := 'updated';
  v_summary text := 'Website record updated';
  v_metadata jsonb := '{}'::jsonb;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
  end if;

  if tg_table_name = 'business_orders' then
    v_category := 'orders';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'id', '');
      v_action := 'order_created';
      v_summary := format('New %s order %s from %s (GHS %s)',
        coalesce(v_new ->> 'channel', 'store'), coalesce(v_new ->> 'order_code', ''),
        coalesce(v_new ->> 'customer_name', 'Customer'), coalesce(v_new ->> 'total_amount', '0'));
      v_metadata := jsonb_build_object(
        'order_code', v_new ->> 'order_code',
        'channel', v_new ->> 'channel',
        'status', v_new ->> 'status',
        'total_amount', v_new ->> 'total_amount'
      );
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'id', '');
      v_metadata := jsonb_build_object(
        'order_code', v_new ->> 'order_code',
        'old_status', v_old ->> 'status',
        'new_status', v_new ->> 'status',
        'old_payment_status', v_old ->> 'payment_status',
        'new_payment_status', v_new ->> 'payment_status'
      );
      if coalesce(v_old ->> 'status', '') is distinct from coalesce(v_new ->> 'status', '') then
        v_action := 'order_status_changed';
        v_summary := format('Order %s status changed from %s to %s',
          coalesce(v_new ->> 'order_code', ''), coalesce(v_old ->> 'status', ''),
          coalesce(v_new ->> 'status', ''));
      elsif coalesce(v_old ->> 'payment_status', '') is distinct from coalesce(v_new ->> 'payment_status', '') then
        v_action := 'order_payment_changed';
        v_summary := format('Order %s payment changed from %s to %s',
          coalesce(v_new ->> 'order_code', ''), coalesce(v_old ->> 'payment_status', ''),
          coalesce(v_new ->> 'payment_status', ''));
      else
        v_action := 'order_updated';
        v_summary := format('Order %s for %s updated',
          coalesce(v_new ->> 'order_code', ''), coalesce(v_new ->> 'customer_name', 'Customer'));
      end if;
    else
      v_id := coalesce(v_old ->> 'id', '');
      v_action := 'order_deleted';
      v_summary := format('Order %s for %s was deleted',
        coalesce(v_old ->> 'order_code', ''), coalesce(v_old ->> 'customer_name', 'Customer'));
      v_metadata := jsonb_build_object('order_code', v_old ->> 'order_code', 'channel', v_old ->> 'channel');
    end if;

  elsif tg_table_name = 'diagnostics_bookings' then
    v_category := 'bookings';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'id', '');
      v_action := 'booking_created';
      v_summary := format('New booking %s for %s - %s (%s)',
        coalesce(v_new ->> 'reference', ''), coalesce(v_new ->> 'patient_name', 'Patient'),
        coalesce(v_new ->> 'test_name', 'Test'), coalesce(v_new ->> 'branch', 'No branch'));
      v_metadata := jsonb_build_object(
        'reference', v_new ->> 'reference',
        'test_name', v_new ->> 'test_name',
        'branch', v_new ->> 'branch',
        'status', v_new ->> 'status',
        'collection_type', v_new ->> 'collection_type'
      );
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'id', '');
      v_metadata := jsonb_build_object(
        'reference', v_new ->> 'reference',
        'old_status', v_old ->> 'status',
        'new_status', v_new ->> 'status'
      );
      if coalesce(v_old ->> 'status', '') is distinct from coalesce(v_new ->> 'status', '') then
        v_action := 'booking_status_changed';
        v_summary := format('Booking %s status changed from %s to %s',
          coalesce(v_new ->> 'reference', ''), coalesce(v_old ->> 'status', ''),
          coalesce(v_new ->> 'status', ''));
      else
        v_action := 'booking_updated';
        v_summary := format('Booking %s for %s updated',
          coalesce(v_new ->> 'reference', ''), coalesce(v_new ->> 'patient_name', 'Patient'));
      end if;
    else
      v_id := coalesce(v_old ->> 'id', '');
      v_action := 'booking_deleted';
      v_summary := format('Booking %s for %s was deleted',
        coalesce(v_old ->> 'reference', ''), coalesce(v_old ->> 'patient_name', 'Patient'));
      v_metadata := jsonb_build_object('reference', v_old ->> 'reference', 'branch', v_old ->> 'branch');
    end if;

  elsif tg_table_name = 'business_products' then
    v_category := 'products';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'id', '');
      v_action := 'product_created';
      v_summary := format('Product "%s" added to %s catalogue (GHS %s, stock %s)',
        coalesce(v_new ->> 'name', ''), coalesce(v_new ->> 'business', ''),
        coalesce(v_new ->> 'price', '0'), coalesce(v_new ->> 'stock', '0'));
      v_metadata := jsonb_build_object('name', v_new ->> 'name', 'business', v_new ->> 'business', 'price', v_new ->> 'price', 'stock', v_new ->> 'stock');
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'id', '');
      v_metadata := jsonb_build_object(
        'name', v_new ->> 'name',
        'old_price', v_old ->> 'price', 'new_price', v_new ->> 'price',
        'old_stock', v_old ->> 'stock', 'new_stock', v_new ->> 'stock',
        'is_active', v_new ->> 'is_active'
      );
      if coalesce(v_old ->> 'price', '') is distinct from coalesce(v_new ->> 'price', '') then
        v_action := 'product_price_changed';
        v_summary := format('Product "%s" price changed from GHS %s to GHS %s',
          coalesce(v_new ->> 'name', ''), coalesce(v_old ->> 'price', '0'), coalesce(v_new ->> 'price', '0'));
      elsif coalesce(v_old ->> 'stock', '') is distinct from coalesce(v_new ->> 'stock', '') then
        v_action := 'product_stock_changed';
        v_summary := format('Product "%s" stock changed from %s to %s',
          coalesce(v_new ->> 'name', ''), coalesce(v_old ->> 'stock', '0'), coalesce(v_new ->> 'stock', '0'));
      elsif coalesce(v_old ->> 'is_active', '') is distinct from coalesce(v_new ->> 'is_active', '') then
        v_action := 'product_visibility_changed';
        v_summary := format('Product "%s" is now %s',
          coalesce(v_new ->> 'name', ''),
          case when v_new ->> 'is_active' = 'true' then 'visible in catalogue' else 'hidden from catalogue' end);
      else
        v_action := 'product_updated';
        v_summary := format('Product "%s" updated', coalesce(v_new ->> 'name', ''));
      end if;
    else
      v_id := coalesce(v_old ->> 'id', '');
      v_action := 'product_deleted';
      v_summary := format('Product "%s" deleted', coalesce(v_old ->> 'name', ''));
      v_metadata := jsonb_build_object('name', v_old ->> 'name', 'business', v_old ->> 'business');
    end if;

  elsif tg_table_name = 'diagnostics_tests' then
    v_category := 'tests';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'id', '');
      v_action := 'test_created';
      v_summary := format('Diagnostic test "%s" added (%s, GHS %s)',
        coalesce(v_new ->> 'name', ''), coalesce(v_new ->> 'department', ''), coalesce(v_new ->> 'price', '0'));
      v_metadata := jsonb_build_object('name', v_new ->> 'name', 'code', v_new ->> 'code', 'department', v_new ->> 'department', 'price', v_new ->> 'price');
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'id', '');
      v_metadata := jsonb_build_object('name', v_new ->> 'name', 'department', v_new ->> 'department', 'is_active', v_new ->> 'is_active');
      if coalesce(v_old ->> 'price', '') is distinct from coalesce(v_new ->> 'price', '') then
        v_action := 'test_price_changed';
        v_summary := format('Diagnostic test "%s" price changed from GHS %s to GHS %s',
          coalesce(v_new ->> 'name', ''), coalesce(v_old ->> 'price', '0'), coalesce(v_new ->> 'price', '0'));
      elsif coalesce(v_old ->> 'is_active', '') is distinct from coalesce(v_new ->> 'is_active', '') then
        v_action := 'test_visibility_changed';
        v_summary := format('Diagnostic test "%s" is now %s',
          coalesce(v_new ->> 'name', ''),
          case when v_new ->> 'is_active' = 'true' then 'active' else 'inactive' end);
      else
        v_action := 'test_updated';
        v_summary := format('Diagnostic test "%s" updated', coalesce(v_new ->> 'name', ''));
      end if;
    else
      v_id := coalesce(v_old ->> 'id', '');
      v_action := 'test_deleted';
      v_summary := format('Diagnostic test "%s" deleted', coalesce(v_old ->> 'name', ''));
      v_metadata := jsonb_build_object('name', v_old ->> 'name', 'code', v_old ->> 'code');
    end if;

  elsif tg_table_name = 'diagnostics_branches' then
    v_category := 'branches';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'id', '');
      v_action := 'branch_created';
      v_summary := format('Diagnostics branch "%s" added (%s)',
        coalesce(v_new ->> 'name', ''), coalesce(v_new ->> 'city', ''));
      v_metadata := jsonb_build_object('name', v_new ->> 'name', 'city', v_new ->> 'city');
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'id', '');
      v_metadata := jsonb_build_object('name', v_new ->> 'name', 'city', v_new ->> 'city', 'is_active', v_new ->> 'is_active');
      if coalesce(v_old ->> 'is_active', '') is distinct from coalesce(v_new ->> 'is_active', '') then
        v_action := 'branch_visibility_changed';
        v_summary := format('Diagnostics branch "%s" is now %s',
          coalesce(v_new ->> 'name', ''),
          case when v_new ->> 'is_active' = 'true' then 'active' else 'inactive' end);
      else
        v_action := 'branch_updated';
        v_summary := format('Diagnostics branch "%s" updated', coalesce(v_new ->> 'name', ''));
      end if;
    else
      v_id := coalesce(v_old ->> 'id', '');
      v_action := 'branch_deleted';
      v_summary := format('Diagnostics branch "%s" deleted', coalesce(v_old ->> 'name', ''));
      v_metadata := jsonb_build_object('name', v_old ->> 'name', 'city', v_old ->> 'city');
    end if;

  elsif tg_table_name = 'site_content' then
    v_category := 'content';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'key', '');
      v_action := 'content_created';
      v_summary := format('Website content "%s" created for %s',
        coalesce(v_new ->> 'key', ''), coalesce(v_new ->> 'page', ''));
      v_metadata := jsonb_build_object('key', v_new ->> 'key', 'page', v_new ->> 'page');
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'key', '');
      v_action := 'content_updated';
      v_summary := format('Website content "%s" updated (%s)',
        coalesce(v_new ->> 'key', ''), coalesce(nullif(v_new ->> 'label', ''), v_new ->> 'page', ''));
      v_metadata := jsonb_build_object('key', v_new ->> 'key', 'page', v_new ->> 'page');
    else
      v_id := coalesce(v_old ->> 'key', '');
      v_action := 'content_deleted';
      v_summary := format('Website content "%s" deleted', coalesce(v_old ->> 'key', ''));
      v_metadata := jsonb_build_object('key', v_old ->> 'key', 'page', v_old ->> 'page');
    end if;

  elsif tg_table_name = 'customer_profiles' then
    v_category := 'customers';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'user_id', '');
      v_action := 'customer_profile_created';
      v_summary := format('New customer profile: %s', coalesce(v_new ->> 'full_name', 'Customer'));
      v_metadata := jsonb_build_object('full_name', v_new ->> 'full_name');
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'user_id', '');
      v_action := 'customer_profile_updated';
      v_summary := format('Customer profile updated: %s', coalesce(v_new ->> 'full_name', 'Customer'));
      v_metadata := jsonb_build_object('full_name', v_new ->> 'full_name');
    else
      v_id := coalesce(v_old ->> 'user_id', '');
      v_action := 'customer_profile_deleted';
      v_summary := format('Customer profile deleted: %s', coalesce(v_old ->> 'full_name', 'Customer'));
      v_metadata := jsonb_build_object('full_name', v_old ->> 'full_name');
    end if;

  elsif tg_table_name = 'customer_addresses' then
    v_category := 'customers';
    if tg_op = 'INSERT' then
      v_id := coalesce(v_new ->> 'id', '');
      v_action := 'address_added';
      v_summary := format('Saved address "%s" added (%s)',
        coalesce(v_new ->> 'label', 'Address'), coalesce(v_new ->> 'city', ''));
      v_metadata := jsonb_build_object('label', v_new ->> 'label', 'city', v_new ->> 'city', 'is_default', v_new ->> 'is_default');
    elsif tg_op = 'UPDATE' then
      v_id := coalesce(v_new ->> 'id', '');
      v_action := 'address_updated';
      v_summary := format('Saved address "%s" updated (%s)',
        coalesce(v_new ->> 'label', 'Address'), coalesce(v_new ->> 'city', ''));
      v_metadata := jsonb_build_object('label', v_new ->> 'label', 'city', v_new ->> 'city', 'is_default', v_new ->> 'is_default');
    else
      v_id := coalesce(v_old ->> 'id', '');
      v_action := 'address_removed';
      v_summary := format('Saved address "%s" removed (%s)',
        coalesce(v_old ->> 'label', 'Address'), coalesce(v_old ->> 'city', ''));
      v_metadata := jsonb_build_object('label', v_old ->> 'label', 'city', v_old ->> 'city');
    end if;
  end if;

  perform public.record_activity_event(v_category, v_action, v_summary, v_entity, v_id, v_metadata);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.log_website_table_activity() from public, anonymous, authenticated;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'business_orders',
    'diagnostics_bookings',
    'business_products',
    'diagnostics_tests',
    'diagnostics_branches',
    'site_content',
    'customer_profiles',
    'customer_addresses'
  ]
  loop
    execute format('drop trigger if exists %I_activity_log on public.%I', tbl, tbl);
    execute format(
      'create trigger %I_activity_log after insert or update or delete on public.%I for each row execute function public.log_website_table_activity()',
      tbl,
      tbl
    );
  end loop;
end $$;
