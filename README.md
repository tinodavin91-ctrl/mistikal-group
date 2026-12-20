# Mistikal Group

Static website published on GitHub Pages with a live Neon Postgres backend. Customers and patients use the public storefront, diagnostics booking, account, and order pages; approved staff use the role-scoped staff workspace (`staff.html`); authorised owners use the prime admin dashboard (`admin.html`) and the owner-only business workspaces.

## Architecture

- **Neon Postgres** stores customer accounts, storefront catalogue, orders, diagnostics tests/branches/bookings, site content, and owner admin data.
- **Neon Auth** handles email/password customer sign-up and sign-in, including anonymous Data API tokens for public storefront reads.
- **Neon Data API** is the only database endpoint called by the browser. The browser never receives the database password or connection string.
- `diagnostics-config.js` exposes only public client endpoints in `window.MISTIKAL_NEON_CONFIG` (`authUrl` and `dataApiUrl`).
- `storefront-api.mjs` wraps anonymous/signed-in storefront reads and the public order and booking RPCs. Signed-in sessions are preferred so created rows receive `user_id`.
- `site-content.mjs` loads `site_content` rows into elements marked with `data-site-content`.
- `site-tracking.mjs` records lightweight public page views (path, title, referrer, and a per-tab session id) through the `track_public_page_view` RPC. Auth pages record sign-in/sign-up/sign-out events through `track_member_event`.

## Neon schema files

Apply these SQL files in order on the Neon production branch (SQL Editor or `psql`):

1. `neon/001_customer_accounts.sql` — `customer_profiles`, `customer_addresses`, triggers, and limits.
2. `neon/002_data_api_policies.sql` — baseline customer RLS policies.
3. `neon/003_admin_dashboard.sql` — owner-only admin tables (`business_products`, `business_orders`, `diagnostics_tests`, `diagnostics_branches`, `diagnostics_bookings`, `site_content`) and the `admin_customers` view.
4. `neon/004_add_second_owner.sql` — adds `tinodavin91@gmail.com` if starting from an older `003`.
5. `neon/005_fix_data_api_rls.sql` — direct JWT-claim RLS helper (`public.request_jwt_claims()` / `public.is_owner_admin()`).
6. `neon/006_storefront_backend.sql` — anonymous catalogue reads, customer `user_id` links, booking detail columns, and the storefront RPCs. Safe to re-run.
7. `neon/007_website_activity.sql` — `activity_log` and `page_views` tables, owner-only read RLS, change triggers, `track_public_page_view`, `track_member_event`, and `get_activity_summary`. Safe to re-run.
8. `neon/008_staff_portal.sql` — `staff_members` directory, `is_staff_member()` RLS helper, owner-only staff management policies, baseline staff policies for operational tables, and staff change activity logging. Safe to re-run.
9. `neon/009_staff_scoped_controls.sql` — role/area-scoped staff `SELECT` and write RLS policies for orders, products, and diagnostics (run after `008`; safe to re-run).

Owner emails are `ntiriaddoemmanuel@gmail.com` and `tinodavin91@gmail.com`.

## Neon setup

1. In the Neon project, enable **Managed Better Auth** with **Sign-in with Email** enabled.
2. Enable the **Data API** for the production branch with Neon Auth as the JWT provider and public schema access granted.
3. In **Auth -> Configuration -> Domains**, add the site origin (for example `https://tinodavin91-ctrl.github.io`). Requests from unlisted origins are rejected with `INVALID_ORIGIN`.
4. Copy the Auth URL (ending in `/auth`) and Data API URL (ending in `/rest/v1`) into `window.MISTIKAL_NEON_CONFIG` in `diagnostics-config.js`. These are public endpoints; never put a database password or service secret in client files.
5. In **Settings -> Better Auth**, leave **Verify at Sign-up** OFF if new accounts should sign in immediately. With Neon's shared email provider enabled, verification is a 6-digit code rather than a link and would need a code-entry step.
6. Run the schema files above. Admin-managed tables start empty; add real products, tests, branches, and site content from the prime admin dashboard at `admin.html`.

## Public storefront and customer flows

- **Public catalogue**: `retail.html`, `retail-pharmacy.html`, `wholesale.html`, and `diagnostics.html` read active rows from `business_products`, `diagnostics_tests`, and `diagnostics_branches` through the Data API. When Neon returns zero rows, pages show a clear empty state. Static preview catalogue content is used only as a fallback when the live backend is unreachable.
- **Orders**: `pharmacy-orders.js` and `storefront-api.mjs` submit orders through `create_public_order`, which validates items, calculates totals server-side from active products, and creates an order reference in the form `MKT-YYYYMMDD-XXXXXX`. Order lookup uses `lookup_public_order(reference, contact)`. `retail_pharmacy` is mapped to the database `retail` channel.
- **Diagnostics bookings**: `diagnostics-booking.mjs` loads live tests and branches, submits bookings through `create_public_booking` (branch visit or home collection), and lets customers look up a booking through `lookup_public_booking(reference)`. Reference format is `MDG-YYYY-<32 hex>`.
- **Prescriptions**: `prescription-pharmacy.html` keeps an email-draft fallback because there is no Neon file storage or prescriptions table.
- **Customer accounts**: `login.html`, `signup.html`, `account.html`, `account.mjs`, and `customer-account.mjs` handle profile, saved addresses, and signed-in order/booking history. Signed-in customers can read only their own `business_orders` and `diagnostics_bookings` rows through RLS. Owners are routed to `admin.html` (prime admin); approved staff who tick **Are you a staff?** at sign-in or sign-up are routed to `staff.html` (scoped staff workspace); other customers go to `account.html`.

### Storefront RPC and RLS summary

- Anonymous tokens may read active rows from `business_products`, `diagnostics_tests`, and `diagnostics_branches`, plus `site_content`.
- Anonymous and authenticated callers may execute:
  - `create_public_order`
  - `lookup_public_order`
  - `create_public_booking`
  - `lookup_public_booking`
- Direct reads of `business_orders` and `diagnostics_bookings` are not public. Signed-in customers can read their own rows (`user_id` matches the JWT `sub`); owners can manage all rows through `public.is_owner_admin()` policies.
- `create_public_booking` accepts active catalogue tests plus the explicit home-collection exceptions `Free Home Sample Collection` and `Home Sample Collection`.

## Website activity tracking

- **Public page views**: every public HTML page loads `site-tracking.mjs`, which calls `track_public_page_view(p_page_path, p_page_title, p_referrer, p_session_id)` once per page load. Only path, page title, referrer, and a random per-tab session id are stored; no IP address, device fingerprint, or personal profile is captured. Owner-only pages (`admin.html`, `staff.html`, `provider-diagnostics.html`, and `business/`) are excluded from public page-view counts.
- **Transactional and admin events**: database triggers write to `activity_log` for inserts, updates, and deletes on `business_orders`, `diagnostics_bookings`, `business_products`, `diagnostics_tests`, `diagnostics_branches`, `site_content`, `customer_profiles`, and `customer_addresses`. Events capture order/booking status and payment changes, price/stock/visibility changes, content edits, and customer profile/address changes, with actor type (`owner`, `customer`, `guest`, or `system`).
- **Account events**: `auth-pages.mjs`, `gateway-signup.mjs`, and sign-out flows call `track_member_event` to log `member_signed_in`, `member_signed_up`, and `member_signed_out` events for signed-in customers and owners.
- **Prime admin dashboard**: `admin.html` sidebar views are **Overview**, **Operations**, **Subsidiaries**, **Performance**, **Activity**, **Patients**, **Orders**, **Products**, **Diagnostics**, **Site Content**, **Staff Directory**, and **Settings**. **Operations** shows open orders (with inline status updates), the diagnostics queue, low-stock products, and quick-create actions. **Subsidiaries** shows per-business-line product, stock, order, value, test, branch, and booking metrics with links to manage each line. **Performance** shows the Group Performance chart plus channel, order-status, and booking-status breakdowns. **Staff Directory** manages approved staff accounts and roles. **Settings** shows owner account, data/setup status, deploy version, refresh/reload controls, shortcuts, and public page links. The **Activity** view adds live visitors (last 5 minutes), page views today/7 days/all-time, events/orders/bookings today, top pages, traffic sources, a searchable/filterable activity log, and recent page views; it auto-refreshes every 30 seconds while visible. The Overview view shows the owner operations dashboard (greeting banner, subsidiaries/orders/bookings/revenue KPIs, Group Performance chart, Subsidiaries Overview, recent orders, diagnostics, newest patients, and the latest activity feed).
- **Security**: `activity_log` and `page_views` have RLS enabled with owner-only `SELECT` policies. The browser cannot insert directly into either table. Public callers may only execute `track_public_page_view`; signed-in callers may only execute `track_member_event`; `get_activity_summary` raises an exception for non-owner accounts. After applying schema changes, click **Refresh schema cache** on the Neon **Postgres database -> Data API** page (or run `neon data-api refresh-schema --database neondb`) so new tables and RPCs are exposed immediately. The dashboard falls back to recent-row metrics if the summary RPC is not yet cached.
- **Retention**: events and page views accumulate until deleted manually in the Neon SQL Editor; no automatic pruning is configured.

## Staff workspace and prime admin

- **Prime admin (owners)**: `admin.html` / `admin.mjs` / `admin.css` + `prime-admin.css` is the full owner dashboard styled like the Mistikal operations dashboard (navy sidebar, white top bar, hero banner, KPI cards, Group Performance chart, Subsidiaries Overview) while keeping website activity, customers and their addresses, orders, products, diagnostics bookings/tests/branches, website content, and approved staff accounts. Access checks the owner allow-list and is enforced in Postgres by owner-only RLS. Non-owner visitors are redirected (approved staff to `staff.html`, everyone else to `account.html`).
- **Scoped staff workspace**: `staff.html` reuses `admin.mjs` and `admin.css` with `data-admin-mode="staff"`, plus `staff-workspace.css` for a staff-branded blue/navy/white theme (no Prime Admin branding or gold accents). It is only for active `staff_members` accounts; non-staff accounts are sent to `account.html`. Owners who open `staff.html` directly are never bounced to `admin.html`; instead the page stays open in a clearly labelled **Owner preview** mode with full manager scope and a link back to Prime Admin. The workspace hides owner-only navigation (Operations, Subsidiaries, Performance, Staff Directory, Settings, Activity, Patients, Site Content) and only loads and shows the views allowed for the signed-in staff role.
- **Staff sign-in**: `login.html`, `signup.html`, and the business portal gate include an **Are you a staff?** checkbox. Owners always route to `admin.html`. When the checkbox is ticked, sign-in verifies an active `staff_members` row through the Data API before routing to `staff.html`; ordinary customers continue to `account.html`. Public navigation/footer **Staff** links are hidden by default and revealed dynamically by `staff-link.mjs` only after a verified owner or approved active staff session is confirmed. If `login.html` is opened while already signed in, it shows who is signed in with an explicit **Open Prime Admin / Open Staff Workspace / Open My Account** button and a **Sign out** action instead of silently redirecting.
- **Role/area scopes** (`staff-access.mjs`, mirrored by RLS in `neon/009_staff_scoped_controls.sql`):
  - `manager` — read/write orders, products, and diagnostics (all channels).
  - `operations` — read/write orders and products (all channels); no diagnostics access.
  - `pharmacist` — read/write `pharmacy` orders and products only; no diagnostics access.
  - `retail` — read/write `retail` orders and products only; no diagnostics access.
  - `laboratory` — read/write diagnostics bookings, tests, and branches only; no orders or products workspace access.
  - `support` — read-only operational views; no writes.
- **Staff accounts**: `public.staff_members` stores `email` (unique, case-insensitive), `full_name`, `role`, `department`, `phone`, `status`, `notes`, `created_by`, and timestamps. Roles are `manager`, `pharmacist`, `laboratory`, `retail`, `operations`, and `support`; status is `active` or `inactive`. Owners manage these records from **Prime Admin -> Staff Directory** in `admin.html` (add, edit, search/filter, change status, delete). An approved staff member still needs their own Neon Auth account with the same email to sign in.
- **RLS enforcement**: `public.is_staff_member()` and `public.current_staff_role()` are `SECURITY DEFINER` helpers driven by the verified JWT email claim. Owners keep full CRUD on all admin tables via `is_owner_admin()`. Active staff can read the staff directory; `009_staff_scoped_controls.sql` replaces the broad staff reads from `008` with role-scoped `SELECT` policies and adds scoped write policies on `business_orders`, `business_products`, `diagnostics_bookings`, `diagnostics_tests`, and `diagnostics_branches`. Staff gain no new policies for customer profiles/addresses, activity, page views, site content, or `staff_members` writes; those remain owner-only apart from existing customer self-service and public storefront reads. Active catalogue products, tests, and branches remain publicly readable as storefront data, so staff scoping governs private rows (orders, bookings, inactive/hidden records) and every staff write. Changing a staff record to `inactive` or deleting it blocks access on the next request.
- **Live data**: both dashboards read rows directly from the Data API and derive metrics from real records only. Empty states or zero totals are shown when there are no orders, bookings, products, tests, or branches; no figures are fabricated. If reads return `PGRST205` after deploying `008_staff_portal.sql` or `009_staff_scoped_controls.sql`, click **Refresh schema cache** on the Neon **Postgres database -> Data API** page.
- **Activity**: inserts, updates, and deletes on `staff_members` are logged to `activity_log` as system category events and appear in the owner Activity view. Owner-only operational changes are also attributed through their triggers.

## Fan-made animated short

- `final-act/index.html` is a self-contained 3:50 3D animated cut of the pasted *Our Final Act: A Stranger Things Story* screenplay: 16 scenes staged on a CSS 3D perspective rig with depth layers, camera orbit/dolly and pointer parallax, a chapter drawer, timeline scrubbing, captions/subtitles, a procedural Web Audio synth score with per-scene sound effects and ambience beds, and replay. It is labelled as an unofficial fan work and is not affiliated with Netflix or the creators of *Stranger Things*.
- `final-act/film.css` holds the cinema frame, 3D stage, depth choreography, and scene keyframes; `final-act/film.js` drives playback, seeking, subtitles (`--at` / `--len`), the chapter drawer, C4 countdown, keyboard shortcuts, the 3D camera rig, and the generated score/SFX cue sheet. No external media or API is required.
- Controls: **Space** play/pause, **←/→** seek 5 seconds, **Home/End** jump to start/end, **M** mute, **F** fullscreen, **C** chapters, **Esc** close chapters; the footer has prev/play/next, a draggable timeline, and chapter chips. Motion respects `prefers-reduced-motion`.

## Admin back office and business portals

- `admin.html` is the owner-only prime admin dashboard; `staff.html` is the role-scoped staff workspace. Both share `admin.mjs` and `admin.css`; `prime-admin.css` styles the owner operations dashboard and `staff-workspace.css` gives the staff workspace its staff-branded blue/white theme. Access is enforced in Postgres by RLS, not only by page routing.
- Local module script tags, local `.mjs`/`.js` imports, and stylesheet links carry a `?v=20261220a` cache-busting token (also `ASSET_VERSION` in `owner-access.mjs`), and `versionedUrl()` adds it to post-auth/dashboard navigations so GitHub Pages cannot serve stale auth/routing modules or pages after a deploy. Every HTML page also embeds a small deploy guard that compares itself against `version.json`, reloads bfcache-restored copies, and tags internal `.html` links with `?v=`. When changing auth, routing, or dashboard behavior, bump the token in `owner-access.mjs`, `version.json`, all HTML `?v=` references, and the `pageVersion` value inside each page's inline guard; `tests/deploy-version.test.mjs` verifies they all match.
- `business/index.html` is the portal chooser. `business/pharmacy/index.html`, `business/retail/index.html`, and `provider-diagnostics.html` are owner-gated workspaces built on the same Neon tables. Each loads `business/portal-access.mjs`, which requires an owner sign-in before loading live data; approved staff accounts are redirected to their scoped workspace (`staff.html`) instead of being granted business portal access.
- Pharmacy workspace: live `business_orders` (`pharmacy` and `wholesale` channels) and `business_products` (`pharmacy` and `wholesale`), order status/notes updates, inventory price/stock updates, and settings in `site_content` keys `pharmacy.portal.settings` and `pharmacy.portal.online`.
- Retail workspace: live `business_orders` (`retail` channel), `business_products` (`retail`), `customer_profiles`, and `site_content`; supports product add/edit/delete, manual order creation, status/payment updates, store content, reports, and settings in `retail.portal.settings`.
- Diagnostics workspace: live `diagnostics_bookings`, `diagnostics_tests`, `diagnostics_branches`, `customer_profiles`, and `site_content`; supports dashboard counts, order and status management, manual booking entry, sample tracking and notes, patient directory, test catalogue, reports, and settings in `diagnostics.portal.settings`.

### Features not configured in the current schema

These areas intentionally show honest unavailable/empty states rather than fabricated data:

- Prescription records and prescription file uploads (no storage bucket or prescriptions table; email draft only).
- Clinical result entry, result verification/authorisation, released reports, and partner report uploads.
- Quality-control runs, reagent inventory, and lab analyser integrations.
- Retail suppliers, shifts/rosters, and POS. Staff accounts now have role/area-scoped access to orders, products, and diagnostics through `staff.html` and `009_staff_scoped_controls.sql`.
- Separate non-owner business accounts. Business dashboards are currently owner-only workspaces over the shared admin tables.

## Development and tests

- Keep secrets out of the repository. `.env` is ignored and is only for local administrative scripts; never commit `DATABASE_URL` or expose it in browser code.
- Run policy unit tests with:
  ```sh
  node --test tests/*.test.mjs
  ```
- The `supabase/` folder contains legacy policy helper modules and is not used for live database access; the production backend is Neon (`neon/` and `diagnostics-config.js`).
