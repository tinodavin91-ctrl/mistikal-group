# Mistikal Group

Static website published on GitHub Pages with a live Neon Postgres backend. Customers and patients use the public storefront, diagnostics booking, account, and order pages; authorised owners use the admin dashboard and the owner-only business workspaces.

## Architecture

- **Neon Postgres** stores customer accounts, storefront catalogue, orders, diagnostics tests/branches/bookings, site content, and owner admin data.
- **Neon Auth** handles email/password customer sign-up and sign-in, including anonymous Data API tokens for public storefront reads.
- **Neon Data API** is the only database endpoint called by the browser. The browser never receives the database password or connection string.
- `diagnostics-config.js` exposes only public client endpoints in `window.MISTIKAL_NEON_CONFIG` (`authUrl` and `dataApiUrl`).
- `storefront-api.mjs` wraps anonymous/signed-in storefront reads and the public order and booking RPCs. Signed-in sessions are preferred so created rows receive `user_id`.
- `site-content.mjs` loads `site_content` rows into elements marked with `data-site-content`.

## Neon schema files

Apply these SQL files in order on the Neon production branch (SQL Editor or `psql`):

1. `neon/001_customer_accounts.sql` — `customer_profiles`, `customer_addresses`, triggers, and limits.
2. `neon/002_data_api_policies.sql` — baseline customer RLS policies.
3. `neon/003_admin_dashboard.sql` — owner-only admin tables (`business_products`, `business_orders`, `diagnostics_tests`, `diagnostics_branches`, `diagnostics_bookings`, `site_content`) and the `admin_customers` view.
4. `neon/004_add_second_owner.sql` — adds `tinodavin91@gmail.com` if starting from an older `003`.
5. `neon/005_fix_data_api_rls.sql` — direct JWT-claim RLS helper (`public.request_jwt_claims()` / `public.is_owner_admin()`).
6. `neon/006_storefront_backend.sql` — anonymous catalogue reads, customer `user_id` links, booking detail columns, and the storefront RPCs. Safe to re-run.

Owner emails are `ntiriaddoemmanuel@gmail.com` and `tinodavin91@gmail.com`.

## Neon setup

1. In the Neon project, enable **Managed Better Auth** with **Sign-in with Email** enabled.
2. Enable the **Data API** for the production branch with Neon Auth as the JWT provider and public schema access granted.
3. In **Auth -> Configuration -> Domains**, add the site origin (for example `https://tinodavin91-ctrl.github.io`). Requests from unlisted origins are rejected with `INVALID_ORIGIN`.
4. Copy the Auth URL (ending in `/auth`) and Data API URL (ending in `/rest/v1`) into `window.MISTIKAL_NEON_CONFIG` in `diagnostics-config.js`. These are public endpoints; never put a database password or service secret in client files.
5. In **Settings -> Better Auth**, leave **Verify at Sign-up** OFF if new accounts should sign in immediately. With Neon's shared email provider enabled, verification is a 6-digit code rather than a link and would need a code-entry step.
6. Run the schema files above. Admin-managed tables start empty; add real products, tests, branches, and site content from `admin.html`.

## Public storefront and customer flows

- **Public catalogue**: `retail.html`, `retail-pharmacy.html`, `wholesale.html`, and `diagnostics.html` read active rows from `business_products`, `diagnostics_tests`, and `diagnostics_branches` through the Data API. When Neon returns zero rows, pages show a clear empty state. Static preview catalogue content is used only as a fallback when the live backend is unreachable.
- **Orders**: `pharmacy-orders.js` and `storefront-api.mjs` submit orders through `create_public_order`, which validates items, calculates totals server-side from active products, and creates an order reference in the form `MKT-YYYYMMDD-XXXXXX`. Order lookup uses `lookup_public_order(reference, contact)`. `retail_pharmacy` is mapped to the database `retail` channel.
- **Diagnostics bookings**: `diagnostics-booking.mjs` loads live tests and branches, submits bookings through `create_public_booking` (branch visit or home collection), and lets customers look up a booking through `lookup_public_booking(reference)`. Reference format is `MDG-YYYY-<32 hex>`.
- **Prescriptions**: `prescription-pharmacy.html` keeps an email-draft fallback because there is no Neon file storage or prescriptions table.
- **Customer accounts**: `login.html`, `signup.html`, `account.html`, `account.mjs`, and `customer-account.mjs` handle profile, saved addresses, and signed-in order/booking history. Signed-in customers can read only their own `business_orders` and `diagnostics_bookings` rows through RLS. Owners are routed to `admin.html`; other customers go to `account.html`.

### Storefront RPC and RLS summary

- Anonymous tokens may read active rows from `business_products`, `diagnostics_tests`, and `diagnostics_branches`, plus `site_content`.
- Anonymous and authenticated callers may execute:
  - `create_public_order`
  - `lookup_public_order`
  - `create_public_booking`
  - `lookup_public_booking`
- Direct reads of `business_orders` and `diagnostics_bookings` are not public. Signed-in customers can read their own rows (`user_id` matches the JWT `sub`); owners can manage all rows through `public.is_owner_admin()` policies.
- `create_public_booking` accepts active catalogue tests plus the explicit home-collection exceptions `Free Home Sample Collection` and `Home Sample Collection`.

## Admin dashboard and business portals

- `admin.html` / `admin.mjs` is the owner-only admin dashboard for customers and their addresses, orders, products, diagnostics bookings/tests/branches, and website content. Access is enforced in Postgres by owner-only RLS, not only by page routing.
- `business/index.html` is the portal chooser. `business/pharmacy/index.html`, `business/retail/index.html`, and `provider-diagnostics.html` are owner-gated workspaces built on the same Neon tables. Each loads `business/portal-access.mjs`, which requires an owner sign-in before loading live data.
- Pharmacy workspace: live `business_orders` (`pharmacy` and `wholesale` channels) and `business_products` (`pharmacy` and `wholesale`), order status/notes updates, inventory price/stock updates, and settings in `site_content` keys `pharmacy.portal.settings` and `pharmacy.portal.online`.
- Retail workspace: live `business_orders` (`retail` channel), `business_products` (`retail`), `customer_profiles`, and `site_content`; supports product add/edit/delete, manual order creation, status/payment updates, store content, reports, and settings in `retail.portal.settings`.
- Diagnostics workspace: live `diagnostics_bookings`, `diagnostics_tests`, `diagnostics_branches`, `customer_profiles`, and `site_content`; supports dashboard counts, order and status management, manual booking entry, sample tracking and notes, patient directory, test catalogue, reports, and settings in `diagnostics.portal.settings`.

### Features not configured in the current schema

These areas intentionally show honest unavailable/empty states rather than fabricated data:

- Prescription records and prescription file uploads (no storage bucket or prescriptions table; email draft only).
- Clinical result entry, result verification/authorisation, released reports, and partner report uploads.
- Quality-control runs, reagent inventory, and lab analyser integrations.
- Retail suppliers, staff accounts, branch management, and POS.
- Separate non-owner business accounts. Business dashboards are currently owner-only workspaces over the shared admin tables.

## Development and tests

- Keep secrets out of the repository. `.env` is ignored and is only for local administrative scripts; never commit `DATABASE_URL` or expose it in browser code.
- Run policy unit tests with:
  ```sh
  node --test tests/*.test.mjs
  ```
- The `supabase/` folder contains legacy policy helper modules and is not used for live database access; the production backend is Neon (`neon/` and `diagnostics-config.js`).
