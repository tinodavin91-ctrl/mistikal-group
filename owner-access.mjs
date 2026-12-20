// Owner/staff access helpers shared by the account pages, gateway popup, and dashboards.
// The real data protection lives in Postgres RLS (see neon/003_admin_dashboard.sql,
// neon/004_add_second_owner.sql, and neon/009_staff_scoped_controls.sql); these
// helpers only control where the browser sends the user after authentication.
// Owners use the prime admin at admin.html; approved staff use staff.html.

export const ASSET_VERSION = "20261220a";

export const OWNER_EMAILS = Object.freeze([
  "ntiriaddoemmanuel@gmail.com",
  "tinodavin91@gmail.com",
]);

// Kept for existing imports/tests; use OWNER_EMAILS for the full owner list.
export const OWNER_EMAIL = OWNER_EMAILS[0];

export function normalizeAccountEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

export function isOwnerEmail(email) {
  const normalized = normalizeAccountEmail(email);
  return Boolean(normalized) && OWNER_EMAILS.includes(normalized);
}

export function postAuthDestination(user, { staff = false } = {}) {
  if (isOwnerEmail(user?.email)) return "admin.html";
  if (staff) return "staff.html";
  return "account.html";
}

// Adds the deploy token to an HTML page URL so a browser never navigates to a
// previously cached copy of a page whose modules changed in the same deploy.
export function versionedUrl(path) {
  const value = String(path ?? "");
  if (!value) return value;
  const hashIndex = value.indexOf("#");
  const hash = hashIndex >= 0 ? value.slice(hashIndex) : "";
  const beforeHash = hashIndex >= 0 ? value.slice(0, hashIndex) : value;
  const queryIndex = beforeHash.indexOf("?");
  const pagePart = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
  if (!/\.html$/i.test(pagePart)) return value;
  if (/(?:[?&])v=/.test(beforeHash)) return value;
  const separator = queryIndex >= 0 ? "&" : "?";
  return `${beforeHash}${separator}v=${ASSET_VERSION}${hash}`;
}
