// Owner access helpers shared by the account pages, gateway popup, and admin dashboard.
// The real data protection lives in Postgres RLS (see neon/003_admin_dashboard.sql);
// these helpers only control where the browser sends the user after authentication.

export const OWNER_EMAIL = "ntiriaddoemmanuel@gmail.com";

export function normalizeAccountEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

export function isOwnerEmail(email) {
  return normalizeAccountEmail(email) === OWNER_EMAIL;
}

export function postAuthDestination(user) {
  return isOwnerEmail(user?.email) ? "admin.html" : "account.html";
}
