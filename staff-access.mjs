// Shared staff role and area-scope helpers.
// These mirror the Postgres RLS policies in neon/009_staff_scoped_controls.sql;
// the database remains the source of truth for write access.

import { isOwnerEmail, normalizeAccountEmail } from "./owner-access.mjs?v=20261219b";

export const STAFF_ROLES = Object.freeze([
  "manager",
  "pharmacist",
  "laboratory",
  "retail",
  "operations",
  "support",
]);

export const BUSINESS_CHANNELS = Object.freeze(["pharmacy", "retail", "wholesale"]);

export const STAFF_ROLE_LABELS = Object.freeze({
  manager: "Manager",
  pharmacist: "Pharmacist",
  laboratory: "Laboratory",
  retail: "Retail",
  operations: "Operations",
  support: "Support",
});

// Read views and write areas allowed for each staff role.
// The 009 RLS policies scope both SELECT and write access to these same
// areas; these scopes decide which workspace views are exposed and which
// actions the browser offers.
export const STAFF_SCOPES = Object.freeze({
  manager: Object.freeze({
    label: "Manager",
    views: Object.freeze(["overview", "orders", "products", "diagnostics"]),
    channels: BUSINESS_CHANNELS,
    writes: Object.freeze(["orders", "products", "diagnostics"]),
  }),
  operations: Object.freeze({
    label: "Operations",
    views: Object.freeze(["overview", "orders", "products"]),
    channels: BUSINESS_CHANNELS,
    writes: Object.freeze(["orders", "products"]),
  }),
  pharmacist: Object.freeze({
    label: "Pharmacist",
    views: Object.freeze(["overview", "orders", "products"]),
    channels: Object.freeze(["pharmacy"]),
    writes: Object.freeze(["orders", "products"]),
  }),
  retail: Object.freeze({
    label: "Retail",
    views: Object.freeze(["overview", "orders", "products"]),
    channels: Object.freeze(["retail"]),
    writes: Object.freeze(["orders", "products"]),
  }),
  laboratory: Object.freeze({
    label: "Laboratory",
    views: Object.freeze(["overview", "diagnostics"]),
    channels: Object.freeze([]),
    writes: Object.freeze(["diagnostics"]),
  }),
  support: Object.freeze({
    label: "Support",
    views: Object.freeze(["overview", "orders", "products", "diagnostics"]),
    channels: BUSINESS_CHANNELS,
    writes: Object.freeze([]),
  }),
});

// Unknown roles fall back to the least-privileged read-only scope.
export function getStaffScope(role) {
  const key = String(role || "").trim().toLowerCase();
  return STAFF_SCOPES[key] || STAFF_SCOPES.support;
}

export function staffCanWrite(scope, area, channel = "") {
  if (!scope || !Array.isArray(scope.writes) || !scope.writes.includes(area)) return false;
  if (area === "diagnostics") return true;
  if (area === "orders" || area === "products") {
    const normalized = String(channel || "").trim().toLowerCase();
    return Boolean(normalized) && Array.isArray(scope.channels) && scope.channels.includes(normalized);
  }
  return false;
}

// Checks the signed-in account against public.staff_members through the
// Data API. RLS means non-staff accounts receive an empty result, not the
// staff directory. Owners are identified by the allow-list first.
export async function checkStaffAccess(accountApi, user) {
  const email = normalizeAccountEmail(user?.email);
  if (!email) return { isOwner: false, member: null, error: null, missingTable: false };
  if (isOwnerEmail(email)) {
    return { isOwner: true, member: null, error: null, missingTable: false };
  }

  try {
    const client = accountApi?.getClient?.();
    if (!client) {
      return {
        isOwner: false,
        member: null,
        error: { message: "Online accounts are not connected." },
        missingTable: false,
      };
    }
    const { data, error } = await client
      .from("staff_members")
      .select("id, email, full_name, role, department, phone, status, created_at")
      .limit(500);
    if (error) {
      const message = String(error.message || "");
      const missingTable = error.code === "42P01"
        || error.code === "PGRST205"
        || /does not exist|schema cache|could not find the table|not find the table/i.test(message);
      return { isOwner: false, member: null, error, missingTable };
    }
    const rows = Array.isArray(data) ? data : [];
    const member = rows.find((row) => (
      normalizeAccountEmail(row.email) === email
      && String(row.status || "").toLowerCase() === "active"
    )) || null;
    return { isOwner: false, member, error: null, missingTable: false };
  } catch (error) {
    return {
      isOwner: false,
      member: null,
      error: error && typeof error === "object" ? error : { message: String(error || "") },
      missingTable: false,
    };
  }
}
