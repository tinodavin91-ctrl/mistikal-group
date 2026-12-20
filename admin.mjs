import accountApi from "./customer-account.mjs?v=20261219e";
import {
  STAFF_ROLE_LABELS,
  STAFF_ROLES,
  checkStaffAccess,
  getStaffScope,
  staffCanWrite,
} from "./staff-access.mjs?v=20261219e";
import { ASSET_VERSION, versionedUrl } from "./owner-access.mjs?v=20261219e";

async function recordMemberEvent(eventName) {
  try {
    await Promise.race([
      accountApi.trackMemberEvent(eventName),
      new Promise((resolve) => window.setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Activity tracking must never block administration.
  }
}

const $ = (id) => document.getElementById(id);
const root = $("adminViewRoot");

// admin.html is the owner prime-admin dashboard; staff.html is the
// role/area-scoped staff workspace. Both share this module and admin.css.
const PAGE_MODE = document.body.dataset.adminMode
  || (/\/staff\.html$/i.test(window.location.pathname) ? "staff" : "owner");
const OWNER_MODE = PAGE_MODE === "owner";

const BUSINESSES = ["pharmacy", "retail", "wholesale"];
const ORDER_STATUSES = ["pending", "processing", "ready", "dispatched", "completed", "cancelled"];
const PAYMENT_STATUSES = ["unpaid", "paid", "refunded"];
const BOOKING_STATUSES = ["pending", "approved", "sample_collected", "processing", "ready", "completed", "cancelled"];
const STAFF_STATUSES = ["active", "inactive"];

const VIEW_META = {
  overview: ["COMMAND CENTER", "Overview"],
  operations: ["DAILY OPERATIONS", "Operations"],
  subsidiaries: ["BUSINESS LINES", "Subsidiaries"],
  performance: ["GROUP PERFORMANCE", "Performance"],
  activity: ["WEBSITE ACTIVITY", "Activity"],
  patients: ["PATIENT & CUSTOMER ACCOUNTS", "Patients"],
  orders: ["PHARMACY · RETAIL · WHOLESALE", "Orders"],
  products: ["CATALOGUE & STOCK", "Products"],
  diagnostics: ["LABORATORY OPERATIONS", "Diagnostics"],
  content: ["PUBLIC WEBSITE COPY", "Site Content"],
  staff: ["STAFF DIRECTORY", "Staff Directory"],
  settings: ["OWNER WORKSPACE", "Settings"],
};

const ENTITY_CONFIG = {
  product: { table: "business_products", listKey: "products", idColumn: "id", label: "product" },
  order: { table: "business_orders", listKey: "orders", idColumn: "id", label: "order" },
  test: { table: "diagnostics_tests", listKey: "tests", idColumn: "id", label: "test" },
  branch: { table: "diagnostics_branches", listKey: "branches", idColumn: "id", label: "branch" },
  booking: { table: "diagnostics_bookings", listKey: "bookings", idColumn: "id", label: "booking" },
  content: { table: "site_content", listKey: "content", idColumn: "key", label: "content entry" },
  staff: { table: "staff_members", listKey: "staff", idColumn: "id", label: "staff member" },
};

const MISSING_TABLE_RE = /does not exist|schema cache|could not find the table|not find the table/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s()-]{7,24}$/;
const DIGITAL_ADDRESS_PATTERN = /^[A-Za-z0-9 -]{1,40}$/;

const state = {
  mode: PAGE_MODE,
  ownerMode: OWNER_MODE,
  owner: false,
  ownerPreview: false,
  staff: null,
  scope: null,
  user: null,
  client: null,
  view: "overview",
  diagTab: "bookings",
  setupNeeded: false,
  setupDetails: [],
  customersFallback: false,
  activitySetupNeeded: false,
  activitySummary: null,
  staffSetupNeeded: false,
  data: {
    customers: [],
    products: [],
    orders: [],
    tests: [],
    branches: [],
    bookings: [],
    content: [],
    activityLog: [],
    pageViews: [],
    staff: [],
  },
  filters: {
    patientSearch: "",
    orderSearch: "",
    orderChannel: "all",
    orderStatus: "all",
    productSearch: "",
    productBusiness: "all",
    bookingSearch: "",
    bookingStatus: "all",
    testSearch: "",
    contentSearch: "",
    activitySearch: "",
    activityCategory: "all",
    activityActor: "all",
    staffSearch: "",
    staffRole: "all",
    staffStatus: "all",
  },
};

// ---------------------------------------------------------------------------
// Mode + role-scope helpers
// ---------------------------------------------------------------------------
function roleWrites(area) {
  if (state.ownerMode) return true;
  return Boolean(state.scope && state.scope.writes.includes(area));
}

function canWriteRow(area, channelValue = "") {
  if (state.ownerMode) return true;
  return staffCanWrite(state.scope, area, channelValue);
}

function canAccessView(view) {
  if (!VIEW_META[view]) return false;
  if (state.ownerMode) return true;
  return Boolean(state.scope && state.scope.views.includes(view));
}

function allowedChannels() {
  if (state.ownerMode) return BUSINESSES;
  return state.scope && state.scope.channels.length ? state.scope.channels : [];
}

function applyModeChrome() {
  if (state.ownerMode) return;
  document.querySelectorAll(".admin-nav-item").forEach((button) => {
    button.hidden = !canAccessView(button.dataset.view);
  });
}

function staffDisplayName() {
  const full = String(state.staff?.full_name || state.user?.name || "").trim();
  if (full) return full;
  const email = String(state.staff?.email || state.user?.email || "").trim();
  return email ? email.split("@")[0] : "Staff";
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));
}

function humanize(value) {
  const text = String(value ?? "").replace(/[_-]+/g, " ").trim();
  if (!text) return "";
  return text.replace(/\b\w/g, (character) => character.toUpperCase());
}

function badge(status, fallbackLabel = "") {
  const raw = String(status ?? "").trim();
  const slug = raw.toLowerCase().replace(/\s+/g, "_");
  const label = fallbackLabel || humanize(raw) || "—";
  return `<span class="admin-badge is-${esc(slug || "neutral")}">${esc(label)}</span>`;
}

function money(value) {
  const number = Number(value || 0);
  return `GHS ${number.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GH", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GH", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function relativeTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.max(1, Math.floor(seconds / 60))}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return formatDateTime(value);
}

function numeric(value, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function actorBadge(actorType) {
  const slug = String(actorType || "system").toLowerCase();
  const klass = slug === "owner"
    ? "is-gold"
    : slug === "customer"
      ? "is-blue"
      : slug === "guest"
        ? "is-neutral"
        : "is-purple";
  return `<span class="admin-badge ${klass}">${esc(humanize(slug))}</span>`;
}

function activityIcon(category) {
  return {
    orders: "fa-bag-shopping",
    bookings: "fa-calendar-check",
    products: "fa-box",
    tests: "fa-flask-vial",
    branches: "fa-hospital",
    content: "fa-pen-to-square",
    customers: "fa-user",
    system: "fa-bolt",
  }[String(category || "system")] || "fa-bolt";
}

function activityMetrics() {
  const summary = state.activitySummary || {};
  const views = state.data.pageViews || [];
  const log = state.data.activityLog || [];
  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();
  const weekAgoMs = now - 7 * 24 * 60 * 60 * 1000;
  const liveAgoMs = now - 5 * 60 * 1000;
  const timeOf = (row) => new Date(row?.created_at || 0).getTime();
  const uniqueSessions = (rows) => new Set(rows.map((row) => String(row.session_id || "")).filter(Boolean)).size;
  const recentViews = views.filter((row) => timeOf(row) >= liveAgoMs);
  const todayViews = views.filter((row) => timeOf(row) >= todayStartMs);
  const weekViews = views.filter((row) => timeOf(row) >= weekAgoMs);

  let topPages = Array.isArray(summary.top_pages) ? summary.top_pages : null;
  if (!topPages) {
    const map = new Map();
    weekViews.forEach((row) => {
      const key = String(row.page_path || "/");
      const entry = map.get(key) || { page_path: key, page_title: "", views: 0 };
      entry.views += 1;
      if (!entry.page_title && row.page_title) entry.page_title = String(row.page_title);
      map.set(key, entry);
    });
    topPages = [...map.values()].sort((a, b) => b.views - a.views).slice(0, 6);
  }

  return {
    liveVisitors: numeric(summary.live_visitors, uniqueSessions(recentViews)),
    viewsToday: numeric(summary.page_views_today, todayViews.length),
    visitorsToday: numeric(summary.visitors_today, uniqueSessions(todayViews)),
    views7d: numeric(summary.page_views_7d, weekViews.length),
    viewsTotal: numeric(summary.page_views_total, views.length),
    activityTotal: numeric(summary.activity_total, log.length),
    activityToday: numeric(summary.activity_today, log.filter((row) => timeOf(row) >= todayStartMs).length),
    ordersToday: numeric(summary.orders_today, 0),
    bookingsToday: numeric(summary.bookings_today, 0),
    topPages,
  };
}

function initials(name, email) {
  const source = String(name || "").trim() || String(email || "").trim();
  if (!source) return "?";
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function displayName(customer) {
  return customer?.full_name || customer?.auth_name || "Customer";
}

function byDateDesc(field) {
  return (a, b) => new Date(b?.[field] || 0).getTime() - new Date(a?.[field] || 0).getTime();
}

function emptyRow(colspan, title, hint = "") {
  return `<tr><td colspan="${colspan}"><div class="admin-empty"><i class="fas fa-inbox"></i><strong>${esc(title)}</strong>${hint ? `<br>${esc(hint)}` : ""}</div></td></tr>`;
}

function optionsWithAll(allLabel, values, labels = {}) {
  return [
    { value: "all", label: allLabel },
    ...values.map((value) => ({ value, label: labels[value] || humanize(value) })),
  ];
}

function selectOptions(options, selectedValue) {
  return options.map((option) => {
    const value = typeof option === "string" ? option : option.value;
    const label = typeof option === "string" ? humanize(option) : option.label;
    return `<option value="${esc(value)}" ${String(value) === String(selectedValue) ? "selected" : ""}>${esc(label)}</option>`;
  }).join("");
}

function setFormMessage(element, text, kind = "") {
  if (!element) return;
  if (!text) {
    element.hidden = true;
    element.textContent = "";
    delete element.dataset.kind;
    return;
  }
  element.textContent = text;
  element.hidden = false;
  if (kind) element.dataset.kind = kind;
  else delete element.dataset.kind;
}

let toastTimer = 0;
function showToast(message, kind = "success") {
  const toast = $("adminToast");
  toast.textContent = message;
  toast.dataset.kind = kind;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 3400);
}

// ---------------------------------------------------------------------------
// Database helpers
// ---------------------------------------------------------------------------
function dbErrorMessage(error, fallback = "Something went wrong. Please try again.") {
  const raw = error?.message ? String(error.message) : "";
  const code = error?.code || "";
  const lower = raw.toLowerCase();
  if (code === "42501" || lower.includes("row-level security") || lower.includes("permission denied")) {
    return state.ownerMode
      ? "Neon refused this change. Run neon/003_admin_dashboard.sql in the Neon SQL Editor and make sure you are signed in as the owner email."
      : "Neon refused this change. Your staff role or area scope does not allow it (see neon/009_staff_scoped_controls.sql).";
  }
  if (code === "23505" || lower.includes("duplicate key")) {
    return "An entry with that unique code or key already exists.";
  }
  if (code === "23514" || lower.includes("violates check constraint")) {
    return `That value is not allowed by the database (${raw}).`;
  }
  if (code === "23503" || lower.includes("foreign key")) {
    return "That record is linked to another record and cannot be changed.";
  }
  if (MISSING_TABLE_RE.test(raw)) {
    return "The dashboard tables are not set up yet. Run neon/003_admin_dashboard.sql in the Neon SQL Editor.";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "Could not reach Neon. Check your connection and try again.";
  }
  return raw || fallback;
}

async function fetchRows(table, orderColumn) {
  try {
    let query = state.client.from(table).select("*");
    if (orderColumn) query = query.order(orderColumn, { ascending: false });
    const { data, error } = await query;
    if (error) {
      const message = error.message || "";
      if (MISSING_TABLE_RE.test(message) || error.code === "PGRST205" || error.code === "42P01") {
        state.setupNeeded = true;
        state.setupDetails.push(`${table}: ${message}`);
      }
      return { rows: [], error };
    }
    return { rows: Array.isArray(data) ? data : [], error: null };
  } catch (error) {
    return { rows: [], error: { message: error?.message || "Could not load data." } };
  }
}

async function fetchRecentRows(table, limit) {
  try {
    const { data, error } = await state.client
      .from(table)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return { rows: [], error, missing: isMissingActivityError(error) };
    return { rows: Array.isArray(data) ? data : [], error: null, missing: false };
  } catch (error) {
    return {
      rows: [],
      error: { message: error?.message || "Could not load activity." },
      missing: false,
    };
  }
}

function isMissingActivityError(error) {
  const message = String(error?.message || "");
  return error?.code === "42P01"
    || error?.code === "PGRST205"
    || error?.code === "PGRST202"
    || /does not exist|could not find the (table|function)|schema cache/i.test(message);
}

async function fetchActivityData() {
  const [activityResult, viewsResult, summaryResult] = await Promise.all([
    fetchRecentRows("activity_log", 500),
    fetchRecentRows("page_views", 1000),
    (async () => {
      try {
        const { data, error } = await state.client.rpc("get_activity_summary");
        if (error) return { data: null, missing: isMissingActivityError(error) };
        const row = Array.isArray(data) ? data[0] : data;
        return { data: row && typeof row === "object" ? row : null, missing: false };
      } catch {
        return { data: null, missing: false };
      }
    })(),
  ]);

  return {
    log: activityResult.rows.sort(byDateDesc("created_at")),
    views: viewsResult.rows.sort(byDateDesc("created_at")),
    summary: summaryResult.data,
    // The summary RPC is optional for rendering; metrics fall back to loaded rows if
    // it is not yet present in the Data API schema cache.
    setupNeeded: Boolean(activityResult.missing || viewsResult.missing),
  };
}

async function fetchStaffRows() {
  try {
    const { data, error } = await state.client
      .from("staff_members")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      const message = error.message || "";
      if (MISSING_TABLE_RE.test(message) || error.code === "PGRST205" || error.code === "42P01") {
        state.staffSetupNeeded = true;
      }
      return [];
    }
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function insertRow(table, values) {
  try {
    const { data, error } = await state.client.from(table).insert(values).select().single();
    if (error) throw new Error(dbErrorMessage(error));
    return data;
  } catch (error) {
    throw new Error(error?.message ? dbErrorMessage(error) : "Could not save. Please try again.");
  }
}

async function updateRow(table, idColumn, idValue, values) {
  try {
    const { data, error } = await state.client.from(table).update(values).eq(idColumn, idValue).select().single();
    if (error) throw new Error(dbErrorMessage(error));
    return data;
  } catch (error) {
    throw new Error(error?.message ? dbErrorMessage(error) : "Could not save. Please try again.");
  }
}

async function deleteRow(table, idColumn, idValue) {
  try {
    const { error } = await state.client.from(table).delete().eq(idColumn, idValue);
    if (error) throw new Error(dbErrorMessage(error));
  } catch (error) {
    throw new Error(error?.message ? dbErrorMessage(error) : "Could not delete. Please try again.");
  }
}

async function loadStaffData() {
  state.setupNeeded = false;
  state.setupDetails = [];
  state.customersFallback = false;
  state.staffSetupNeeded = false;

  const scope = state.scope || getStaffScope("support");
  const canSeeOrders = scope.views.includes("orders");
  const canSeeProducts = scope.views.includes("products");
  const canSeeDiagnostics = scope.views.includes("diagnostics");
  const empty = Promise.resolve({ rows: [], error: null });

  const [products, orders, tests, branches, bookings] = await Promise.all([
    canSeeProducts ? fetchRows("business_products", "created_at") : empty,
    canSeeOrders ? fetchRows("business_orders", "created_at") : empty,
    canSeeDiagnostics ? fetchRows("diagnostics_tests", "created_at") : empty,
    canSeeDiagnostics ? fetchRows("diagnostics_branches", "created_at") : empty,
    canSeeDiagnostics ? fetchRows("diagnostics_bookings", "created_at") : empty,
  ]);

  const inChannels = (value) => scope.channels.includes(String(value || "").trim().toLowerCase());
  state.data.customers = [];
  state.data.products = canSeeProducts
    ? products.rows.filter((product) => inChannels(product.business)).sort((a, b) => String(a.name).localeCompare(String(b.name)))
    : [];
  state.data.orders = canSeeOrders
    ? orders.rows.filter((order) => inChannels(order.channel)).sort(byDateDesc("created_at"))
    : [];
  state.data.tests = canSeeDiagnostics
    ? tests.rows.sort((a, b) => String(a.name).localeCompare(String(b.name)))
    : [];
  state.data.branches = canSeeDiagnostics
    ? branches.rows.sort((a, b) => String(a.name).localeCompare(String(b.name)))
    : [];
  state.data.bookings = canSeeDiagnostics
    ? bookings.rows.sort(byDateDesc("created_at"))
    : [];
  state.data.content = [];
  state.data.staff = [];
  state.data.activityLog = [];
  state.data.pageViews = [];
  state.activitySummary = null;
  state.activitySetupNeeded = false;
}

async function loadAll() {
  if (!state.ownerMode) {
    await loadStaffData();
    return;
  }

  state.setupNeeded = false;
  state.setupDetails = [];
  state.customersFallback = false;
  state.staffSetupNeeded = false;

  const customersPromise = (async () => {
    const result = await fetchRows("admin_customers", "account_created_at");
    if (!result.error) return result.rows;
    state.customersFallback = true;
    const fallback = await fetchRows("customer_profiles", "created_at");
    return fallback.rows.map((profile) => ({
      user_id: profile.user_id,
      email: "",
      auth_name: "",
      email_verified: null,
      full_name: profile.full_name,
      phone: profile.phone,
      address_count: null,
      account_created_at: profile.created_at,
      profile_created_at: profile.created_at,
    }));
  })();

  const [customers, products, orders, tests, branches, bookings, content, activity, staff] = await Promise.all([
    customersPromise,
    fetchRows("business_products", "created_at"),
    fetchRows("business_orders", "created_at"),
    fetchRows("diagnostics_tests", "created_at"),
    fetchRows("diagnostics_branches", "created_at"),
    fetchRows("diagnostics_bookings", "created_at"),
    fetchRows("site_content", "page"),
    fetchActivityData(),
    fetchStaffRows(),
  ]);

  state.data.customers = customers;
  state.data.products = products.rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  state.data.orders = orders.rows.sort(byDateDesc("created_at"));
  state.data.tests = tests.rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  state.data.branches = branches.rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  state.data.bookings = bookings.rows.sort(byDateDesc("created_at"));
  state.data.content = content.rows.sort((a, b) => String(a.page).localeCompare(String(b.page)) || String(a.label || a.key).localeCompare(String(b.label || b.key)));
  state.data.staff = staff.sort((a, b) => String(a.full_name || a.email || "").localeCompare(String(b.full_name || b.email || "")));
  state.data.activityLog = activity.log;
  state.data.pageViews = activity.views;
  state.activitySummary = activity.summary;
  state.activitySetupNeeded = activity.setupNeeded;
}

async function refreshActivityLive() {
  if (state.view !== "activity" || document.visibilityState !== "visible") return;
  const activity = await fetchActivityData();
  state.data.activityLog = activity.log;
  state.data.pageViews = activity.views;
  state.activitySummary = activity.summary;
  state.activitySetupNeeded = activity.setupNeeded;
  if (state.view === "activity") renderCurrentView();
}

let activityRefreshTimer = 0;

function syncActivityAutoRefresh() {
  window.clearInterval(activityRefreshTimer);
  activityRefreshTimer = 0;
  if (state.view === "activity") {
    activityRefreshTimer = window.setInterval(() => void refreshActivityLive(), 30000);
  }
}

async function refreshAndRender() {
  await loadAll();
  renderCurrentView();
}

// ---------------------------------------------------------------------------
// Modal system
// ---------------------------------------------------------------------------
function openModal({ title, eyebrow = "", content, wide = false }) {
  const modal = $("adminModal");
  const dialog = modal.querySelector(".admin-modal-dialog");
  dialog.classList.toggle("is-wide", Boolean(wide));
  $("adminModalEyebrow").textContent = eyebrow;
  $("adminModalTitle").textContent = title;
  const body = $("adminModalBody");
  body.replaceChildren(content);
  modal.hidden = false;
  document.body.classList.add("admin-modal-open");
  window.setTimeout(() => {
    const target = body.querySelector("input:not([disabled]):not([type=checkbox]), select, textarea, button") || dialog;
    if (target && typeof target.focus === "function") target.focus();
  }, 30);
}

function closeModal() {
  const modal = $("adminModal");
  if (modal.hidden) return;
  modal.hidden = true;
  $("adminModalBody").replaceChildren();
  document.body.classList.remove("admin-modal-open");
}

function renderField(field, values) {
  const id = `adminField-${field.name}`;
  const value = values[field.name] ?? field.default ?? "";
  const mark = field.required ? ' <span aria-hidden="true">*</span>' : "";

  if (field.type === "checkbox") {
    return `<div class="admin-field admin-field-check">
      <label class="admin-check" for="${id}">
        <input type="checkbox" id="${id}" name="${esc(field.name)}" ${value ? "checked" : ""} ${field.disabled ? "disabled" : ""}>
        <span>${esc(field.label)}</span>
      </label>
      ${field.hint ? `<span class="admin-field-hint">${esc(field.hint)}</span>` : ""}
    </div>`;
  }

  let control = "";
  if (field.type === "select") {
    control = `<select class="admin-select" id="${id}" name="${esc(field.name)}" ${field.disabled ? "disabled" : ""}>${selectOptions(field.options || [], value)}</select>`;
  } else if (field.type === "textarea") {
    control = `<textarea class="admin-textarea" id="${id}" name="${esc(field.name)}" rows="${Number(field.rows) || 3}" placeholder="${esc(field.placeholder || "")}" ${field.disabled ? "disabled" : ""}>${esc(value)}</textarea>`;
  } else {
    const type = field.type || "text";
    const extra = [
      type === "number" ? `step="${esc(field.step || "0.01")}"` : "",
      field.min != null ? `min="${esc(field.min)}"` : "",
      field.max != null ? `max="${esc(field.max)}"` : "",
      field.placeholder ? `placeholder="${esc(field.placeholder)}"` : "",
      field.disabled ? "disabled" : "",
    ].filter(Boolean).join(" ");
    control = `<input class="admin-input" id="${id}" name="${esc(field.name)}" type="${esc(type)}" value="${esc(value)}" autocomplete="off" ${extra}>`;
  }

  return `<div class="admin-field ${field.full ? "admin-field-full" : ""}">
    <label for="${id}">${esc(field.label)}${mark}</label>
    ${control}
    ${field.hint ? `<span class="admin-field-hint">${esc(field.hint)}</span>` : ""}
  </div>`;
}

function collectForm(fields, form) {
  const raw = {};
  fields.forEach((field) => {
    const element = form.elements[field.name];
    if (!element) return;
    if (field.type === "checkbox") raw[field.name] = element.checked;
    else if (field.type === "number") raw[field.name] = element.value === "" ? NaN : Number(element.value);
    else raw[field.name] = element.value.trim();
  });
  return raw;
}

function validateFields(fields, raw) {
  for (const field of fields) {
    if (field.type === "checkbox") continue;
    const value = raw[field.name];
    const text = String(value ?? "").trim();

    if (field.required && !text) return `${field.label} is required.`;
    if (field.type === "number") {
      if (!Number.isFinite(value)) return `${field.label} must be a number.`;
      if (field.min != null && value < field.min) return `${field.label} must be at least ${field.min}.`;
      if (field.max != null && value > field.max) return `${field.label} must be at most ${field.max}.`;
    }
    if (field.minLength != null && text.length < field.minLength) {
      return `${field.label} must be at least ${field.minLength} characters.`;
    }
    if (field.optionalMinLength != null && text && text.length < field.optionalMinLength) {
      return `${field.label} must be at least ${field.optionalMinLength} characters, or left blank.`;
    }
    if (field.maxLength != null && text.length > field.maxLength) {
      return `${field.label} must be ${field.maxLength} characters or fewer.`;
    }
    if (field.type === "email" && text && !EMAIL_PATTERN.test(text)) {
      return "Enter a valid email address, or leave it blank.";
    }
    if (field.pattern && text && !field.pattern.test(text)) {
      return field.patternMessage || `${field.label} has an invalid format.`;
    }
  }
  return "";
}

function openFormModal({
  title,
  eyebrow = "",
  fields,
  values = {},
  submitLabel = "Save changes",
  onSubmit,
  onCancel = null,
  afterClose = null,
}) {
  const form = document.createElement("form");
  form.className = "admin-form";
  form.noValidate = true;
  form.innerHTML = `
    <div class="admin-form-grid">${fields.map((field) => renderField(field, values)).join("")}</div>
    <p class="admin-message" id="adminFormMessage" role="status" aria-live="polite" hidden></p>
    <div class="admin-form-actions">
      <button type="button" class="admin-btn admin-btn-ghost" data-form-cancel>Cancel</button>
      <button type="submit" class="admin-btn admin-btn-primary" id="adminFormSubmit">${esc(submitLabel)}</button>
    </div>`;
  openModal({ title, eyebrow, content: form });

  form.querySelector("[data-form-cancel]").addEventListener("click", () => {
    if (typeof onCancel === "function") onCancel();
    else closeModal();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = form.querySelector("#adminFormMessage");
    const submit = form.querySelector("#adminFormSubmit");
    const raw = collectForm(fields, form);
    const validationError = validateFields(fields, raw);
    if (validationError) {
      setFormMessage(message, validationError, "error");
      return;
    }
    submit.disabled = true;
    setFormMessage(message, "Saving…");
    try {
      await onSubmit(raw);
      closeModal();
      if (typeof afterClose === "function") afterClose();
    } catch (error) {
      setFormMessage(message, error?.message || "Could not save. Please try again.", "error");
      submit.disabled = false;
    }
  });
}

// ---------------------------------------------------------------------------
// View renderers
// ---------------------------------------------------------------------------
function updateSetupBanner() {
  const banner = $("adminSetupBanner");
  if (!state.ownerMode) {
    if (!state.setupNeeded) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    const detail = state.setupDetails.length ? ` (${state.setupDetails[0]})` : "";
    $("adminSetupBannerText").textContent =
      `The staff workspace tables are not active in Neon yet. Open the Neon SQL Editor, paste and run neon/008_staff_portal.sql and neon/009_staff_scoped_controls.sql on the production branch, then press Refresh.${detail}`;
    return;
  }
  if (!state.setupNeeded) {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  const detail = state.setupDetails.length ? ` (${state.setupDetails[0]})` : "";
  $("adminSetupBannerText").textContent =
    `The owner dashboard tables are not active in Neon yet. Open the Neon SQL Editor, paste and run neon/003_admin_dashboard.sql on the production branch, then press Refresh.${detail}`;
}

function setView(view) {
  if (!canAccessView(view)) view = "overview";
  state.view = view;
  setSidebarOpen(false);
  renderCurrentView();
  syncActivityAutoRefresh();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderCurrentView() {
  if (!canAccessView(state.view)) state.view = "overview";
  const active = document.activeElement;
  const activeId = active?.id || null;
  const selectionStart = active && typeof active.selectionStart === "number" ? active.selectionStart : null;
  const selectionEnd = active && typeof active.selectionEnd === "number" ? active.selectionEnd : null;

  document.querySelectorAll(".admin-nav-item").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === state.view);
  });
  const [, title] = VIEW_META[state.view] || VIEW_META.overview;
  $("adminTopEyebrow").textContent = state.ownerMode
    ? "MISTIKAL GROUP \u00b7 PRIME ADMIN"
    : "MISTIKAL GROUP \u00b7 STAFF WORKSPACE";
  $("adminTopTitle").textContent = state.view === "overview"
    ? (state.ownerMode ? "Prime Admin Dashboard" : "Staff Dashboard")
    : title;
  updateSetupBanner();

  const renderers = {
    overview: renderOverview,
    operations: renderOperations,
    subsidiaries: renderSubsidiariesView,
    performance: renderPerformanceView,
    activity: renderActivity,
    patients: renderPatients,
    orders: renderOrders,
    products: renderProducts,
    diagnostics: renderDiagnostics,
    content: renderContent,
    staff: renderStaff,
    settings: renderSettings,
  };
  root.innerHTML = (renderers[state.view] || renderOverview)();

  if (activeId) {
    const restored = document.getElementById(activeId);
    if (restored && typeof restored.focus === "function") {
      restored.focus({ preventScroll: true });
      if (selectionStart != null && typeof restored.setSelectionRange === "function") {
        try {
          restored.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
        } catch {
          // Selects and date inputs do not expose a text selection range.
        }
      }
    }
  }
}

function renderStaffOverview() {
  const scope = state.scope || getStaffScope("support");
  const roleLabel = state.ownerPreview
    ? "Owner preview"
    : (STAFF_ROLE_LABELS[state.staff?.role] || scope.label || "Staff");
  const { orders, products, bookings, tests, branches } = state.data;
  const canOrders = scope.views.includes("orders");
  const canProducts = scope.views.includes("products");
  const canDiagnostics = scope.views.includes("diagnostics");
  const writeOrders = roleWrites("orders");
  const writeProducts = roleWrites("products");
  const writeDiagnostics = roleWrites("diagnostics");

  const openOrders = orders.filter((order) => ["pending", "processing", "ready"].includes(order.status)).length;
  const orderValue = orders
    .filter((order) => order.status !== "cancelled")
    .reduce((total, order) => total + Number(order.total_amount || 0), 0);
  const activeProducts = products.filter((product) => product.is_active).length;
  const lowStock = products.filter((product) => product.is_active && Number(product.stock) <= 10).length;
  const upcomingBookings = bookings.filter((booking) => ["pending", "approved", "sample_collected", "processing"].includes(booking.status)).length;
  const activeTests = tests.filter((test) => test.is_active).length;
  const recentOrders = [...orders].sort(byDateDesc("created_at")).slice(0, 5);
  const recentBookings = [...bookings].sort(byDateDesc("created_at")).slice(0, 5);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = staffDisplayName().split(/\s+/)[0] || "there";
  const channelText = scope.channels.length === BUSINESSES.length
    ? "all business lines"
    : scope.channels.map((channel) => humanize(channel)).join(" & ");
  const scopeParts = [];
  if (canOrders || canProducts) scopeParts.push(`Orders &amp; products: ${esc(channelText)}`);
  if (canDiagnostics) scopeParts.push("Diagnostics: bookings, tests &amp; branches");
  const scopeSummary = scopeParts.join(" &#183; ") || "Read-only workspace access";

  const heroActions = [];
  if (writeOrders) {
    heroActions.push(`<button type="button" class="admin-btn admin-btn-gold" data-action="add-entity" data-entity="order"><i class="fas fa-plus" aria-hidden="true"></i>New order</button>`);
  }
  if (writeProducts) {
    heroActions.push(`<button type="button" class="admin-btn admin-btn-ghost" data-action="add-entity" data-entity="product"><i class="fas fa-box" aria-hidden="true"></i>Add product</button>`);
  }
  if (writeDiagnostics) {
    heroActions.push(`<button type="button" class="admin-btn admin-btn-ghost" data-action="add-entity" data-entity="booking"><i class="fas fa-flask" aria-hidden="true"></i>Add booking</button>`);
  }

  const stats = [];
  if (canOrders) {
    stats.push(`
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Open orders</span><span class="admin-stat-icon is-blue"><i class="fas fa-bag-shopping"></i></span></div>
        <strong>${openOrders}</strong>
        <small>Pending, processing, or ready</small>
      </article>
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Order value</span><span class="admin-stat-icon is-gold"><i class="fas fa-coins"></i></span></div>
        <strong style="font-size:22px">${esc(money(orderValue))}</strong>
        <small>In your scoped orders</small>
      </article>`);
  }
  if (canProducts) {
    stats.push(`
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Active products</span><span class="admin-stat-icon is-green"><i class="fas fa-boxes-stacked"></i></span></div>
        <strong>${activeProducts}</strong>
        <small>${lowStock ? `${lowStock} low on stock` : "In your scoped catalogue"}</small>
      </article>`);
  }
  if (canDiagnostics) {
    stats.push(`
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Upcoming diagnostics</span><span class="admin-stat-icon is-purple"><i class="fas fa-flask-vial"></i></span></div>
        <strong>${upcomingBookings}</strong>
        <small>${activeTests} active test${activeTests === 1 ? "" : "s"} &#183; ${branches.length} branch${branches.length === 1 ? "" : "es"}</small>
      </article>`);
  }

  const orderRows = recentOrders.length
    ? recentOrders.map((order) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(order.order_code)}</span><span class="admin-cell-sub">${esc(formatDate(order.created_at))}</span></td>
        <td><span class="admin-cell-strong">${esc(order.customer_name)}</span><span class="admin-cell-sub">${esc(order.customer_phone || "No phone")}</span></td>
        <td>${badge(order.channel)}</td>
        <td><span class="admin-cell-strong">${esc(money(order.total_amount))}</span></td>
        <td>${badge(order.status)}</td>
      </tr>`).join("")
    : emptyRow(5, "No orders in your scope yet");

  const bookingRows = recentBookings.length
    ? recentBookings.map((booking) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(booking.patient_name)}</span><span class="admin-cell-sub">${esc(booking.test_name)}</span></td>
        <td><span class="admin-cell-sub">${esc(formatDate(booking.appointment_date))}</span></td>
        <td>${badge(booking.status)}</td>
      </tr>`).join("")
    : emptyRow(3, "No bookings yet");

  const orderCard = canOrders
    ? `<section class="admin-card">
        <div class="admin-card-head">
          <div><h3>Recent orders</h3><p>Latest orders in your assigned ${scope.channels.length === BUSINESSES.length ? "business lines" : esc(channelText)}.</p></div>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="orders">View all <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Order</th><th>Customer</th><th>Channel</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>${orderRows}</tbody>
          </table>
        </div>
      </section>`
    : "";
  const bookingCard = canDiagnostics
    ? `<section class="admin-card">
        <div class="admin-card-head">
          <div><h3>Upcoming diagnostics</h3><p>Bookings that still need attention.</p></div>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="diagnostics">Open <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Patient &amp; test</th><th>Appointment</th><th>Status</th></tr></thead>
            <tbody>${bookingRows}</tbody>
          </table>
        </div>
      </section>`
    : "";

  const sideCards = [
    canProducts
      ? `<section class="admin-card">
          <div class="admin-card-head">
            <div><h3>Products in scope</h3><p>${activeProducts} active &#183; ${lowStock} low on stock.</p></div>
            <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="products">Open <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
          </div>
          <div class="admin-empty" style="padding:26px 16px"><i class="fas fa-boxes-stacked"></i><strong>${products.length} product${products.length === 1 ? "" : "s"} in your catalogue scope</strong></div>
        </section>`
      : "",
  ].join("");

  const emptyScope = !orderCard && !bookingCard && !sideCards
    ? `<section class="admin-card"><div class="admin-empty"><i class="fas fa-shield-halved"></i><strong>Your staff role has read-only workspace access</strong><br>Ask the prime admin if your role or area needs to change.</div></section>`
    : "";

  return `
    ${state.ownerPreview ? `<div class="admin-banner" style="margin:0 0 16px"><i class="fas fa-eye" aria-hidden="true"></i><div><strong>Owner preview</strong><p>You are viewing the separate Staff Workspace. Approved staff see only the sections allowed by their role; owner-only tools remain in <a href="admin.html">Prime Admin</a>.</p></div></div>` : ""}
    <section class="admin-hero">
      <div class="admin-hero-copy">
        <p class="admin-hero-eyebrow">STAFF WORKSPACE &#183; ${esc(roleLabel.toUpperCase())}</p>
        <h2>${esc(greeting)}, ${esc(firstName)}</h2>
        <p>${scopeSummary}. Changes are limited to your assigned area and enforced by Neon RLS.</p>
      </div>
      ${heroActions.length ? `<div class="admin-hero-actions">${heroActions.join("")}</div>` : ""}
    </section>

    ${stats.length ? `<section class="admin-stats" aria-label="Workspace summary">${stats.join("")}</section>` : ""}
    ${emptyScope}
    <div class="admin-overview-grid">
      ${orderCard}
      <div style="display:grid;gap:18px;align-content:start">
        ${bookingCard}
        ${sideCards}
      </div>
    </div>`;
}

function ownerKpiCard(icon, label, value, sub) {
  return `
    <article class="admin-kpi">
      <span class="admin-kpi-icon" aria-hidden="true"><i class="fas ${icon}"></i></span>
      <div class="admin-kpi-copy">
        <span class="admin-kpi-label">${esc(label)}</span>
        <strong class="admin-kpi-value">${esc(value)}</strong>
        <span class="admin-kpi-sub">${esc(sub)}</span>
      </div>
    </article>`;
}

function lastSixMonths(now = new Date()) {
  const months = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - offset + 1, 1);
    months.push({
      label: start.toLocaleString("en-US", { month: "short" }),
      name: start.toLocaleString("en-US", { month: "long", year: "numeric" }),
      start,
      end,
    });
  }
  return months;
}

function renderPerformanceChart(months, orderCounts, bookingCounts) {
  if (!orderCounts.some(Boolean) && !bookingCounts.some(Boolean)) {
    return `
      <div class="admin-empty">
        <i class="fas fa-chart-line" aria-hidden="true"></i>
        <strong>No performance data yet</strong>
        <span>Orders and diagnostics bookings will appear here as they are created.</span>
      </div>`;
  }

  const width = 620;
  const height = 250;
  const left = 42;
  const right = 16;
  const top = 16;
  const bottom = 34;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const maxValue = Math.max(1, ...orderCounts, ...bookingCounts);
  const yMax = Math.max(4, Math.ceil(maxValue / 4) * 4);
  const x = (index) => left + (chartWidth * index) / Math.max(1, months.length - 1);
  const y = (value) => top + chartHeight - (chartHeight * value) / yMax;
  const ticks = [0, 1, 2, 3, 4].map((index) => Math.round((yMax * index) / 4));

  const grid = ticks.map((value) => `
    <line class="admin-chart-grid" x1="${left}" y1="${y(value).toFixed(1)}" x2="${width - right}" y2="${y(value).toFixed(1)}"></line>
    <text class="admin-chart-axis-label" x="${left - 8}" y="${(y(value) + 3.5).toFixed(1)}" text-anchor="end">${value}</text>`).join("");

  const linePath = (values) => values
    .map((value, index) => `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${y(value).toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath(orderCounts)} L ${x(orderCounts.length - 1).toFixed(1)} ${(top + chartHeight).toFixed(1)} L ${x(0).toFixed(1)} ${(top + chartHeight).toFixed(1)} Z`;

  const dots = (values, color) => values.map((value, index) => `
    <circle cx="${x(index).toFixed(1)}" cy="${y(value).toFixed(1)}" r="4" fill="#ffffff" stroke="${color}" stroke-width="2.5">
      <title>${esc(months[index].name)}: ${value}</title>
    </circle>`).join("");

  const labels = months.map((month, index) => `
    <text class="admin-chart-axis-label" x="${x(index).toFixed(1)}" y="${height - 10}" text-anchor="middle">${esc(month.label)}</text>`).join("");

  return `
    <div class="admin-chart-wrap">
      <svg class="admin-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Orders and diagnostics bookings over the last six months">
        <defs>
          <linearGradient id="adminOrderArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0b2c59" stop-opacity="0.24"></stop>
            <stop offset="100%" stop-color="#0b2c59" stop-opacity="0.02"></stop>
          </linearGradient>
        </defs>
        ${grid}
        <path d="${areaPath}" fill="url(#adminOrderArea)"></path>
        <path d="${linePath(bookingCounts)}" fill="none" stroke="#2f7bc4" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></path>
        ${dots(bookingCounts, "#2f7bc4")}
        <path d="${linePath(orderCounts)}" fill="none" stroke="#0b2c59" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"></path>
        ${dots(orderCounts, "#0b2c59")}
        ${labels}
      </svg>
    </div>
    <div class="admin-chart-legend">
      <span><i style="background:#0b2c59"></i>Orders</span>
      <span><i style="background:#2f7bc4"></i>Diagnostics bookings</span>
    </div>`;
}

function renderSubsidiaries(products, orders, tests, bookings) {
  const activeProducts = (business) => products.filter((product) => product.is_active && product.business === business).length;
  const channelOrders = (channel) => orders.filter((order) => order.channel === channel).length;
  const activeTestCount = tests.filter((test) => test.is_active).length;

  const entities = [
    { name: "Mistikal Pharmacy", desc: "Pharmaceutical Business", icon: "fa-capsules", href: "pharmacy.html", meta: `${activeProducts("pharmacy")} active products · ${channelOrders("pharmacy")} orders` },
    { name: "Mistikal Diagnostics", desc: "Laboratory Services", icon: "fa-microscope", href: "diagnostics.html", meta: `${activeTestCount} active tests · ${bookings.length} bookings` },
    { name: "Mistikal Retail", desc: "Retail & Commerce", icon: "fa-bag-shopping", href: "retail.html", meta: `${activeProducts("retail")} active products · ${channelOrders("retail")} orders` },
    { name: "Mistikal Wholesale", desc: "Wholesale Supply", icon: "fa-boxes-stacked", href: "wholesale.html", meta: `${activeProducts("wholesale")} active products · ${channelOrders("wholesale")} orders` },
    { name: "Mistikal Properties", desc: "Real Estate & Development", icon: "fa-building", href: "properties.html", meta: "Group venture" },
    { name: "Mistikal Enterprises", desc: "Business Ventures", icon: "fa-briefcase", href: "enterprises.html", meta: "Group venture" },
  ];

  return entities.map((entity) => `
    <article class="admin-sub-card">
      <div class="admin-sub-top">
        <span class="admin-sub-icon" aria-hidden="true"><i class="fas ${entity.icon}"></i></span>
        <div class="admin-sub-copy">
          <strong>${esc(entity.name)}</strong>
          <span>${esc(entity.desc)}</span>
        </div>
      </div>
      <p class="admin-sub-meta">${esc(entity.meta)}</p>
      <a class="admin-sub-link" href="${entity.href}">View <i class="fas fa-arrow-right" aria-hidden="true"></i></a>
    </article>`).join("");
}

function renderOverview() {
  if (!state.ownerMode) return renderStaffOverview();
  const { customers, orders, products, bookings, tests, staff } = state.data;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const isToday = (value) => {
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date >= todayStart;
  };
  const inMonth = (value, month) => {
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date >= month.start && date < month.end;
  };

  const ordersToday = orders.filter((order) => isToday(order.created_at));
  const bookingsToday = bookings.filter((booking) => isToday(booking.created_at));
  const openOrders = orders.filter((order) => ["pending", "processing", "ready"].includes(order.status)).length;
  const pendingBookings = bookings.filter((booking) => ["pending", "approved", "sample_collected", "processing"].includes(booking.status)).length;
  const paidOrders = orders.filter((order) => order.payment_status === "paid" && order.status !== "cancelled");
  const paidRevenue = paidOrders.reduce((total, order) => total + numeric(order.total_amount), 0);
  const activeStaff = staff.filter((member) => member.status === "active").length;

  const months = lastSixMonths(now);
  const monthlyOrders = months.map((month) => orders.filter((order) => inMonth(order.created_at, month)).length);
  const monthlyBookings = months.map((month) => bookings.filter((booking) => inMonth(booking.created_at, month)).length);
  const performanceChart = renderPerformanceChart(months, monthlyOrders, monthlyBookings);
  const subsidiaryCards = renderSubsidiaries(products, orders, tests, bookings);

  const recentOrders = [...orders].sort(byDateDesc("created_at")).slice(0, 5);
  const recentBookings = [...bookings].sort(byDateDesc("created_at")).slice(0, 5);
  const recentPatients = [...customers].sort(byDateDesc("account_created_at")).slice(0, 4);
  const recentActivity = (state.data.activityLog || []).slice(0, 5);
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const rawName = String(state.user?.name || (state.user?.email ? state.user.email.split("@")[0] : "") || "Owner").trim();
  const firstName = rawName.split(/\s+/)[0] || "Owner";

  const orderRows = recentOrders.length
    ? recentOrders.map((order) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(order.order_code)}</span><span class="admin-cell-sub">${esc(formatDate(order.created_at))}</span></td>
        <td><span class="admin-cell-strong">${esc(order.customer_name)}</span><span class="admin-cell-sub">${esc(order.customer_phone || "No phone")}</span></td>
        <td>${badge(order.channel)}</td>
        <td><span class="admin-cell-strong">${esc(money(order.total_amount))}</span></td>
        <td>${badge(order.status)}</td>
      </tr>`).join("")
    : emptyRow(5, "No orders yet", "Add your first order to see it here.");

  const bookingRows = recentBookings.length
    ? recentBookings.map((booking) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(booking.patient_name)}</span><span class="admin-cell-sub">${esc(booking.test_name)}</span></td>
        <td><span class="admin-cell-sub">${esc(formatDate(booking.appointment_date))}</span></td>
        <td>${badge(booking.status)}</td>
      </tr>`).join("")
    : emptyRow(3, "No bookings yet");

  const patientItems = recentPatients.length
    ? recentPatients.map((customer) => `
      <button type="button" class="admin-content-row" style="width:100%;border:0;background:transparent;text-align:left;cursor:pointer" data-action="manage-customer" data-user-id="${esc(customer.user_id)}">
        <span class="admin-avatar">${esc(initials(displayName(customer), customer.email))}</span>
        <span class="admin-content-meta">
          <strong>${esc(displayName(customer))}</strong>
          <span class="admin-cell-sub">${esc(customer.email || customer.phone || "Customer account")}</span>
        </span>
      </button>`).join("")
    : `<p class="admin-empty"><i class="fas fa-user-plus"></i>No customer accounts yet.</p>`;

  const activityFeed = recentActivity.length
    ? recentActivity.map((item) => `
      <div class="admin-feed-item">
        <span class="admin-feed-icon is-${esc(String(item.category || "system"))}"><i class="fas ${activityIcon(item.category)}" aria-hidden="true"></i></span>
        <div class="admin-feed-copy">
          <strong>${esc(item.summary || humanize(item.action))}</strong>
          <div class="admin-feed-meta">
            ${actorBadge(item.actor_type)}
            ${item.actor_email ? `<span class="admin-cell-sub">${esc(item.actor_email)}</span>` : ""}
          </div>
        </div>
        <span class="admin-feed-time" title="${esc(formatDateTime(item.created_at))}">${esc(relativeTime(item.created_at))}</span>
      </div>`).join("")
    : `<p class="admin-empty"><i class="fas fa-wave-square"></i>${state.activitySetupNeeded ? "Run neon/007_website_activity.sql to start tracking." : "No website activity recorded yet."}</p>`;

  return `
    <section class="admin-hero" aria-labelledby="adminWelcomeTitle">
      <img class="admin-hero-bg" src="assets/hero-office.jpg" alt="" aria-hidden="true">
      <div class="admin-hero-overlay" aria-hidden="true"></div>
      <div class="admin-hero-copy">
        <span class="admin-hero-mark" aria-hidden="true"></span>
        <div>
          <p class="admin-hero-eyebrow">MISTIKAL GROUP &middot; PRIME ADMIN</p>
          <h2 id="adminWelcomeTitle">${esc(greeting)}, ${esc(firstName)}!</h2>
          <p>Here is your Mistikal Group command overview &middot; live from the Neon database.</p>
        </div>
      </div>
      <div class="admin-hero-side">
        <span class="admin-hero-badge"><i class="fas fa-circle" aria-hidden="true"></i> Live data</span>
        <div class="admin-hero-actions">
          <button type="button" class="admin-btn admin-btn-gold" data-action="add-entity" data-entity="order"><i class="fas fa-plus" aria-hidden="true"></i>New order</button>
          <button type="button" class="admin-btn admin-btn-ghost" data-action="add-entity" data-entity="product"><i class="fas fa-box" aria-hidden="true"></i>Add product</button>
          <button type="button" class="admin-btn admin-btn-ghost" data-action="add-entity" data-entity="booking"><i class="fas fa-flask" aria-hidden="true"></i>Add booking</button>
        </div>
      </div>
    </section>

    <section class="admin-kpis" aria-label="Key owner metrics">
      ${ownerKpiCard("fa-building-columns", "Total Subsidiaries", "6", "Active business lines")}
      ${ownerKpiCard("fa-users", "Active Staff", String(activeStaff), "Approved staff accounts")}
      ${ownerKpiCard("fa-bag-shopping", "Orders Today", String(ordersToday.length), `${openOrders} awaiting action`)}
      ${ownerKpiCard("fa-flask-vial", "Bookings Today", String(bookingsToday.length), `${pendingBookings} in progress`)}
      ${ownerKpiCard("fa-wallet", "Paid Revenue", money(paidRevenue), `${paidOrders.length} paid order${paidOrders.length === 1 ? "" : "s"}`)}
    </section>

    <div class="admin-dash-grid">
      <section class="admin-card admin-span-7" aria-labelledby="adminPerformanceTitle">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-chart-column" aria-hidden="true"></i>
            <div>
              <h3 id="adminPerformanceTitle">Group Performance</h3>
              <p>Orders and diagnostics bookings &middot; last 6 months</p>
            </div>
          </div>
          <span class="admin-head-tag">Last 6 months</span>
        </header>
        <div class="admin-card-body">${performanceChart}</div>
      </section>

      <section class="admin-card admin-span-5" aria-labelledby="adminSubsidiariesTitle">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-building-columns" aria-hidden="true"></i>
            <div>
              <h3 id="adminSubsidiariesTitle">Subsidiaries Overview</h3>
              <p>Mistikal Group business lines</p>
            </div>
          </div>
          <span class="admin-head-tag">6 business lines</span>
        </header>
        <div class="admin-sub-grid">${subsidiaryCards}</div>
      </section>
    </div>

    <div class="admin-overview-grid">
      <section class="admin-card">
        <div class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-bag-shopping" aria-hidden="true"></i>
            <div><h3>Recent orders</h3><p>Latest pharmacy, retail, and wholesale activity.</p></div>
          </div>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="orders">View all <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Order</th><th>Customer</th><th>Channel</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>${orderRows}</tbody>
          </table>
        </div>
      </section>

      <div style="display:grid;gap:16px;align-content:start">
        <section class="admin-card">
          <div class="admin-card-head">
            <div class="admin-panel-heading">
              <i class="fas fa-flask-vial" aria-hidden="true"></i>
              <div><h3>Upcoming diagnostics</h3><p>Bookings that still need attention.</p></div>
            </div>
            <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="diagnostics">Open <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
          </div>
          <div class="admin-table-wrap">
            <table class="admin-table">
              <thead><tr><th>Patient &amp; test</th><th>Appointment</th><th>Status</th></tr></thead>
              <tbody>${bookingRows}</tbody>
            </table>
          </div>
        </section>

        <section class="admin-card">
          <div class="admin-card-head">
            <div class="admin-panel-heading">
              <i class="fas fa-user-injured" aria-hidden="true"></i>
              <div><h3>Newest patients</h3><p>Recently created customer accounts.</p></div>
            </div>
            <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="patients">Open <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
          </div>
          <div style="padding:6px 8px">${patientItems}</div>
        </section>

        <section class="admin-card">
          <div class="admin-card-head">
            <div class="admin-panel-heading">
              <i class="fas fa-chart-line" aria-hidden="true"></i>
              <div><h3>Website activity</h3><p>Latest visits, orders, bookings and admin changes.</p></div>
            </div>
            <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="activity">Open <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
          </div>
          <div style="padding:6px 8px">${activityFeed}</div>
        </section>
      </div>
    </div>`;
}

function subsidiaryStat(label, value) {
  return `<div class="admin-sub-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
}

function renderOperations() {
  const { orders, products, bookings, tests, branches, staff } = state.data;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const isToday = (value) => {
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date >= todayStart;
  };
  const openStatuses = ["pending", "processing", "ready"];
  const pendingBookingStatuses = ["pending", "approved", "sample_collected", "processing"];
  const openOrders = orders.filter((order) => openStatuses.includes(order.status));
  const ordersToday = orders.filter((order) => isToday(order.created_at));
  const unpaidOrders = orders.filter((order) => order.payment_status === "unpaid" && order.status !== "cancelled");
  const unpaidValue = unpaidOrders.reduce((total, order) => total + numeric(order.total_amount), 0);
  const pendingBookings = bookings.filter((booking) => pendingBookingStatuses.includes(booking.status));
  const activeProducts = products.filter((product) => product.is_active);
  const lowStock = activeProducts
    .filter((product) => numeric(product.stock) <= 10)
    .sort((a, b) => numeric(a.stock) - numeric(b.stock));
  const activeBranches = branches.filter((branch) => branch.is_active);
  const activeTests = tests.filter((test) => test.is_active);
  const activeStaff = staff.filter((member) => member.status === "active").length;

  const orderQueue = [...openOrders].sort(byDateDesc("created_at")).slice(0, 8);
  const orderRows = orderQueue.length
    ? orderQueue.map((order) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(order.order_code)}</span><span class="admin-cell-sub">${esc(formatDate(order.created_at))}</span></td>
        <td><span class="admin-cell-strong">${esc(order.customer_name)}</span><span class="admin-cell-sub">${esc(order.customer_phone || order.customer_email || "No contact")}</span></td>
        <td>${badge(order.channel)}</td>
        <td><span class="admin-cell-strong">${esc(money(order.total_amount))}</span><span class="admin-cell-sub">${badge(order.payment_status)}</span></td>
        <td>
          <select class="admin-select" data-inline-table="business_orders" data-inline-field="status" data-id="${esc(order.id)}" aria-label="Order status for ${esc(order.order_code)}">
            ${selectOptions(ORDER_STATUSES, order.status)}
          </select>
        </td>
      </tr>`).join("")
    : emptyRow(5, "No open orders", "Pending, processing, and ready orders will appear here.");

  const bookingQueue = [...pendingBookings].sort(byDateDesc("created_at")).slice(0, 8);
  const bookingRows = bookingQueue.length
    ? bookingQueue.map((booking) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(booking.patient_name)}</span><span class="admin-cell-sub">${esc(booking.test_name || "Diagnostics test")}</span></td>
        <td><span class="admin-cell-strong">${esc(formatDate(booking.appointment_date))}</span><span class="admin-cell-sub">${esc(booking.branch || "No branch")}</span></td>
        <td>${badge(booking.status)}</td>
      </tr>`).join("")
    : emptyRow(3, "No pending bookings", "Approved and in-progress bookings will appear here.");

  const lowStockRows = lowStock.length
    ? lowStock.slice(0, 8).map((product) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(product.name)}</span><span class="admin-cell-sub">${esc(product.category || "General")}</span></td>
        <td>${badge(product.business)}</td>
        <td><span class="admin-cell-strong">${esc(String(numeric(product.stock)))}</span><span class="admin-cell-sub">${numeric(product.stock) === 0 ? "Out of stock" : "Low stock"}</span></td>
        <td><span class="admin-cell-strong">${esc(money(product.price))}</span></td>
        <td><button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="product" data-id="${esc(product.id)}"><i class="fas fa-pen" aria-hidden="true"></i>Restock</button></td>
      </tr>`).join("")
    : emptyRow(5, "Stock levels are healthy", "Products with 10 units or fewer will appear here.");

  return `
    <section class="admin-kpis" aria-label="Operations snapshot">
      ${ownerKpiCard("fa-bag-shopping", "Open Orders", String(openOrders.length), `${ordersToday.length} placed today`)}
      ${ownerKpiCard("fa-credit-card", "Awaiting Payment", String(unpaidOrders.length), `${money(unpaidValue)} outstanding`)}
      ${ownerKpiCard("fa-flask-vial", "Pending Bookings", String(pendingBookings.length), `${activeTests.length} active tests`)}
      ${ownerKpiCard("fa-triangle-exclamation", "Low Stock", String(lowStock.length), `of ${activeProducts.length} active products`)}
      ${ownerKpiCard("fa-hospital", "Branches Online", String(activeBranches.length), `of ${branches.length} branches`)}
    </section>

    <div class="admin-dash-grid">
      <section class="admin-card admin-span-7">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-bag-shopping" aria-hidden="true"></i>
            <div><h3>Orders needing action</h3><p>Pending, processing, and ready orders across all business lines.</p></div>
          </div>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="orders">Open orders <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
        </header>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Order</th><th>Customer</th><th>Channel</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>${orderRows}</tbody>
          </table>
        </div>
      </section>

      <section class="admin-card admin-span-5">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-flask-vial" aria-hidden="true"></i>
            <div><h3>Diagnostics queue</h3><p>Bookings still moving through the laboratory.</p></div>
          </div>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="diagnostics">Open <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
        </header>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Patient &amp; test</th><th>Appointment</th><th>Status</th></tr></thead>
            <tbody>${bookingRows}</tbody>
          </table>
        </div>
      </section>
    </div>

    <div class="admin-dash-grid">
      <section class="admin-card admin-span-7">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-boxes-stacked" aria-hidden="true"></i>
            <div><h3>Low stock watchlist</h3><p>Active products with 10 units or fewer.</p></div>
          </div>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="products">Open products <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
        </header>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Product</th><th>Business</th><th>Stock</th><th>Price</th><th></th></tr></thead>
            <tbody>${lowStockRows}</tbody>
          </table>
        </div>
      </section>

      <section class="admin-card admin-span-5">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-bolt" aria-hidden="true"></i>
            <div><h3>Quick actions</h3><p>Create records without leaving the operations view.</p></div>
          </div>
        </header>
        <div class="admin-settings-actions">
          <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="add-entity" data-entity="order"><i class="fas fa-plus" aria-hidden="true"></i>New order</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="add-entity" data-entity="product"><i class="fas fa-box" aria-hidden="true"></i>Add product</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="add-entity" data-entity="booking"><i class="fas fa-flask" aria-hidden="true"></i>Add booking</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="add-entity" data-entity="test"><i class="fas fa-vial" aria-hidden="true"></i>Add test</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="add-entity" data-entity="branch"><i class="fas fa-hospital" aria-hidden="true"></i>Add branch</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="add-entity" data-entity="staff"><i class="fas fa-user-plus" aria-hidden="true"></i>Add staff</button>
        </div>
        <div class="admin-settings-list">
          <div class="admin-settings-row"><span>Open orders</span><strong>${openOrders.length}</strong></div>
          <div class="admin-settings-row"><span>Bookings awaiting action</span><strong>${pendingBookings.length}</strong></div>
          <div class="admin-settings-row"><span>Active staff</span><strong>${activeStaff}</strong></div>
        </div>
      </section>
    </div>`;
}

function renderSubsidiariesView() {
  const { products, orders, bookings, tests, branches } = state.data;
  const channelOf = (order) => String(order.channel || "").toLowerCase();
  const channelOrders = (channel) => orders.filter((order) => channelOf(order) === channel);
  const channelProducts = (channel) => products.filter((product) => String(product.business || "").toLowerCase() === channel);
  const channelRevenue = (channel) => channelOrders(channel)
    .filter((order) => order.status !== "cancelled")
    .reduce((total, order) => total + numeric(order.total_amount), 0);
  const activeProducts = (channel) => channelProducts(channel).filter((product) => product.is_active).length;
  const lowStock = (channel) => channelProducts(channel).filter((product) => product.is_active && numeric(product.stock) <= 10).length;
  const activeTestCount = tests.filter((test) => test.is_active).length;
  const activeBranches = branches.filter((branch) => branch.is_active).length;
  const pendingBookings = bookings.filter((booking) => ["pending", "approved", "sample_collected", "processing"].includes(booking.status)).length;
  const totalPaid = orders
    .filter((order) => order.payment_status === "paid" && order.status !== "cancelled")
    .reduce((total, order) => total + numeric(order.total_amount), 0);

  const businessMeta = {
    pharmacy: { name: "Mistikal Pharmacy", desc: "Pharmaceutical Business", icon: "fa-capsules", href: "pharmacy.html" },
    retail: { name: "Mistikal Retail", desc: "Retail & Commerce", icon: "fa-bag-shopping", href: "retail.html" },
    wholesale: { name: "Mistikal Wholesale", desc: "Wholesale Supply", icon: "fa-boxes-stacked", href: "wholesale.html" },
  };

  const businessPanels = BUSINESSES.map((channel) => {
    const meta = businessMeta[channel];
    return `
      <section class="admin-card admin-sub-panel">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas ${meta.icon}" aria-hidden="true"></i>
            <div><h3>${esc(meta.name)}</h3><p>${esc(meta.desc)}</p></div>
          </div>
          <a class="admin-head-tag" href="${meta.href}">Public page <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
        </header>
        <div class="admin-sub-stats">
          ${subsidiaryStat("Active products", String(activeProducts(channel)))}
          ${subsidiaryStat("Low stock", String(lowStock(channel)))}
          ${subsidiaryStat("Orders", String(channelOrders(channel).length))}
          ${subsidiaryStat("Order value", money(channelRevenue(channel)))}
        </div>
        <div class="admin-sub-actions">
          <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="goto" data-target="orders"><i class="fas fa-bag-shopping" aria-hidden="true"></i>Manage orders</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="products"><i class="fas fa-box" aria-hidden="true"></i>Manage products</button>
        </div>
      </section>`;
  }).join("");

  const diagnosticsPanel = `
    <section class="admin-card admin-sub-panel">
      <header class="admin-card-head">
        <div class="admin-panel-heading">
          <i class="fas fa-microscope" aria-hidden="true"></i>
          <div><h3>Mistikal Diagnostics</h3><p>Laboratory Services</p></div>
        </div>
        <a class="admin-head-tag" href="diagnostics.html">Public page <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
      </header>
      <div class="admin-sub-stats">
        ${subsidiaryStat("Active tests", String(activeTestCount))}
        ${subsidiaryStat("Active branches", String(activeBranches))}
        ${subsidiaryStat("Bookings", String(bookings.length))}
        ${subsidiaryStat("Pending", String(pendingBookings))}
      </div>
      <div class="admin-sub-actions">
        <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="open-diagnostics" data-tab="bookings"><i class="fas fa-calendar-check" aria-hidden="true"></i>Bookings</button>
        <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="open-diagnostics" data-tab="tests"><i class="fas fa-vial" aria-hidden="true"></i>Tests</button>
        <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="open-diagnostics" data-tab="branches"><i class="fas fa-hospital" aria-hidden="true"></i>Branches</button>
      </div>
    </section>`;

  const venturePanel = (name, desc, icon, href, focus) => `
    <section class="admin-card admin-sub-panel">
      <header class="admin-card-head">
        <div class="admin-panel-heading">
          <i class="fas ${icon}" aria-hidden="true"></i>
          <div><h3>${esc(name)}</h3><p>${esc(desc)}</p></div>
        </div>
        <a class="admin-head-tag" href="${href}">Public page <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
      </header>
      <div class="admin-sub-stats">
        ${subsidiaryStat("Category", desc)}
        ${subsidiaryStat("Focus", focus)}
        ${subsidiaryStat("Status", "Group venture")}
      </div>
      <div class="admin-sub-actions">
        <a class="admin-btn admin-btn-primary admin-btn-sm" href="${href}"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>Open public page</a>
      </div>
    </section>`;

  return `
    <section class="admin-kpis" aria-label="Subsidiary metrics">
      ${ownerKpiCard("fa-building-columns", "Total Subsidiaries", "6", "Active business lines")}
      ${ownerKpiCard("fa-boxes-stacked", "Active Products", String(products.filter((product) => product.is_active).length), "Across three commerce lines")}
      ${ownerKpiCard("fa-bag-shopping", "Total Orders", String(orders.length), `${money(totalPaid)} paid revenue`)}
      ${ownerKpiCard("fa-microscope", "Diagnostics Tests", String(activeTestCount), `${activeBranches} active branches`)}
      ${ownerKpiCard("fa-calendar-check", "Diagnostics Bookings", String(bookings.length), `${pendingBookings} awaiting action`)}
    </section>

    <div class="admin-subs-grid">
      ${businessPanels}
      ${diagnosticsPanel}
      ${venturePanel("Mistikal Properties", "Real Estate & Development", "fa-building", "properties.html", "Property portfolio")}
      ${venturePanel("Mistikal Enterprises", "Business Ventures", "fa-briefcase", "enterprises.html", "New ventures")}
    </div>

    <section class="admin-card" style="padding:16px 18px">
      <p class="admin-card-note" style="margin:0">
        Each subsidiary keeps its own public page and operational records. Use <strong>Manage orders</strong> or <strong>Manage products</strong> to work on a commerce line; staff roles only see the business lines and actions allowed by their scope, and Neon RLS enforces every write.
      </p>
    </section>`;
}

function renderPerformanceView() {
  const { orders, bookings, tests, branches } = state.data;
  const now = new Date();
  const inMonth = (value, month) => {
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date >= month.start && date < month.end;
  };
  const months = lastSixMonths(now);
  const monthlyOrders = months.map((month) => orders.filter((order) => inMonth(order.created_at, month)).length);
  const monthlyBookings = months.map((month) => bookings.filter((booking) => inMonth(booking.created_at, month)).length);
  const paidOrders = orders.filter((order) => order.payment_status === "paid" && order.status !== "cancelled");
  const paidRevenue = paidOrders.reduce((total, order) => total + numeric(order.total_amount), 0);
  const averagePaidOrder = paidOrders.length ? paidRevenue / paidOrders.length : 0;
  const completedOrders = orders.filter((order) => order.status === "completed").length;
  const completedBookings = bookings.filter((booking) => booking.status === "completed").length;
  const activeTests = tests.filter((test) => test.is_active).length;
  const activeBranches = branches.filter((branch) => branch.is_active).length;

  const channels = BUSINESSES.map((channel) => {
    const channelOrders = orders.filter((order) => String(order.channel || "").toLowerCase() === channel && order.status !== "cancelled");
    const paid = channelOrders.filter((order) => order.payment_status === "paid");
    return {
      channel,
      orders: channelOrders.length,
      value: channelOrders.reduce((total, order) => total + numeric(order.total_amount), 0),
      paid: paid.reduce((total, order) => total + numeric(order.total_amount), 0),
    };
  });
  const maxChannelValue = Math.max(1, ...channels.map((channel) => channel.value));
  const channelRows = channels.map((channel) => `
    <tr>
      <td>${badge(channel.channel)}</td>
      <td><span class="admin-cell-strong">${channel.orders}</span></td>
      <td><span class="admin-cell-strong">${esc(money(channel.value))}</span><span class="admin-cell-sub">${esc(money(channel.paid))} paid</span></td>
      <td><div class="admin-bar-track" style="margin:0"><span class="admin-bar-fill" style="width:${Math.max(4, Math.round((channel.value / maxChannelValue) * 100))}%"></span></div></td>
    </tr>`).join("");

  const statusBars = (statuses, rows) => statuses.map((status) => {
    const count = rows.filter((row) => row.status === status).length;
    const width = rows.length ? Math.max(2, Math.round((count / rows.length) * 100)) : 0;
    return `
      <div class="admin-bar-row">
        <div class="admin-bar-head">
          <span class="admin-cell-strong">${esc(humanize(status))}</span>
          <span class="admin-bar-count">${count}</span>
        </div>
        <div class="admin-bar-track"><span class="admin-bar-fill" style="width:${width}%"></span></div>
      </div>`;
  }).join("");

  return `
    <section class="admin-kpis" aria-label="Performance metrics">
      ${ownerKpiCard("fa-bag-shopping", "Total Orders", String(orders.length), `${completedOrders} completed`)}
      ${ownerKpiCard("fa-wallet", "Paid Revenue", money(paidRevenue), `${paidOrders.length} paid orders`)}
      ${ownerKpiCard("fa-coins", "Average Paid Order", money(averagePaidOrder), "Across paid orders")}
      ${ownerKpiCard("fa-flask-vial", "Diagnostics Bookings", String(bookings.length), `${completedBookings} completed`)}
      ${ownerKpiCard("fa-vial-circle-check", "Active Tests", String(activeTests), `${activeBranches} active branches`)}
    </section>

    <section class="admin-card" style="margin-bottom:16px">
      <header class="admin-card-head">
        <div class="admin-panel-heading">
          <i class="fas fa-chart-column" aria-hidden="true"></i>
          <div><h3>Group Performance</h3><p>Orders and diagnostics bookings over the last six months.</p></div>
        </div>
        <span class="admin-head-tag">Last 6 months</span>
      </header>
      <div class="admin-card-body">${renderPerformanceChart(months, monthlyOrders, monthlyBookings)}</div>
    </section>

    <div class="admin-dash-grid">
      <section class="admin-card admin-span-7">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-building" aria-hidden="true"></i>
            <div><h3>Channel performance</h3><p>Order volume and value by business line.</p></div>
          </div>
          <span class="admin-head-tag">All time</span>
        </header>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Channel</th><th>Orders</th><th>Value</th><th>Share</th></tr></thead>
            <tbody>${channelRows}</tbody>
          </table>
        </div>
      </section>

      <div class="admin-panel-stack admin-span-5">
        <section class="admin-card">
          <header class="admin-card-head">
            <div class="admin-panel-heading">
              <i class="fas fa-bag-shopping" aria-hidden="true"></i>
              <div><h3>Order status</h3><p>Distribution of all orders.</p></div>
            </div>
          </header>
          <div class="admin-bars">${statusBars(ORDER_STATUSES, orders)}</div>
        </section>

        <section class="admin-card">
          <header class="admin-card-head">
            <div class="admin-panel-heading">
              <i class="fas fa-flask-vial" aria-hidden="true"></i>
              <div><h3>Booking status</h3><p>Distribution of diagnostics bookings.</p></div>
            </div>
          </header>
          <div class="admin-bars">${statusBars(BOOKING_STATUSES, bookings)}</div>
        </section>
      </div>
    </div>`;
}

function renderSettings() {
  const user = state.user || {};
  const displayLabel = String(user.name || "").trim()
    || (user.email ? String(user.email).split("@")[0] : "Prime Admin");
  const ownerEmail = user.email || "Owner account";
  const activeStaff = state.data.staff.filter((member) => member.status === "active").length;

  const setupLabel = (needed) => needed ? "Setup needed" : "Connected";

  return `
    <div class="admin-dash-grid">
      <section class="admin-card admin-span-5">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-user-shield" aria-hidden="true"></i>
            <div><h3>Owner account</h3><p>Signed-in prime admin identity.</p></div>
          </div>
          <span class="admin-head-tag">Owner</span>
        </header>
        <div class="admin-profile">
          <span class="admin-avatar" aria-hidden="true">${esc(initials(displayLabel, ownerEmail))}</span>
          <div class="admin-profile-copy">
            <strong>${esc(displayLabel)}</strong>
            <span>${esc(ownerEmail)}</span>
          </div>
        </div>
        <div class="admin-settings-list">
          <div class="admin-settings-row"><span>Access level</span><strong>Prime Admin &middot; Owner</strong></div>
          <div class="admin-settings-row"><span>Staff accounts</span><strong>${activeStaff} active of ${state.data.staff.length}</strong></div>
          <div class="admin-settings-row"><span>Session</span><strong>Signed in</strong></div>
        </div>
        <div class="admin-settings-actions">
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="sign-out"><i class="fas fa-right-from-bracket" aria-hidden="true"></i>Sign out</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="reload-app"><i class="fas fa-rotate" aria-hidden="true"></i>Reload latest version</button>
        </div>
      </section>

      <section class="admin-card admin-span-7">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-database" aria-hidden="true"></i>
            <div><h3>Workspace &amp; data</h3><p>Live connection, deployment, and setup status.</p></div>
          </div>
          <span class="admin-head-tag">Live</span>
        </header>
        <div class="admin-settings-list">
          <div class="admin-settings-row"><span>Database</span><strong>Neon Postgres &middot; ${esc(setupLabel(state.setupNeeded))}</strong></div>
          <div class="admin-settings-row"><span>Staff accounts</span><strong>${esc(setupLabel(state.staffSetupNeeded))}</strong></div>
          <div class="admin-settings-row"><span>Website activity</span><strong>${esc(setupLabel(state.activitySetupNeeded))}</strong></div>
          <div class="admin-settings-row"><span>Deploy version</span><strong>${esc(ASSET_VERSION)}</strong></div>
          <div class="admin-settings-row"><span>Access control</span><strong>Owner allow-list + Neon RLS</strong></div>
        </div>
        <div class="admin-settings-actions">
          <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="refresh-data"><i class="fas fa-rotate" aria-hidden="true"></i>Refresh live data</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="content"><i class="fas fa-pen-to-square" aria-hidden="true"></i>Site content</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="staff"><i class="fas fa-users" aria-hidden="true"></i>Staff directory</button>
        </div>
      </section>
    </div>

    <div class="admin-dash-grid">
      <section class="admin-card admin-span-7">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-grip" aria-hidden="true"></i>
            <div><h3>Owner shortcuts</h3><p>Jump to the owner tools used most often.</p></div>
          </div>
        </header>
        <div class="admin-settings-actions">
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="operations"><i class="fas fa-list-check" aria-hidden="true"></i>Operations</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="subsidiaries"><i class="fas fa-building-columns" aria-hidden="true"></i>Subsidiaries</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="performance"><i class="fas fa-chart-column" aria-hidden="true"></i>Performance</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="activity"><i class="fas fa-chart-line" aria-hidden="true"></i>Activity</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="patients"><i class="fas fa-user-injured" aria-hidden="true"></i>Patients</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="orders"><i class="fas fa-bag-shopping" aria-hidden="true"></i>Orders</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="products"><i class="fas fa-boxes-stacked" aria-hidden="true"></i>Products</button>
          <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="goto" data-target="diagnostics"><i class="fas fa-flask-vial" aria-hidden="true"></i>Diagnostics</button>
        </div>
      </section>

      <section class="admin-card admin-span-5">
        <header class="admin-card-head">
          <div class="admin-panel-heading">
            <i class="fas fa-globe" aria-hidden="true"></i>
            <div><h3>Public pages</h3><p>Open the live customer-facing website.</p></div>
          </div>
        </header>
        <div class="admin-settings-list">
          <a class="admin-settings-row" href="home.html"><span>Main website</span><strong>Open <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></strong></a>
          <a class="admin-settings-row" href="pharmacy.html"><span>Mistikal Pharmacy</span><strong>Open <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></strong></a>
          <a class="admin-settings-row" href="diagnostics.html"><span>Mistikal Diagnostics</span><strong>Open <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></strong></a>
          <a class="admin-settings-row" href="staff.html"><span>Staff workspace</span><strong>Open <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></strong></a>
        </div>
      </section>
    </div>`;
}

function renderActivity() {
  const log = state.data.activityLog || [];
  const views = state.data.pageViews || [];
  const metrics = activityMetrics();
  const query = state.filters.activitySearch.trim().toLowerCase();
  const categories = ["orders", "bookings", "products", "tests", "branches", "content", "customers", "system"];
  const actorTypes = ["owner", "customer", "guest", "system"];
  const rows = log.filter((item) => {
    if (state.filters.activityCategory !== "all" && item.category !== state.filters.activityCategory) return false;
    if (state.filters.activityActor !== "all" && item.actor_type !== state.filters.activityActor) return false;
    if (!query) return true;
    return [
      item.summary,
      item.action,
      item.actor_email,
      item.entity_type,
      item.entity_id,
      item.category,
      item.actor_type,
    ].join(" ").toLowerCase().includes(query);
  });
  const visible = rows.slice(0, 200);
  const filtered = Boolean(query)
    || state.filters.activityCategory !== "all"
    || state.filters.activityActor !== "all";

  const notice = state.activitySetupNeeded
    ? `<div class="admin-banner" style="margin:0 0 18px"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div><strong>Activity tracking is not set up yet</strong><p>Run neon/007_website_activity.sql in the Neon SQL Editor on the production branch, then press Refresh. Page views and website change history will appear here automatically.</p></div></div>`
    : "";

  const activityBody = visible.length
    ? visible.map((item) => `
      <tr>
        <td>
          <span class="admin-cell-strong">${esc(relativeTime(item.created_at))}</span>
          <span class="admin-cell-sub" title="${esc(formatDateTime(item.created_at))}">${esc(formatDateTime(item.created_at))}</span>
        </td>
        <td>
          <span class="admin-cell-strong">${esc(item.summary || humanize(item.action))}</span>
          <span class="admin-cell-sub">${esc(humanize(item.action))}${item.entity_type ? ` · ${esc(humanize(item.entity_type))}` : ""}</span>
        </td>
        <td>${badge(item.category || "system")}</td>
        <td>
          ${actorBadge(item.actor_type)}
          ${item.actor_email
            ? `<span class="admin-cell-sub">${esc(item.actor_email)}</span>`
            : item.actor_user_id
              ? `<span class="admin-cell-sub">${esc(String(item.actor_user_id).slice(0, 10))}…</span>`
              : ""}
        </td>
      </tr>`).join("")
    : emptyRow(
        4,
        "No activity events match",
        filtered
          ? "Try a different search or filter."
          : "Page views, orders, bookings, account actions and admin changes will appear here.",
      );

  const topPages = Array.isArray(metrics.topPages) ? metrics.topPages : [];
  const maxTop = Math.max(1, ...topPages.map((page) => numeric(page.views, 0)));
  const topPagesHtml = topPages.length
    ? topPages.map((page) => {
        const count = numeric(page.views, 0);
        const width = Math.max(4, Math.round((count / maxTop) * 100));
        return `
          <div class="admin-bar-row">
            <div class="admin-bar-head">
              <span class="admin-cell-strong">${esc(page.page_title || page.page_path || "/")}</span>
              <span class="admin-bar-count">${count}</span>
            </div>
            <div class="admin-bar-track"><span class="admin-bar-fill" style="width:${width}%"></span></div>
            <span class="admin-cell-sub">${esc(page.page_path || "")}</span>
          </div>`;
      }).join("")
    : `<p class="admin-empty"><i class="fas fa-chart-simple"></i>No page views in the last 7 days.</p>`;

  const referrerCounts = new Map();
  views.forEach((view) => {
    let label = String(view.referrer || "").trim();
    if (!label) {
      label = "Direct / none";
    } else if (label.startsWith("/")) {
      label = `Internal · ${label.split("?")[0]}`;
    } else {
      try {
        label = new URL(label).hostname || label;
      } catch {
        // Keep the raw referrer text if it cannot be parsed.
      }
    }
    referrerCounts.set(label, (referrerCounts.get(label) || 0) + 1);
  });
  const topReferrers = [...referrerCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const referrerHtml = topReferrers.length
    ? topReferrers.map(([label, count]) => `
      <div class="admin-source-row">
        <span class="admin-cell-strong">${esc(label)}</span>
        <span class="admin-source-count">${count}</span>
      </div>`).join("")
    : `<p class="admin-empty"><i class="fas fa-arrow-right-to-bracket"></i>No traffic sources yet.</p>`;

  const recentViews = views.slice(0, 30);
  const pageViewBody = recentViews.length
    ? recentViews.map((view) => `
      <tr>
        <td>
          <span class="admin-cell-strong">${esc(relativeTime(view.created_at))}</span>
          <span class="admin-cell-sub">${esc(formatDateTime(view.created_at))}</span>
        </td>
        <td>
          <span class="admin-cell-strong">${esc(view.page_title || humanize(String(view.page_path || "").split("/").pop() || "Page"))}</span>
          <span class="admin-cell-sub">${esc(view.page_path || "")}</span>
        </td>
        <td><span class="admin-cell-clip">${esc(view.referrer || "Direct")}</span></td>
        <td><span class="admin-cell-sub">${view.session_id ? `${esc(String(view.session_id).slice(0, 8))}…` : "Unknown"}</span></td>
      </tr>`).join("")
    : emptyRow(4, "No page views recorded yet", "Open the public website in another tab, or wait for visitors to arrive.");

  return `
    ${notice}
    <section class="admin-stats" aria-label="Website activity summary">
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Live visitors</span><span class="admin-stat-icon is-blue"><i class="fas fa-tower-broadcast"></i></span></div>
        <strong><span class="admin-live-dot" aria-hidden="true"></span>${metrics.liveVisitors}</strong>
        <small>Active in the last 5 minutes</small>
      </article>
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Page views today</span><span class="admin-stat-icon is-navy"><i class="fas fa-eye"></i></span></div>
        <strong>${metrics.viewsToday}</strong>
        <small>${metrics.visitorsToday} unique visit${metrics.visitorsToday === 1 ? "" : "s"} today</small>
      </article>
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Last 7 days</span><span class="admin-stat-icon is-green"><i class="fas fa-chart-column"></i></span></div>
        <strong>${metrics.views7d}</strong>
        <small>${metrics.viewsTotal} page views all-time</small>
      </article>
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Events today</span><span class="admin-stat-icon is-purple"><i class="fas fa-bolt"></i></span></div>
        <strong>${metrics.activityToday}</strong>
        <small>${metrics.activityTotal} recorded event${metrics.activityTotal === 1 ? "" : "s"} in total</small>
      </article>
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Orders today</span><span class="admin-stat-icon is-gold"><i class="fas fa-bag-shopping"></i></span></div>
        <strong>${metrics.ordersToday}</strong>
        <small>New storefront orders</small>
      </article>
      <article class="admin-stat">
        <div class="admin-stat-top"><span class="admin-stat-label">Bookings today</span><span class="admin-stat-icon is-red"><i class="fas fa-flask-vial"></i></span></div>
        <strong>${metrics.bookingsToday}</strong>
        <small>New diagnostics bookings</small>
      </article>
    </section>

    <div class="admin-activity-grid">
      <section class="admin-card">
        <div class="admin-card-head">
          <div><h3>Website activity log</h3><p>Orders, bookings, account actions, catalogue and content changes.</p></div>
          <span class="admin-live-chip"><span class="admin-live-dot" aria-hidden="true"></span>Live · refreshes every 30s</span>
        </div>
        <div class="admin-toolbar">
          <div class="admin-search">
            <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input class="admin-input" id="filter-activitySearch" data-filter="activitySearch" type="search" placeholder="Search events, people, references…" value="${esc(state.filters.activitySearch)}">
          </div>
          <select class="admin-select" id="filter-activityCategory" data-filter="activityCategory" aria-label="Filter by category">
            ${selectOptions(optionsWithAll("All categories", categories), state.filters.activityCategory)}
          </select>
          <select class="admin-select" id="filter-activityActor" data-filter="activityActor" aria-label="Filter by actor">
            ${selectOptions(optionsWithAll("All people", actorTypes), state.filters.activityActor)}
          </select>
          <span class="admin-toolbar-spacer"></span>
          <span class="admin-filter-count">${rows.length} event${rows.length === 1 ? "" : "s"}${rows.length > 200 ? " · showing latest 200" : ""}</span>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>When</th><th>Event</th><th>Category</th><th>Actor</th></tr></thead>
            <tbody>${activityBody}</tbody>
          </table>
        </div>
      </section>

      <div class="admin-activity-side">
        <section class="admin-card">
          <div class="admin-card-head">
            <div><h3>Top pages</h3><p>Most visited pages in the last 7 days.</p></div>
          </div>
          <div class="admin-bars">${topPagesHtml}</div>
        </section>
        <section class="admin-card">
          <div class="admin-card-head">
            <div><h3>Traffic sources</h3><p>From the latest recorded page views.</p></div>
          </div>
          <div class="admin-sources">${referrerHtml}</div>
        </section>
      </div>
    </div>

    <section class="admin-card" style="margin-top:18px">
      <div class="admin-card-head">
        <div><h3>Recent page views</h3><p>Latest visits across the public website.</p></div>
        <span class="admin-filter-count">${recentViews.length} of ${views.length} loaded</span>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>When</th><th>Page</th><th>Referrer</th><th>Visit</th></tr></thead>
          <tbody>${pageViewBody}</tbody>
        </table>
      </div>
    </section>`;
}

function renderPatients() {
  const query = state.filters.patientSearch.trim().toLowerCase();
  const rows = [...state.data.customers]
    .filter((customer) => {
      if (!query) return true;
      return [displayName(customer), customer.email, customer.phone, customer.auth_name]
        .join(" ")
        .toLowerCase()
        .includes(query);
    })
    .sort(byDateDesc("account_created_at"));

  const body = rows.length
    ? rows.map((customer) => `
      <tr>
        <td>
          <div class="admin-main-cell">
            <span class="admin-avatar">${esc(initials(displayName(customer), customer.email))}</span>
            <div>
              <span class="admin-cell-strong">${esc(displayName(customer))}</span>
              <span class="admin-cell-sub">${esc(customer.email || "Email not available")}</span>
            </div>
          </div>
        </td>
        <td>
          <span class="admin-cell-strong">${esc(customer.phone || "—")}</span>
          <span class="admin-cell-sub">${customer.email_verified === true ? "Email verified" : customer.email_verified === false ? "Email not verified" : "Account"}</span>
        </td>
        <td>${customer.address_count != null ? `<span class="admin-badge is-neutral">${Number(customer.address_count)} saved</span>` : `<span class="admin-cell-sub">—</span>`}</td>
        <td><span class="admin-cell-sub">${esc(formatDate(customer.account_created_at))}</span></td>
        <td>
          <div class="admin-row-actions">
            <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="manage-customer" data-user-id="${esc(customer.user_id)}">
              <i class="fas fa-user-pen" aria-hidden="true"></i>Manage
            </button>
          </div>
        </td>
      </tr>`).join("")
    : emptyRow(5, "No patient accounts found", query ? "Try a different search." : "New customer sign-ups will appear here automatically.");

  const fallbackNotice = state.customersFallback
    ? `<div class="admin-banner" style="margin:14px 18px 0"><i class="fas fa-circle-info"></i><div><strong>Limited patient directory</strong><p>Neon Auth emails and address counts are unavailable until neon/003_admin_dashboard.sql is run in the Neon SQL Editor.</p></div></div>`
    : "";

  return `
    <section class="admin-card">
      <div class="admin-toolbar">
        <div class="admin-search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input class="admin-input" id="filter-patientSearch" data-filter="patientSearch" type="search" placeholder="Search patients by name, email, or phone…" value="${esc(state.filters.patientSearch)}">
        </div>
        <span class="admin-toolbar-spacer"></span>
        <span class="admin-filter-count">${rows.length} of ${state.data.customers.length} patients</span>
      </div>
      ${fallbackNotice}
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Customer</th><th>Phone</th><th>Addresses</th><th>Joined</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>`;
}

function renderOrders() {
  const query = state.filters.orderSearch.trim().toLowerCase();
  const rows = state.data.orders.filter((order) => {
    if (state.filters.orderChannel !== "all" && order.channel !== state.filters.orderChannel) return false;
    if (state.filters.orderStatus !== "all" && order.status !== state.filters.orderStatus) return false;
    if (!query) return true;
    return [order.order_code, order.customer_name, order.customer_phone, order.customer_email, order.items_summary, order.branch, order.notes]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });

  const body = rows.length
    ? rows.map((order) => {
        const writable = canWriteRow("orders", order.channel);
        return `
      <tr>
        <td><span class="admin-cell-strong">${esc(order.order_code)}</span><span class="admin-cell-sub">${esc(formatDateTime(order.created_at))}</span></td>
        <td>
          <span class="admin-cell-strong">${esc(order.customer_name)}</span>
          <span class="admin-cell-sub">${esc(order.customer_phone || order.customer_email || "No contact")}</span>
        </td>
        <td>${badge(order.channel)}</td>
        <td><span class="admin-cell-clip">${esc(order.items_summary || "No items listed")}</span></td>
        <td><span class="admin-cell-strong">${esc(money(order.total_amount))}</span><span class="admin-cell-sub">${badge(order.payment_status)}</span></td>
        <td>
          ${writable
            ? `<select class="admin-select" data-inline-table="business_orders" data-inline-field="status" data-id="${esc(order.id)}" aria-label="Order status for ${esc(order.order_code)}">
                ${selectOptions(ORDER_STATUSES, order.status)}
              </select>`
            : badge(order.status)}
        </td>
        <td>
          ${writable
            ? `<div class="admin-row-actions">
                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="order" data-id="${esc(order.id)}" title="Edit order"><i class="fas fa-pen" aria-hidden="true"></i></button>
                <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-action="delete-entity" data-entity="order" data-id="${esc(order.id)}" title="Delete order" aria-label="Delete order ${esc(order.order_code)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
              </div>`
            : `<span class="admin-cell-sub" style="margin:0">View only</span>`}
        </td>
      </tr>`;
      }).join("")
    : emptyRow(7, "No orders match", "Adjust the filters or add a new order.");

  const channelFilterOptions = state.ownerMode
    ? BUSINESSES
    : (state.scope && state.scope.channels.length ? state.scope.channels : BUSINESSES);

  return `
    <section class="admin-card">
      <div class="admin-toolbar">
        <div class="admin-search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input class="admin-input" id="filter-orderSearch" data-filter="orderSearch" type="search" placeholder="Search orders, customers, items…" value="${esc(state.filters.orderSearch)}">
        </div>
        <select class="admin-select" id="filter-orderChannel" data-filter="orderChannel" aria-label="Filter by channel">
          ${selectOptions(optionsWithAll("All channels", channelFilterOptions), state.filters.orderChannel)}
        </select>
        <select class="admin-select" id="filter-orderStatus" data-filter="orderStatus" aria-label="Filter by status">
          ${selectOptions(optionsWithAll("All statuses", ORDER_STATUSES), state.filters.orderStatus)}
        </select>
        <span class="admin-toolbar-spacer"></span>
        ${roleWrites("orders")
          ? `<button type="button" class="admin-btn admin-btn-primary" data-action="add-entity" data-entity="order"><i class="fas fa-plus" aria-hidden="true"></i>New order</button>`
          : `<span class="admin-filter-count">Read-only access</span>`}
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Order</th><th>Customer</th><th>Channel</th><th>Items</th><th>Total &amp; payment</th><th>Status</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>`;
}

function renderProducts() {
  const query = state.filters.productSearch.trim().toLowerCase();
  const rows = state.data.products.filter((product) => {
    if (state.filters.productBusiness !== "all" && product.business !== state.filters.productBusiness) return false;
    if (!query) return true;
    return [product.name, product.category, product.description, product.business].join(" ").toLowerCase().includes(query);
  });

  const body = rows.length
    ? rows.map((product) => {
        const writable = canWriteRow("products", product.business);
        return `
      <tr>
        <td>
          <span class="admin-cell-strong">${esc(product.name)}</span>
          <span class="admin-cell-sub">${esc(product.category || "General")}${product.description ? ` · ${esc(product.description)}` : ""}</span>
        </td>
        <td>${badge(product.business)}</td>
        <td><span class="admin-cell-strong">${esc(money(product.price))}</span></td>
        <td>
          <span class="admin-cell-strong">${Number(product.stock)}</span>
          ${Number(product.stock) <= 10 ? `<span class="admin-cell-sub" style="color:#a87317">Low stock</span>` : ""}
        </td>
        <td>
          ${writable
            ? `<div style="display:flex;align-items:center;gap:9px">
                <button type="button" class="admin-switch ${product.is_active ? "is-on" : ""}" role="switch" aria-checked="${product.is_active ? "true" : "false"}" aria-label="Toggle ${esc(product.name)} active" data-action="toggle-active" data-table="business_products" data-id="${esc(product.id)}" data-field="is_active" data-value="${product.is_active ? "true" : "false"}"></button>
                <span class="admin-cell-sub" style="margin:0">${product.is_active ? "Active" : "Hidden"}</span>
              </div>`
            : `<span class="admin-badge ${product.is_active ? "is-green" : "is-neutral"}">${product.is_active ? "Active" : "Hidden"}</span>`}
        </td>
        <td>
          ${writable
            ? `<div class="admin-row-actions">
                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="product" data-id="${esc(product.id)}" title="Edit product"><i class="fas fa-pen" aria-hidden="true"></i></button>
                <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-action="delete-entity" data-entity="product" data-id="${esc(product.id)}" title="Delete product" aria-label="Delete product ${esc(product.name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
              </div>`
            : `<span class="admin-cell-sub" style="margin:0">View only</span>`}
        </td>
      </tr>`;
      }).join("")
    : emptyRow(6, "No products found", "Try another search or add a product.");

  const businessFilterOptions = state.ownerMode
    ? BUSINESSES
    : (state.scope && state.scope.channels.length ? state.scope.channels : BUSINESSES);

  return `
    <section class="admin-card">
      <div class="admin-toolbar">
        <div class="admin-search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input class="admin-input" id="filter-productSearch" data-filter="productSearch" type="search" placeholder="Search products by name, category, description…" value="${esc(state.filters.productSearch)}">
        </div>
        <select class="admin-select" id="filter-productBusiness" data-filter="productBusiness" aria-label="Filter by business line">
          ${selectOptions(optionsWithAll("All business lines", businessFilterOptions), state.filters.productBusiness)}
        </select>
        <span class="admin-toolbar-spacer"></span>
        ${roleWrites("products")
          ? `<button type="button" class="admin-btn admin-btn-primary" data-action="add-entity" data-entity="product"><i class="fas fa-plus" aria-hidden="true"></i>Add product</button>`
          : `<span class="admin-filter-count">Read-only access</span>`}
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Product</th><th>Business</th><th>Price</th><th>Stock</th><th>Visibility</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>`;
}

function renderDiagnostics() {
  const tabs = [
    ["bookings", "Bookings", state.data.bookings.length],
    ["tests", "Test catalogue", state.data.tests.length],
    ["branches", "Branches", state.data.branches.length],
  ];
  const subtabs = `<div class="admin-subtabs" role="tablist" aria-label="Diagnostics sections">
    ${tabs.map(([tab, label, count]) => `
      <button type="button" class="admin-subtab ${state.diagTab === tab ? "is-active" : ""}" role="tab" aria-selected="${state.diagTab === tab ? "true" : "false"}" data-action="diag-tab" data-tab="${tab}">
        ${esc(label)} <span style="opacity:.68">(${count})</span>
      </button>`).join("")}
  </div>`;

  if (state.diagTab === "tests") return subtabs + renderDiagTests();
  if (state.diagTab === "branches") return subtabs + renderDiagBranches();
  return subtabs + renderDiagBookings();
}

function renderDiagBookings() {
  const query = state.filters.bookingSearch.trim().toLowerCase();
  const rows = state.data.bookings.filter((booking) => {
    if (state.filters.bookingStatus !== "all" && booking.status !== state.filters.bookingStatus) return false;
    if (!query) return true;
    return [booking.reference, booking.patient_name, booking.phone, booking.email, booking.test_name, booking.branch, booking.notes]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });

  const writable = roleWrites("diagnostics");
  const body = rows.length
    ? rows.map((booking) => `
      <tr>
        <td><span class="admin-cell-strong">${esc(booking.reference)}</span><span class="admin-cell-sub">${esc(formatDate(booking.created_at))}</span></td>
        <td>
          <span class="admin-cell-strong">${esc(booking.patient_name)}</span>
          <span class="admin-cell-sub">${esc(booking.phone || booking.email || "No contact")}</span>
        </td>
        <td><span class="admin-cell-strong">${esc(booking.test_name)}</span></td>
        <td><span class="admin-cell-sub">${esc(booking.branch || "No branch selected")}</span></td>
        <td><span class="admin-cell-strong">${esc(formatDate(booking.appointment_date))}</span>${booking.notes ? `<span class="admin-cell-sub">${esc(booking.notes)}</span>` : ""}</td>
        <td>
          ${writable
            ? `<select class="admin-select" data-inline-table="diagnostics_bookings" data-inline-field="status" data-id="${esc(booking.id)}" aria-label="Booking status for ${esc(booking.reference)}">
                ${selectOptions(BOOKING_STATUSES, booking.status)}
              </select>`
            : badge(booking.status)}
        </td>
        <td>
          ${writable
            ? `<div class="admin-row-actions">
                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="booking" data-id="${esc(booking.id)}" title="Edit booking"><i class="fas fa-pen" aria-hidden="true"></i></button>
                <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-action="delete-entity" data-entity="booking" data-id="${esc(booking.id)}" title="Delete booking" aria-label="Delete booking ${esc(booking.reference)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
              </div>`
            : `<span class="admin-cell-sub" style="margin:0">View only</span>`}
        </td>
      </tr>`).join("")
    : emptyRow(7, "No bookings match", "Adjust the filters or add a new booking.");

  return `
    <section class="admin-card">
      <div class="admin-toolbar">
        <div class="admin-search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input class="admin-input" id="filter-bookingSearch" data-filter="bookingSearch" type="search" placeholder="Search reference, patient, test, branch…" value="${esc(state.filters.bookingSearch)}">
        </div>
        <select class="admin-select" id="filter-bookingStatus" data-filter="bookingStatus" aria-label="Filter bookings by status">
          ${selectOptions(optionsWithAll("All statuses", BOOKING_STATUSES), state.filters.bookingStatus)}
        </select>
        <span class="admin-toolbar-spacer"></span>
        ${writable
          ? `<button type="button" class="admin-btn admin-btn-primary" data-action="add-entity" data-entity="booking"><i class="fas fa-plus" aria-hidden="true"></i>New booking</button>`
          : `<span class="admin-filter-count">Read-only access</span>`}
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Reference</th><th>Patient</th><th>Test</th><th>Branch</th><th>Appointment</th><th>Status</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>`;
}

function renderDiagTests() {
  const query = state.filters.testSearch.trim().toLowerCase();
  const rows = state.data.tests.filter((test) => {
    if (!query) return true;
    return [test.code, test.name, test.department, test.sample_type, test.turnaround, test.description]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });

  const writable = roleWrites("diagnostics");
  const body = rows.length
    ? rows.map((test) => `
      <tr>
        <td>
          <span class="admin-cell-strong">${esc(test.name)}</span>
          <span class="admin-cell-sub">${esc(test.code || "No code")}${test.description ? ` · ${esc(test.description)}` : ""}</span>
        </td>
        <td><span class="admin-cell-strong">${esc(test.department || "General")}</span></td>
        <td><span class="admin-cell-sub">${esc(test.sample_type || "—")} · ${esc(test.turnaround || "—")}</span></td>
        <td><span class="admin-cell-strong">${esc(money(test.price))}</span></td>
        <td>
          ${writable
            ? `<div style="display:flex;align-items:center;gap:9px">
                <button type="button" class="admin-switch ${test.is_active ? "is-on" : ""}" role="switch" aria-checked="${test.is_active ? "true" : "false"}" aria-label="Toggle ${esc(test.name)} active" data-action="toggle-active" data-table="diagnostics_tests" data-id="${esc(test.id)}" data-field="is_active" data-value="${test.is_active ? "true" : "false"}"></button>
                <span class="admin-cell-sub" style="margin:0">${test.is_active ? "Active" : "Hidden"}</span>
              </div>`
            : `<span class="admin-badge ${test.is_active ? "is-green" : "is-neutral"}">${test.is_active ? "Active" : "Hidden"}</span>`}
        </td>
        <td>
          ${writable
            ? `<div class="admin-row-actions">
                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="test" data-id="${esc(test.id)}" title="Edit test"><i class="fas fa-pen" aria-hidden="true"></i></button>
                <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-action="delete-entity" data-entity="test" data-id="${esc(test.id)}" title="Delete test" aria-label="Delete test ${esc(test.name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
              </div>`
            : `<span class="admin-cell-sub" style="margin:0">View only</span>`}
        </td>
      </tr>`).join("")
    : emptyRow(6, "No tests found", "Try another search or add a test.");

  return `
    <section class="admin-card">
      <div class="admin-toolbar">
        <div class="admin-search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input class="admin-input" id="filter-testSearch" data-filter="testSearch" type="search" placeholder="Search tests by name, department, sample…" value="${esc(state.filters.testSearch)}">
        </div>
        <span class="admin-toolbar-spacer"></span>
        ${writable
          ? `<button type="button" class="admin-btn admin-btn-primary" data-action="add-entity" data-entity="test"><i class="fas fa-plus" aria-hidden="true"></i>Add test</button>`
          : `<span class="admin-filter-count">Read-only access</span>`}
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Test</th><th>Department</th><th>Sample &amp; turnaround</th><th>Price</th><th>Visibility</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>`;
}

function renderDiagBranches() {
  const writable = roleWrites("diagnostics");
  const body = state.data.branches.length
    ? state.data.branches.map((branch) => `
      <tr>
        <td>
          <div class="admin-main-cell">
            <span class="admin-avatar" style="border-radius:12px"><i class="fas fa-hospital" aria-hidden="true"></i></span>
            <div>
              <span class="admin-cell-strong">${esc(branch.name)}</span>
              <span class="admin-cell-sub">${esc(branch.city || "City not set")}</span>
            </div>
          </div>
        </td>
        <td><span class="admin-cell-clip">${esc(branch.address || "—")}</span></td>
        <td><span class="admin-cell-strong">${esc(branch.phone || "—")}</span></td>
        <td><span class="admin-cell-sub">${esc(branch.hours || "—")}</span></td>
        <td>
          ${writable
            ? `<div style="display:flex;align-items:center;gap:9px">
                <button type="button" class="admin-switch ${branch.is_active ? "is-on" : ""}" role="switch" aria-checked="${branch.is_active ? "true" : "false"}" aria-label="Toggle ${esc(branch.name)} active" data-action="toggle-active" data-table="diagnostics_branches" data-id="${esc(branch.id)}" data-field="is_active" data-value="${branch.is_active ? "true" : "false"}"></button>
                <span class="admin-cell-sub" style="margin:0">${branch.is_active ? "Active" : "Hidden"}</span>
              </div>`
            : `<span class="admin-badge ${branch.is_active ? "is-green" : "is-neutral"}">${branch.is_active ? "Active" : "Hidden"}</span>`}
        </td>
        <td>
          ${writable
            ? `<div class="admin-row-actions">
                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="branch" data-id="${esc(branch.id)}" title="Edit branch"><i class="fas fa-pen" aria-hidden="true"></i></button>
                <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-action="delete-entity" data-entity="branch" data-id="${esc(branch.id)}" title="Delete branch" aria-label="Delete branch ${esc(branch.name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
              </div>`
            : `<span class="admin-cell-sub" style="margin:0">View only</span>`}
        </td>
      </tr>`).join("")
    : emptyRow(6, "No branches yet", "Add your first diagnostics branch.");

  return `
    <section class="admin-card">
      <div class="admin-toolbar">
        <span class="admin-filter-count">${state.data.branches.length} branch${state.data.branches.length === 1 ? "" : "es"} configured</span>
        <span class="admin-toolbar-spacer"></span>
        ${writable
          ? `<button type="button" class="admin-btn admin-btn-primary" data-action="add-entity" data-entity="branch"><i class="fas fa-plus" aria-hidden="true"></i>Add branch</button>`
          : `<span class="admin-filter-count">Read-only access</span>`}
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Branch</th><th>Address</th><th>Phone</th><th>Opening hours</th><th>Visibility</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>`;
}

function renderContent() {
  const query = state.filters.contentSearch.trim().toLowerCase();
  const rows = state.data.content.filter((entry) => {
    if (!query) return true;
    return [entry.key, entry.page, entry.label, entry.value].join(" ").toLowerCase().includes(query);
  });
  const pages = [...new Set(rows.map((entry) => entry.page || "general"))];

  const groups = pages.length
    ? pages.map((page) => {
        const entries = rows.filter((entry) => (entry.page || "general") === page);
        return `
          <section class="admin-card">
            <div class="admin-card-head">
              <div>
                <div class="admin-content-page-title"><i class="fas fa-file-lines" aria-hidden="true"></i><h3>${esc(humanize(page))}</h3></div>
                <p>${entries.length} editable ${entries.length === 1 ? "entry" : "entries"} on the ${esc(page)} page</p>
              </div>
            </div>
            <div>
              ${entries.map((entry) => `
                <div class="admin-content-row">
                  <div class="admin-content-meta">
                    <strong>${esc(entry.label || humanize(entry.key))}</strong>
                    <code>${esc(entry.key)}</code>
                  </div>
                  <div class="admin-content-value">${entry.value ? esc(entry.value) : `<span style="color:#8ba0bb">Empty value</span>`}</div>
                  <div class="admin-row-actions">
                    <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="content" data-id="${esc(entry.key)}"><i class="fas fa-pen" aria-hidden="true"></i>Edit</button>
                    <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-action="delete-entity" data-entity="content" data-id="${esc(entry.key)}" title="Delete content entry" aria-label="Delete content entry ${esc(entry.key)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
                  </div>
                </div>`).join("")}
            </div>
          </section>`;
      }).join("")
    : `<section class="admin-card"><div class="admin-empty"><i class="fas fa-pen-to-square"></i><strong>No content entries found</strong><br>${query ? "Try a different search." : "Add site content entries to manage website text from here."}</div></section>`;

  return `
    <section class="admin-card" style="margin-bottom:16px">
      <div class="admin-toolbar" style="border-bottom:0">
        <div class="admin-search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input class="admin-input" id="filter-contentSearch" data-filter="contentSearch" type="search" placeholder="Search website text, labels, keys…" value="${esc(state.filters.contentSearch)}">
        </div>
        <span class="admin-toolbar-spacer"></span>
        <span class="admin-filter-count">${rows.length} of ${state.data.content.length} entries</span>
        <button type="button" class="admin-btn admin-btn-primary" data-action="add-entity" data-entity="content"><i class="fas fa-plus" aria-hidden="true"></i>Add content</button>
      </div>
    </section>
    <div class="admin-content-groups">${groups}</div>`;
}

// ---------------------------------------------------------------------------
// Staff accounts
// ---------------------------------------------------------------------------
function staffRoleLabel(role) {
  return STAFF_ROLE_LABELS[role] || humanize(role) || "Staff";
}

function renderStaff() {
  const query = state.filters.staffSearch.trim().toLowerCase();
  const rows = state.data.staff.filter((member) => {
    if (state.filters.staffRole !== "all" && member.role !== state.filters.staffRole) return false;
    if (state.filters.staffStatus !== "all" && member.status !== state.filters.staffStatus) return false;
    if (!query) return true;
    return [member.full_name, member.email, member.role, member.department, member.phone, member.notes]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
  const activeCount = state.data.staff.filter((member) => member.status === "active").length;

  const setupNote = state.staffSetupNeeded
    ? `<div class="admin-banner" style="margin-bottom:16px" role="alert">
        <i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
        <div>
          <strong>Staff accounts table not ready</strong>
          <p>Run <code>neon/008_staff_portal.sql</code> in the Neon SQL Editor on the production branch, refresh the Data API schema cache, then press Refresh.</p>
        </div>
      </div>`
    : "";

  const body = rows.length
    ? rows.map((member) => {
        const name = member.full_name || member.email || "Staff member";
        return `
          <tr>
            <td>
              <div class="admin-main-cell">
                <span class="admin-avatar" aria-hidden="true">${esc(initials(member.full_name, member.email))}</span>
                <div>
                  <span class="admin-cell-strong">${esc(name)}</span>
                  <span class="admin-cell-sub">${esc(member.email || "No email")}</span>
                </div>
              </div>
            </td>
            <td><span class="admin-cell-strong">${esc(staffRoleLabel(member.role))}</span></td>
            <td>
              <span class="admin-cell-strong">${esc(member.department || "—")}</span>
              ${member.notes ? `<span class="admin-cell-sub admin-cell-clip">${esc(member.notes)}</span>` : ""}
            </td>
            <td><span class="admin-cell-sub" style="margin:0">${esc(member.phone || "—")}</span></td>
            <td>
              <select class="admin-select" data-inline-table="staff_members" data-inline-field="status" data-id="${esc(member.id)}" aria-label="Staff status for ${esc(name)}">
                ${selectOptions(STAFF_STATUSES, member.status)}
              </select>
            </td>
            <td><span class="admin-cell-sub" style="margin:0">${esc(formatDate(member.created_at))}</span></td>
            <td>
              <div class="admin-row-actions">
                <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="edit-entity" data-entity="staff" data-id="${esc(member.id)}" title="Edit staff member" aria-label="Edit staff member ${esc(name)}"><i class="fas fa-pen" aria-hidden="true"></i></button>
                <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-action="delete-entity" data-entity="staff" data-id="${esc(member.id)}" title="Remove staff member" aria-label="Remove staff member ${esc(name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
              </div>
            </td>
          </tr>`;
      }).join("")
    : emptyRow(
        7,
        state.staffSetupNeeded ? "Staff accounts unavailable" : "No staff accounts found",
        state.data.staff.length ? "Try another search or filter." : "Add an approved staff email so they can sign in to the Staff workspace.",
      );

  return `
    ${setupNote}
    <section class="admin-card" style="margin-bottom:16px">
      <div class="admin-toolbar">
        <div class="admin-search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input class="admin-input" id="filter-staffSearch" data-filter="staffSearch" type="search" placeholder="Search name, email, department, phone…" value="${esc(state.filters.staffSearch)}">
        </div>
        <select class="admin-select" id="filter-staffRole" data-filter="staffRole" aria-label="Filter staff by role">
          ${selectOptions(optionsWithAll("All roles", STAFF_ROLES, STAFF_ROLE_LABELS), state.filters.staffRole)}
        </select>
        <select class="admin-select" id="filter-staffStatus" data-filter="staffStatus" aria-label="Filter staff by status">
          ${selectOptions(optionsWithAll("All statuses", STAFF_STATUSES), state.filters.staffStatus)}
        </select>
        <span class="admin-toolbar-spacer"></span>
        <span class="admin-filter-count">${activeCount} active of ${state.data.staff.length}</span>
        <button type="button" class="admin-btn admin-btn-primary" data-action="add-entity" data-entity="staff"><i class="fas fa-plus" aria-hidden="true"></i>Add staff</button>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Staff member</th><th>Role</th><th>Department</th><th>Phone</th><th>Status</th><th>Added</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>
    <section class="admin-card" style="padding:16px 18px">
      <p class="admin-card-note" style="margin:0">
        <strong>How staff access works:</strong> an active staff email signs in with <em>Are you a staff?</em> ticked and opens the scoped workspace at <a href="staff.html" target="_blank" rel="noopener">staff.html</a>. Each role only sees its area and Neon RLS enforces the allowed writes (see <code>neon/009_staff_scoped_controls.sql</code>). Setting status to <em>Inactive</em> or removing the record blocks access immediately. Prime admin owner emails always keep full access at <a href="admin.html">admin.html</a>.
      </p>
    </section>`;
}

// ---------------------------------------------------------------------------
// Entity forms (create / edit)
// ---------------------------------------------------------------------------
const STAFF_ENTITY_AREA = {
  product: "products",
  order: "orders",
  test: "diagnostics",
  branch: "diagnostics",
  booking: "diagnostics",
  content: "content",
  staff: "staff",
};

function staffCanUseEntity(entity, row = null) {
  if (state.ownerMode) return true;
  const area = STAFF_ENTITY_AREA[entity];
  if (!area || !roleWrites(area)) return false;
  if (entity === "product") return !row || canWriteRow("products", row.business);
  if (entity === "order") return !row || canWriteRow("orders", row.channel);
  return true;
}

function openEntityForm(entity, id = null) {
  if (!state.ownerMode && !staffCanUseEntity(entity)) {
    showToast("Your staff role cannot change records in this area.", "error");
    return;
  }
  if (entity === "product") return openProductForm(id);
  if (entity === "order") return openOrderForm(id);
  if (entity === "test") return openTestForm(id);
  if (entity === "branch") return openBranchForm(id);
  if (entity === "booking") return openBookingForm(id);
  if (entity === "content") return openContentForm(id);
  if (entity === "staff") return openStaffForm(id);
  return undefined;
}

function openProductForm(id) {
  const row = id ? state.data.products.find((product) => product.id === id) : null;
  if (id && !row) {
    showToast("Product not found. Refresh and try again.", "error");
    return;
  }
  const channels = allowedChannels();
  if (!channels.length || (row && !canWriteRow("products", row.business))) {
    showToast("Your staff role cannot manage products in that business line.", "error");
    return;
  }
  const fields = [
    { name: "name", label: "Product name", required: true, minLength: 2, maxLength: 140, full: true, placeholder: "e.g. Paracetamol 500mg" },
    { name: "business", label: "Business line", type: "select", options: channels.map((business) => ({ value: business, label: humanize(business) })), required: true },
    { name: "category", label: "Category", required: true, maxLength: 80, placeholder: "e.g. Pain relief" },
    { name: "price", label: "Price (GHS)", type: "number", min: 0, step: "0.01", required: true },
    { name: "stock", label: "Stock quantity", type: "number", min: 0, step: "1", required: true },
    { name: "description", label: "Description", type: "textarea", maxLength: 600, full: true, placeholder: "Short description shown to customers" },
    { name: "is_active", label: "Visible and active in the catalogue", type: "checkbox" },
  ];
  const values = row
    ? { ...row, business: channels.includes(row.business) ? row.business : channels[0], price: Number(row.price), stock: Number(row.stock) }
    : { name: "", business: channels[0], category: "", price: 0, stock: 0, description: "", is_active: true };

  openFormModal({
    title: row ? "Edit product" : "Add product",
    eyebrow: "CATALOGUE",
    fields,
    values,
    submitLabel: row ? "Save product" : "Add product",
    async onSubmit(raw) {
      if (!canWriteRow("products", raw.business)) {
        throw new Error("Your staff role cannot manage products in that business line.");
      }
      const payload = {
        name: raw.name,
        business: raw.business,
        category: raw.category,
        description: raw.description,
        price: raw.price,
        stock: Math.round(raw.stock),
        is_active: raw.is_active,
      };
      if (row) await updateRow("business_products", "id", row.id, payload);
      else await insertRow("business_products", payload);
      await refreshAndRender();
      showToast(row ? "Product updated." : "Product added.");
    },
  });
}

function openOrderForm(id) {
  const row = id ? state.data.orders.find((order) => order.id === id) : null;
  if (id && !row) {
    showToast("Order not found. Refresh and try again.", "error");
    return;
  }
  const channels = allowedChannels();
  if (!channels.length || (row && !canWriteRow("orders", row.channel))) {
    showToast("Your staff role cannot manage orders in that channel.", "error");
    return;
  }
  const fields = [
    { name: "order_code", label: "Order code", required: true, maxLength: 60, placeholder: "e.g. R#20261218-001" },
    { name: "channel", label: "Channel", type: "select", options: channels.map((channel) => ({ value: channel, label: humanize(channel) })), required: true },
    { name: "status", label: "Order status", type: "select", options: ORDER_STATUSES, required: true },
    { name: "payment_status", label: "Payment", type: "select", options: PAYMENT_STATUSES, required: true },
    { name: "customer_name", label: "Customer name", required: true, minLength: 2, maxLength: 120 },
    { name: "customer_phone", label: "Phone", type: "tel", maxLength: 30, placeholder: "+233 20 123 4567" },
    { name: "customer_email", label: "Email", type: "email", maxLength: 254, placeholder: "customer@example.com" },
    { name: "total_amount", label: "Total (GHS)", type: "number", min: 0, step: "0.01", required: true },
    { name: "items_summary", label: "Items", type: "textarea", maxLength: 1000, full: true, placeholder: "e.g. 2 x Paracetamol 500mg, 1 x Vitamin C" },
    { name: "branch", label: "Branch / fulfilment point", maxLength: 160, full: true, placeholder: "Mistikal Pharmacy - Kumasi Branch" },
    { name: "notes", label: "Internal notes", type: "textarea", maxLength: 1000, full: true, placeholder: "Optional notes for the team" },
  ];
  const newCode = `ORD-${Date.now().toString(36).toUpperCase()}`;
  const values = row
    ? { ...row, channel: channels.includes(row.channel) ? row.channel : channels[0], total_amount: Number(row.total_amount) }
    : {
        order_code: newCode,
        channel: channels[0],
        status: "pending",
        payment_status: "unpaid",
        customer_name: "",
        customer_phone: "",
        customer_email: "",
        total_amount: 0,
        items_summary: "",
        branch: "",
        notes: "",
      };

  openFormModal({
    title: row ? `Edit ${row.order_code}` : "New order",
    eyebrow: "ORDERS",
    fields,
    values,
    submitLabel: row ? "Save order" : "Create order",
    async onSubmit(raw) {
      if (!canWriteRow("orders", raw.channel)) {
        throw new Error("Your staff role cannot manage orders in that channel.");
      }
      const payload = {
        order_code: raw.order_code,
        channel: raw.channel,
        status: raw.status,
        payment_status: raw.payment_status,
        customer_name: raw.customer_name,
        customer_phone: raw.customer_phone,
        customer_email: raw.customer_email,
        total_amount: raw.total_amount,
        items_summary: raw.items_summary,
        branch: raw.branch,
        notes: raw.notes,
      };
      if (row) await updateRow("business_orders", "id", row.id, payload);
      else await insertRow("business_orders", { ...payload, currency: "GHS" });
      await refreshAndRender();
      showToast(row ? "Order updated." : "Order created.");
    },
  });
}

function openTestForm(id) {
  const row = id ? state.data.tests.find((test) => test.id === id) : null;
  if (id && !row) {
    showToast("Test not found. Refresh and try again.", "error");
    return;
  }
  const fields = [
    { name: "name", label: "Test name", required: true, minLength: 2, maxLength: 140, full: true, placeholder: "e.g. Full Blood Count (FBC)" },
    { name: "code", label: "Short code", maxLength: 40, placeholder: "e.g. FBC" },
    { name: "department", label: "Department", required: true, maxLength: 80, placeholder: "e.g. Haematology" },
    { name: "sample_type", label: "Sample type", required: true, maxLength: 60, placeholder: "e.g. Blood" },
    { name: "turnaround", label: "Turnaround", required: true, maxLength: 60, placeholder: "e.g. Same Day" },
    { name: "price", label: "Price (GHS)", type: "number", min: 0, step: "0.01", required: true },
    { name: "description", label: "Description", type: "textarea", maxLength: 600, full: true, placeholder: "What the test checks" },
    { name: "is_active", label: "Visible and active in the test catalogue", type: "checkbox" },
  ];
  const values = row
    ? { ...row, price: Number(row.price) }
    : { name: "", code: "", department: "", sample_type: "Blood", turnaround: "Same Day", price: 0, description: "", is_active: true };

  openFormModal({
    title: row ? "Edit test" : "Add test",
    eyebrow: "DIAGNOSTICS CATALOGUE",
    fields,
    values,
    submitLabel: row ? "Save test" : "Add test",
    async onSubmit(raw) {
      const payload = {
        name: raw.name,
        code: raw.code,
        department: raw.department,
        sample_type: raw.sample_type,
        turnaround: raw.turnaround,
        price: raw.price,
        description: raw.description,
        is_active: raw.is_active,
      };
      if (row) await updateRow("diagnostics_tests", "id", row.id, payload);
      else await insertRow("diagnostics_tests", payload);
      await refreshAndRender();
      showToast(row ? "Test updated." : "Test added.");
    },
  });
}

function openBranchForm(id) {
  const row = id ? state.data.branches.find((branch) => branch.id === id) : null;
  if (id && !row) {
    showToast("Branch not found. Refresh and try again.", "error");
    return;
  }
  const fields = [
    { name: "name", label: "Branch name", required: true, minLength: 2, maxLength: 140, full: true, placeholder: "e.g. Accra - Main Laboratory" },
    { name: "city", label: "City / town", required: true, maxLength: 100 },
    { name: "phone", label: "Phone", type: "tel", maxLength: 40, placeholder: "+233 594 381 777" },
    { name: "address", label: "Address / landmark", maxLength: 250, full: true },
    { name: "hours", label: "Opening hours", maxLength: 120, full: true, placeholder: "Mon-Sat, 7:00 AM - 8:00 PM" },
    { name: "is_active", label: "Branch is open and accepting bookings", type: "checkbox" },
  ];
  const values = row
    ? { ...row }
    : { name: "", city: "", phone: "", address: "", hours: "", is_active: true };

  openFormModal({
    title: row ? "Edit branch" : "Add branch",
    eyebrow: "DIAGNOSTICS BRANCHES",
    fields,
    values,
    submitLabel: row ? "Save branch" : "Add branch",
    async onSubmit(raw) {
      const payload = {
        name: raw.name,
        city: raw.city,
        phone: raw.phone,
        address: raw.address,
        hours: raw.hours,
        is_active: raw.is_active,
      };
      if (row) await updateRow("diagnostics_branches", "id", row.id, payload);
      else await insertRow("diagnostics_branches", payload);
      await refreshAndRender();
      showToast(row ? "Branch updated." : "Branch added.");
    },
  });
}

function openBookingForm(id) {
  const row = id ? state.data.bookings.find((booking) => booking.id === id) : null;
  if (id && !row) {
    showToast("Booking not found. Refresh and try again.", "error");
    return;
  }

  const testNames = state.data.tests.map((test) => test.name);
  if (row?.test_name && !testNames.includes(row.test_name)) testNames.unshift(row.test_name);
  const branchNames = state.data.branches.map((branch) => branch.name);
  if (row?.branch && !branchNames.includes(row.branch)) branchNames.unshift(row.branch);

  const testField = testNames.length
    ? { name: "test_name", label: "Test", type: "select", options: testNames, required: true }
    : { name: "test_name", label: "Test name", required: true, maxLength: 140, placeholder: "e.g. Full Blood Count (FBC)" };
  const branchField = branchNames.length
    ? { name: "branch", label: "Branch", type: "select", options: [{ value: "", label: "No branch selected" }, ...branchNames.map((name) => ({ value: name, label: name }))] }
    : { name: "branch", label: "Branch", maxLength: 140, placeholder: "e.g. Accra - Main Laboratory" };

  const fields = [
    { name: "reference", label: "Reference", required: true, maxLength: 60 },
    { name: "status", label: "Booking status", type: "select", options: BOOKING_STATUSES, required: true },
    { name: "patient_name", label: "Patient name", required: true, minLength: 2, maxLength: 120 },
    { name: "phone", label: "Phone", type: "tel", maxLength: 30, placeholder: "+233 20 123 4567" },
    { name: "email", label: "Email", type: "email", maxLength: 254, placeholder: "patient@example.com" },
    testField,
    branchField,
    { name: "appointment_date", label: "Appointment date", type: "date" },
    { name: "notes", label: "Notes", type: "textarea", maxLength: 1000, full: true, placeholder: "Optional notes for the laboratory team" },
  ];

  const newReference = `DIA-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${String(Math.floor(Math.random() * 900) + 100)}`;
  const values = row
    ? { ...row, appointment_date: row.appointment_date || "" }
    : {
        reference: newReference,
        status: "pending",
        patient_name: "",
        phone: "",
        email: "",
        test_name: testNames[0] || "",
        branch: branchNames[0] || "",
        appointment_date: "",
        notes: "",
      };

  openFormModal({
    title: row ? `Edit ${row.reference}` : "New diagnostics booking",
    eyebrow: "DIAGNOSTICS BOOKINGS",
    fields,
    values,
    submitLabel: row ? "Save booking" : "Create booking",
    async onSubmit(raw) {
      const payload = {
        reference: raw.reference,
        status: raw.status,
        patient_name: raw.patient_name,
        phone: raw.phone,
        email: raw.email,
        test_name: raw.test_name,
        branch: raw.branch,
        appointment_date: raw.appointment_date || null,
        notes: raw.notes,
      };
      if (row) await updateRow("diagnostics_bookings", "id", row.id, payload);
      else await insertRow("diagnostics_bookings", payload);
      await refreshAndRender();
      showToast(row ? "Booking updated." : "Booking created.");
    },
  });
}

function openContentForm(key) {
  const row = key ? state.data.content.find((entry) => entry.key === key) : null;
  if (key && !row) {
    showToast("Content entry not found. Refresh and try again.", "error");
    return;
  }
  const fields = [
    {
      name: "key",
      label: "Content key",
      required: true,
      minLength: 2,
      maxLength: 80,
      pattern: /^[a-z0-9][a-z0-9._-]{1,79}$/,
      patternMessage: "Use lowercase letters, numbers, dots, dashes, or underscores, e.g. home.hero.title.",
      disabled: Boolean(row),
      hint: row ? "The key cannot be changed after creation." : "Lowercase identifier, e.g. home.hero.title",
    },
    { name: "page", label: "Page", required: true, maxLength: 60, placeholder: "home" },
    { name: "label", label: "Label", required: true, maxLength: 120, placeholder: "Home hero heading" },
    { name: "value", label: "Text value", type: "textarea", rows: 5, maxLength: 4000, full: true, placeholder: "Website text shown for this key" },
  ];
  const values = row
    ? { ...row }
    : { key: "", page: "home", label: "", value: "" };

  openFormModal({
    title: row ? "Edit content entry" : "Add content entry",
    eyebrow: "WEBSITE CONTENT",
    fields,
    values,
    submitLabel: row ? "Save entry" : "Add entry",
    async onSubmit(raw) {
      const payload = {
        page: raw.page,
        label: raw.label,
        value: raw.value,
      };
      if (row) {
        await updateRow("site_content", "key", row.key, payload);
      } else {
        await insertRow("site_content", { key: raw.key, ...payload });
      }
      await refreshAndRender();
      showToast(row ? "Content entry updated." : "Content entry added.");
    },
  });
}

function openStaffForm(id) {
  const row = id ? state.data.staff.find((member) => member.id === id) : null;
  if (id && !row) {
    showToast("Staff member not found. Refresh and try again.", "error");
    return;
  }
  const fields = [
    {
      name: "email",
      label: "Staff email",
      type: "email",
      required: true,
      maxLength: 254,
      pattern: EMAIL_PATTERN,
      patternMessage: "Enter a valid email address, e.g. name@mistikalgroup.com.",
      placeholder: "name@mistikalgroup.com",
      hint: "This is the email the staff member signs in with. It is saved in lowercase.",
    },
    { name: "full_name", label: "Full name", required: true, minLength: 2, maxLength: 120, placeholder: "e.g. Ama Mensah" },
    {
      name: "role",
      label: "Role",
      type: "select",
      options: STAFF_ROLES.map((role) => ({ value: role, label: staffRoleLabel(role) })),
      required: true,
    },
    { name: "department", label: "Department", maxLength: 80, placeholder: "e.g. Pharmacy, Laboratory, Retail" },
    { name: "phone", label: "Phone", type: "tel", pattern: PHONE_PATTERN, patternMessage: "Enter a valid phone number, or leave it blank.", maxLength: 30, placeholder: "+233 20 123 4567" },
    {
      name: "status",
      label: "Access status",
      type: "select",
      options: [
        { value: "active", label: "Active - can use the Staff workspace" },
        { value: "inactive", label: "Inactive - access blocked" },
      ],
      required: true,
    },
    { name: "notes", label: "Notes", type: "textarea", maxLength: 500, rows: 3, full: true, placeholder: "Optional notes for the owner team" },
  ];
  const values = row
    ? { ...row }
    : {
        email: "",
        full_name: "",
        role: "operations",
        department: "",
        phone: "",
        status: "active",
        notes: "",
      };

  openFormModal({
    title: row ? "Edit staff member" : "Add staff member",
    eyebrow: "STAFF WORKSPACE ACCESS",
    fields,
    values,
    submitLabel: row ? "Save staff member" : "Add staff member",
    async onSubmit(raw) {
      const payload = {
        email: raw.email.trim().toLowerCase(),
        full_name: raw.full_name.trim(),
        role: raw.role,
        department: raw.department.trim(),
        phone: raw.phone.trim(),
        status: raw.status,
        notes: raw.notes.trim(),
      };
      if (row) {
        await updateRow("staff_members", "id", row.id, payload);
      } else {
        await insertRow("staff_members", { ...payload, created_by: String(state.user?.email || "").toLowerCase() });
      }
      await refreshAndRender();
      showToast(row ? "Staff member updated." : "Staff member added.");
    },
  });
}

// ---------------------------------------------------------------------------
// Row actions
// ---------------------------------------------------------------------------
async function handleDeleteEntity(entity, id) {
  const config = ENTITY_CONFIG[entity];
  if (!config) return;
  const list = state.data[config.listKey] || [];
  const row = list.find((item) => String(item[config.idColumn]) === String(id));
  if (!row) return;
  if (!state.ownerMode && !staffCanUseEntity(entity, row)) {
    showToast("Your staff role cannot delete records in this area.", "error");
    return;
  }
  const label = entity === "order"
    ? row.order_code
    : entity === "booking"
      ? row.reference
      : entity === "content"
        ? (row.label || row.key)
        : entity === "staff"
          ? (row.full_name || row.email)
          : row.name;
  if (!window.confirm(`Delete the ${config.label} "${label}"? This cannot be undone.`)) return;

  try {
    await deleteRow(config.table, config.idColumn, id);
    await refreshAndRender();
    showToast(`${humanize(config.label)} deleted.`);
  } catch (error) {
    showToast(error.message || "Could not delete.", "error");
  }
}

async function handleToggleActive(table, id, field, currentValue, button) {
  if (!state.ownerMode) {
    if (table === "business_products") {
      const row = state.data.products.find((product) => String(product.id) === String(id));
      if (!row || !canWriteRow("products", row.business)) {
        showToast("Your staff role cannot change products in that business line.", "error");
        return;
      }
    } else if (table === "diagnostics_tests" || table === "diagnostics_branches") {
      if (!roleWrites("diagnostics")) {
        showToast("Your staff role cannot change diagnostics records.", "error");
        return;
      }
    } else {
      showToast("Your staff role cannot change this record.", "error");
      return;
    }
  }
  if (button) button.disabled = true;
  try {
    await updateRow(table, "id", id, { [field]: !currentValue });
    await refreshAndRender();
    showToast(!currentValue ? "Now visible and active." : "Now hidden from the public catalogue.");
  } catch (error) {
    showToast(error.message || "Could not update visibility.", "error");
    if (button) button.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Patient detail + saved addresses
// ---------------------------------------------------------------------------
async function clearOtherDefaults(userId, exceptId = null) {
  try {
    let query = state.client
      .from("customer_addresses")
      .update({ is_default: false })
      .eq("user_id", userId)
      .eq("is_default", true);
    if (exceptId) query = query.neq("id", exceptId);
    const { error } = await query;
    if (error) throw new Error(dbErrorMessage(error, "The default address could not be updated."));
  } catch (error) {
    throw new Error(error?.message ? dbErrorMessage(error) : "The default address could not be updated.");
  }
}

async function setDefaultAddressFor(userId, addressId) {
  await clearOtherDefaults(userId, addressId);
  await updateRow("customer_addresses", "id", addressId, { is_default: true });
}

async function deleteCustomerAddress(userId, address) {
  await deleteRow("customer_addresses", "id", address.id);
  if (!address.is_default) return;
  const { data } = await state.client
    .from("customer_addresses")
    .select("id")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1);
  const next = data?.[0];
  if (next) await updateRow("customer_addresses", "id", next.id, { is_default: true });
}

async function openCustomerModal(userId) {
  const customer = state.data.customers.find((item) => item.user_id === userId);
  if (!customer) {
    showToast("Customer not found. Refresh and try again.", "error");
    return;
  }

  const wrapper = document.createElement("div");
  wrapper.className = "admin-customer";
  wrapper.innerHTML = `
    <div class="admin-customer-banner">
      <span class="admin-avatar">${esc(initials(displayName(customer), customer.email))}</span>
      <div class="admin-customer-identity">
        <strong>${esc(displayName(customer))}</strong>
        <span>${esc(customer.email || "Email not available")}${customer.account_created_at ? ` · Joined ${esc(formatDate(customer.account_created_at))}` : ""}</span>
      </div>
      ${customer.email_verified === true ? `<span class="admin-badge is-green">Email verified</span>` : customer.email_verified === false ? `<span class="admin-badge is-amber">Email not verified</span>` : ""}
    </div>

    <section class="admin-customer-section">
      <div class="admin-customer-section-head">
        <div><h3>Profile details</h3><p>Update the patient's name and phone number.</p></div>
      </div>
      <form id="adminProfileForm" class="admin-form" novalidate>
        <div class="admin-form-grid">
          <div class="admin-field">
            <label for="adminProfileName">Full name</label>
            <input class="admin-input" id="adminProfileName" name="fullName" type="text" value="${esc(customer.full_name || customer.auth_name || "")}" autocomplete="off">
          </div>
          <div class="admin-field">
            <label for="adminProfilePhone">Phone number</label>
            <input class="admin-input" id="adminProfilePhone" name="phone" type="tel" value="${esc(customer.phone || "")}" placeholder="+233 20 123 4567" autocomplete="off">
          </div>
        </div>
        <p class="admin-message" id="adminProfileMessage" role="status" aria-live="polite" hidden></p>
        <div class="admin-form-actions">
          <button type="submit" class="admin-btn admin-btn-primary" id="adminProfileSave"><i class="fas fa-floppy-disk" aria-hidden="true"></i>Save profile</button>
        </div>
      </form>
    </section>

    <section class="admin-customer-section">
      <div class="admin-customer-section-head">
        <div><h3>Saved addresses</h3><p id="adminAddressSummary">Loading addresses…</p></div>
        <button type="button" class="admin-btn admin-btn-gold admin-btn-sm" id="adminAddAddressBtn"><i class="fas fa-plus" aria-hidden="true"></i>Add address</button>
      </div>
      <p class="admin-message" id="adminAddressMessage" role="status" aria-live="polite" hidden></p>
      <div class="admin-address-list" id="adminAddressList"></div>
    </section>`;

  openModal({ title: displayName(customer), eyebrow: "PATIENT & CUSTOMER", content: wrapper, wide: true });

  const profileForm = wrapper.querySelector("#adminProfileForm");
  const profileMessage = wrapper.querySelector("#adminProfileMessage");
  const addressList = wrapper.querySelector("#adminAddressList");
  const addressSummary = wrapper.querySelector("#adminAddressSummary");
  const addressMessage = wrapper.querySelector("#adminAddressMessage");
  let addresses = [];

  async function loadAddresses(message = "", kind = "") {
    setFormMessage(addressMessage, "Loading addresses…");
    if (!state.setupNeeded || customer.address_count != null) {
      const { data, error } = await state.client
        .from("customer_addresses")
        .select("*")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) {
        addresses = [];
        addressSummary.textContent = "Addresses unavailable";
        addressList.innerHTML = `<p class="admin-empty" style="padding:18px 8px"><i class="fas fa-location-dot"></i>${esc(dbErrorMessage(error, "Addresses could not be loaded."))}</p>`;
        setFormMessage(addressMessage, "", "");
        return;
      }
      addresses = Array.isArray(data) ? data : [];
    } else {
      addresses = [];
    }
    addressSummary.textContent = addresses.length
      ? `${addresses.length} saved address${addresses.length === 1 ? "" : "es"} · up to 10 allowed`
      : "No saved addresses yet";
    renderAddresses();
    setFormMessage(addressMessage, message, kind);
  }

  function renderAddresses() {
    if (!addresses.length) {
      addressList.innerHTML = `<p class="admin-empty" style="padding:18px 8px"><i class="fas fa-location-dot"></i>This patient has not saved an address yet.</p>`;
      return;
    }
    addressList.innerHTML = addresses.map((address) => {
      const locality = [address.city, address.region].filter(Boolean).join(", ");
      const recipient = [address.recipient_name, address.recipient_phone].filter(Boolean).join(" · ");
      return `
        <article class="admin-address-card ${address.is_default ? "is-default" : ""}">
          <div class="admin-address-head">
            <strong>${esc(address.label)}</strong>
            ${address.is_default ? `<span class="admin-badge is-gold">Default</span>` : ""}
          </div>
          <p class="admin-address-lines">
            ${esc(address.address_line)}<br>
            ${esc(locality)}${address.digital_address ? `<br>Digital address: ${esc(address.digital_address)}` : ""}${recipient ? `<br>Recipient: ${esc(recipient)}` : ""}
          </p>
          <div class="admin-address-actions">
            <button type="button" class="admin-btn admin-btn-subtle admin-btn-sm" data-addr-action="edit" data-id="${esc(address.id)}">Edit</button>
            ${address.is_default ? "" : `<button type="button" class="admin-btn admin-btn-subtle admin-btn-sm" data-addr-action="default" data-id="${esc(address.id)}">Set as default</button>`}
            <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-addr-action="delete" data-id="${esc(address.id)}">Delete</button>
          </div>
        </article>`;
    }).join("");
  }

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fullName = wrapper.querySelector("#adminProfileName").value.trim();
    const phone = wrapper.querySelector("#adminProfilePhone").value.trim();
    if (fullName.length < 2 || fullName.length > 120) {
      setFormMessage(profileMessage, "Enter a full name between 2 and 120 characters.", "error");
      return;
    }
    if (!PHONE_PATTERN.test(phone)) {
      setFormMessage(profileMessage, "Enter a valid phone number, for example +233 20 123 4567.", "error");
      return;
    }
    const saveButton = wrapper.querySelector("#adminProfileSave");
    saveButton.disabled = true;
    setFormMessage(profileMessage, "Saving profile…");
    try {
      if (customer.profile_created_at) {
        await updateRow("customer_profiles", "user_id", userId, { full_name: fullName, phone });
      } else {
        await insertRow("customer_profiles", { user_id: userId, full_name: fullName, phone });
      }
      await refreshAndRender();
      customer.full_name = fullName;
      customer.phone = phone;
      customer.profile_created_at = customer.profile_created_at || new Date().toISOString();
      const heading = wrapper.querySelector(".admin-customer-identity strong");
      if (heading) heading.textContent = fullName;
      $("adminModalTitle").textContent = fullName;
      setFormMessage(profileMessage, "Profile saved.", "success");
      showToast("Patient profile saved.");
    } catch (error) {
      setFormMessage(profileMessage, error.message || "Could not save the profile.", "error");
    } finally {
      saveButton.disabled = false;
    }
  });

  wrapper.querySelector("#adminAddAddressBtn").addEventListener("click", () => {
    openAddressForm({
      userId,
      customer,
      address: null,
      onCancel: () => openCustomerModal(userId),
      onDone: () => openCustomerModal(userId),
    });
  });

  addressList.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-addr-action]");
    if (!button) return;
    const address = addresses.find((item) => String(item.id) === String(button.dataset.id));
    if (!address) return;
    const action = button.dataset.addrAction;

    if (action === "edit") {
      openAddressForm({
        userId,
        customer,
        address,
        onCancel: () => openCustomerModal(userId),
        onDone: () => openCustomerModal(userId),
      });
      return;
    }

    if (action === "default") {
      button.disabled = true;
      setFormMessage(addressMessage, "Updating default address…");
      try {
        await setDefaultAddressFor(userId, address.id);
        await refreshAndRender();
        await loadAddresses(`"${address.label}" is now the default address.`, "success");
        showToast("Default address updated.");
      } catch (error) {
        setFormMessage(addressMessage, error.message || "Could not update the default address.", "error");
        button.disabled = false;
      }
      return;
    }

    if (action === "delete") {
      if (!window.confirm(`Delete the saved address "${address.label}"?`)) return;
      button.disabled = true;
      setFormMessage(addressMessage, "Deleting address…");
      try {
        await deleteCustomerAddress(userId, address);
        await refreshAndRender();
        await loadAddresses("Address deleted.", "success");
        showToast("Address deleted.");
      } catch (error) {
        setFormMessage(addressMessage, error.message || "Could not delete the address.", "error");
        button.disabled = false;
      }
    }
  });

  await loadAddresses();
}

function openAddressForm({ userId, customer, address, onDone, onCancel }) {
  const fields = [
    { name: "label", label: "Label", required: true, maxLength: 40, placeholder: "Home, Work, Pharmacy pickup…" },
    { name: "recipient_name", label: "Recipient name", optionalMinLength: 2, maxLength: 120, placeholder: customer.full_name || customer.auth_name || "Who receives the delivery?" },
    { name: "recipient_phone", label: "Recipient phone", type: "tel", pattern: PHONE_PATTERN, patternMessage: "Enter a valid phone number, or leave it blank.", maxLength: 24, placeholder: "+233 20 123 4567" },
    { name: "address_line", label: "Street address / landmark", required: true, minLength: 3, maxLength: 250, full: true, placeholder: "House number, street, nearest landmark" },
    { name: "city", label: "City / town", required: true, minLength: 2, maxLength: 100 },
    { name: "region", label: "Region / state", maxLength: 100 },
    { name: "digital_address", label: "GhanaPost GPS / digital address", pattern: DIGITAL_ADDRESS_PATTERN, patternMessage: "Use letters, numbers, spaces, or dashes, up to 40 characters.", maxLength: 40, placeholder: "GA-123-4567" },
    {
      name: "is_default",
      label: "Make this the default address",
      type: "checkbox",
      disabled: Boolean(address?.is_default),
      hint: address?.is_default ? "This address is already the default." : "",
    },
  ];
  const values = address
    ? { ...address }
    : {
        label: "",
        recipient_name: customer.full_name || customer.auth_name || "",
        recipient_phone: customer.phone || "",
        address_line: "",
        city: "",
        region: "",
        digital_address: "",
        is_default: false,
      };

  openFormModal({
    title: address ? `Edit "${address.label}"` : `Add address for ${displayName(customer)}`,
    eyebrow: "SAVED ADDRESS",
    fields,
    values,
    submitLabel: address ? "Save address" : "Add address",
    onCancel,
    afterClose: onDone,
    async onSubmit(raw) {
      const { data: existingRows, error: listError } = await state.client
        .from("customer_addresses")
        .select("id, is_default")
        .eq("user_id", userId);
      if (listError) throw new Error(dbErrorMessage(listError, "Address could not be saved."));
      const rows = Array.isArray(existingRows) ? existingRows : [];
      if (!address && rows.length >= 10) {
        throw new Error("This customer already has 10 saved addresses. Delete one before adding another.");
      }
      const requestedDefault = Boolean(raw.is_default) || Boolean(address?.is_default);
      const shouldDefault = requestedDefault || rows.length === 0;
      if (shouldDefault) await clearOtherDefaults(userId, address?.id || null);

      const record = {
        label: raw.label,
        recipient_name: raw.recipient_name || null,
        recipient_phone: raw.recipient_phone || null,
        address_line: raw.address_line,
        city: raw.city,
        region: raw.region || null,
        digital_address: raw.digital_address ? raw.digital_address.toUpperCase() : null,
        is_default: shouldDefault,
      };
      if (address) {
        await updateRow("customer_addresses", "id", address.id, record);
      } else {
        await insertRow("customer_addresses", { ...record, user_id: userId });
      }
      await refreshAndRender();
      showToast(address ? "Address updated." : "Address added.");
    },
  });
}

// ---------------------------------------------------------------------------
// Navigation, events & boot
// ---------------------------------------------------------------------------
function setSidebarOpen(open) {
  const sidebar = $("adminSidebar");
  const backdrop = $("adminSidebarBackdrop");
  const button = $("adminMenuBtn");
  sidebar.classList.toggle("is-open", open);
  backdrop.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  document.body.classList.toggle("admin-drawer-open", open);
}

function setAdminDate() {
  const target = $("adminDateText");
  if (!target) return;
  target.textContent = new Date()
    .toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })
    .replace(/,/g, "");
}

function bindStaticEvents() {
  setAdminDate();
  document.querySelectorAll(".admin-nav-item").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.view));
  });

  $("adminMenuBtn").addEventListener("click", () => {
    setSidebarOpen(!$("adminSidebar").classList.contains("is-open"));
  });
  $("adminSidebarBackdrop").addEventListener("click", () => setSidebarOpen(false));

  $("adminSignOut").addEventListener("click", async () => {
    const button = $("adminSignOut");
    button.disabled = true;
    try {
      await recordMemberEvent("signed_out");
      await accountApi.signOut();
    } finally {
      window.location.replace(versionedUrl("login.html"));
    }
  });

  $("adminRefreshBtn").addEventListener("click", async () => {
    const button = $("adminRefreshBtn");
    button.disabled = true;
    try {
      await loadAll();
      renderCurrentView();
      showToast(state.setupNeeded ? "Dashboard refreshed. Database setup is still needed." : "Dashboard refreshed.", state.setupNeeded ? "error" : "success");
    } finally {
      button.disabled = false;
    }
  });

  document.querySelectorAll("[data-modal-close]").forEach((element) => {
    element.addEventListener("click", closeModal);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!$("adminModal").hidden) {
      closeModal();
      return;
    }
    if ($("adminSidebar").classList.contains("is-open")) setSidebarOpen(false);
  });

  root.addEventListener("click", async (event) => {
    const trigger = event.target.closest("[data-action]");
    if (!trigger) return;
    const action = trigger.dataset.action;
    if (action === "goto") {
      setView(trigger.dataset.target);
      return;
    }
    if (action === "open-diagnostics") {
      state.diagTab = trigger.dataset.tab || "bookings";
      setView("diagnostics");
      return;
    }
    if (action === "sign-out") {
      $("adminSignOut").click();
      return;
    }
    if (action === "refresh-data") {
      $("adminRefreshBtn").click();
      return;
    }
    if (action === "reload-app") {
      const url = new URL(window.location.href);
      url.searchParams.set("v", ASSET_VERSION);
      url.searchParams.set("cb", String(Date.now()));
      window.location.replace(url.toString());
      return;
    }
    if (action === "diag-tab") {
      state.diagTab = trigger.dataset.tab;
      renderCurrentView();
      return;
    }
    if (action === "add-entity") {
      openEntityForm(trigger.dataset.entity);
      return;
    }
    if (action === "edit-entity") {
      openEntityForm(trigger.dataset.entity, trigger.dataset.id);
      return;
    }
    if (action === "delete-entity") {
      await handleDeleteEntity(trigger.dataset.entity, trigger.dataset.id);
      return;
    }
    if (action === "toggle-active") {
      await handleToggleActive(trigger.dataset.table, trigger.dataset.id, trigger.dataset.field, trigger.dataset.value === "true", trigger);
      return;
    }
    if (action === "manage-customer") {
      await openCustomerModal(trigger.dataset.userId);
    }
  });

  root.addEventListener("input", (event) => {
    const key = event.target?.dataset?.filter;
    if (!key) return;
    state.filters[key] = event.target.value;
    renderCurrentView();
  });

  root.addEventListener("change", async (event) => {
    const target = event.target;
    if (target?.dataset?.filter) {
      state.filters[target.dataset.filter] = target.value;
      renderCurrentView();
      return;
    }
    if (target?.dataset?.inlineTable) {
      if (!state.ownerMode) {
        const table = target.dataset.inlineTable;
        let allowed = false;
        if (table === "business_orders") {
          const row = state.data.orders.find((order) => String(order.id) === String(target.dataset.id));
          allowed = Boolean(row && canWriteRow("orders", row.channel));
        } else if (table === "diagnostics_bookings") {
          allowed = roleWrites("diagnostics");
        }
        if (!allowed) {
          showToast("Your staff role cannot update this record.", "error");
          renderCurrentView();
          return;
        }
      }
      target.disabled = true;
      try {
        await updateRow(target.dataset.inlineTable, "id", target.dataset.id, { [target.dataset.inlineField]: target.value });
        await refreshAndRender();
        showToast("Status updated.");
      } catch (error) {
        showToast(error.message || "Could not update the status.", "error");
        await refreshAndRender();
      }
    }
  });
}

async function init() {
  bindStaticEvents();
  const splashText = $("adminSplashText");

  if (!accountApi.isConfigured()) {
    $("adminSplashSpinner").hidden = true;
    splashText.textContent = state.ownerMode
      ? "Online accounts are not active yet, so the owner dashboard cannot connect."
      : "Online accounts are not active yet, so the staff workspace cannot connect.";
    return;
  }

  try {
    const { data } = await accountApi.getSession();
    const session = data?.session || null;
    const user = data?.user || session?.user || null;
    if (!session || !user) {
      window.location.replace(versionedUrl("login.html"));
      return;
    }

    const access = await checkStaffAccess(accountApi, user);
    if (state.ownerMode) {
      if (!access.isOwner) {
        // Approved staff use the scoped staff workspace; everyone else uses account.html.
        window.location.replace(versionedUrl(access.member ? "staff.html" : "account.html"));
        return;
      }
    } else {
      if (access.isOwner) {
        // Owners can open the separate staff workspace directly for preview.
        // Never bounce them back to admin.html; keep owner RLS access and
        // give the staff page the full manager scope for previewing.
        state.ownerPreview = true;
        state.staff = null;
        state.scope = getStaffScope("manager");
      } else if (!access.member) {
        if (access.error) {
          $("adminSplashSpinner").hidden = true;
          splashText.textContent = "Staff access could not be verified. Please refresh the page or sign in again.";
          return;
        }
        window.location.replace(versionedUrl("account.html"));
        return;
      } else {
        state.staff = access.member;
        state.scope = getStaffScope(access.member.role);
      }
    }

    state.owner = state.ownerMode;
    state.user = user;
    state.client = accountApi.getClient();
    const roleLabel = state.ownerMode
      ? "Prime Admin"
      : (state.ownerPreview
        ? "Owner preview"
        : (STAFF_ROLE_LABELS[state.staff?.role] || state.scope?.label || "Staff"));
    const accountName = String(user.name || "").trim()
      || String(user.email || (state.ownerMode ? "Prime Admin" : "Staff member")).split("@")[0];
    const displayLabel = state.ownerMode ? accountName : (staffDisplayName() || accountName);
    $("adminOwnerName").textContent = displayLabel;
    $("adminOwnerEmail").textContent = state.ownerMode ? "Prime Admin" : roleLabel;
    if ($("adminOwnerAvatar")) $("adminOwnerAvatar").textContent = initials(displayLabel, user.email || "");
    const userChip = $("adminUserChip");
    if (userChip) {
      userChip.title = state.ownerMode
        ? `Signed in owner \u00b7 ${user.email || ""}`
        : `Signed in staff member \u00b7 ${user.email || ""}`;
    }
    document.title = state.ownerMode ? "Prime Admin | Mistikal Group" : "Staff Workspace | Mistikal Group";
    if (!state.ownerMode) applyModeChrome();
    $("adminSplash").hidden = true;
    $("adminShell").hidden = false;

    accountApi.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") window.location.replace(versionedUrl("login.html"));
    });

    await loadAll();
    renderCurrentView();
  } catch {
    $("adminSplashSpinner").hidden = true;
    splashText.textContent = state.ownerMode
      ? "The owner dashboard could not start. Please refresh the page or sign in again."
      : "The staff workspace could not start. Please refresh the page or sign in again.";
  }
}

void init();
