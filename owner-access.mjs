// Owner access helpers shared by the account pages, gateway popup, and admin dashboard.
// The real data protection lives in Postgres RLS (see neon/003_admin_dashboard.sql and
// neon/004_add_second_owner.sql); these helpers only control where the browser sends
// the user after authentication.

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

export function postAuthDestination(user) {
  return isOwnerEmail(user?.email) ? "admin.html" : "account.html";
}
