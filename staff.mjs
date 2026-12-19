import accountApi from "./customer-account.mjs";
import { isOwnerEmail } from "./owner-access.mjs";

const $ = (id) => document.getElementById(id);
const root = $("staffDashboardBody");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PENDING_ORDER_STATUSES = new Set(["pending", "processing", "ready"]);
const PENDING_BOOKING_STATUSES = new Set(["pending", "approved", "sample_collected", "processing"]);

const ROLE_LABELS = {
  manager: "Manager",
  pharmacist: "Pharmacist",
  laboratory: "Laboratory",
  retail: "Retail",
  operations: "Operations",
  support: "Support",
};

const STATUS_META = {
  pending: ["Pending", "is-pending"],
  approved: ["Approved", "is-progress"],
  processing: ["Processing", "is-progress"],
  ready: ["Ready", "is-progress"],
  sample_collected: ["Sample collected", "is-progress"],
  dispatched: ["Dispatched", "is-progress"],
  completed: ["Completed", "is-done"],
  cancelled: ["Cancelled", "is-cancelled"],
};

const CHANNEL_LABELS = {
  pharmacy: "Pharmacy",
  retail: "Retail",
  wholesale: "Wholesale",
};

const FINANCE_CHANNELS = [
  { key: "pharmacy", label: "Pharmacy", color: "#0b2c59" },
  { key: "retail", label: "Retail", color: "#2f7bc4" },
  { key: "wholesale", label: "Wholesale", color: "#7fb2e5" },
];

const state = {
  user: null,
  client: null,
  owner: false,
  staff: null,
  loading: false,
  warning: "",
  data: emptyData(),
};

function emptyData() {
  return { orders: [], bookings: [], products: [], tests: [], branches: [], staff: [] };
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

function numeric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function humanize(value) {
  const text = String(value ?? "").replace(/[_-]+/g, " ").trim();
  if (!text) return "";
  return text.replace(/\b\w/g, (character) => character.toUpperCase());
}

function money(value) {
  return `GHS ${numeric(value).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function compactMoney(value) {
  const number = numeric(value);
  if (number >= 1000000) return `GHS ${(number / 1000000).toFixed(2)}M`;
  if (number >= 1000) return `GHS ${(number / 1000).toFixed(1)}K`;
  return `GHS ${number.toFixed(0)}`;
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function relativeTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.max(1, Math.floor(seconds / 60))}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return formatDate(value);
}

function initials(name, email = "") {
  const source = String(name || email || "Staff").trim();
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return "S";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function lastMonths(count) {
  const now = new Date();
  const months = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const start = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    months.push({
      start,
      end,
      label: start.toLocaleString("en-US", { month: "short" }),
      name: start.toLocaleString("en-US", { month: "long", year: "numeric" }),
    });
  }
  return months;
}

function inRange(value, start, end) {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date >= start && date < end;
}

function isMissingTableError(error) {
  const message = String(error?.message || "");
  return error?.code === "42P01"
    || error?.code === "PGRST205"
    || /does not exist|schema cache|could not find the table|not find the table/i.test(message);
}

function statusPill(status) {
  const [label, klass] = STATUS_META[status] || [humanize(status) || "Open", "is-neutral"];
  return `<span class="staff-pill ${klass}">${esc(label)}</span>`;
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function displayName() {
  const full = String(state.staff?.full_name || state.user?.name || "").trim();
  if (full) return full;
  if (state.owner) return "Prime Admin";
  const email = String(state.user?.email || "").trim();
  return email ? email.split("@")[0] : "Staff";
}

function welcomeTitle() {
  const full = String(state.staff?.full_name || state.user?.name || "").trim();
  const name = full
    ? full.split(/\s+/)[0]
    : (state.owner ? "" : String(state.user?.email || "").split("@")[0]);
  return name ? `${greeting()}, ${name}!` : `${greeting()}!`;
}

function recordMemberEvent(eventName) {
  try {
    const request = accountApi.trackMemberEvent(eventName);
    Promise.race([
      Promise.resolve(request).catch(() => null),
      new Promise((resolve) => window.setTimeout(resolve, 1500)),
    ]).catch(() => {});
  } catch {
    // Activity tracking must never block the staff workspace.
  }
}

// ---------------------------------------------------------------------------
// Chrome, gate and authentication
// ---------------------------------------------------------------------------
function setTopbarDate() {
  const text = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date());
  $("staffDateText").textContent = text.replace(/,/g, "");
}

function setSidebarOpen(open) {
  document.body.classList.toggle("staff-sidebar-open", open);
  $("staffMenuBtn").setAttribute("aria-expanded", open ? "true" : "false");
}

function setActiveNav(targetId) {
  document.querySelectorAll("[data-staff-target]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.staffTarget === targetId);
  });
}

function updateChrome() {
  const hasUser = Boolean(state.user);
  $("staffUserChip").hidden = !hasUser;
  $("staffSignOutSidebar").hidden = !hasUser;
  $("staffAdminLink").hidden = !(hasUser && state.owner);
  if (!hasUser) {
    $("staffBell").hidden = true;
    return;
  }
  const name = displayName();
  $("staffUserName").textContent = name;
  $("staffUserRole").textContent = state.owner
    ? "Prime Admin"
    : (ROLE_LABELS[state.staff?.role] || "Staff member");
  $("staffAvatar").textContent = initials(name, state.user?.email);
}

function updateBell(count) {
  const bell = $("staffBell");
  const badge = $("staffBellCount");
  bell.hidden = false;
  badge.hidden = count <= 0;
  badge.textContent = count > 99 ? "99+" : String(count);
}

function setGate(name) {
  const isDashboard = name === "dashboard";
  $("staffGate").hidden = isDashboard;
  $("staffDashboard").hidden = !isDashboard;
  document.querySelectorAll(".staff-gate-card").forEach((card) => {
    card.hidden = card.dataset.gate !== name;
  });
  if (!isDashboard) {
    $("staffDashboardBody").innerHTML = "";
    $("staffBell").hidden = true;
  }
}

function showMessage(element, text, kind = "") {
  if (!element) return;
  element.textContent = text;
  element.className = `staff-message${kind ? ` is-${kind}` : ""}`;
  element.hidden = false;
}

function hideMessage(element) {
  if (!element) return;
  element.hidden = true;
  element.textContent = "";
}

function showDashboardLoading() {
  root.innerHTML = `
    <div class="staff-dashboard-loading">
      <div>
        <span class="staff-gate-spinner" aria-hidden="true"></span>
        <span>Loading live staff data&hellip;</span>
      </div>
    </div>`;
}

async function resolveAccess() {
  const email = String(state.user?.email || "").trim().toLowerCase();
  state.owner = isOwnerEmail(email);
  let row = null;
  let error = null;

  try {
    if (!state.client) throw new Error("The staff workspace could not connect to the Neon database.");
    const result = await state.client
      .from("staff_members")
      .select("id, email, full_name, role, department, phone, status, created_at")
      .limit(500);
    if (result.error) error = result.error;
    else {
      const rows = Array.isArray(result.data) ? result.data : [];
      row = rows.find((member) => String(member.email || "").trim().toLowerCase() === email) || null;
    }
  } catch (queryError) {
    error = queryError;
  }

  if (error) {
    if (isMissingTableError(error)) {
      setGate("setup");
      return;
    }
    $("staffErrorText").textContent = error.message || "Staff access could not be checked. Please try again.";
    setGate("error");
    return;
  }

  if (!state.owner && (!row || row.status !== "active")) {
    state.staff = null;
    updateChrome();
    $("staffDeniedText").textContent =
      `Signed in as ${email}. Only the prime admin and active staff accounts can use the staff page. ` +
      "Ask the prime admin to add your email under Prime Admin \u2192 Staff.";
    setGate("denied");
    return;
  }

  state.staff = row || {
    id: "",
    email,
    full_name: String(state.user?.name || "").trim(),
    role: "manager",
    department: "Executive",
    status: "active",
  };
  updateChrome();
  setGate("dashboard");
  showDashboardLoading();
  await loadData();
}

async function handleSignIn(event) {
  event.preventDefault();
  const email = $("staffSignInEmail").value.trim();
  const password = $("staffSignInPassword").value;
  const message = $("staffSignInMessage");
  const submit = $("staffSignInSubmit");
  hideMessage(message);

  if (!email || !EMAIL_PATTERN.test(email)) {
    showMessage(message, "Enter a valid staff email address.", "error");
    return;
  }
  if (!password) {
    showMessage(message, "Enter your password.", "error");
    return;
  }

  submit.disabled = true;
  showMessage(message, "Signing in...");
  try {
    const { data, error } = await accountApi.signIn(email, password);
    if (error) {
      showMessage(message, error.message || "Sign-in failed. Check your email and password.", "error");
      return;
    }
    const sessionResult = await accountApi.getSession();
    const session = sessionResult?.data?.session || data?.session || null;
    const user = sessionResult?.data?.user || session?.user || data?.user || null;
    if (!user || (!session && !data?.token)) {
      showMessage(message, "Sign-in could not be confirmed. Please try again.", "error");
      return;
    }
    state.user = user;
    state.client = accountApi.getClient();
    $("staffSignInPassword").value = "";
    hideMessage(message);
    updateChrome();
    recordMemberEvent("signed_in");
    await resolveAccess();
  } catch (signInError) {
    showMessage(message, signInError?.message || "Sign-in failed. Please try again.", "error");
  } finally {
    submit.disabled = false;
  }
}

async function signOutAndRedirect() {
  try {
    await Promise.race([
      accountApi.trackMemberEvent("signed_out"),
      new Promise((resolve) => window.setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Ignore tracking failures on sign-out.
  }
  try {
    await accountApi.signOut();
  } catch {
    // Ignore sign-out errors and return to the sign-in screen.
  }
  window.location.replace("login.html");
}

async function signOutToGate() {
  try {
    await Promise.race([
      accountApi.trackMemberEvent("signed_out"),
      new Promise((resolve) => window.setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Ignore tracking failures.
  }
  try {
    await accountApi.signOut();
  } catch {
    // Ignore sign-out errors.
  }
  state.user = null;
  state.client = null;
  state.owner = false;
  state.staff = null;
  state.warning = "";
  state.data = emptyData();
  updateChrome();
  setGate("signin");
}

// ---------------------------------------------------------------------------
// Live data
// ---------------------------------------------------------------------------
async function safeSelect(table, columns, order, limit) {
  if (!state.client) return { rows: [], error: new Error("Not connected") };
  try {
    const { data, error } = await state.client
      .from(table)
      .select(columns)
      .order(order, { ascending: false })
      .limit(limit);
    if (error) return { rows: [], error };
    return { rows: Array.isArray(data) ? data : [], error: null };
  } catch (error) {
    return { rows: [], error };
  }
}

async function loadData() {
  if (state.loading || !state.client) return;
  state.loading = true;
  showDashboardLoading();

  const [orders, bookings, products, tests, branches] = await Promise.all([
    safeSelect("business_orders", "id, order_code, channel, customer_name, total_amount, currency, status, payment_status, created_at", "created_at", 1000),
    safeSelect("diagnostics_bookings", "id, reference, patient_name, test_name, branch, appointment_date, appointment_time, status, created_at", "created_at", 1000),
    safeSelect("business_products", "id, name, business, category, price, stock, is_active, created_at", "created_at", 1000),
    safeSelect("diagnostics_tests", "id, name, department, price, is_active, created_at", "created_at", 1000),
    safeSelect("diagnostics_branches", "id, name, city, is_active, created_at", "created_at", 500),
  ]);

  let staffRows = [];
  let staffError = null;
  try {
    const result = await state.client
      .from("staff_members")
      .select("id, email, full_name, role, department, status, created_at")
      .order("full_name", { ascending: true })
      .limit(200);
    if (result.error) staffError = result.error;
    else staffRows = Array.isArray(result.data) ? result.data : [];
  } catch (queryError) {
    staffError = queryError;
  }

  state.data = {
    orders: orders.rows || [],
    bookings: bookings.rows || [],
    products: products.rows || [],
    tests: tests.rows || [],
    branches: branches.rows || [],
    staff: staffRows,
  };

  const firstError = [orders, bookings, products, tests, branches]
    .map((result) => result.error)
    .find(Boolean);
  if (firstError) {
    state.warning = firstError.message || "Some live data could not be loaded.";
  } else if (staffError) {
    state.warning = "The staff directory could not be loaded right now.";
  } else {
    state.warning = "";
  }

  state.loading = false;
  renderDashboard();
}

// ---------------------------------------------------------------------------
// Chart and data builders
// ---------------------------------------------------------------------------
function growthInfo(current, previous) {
  if (!previous) {
    if (current > 0) return { text: "New", cls: "is-up", icon: "fa-arrow-trend-up" };
    return { text: "—", cls: "is-flat", icon: "" };
  }
  const percent = ((current - previous) / previous) * 100;
  if (Math.abs(percent) < 0.05) return { text: "0%", cls: "is-flat", icon: "fa-minus" };
  return {
    text: `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`,
    cls: percent >= 0 ? "is-up" : "is-down",
    icon: percent >= 0 ? "fa-arrow-trend-up" : "fa-arrow-trend-down",
  };
}

function renderGrowth(info) {
  const icon = info.icon ? `<i class="fas ${info.icon}" aria-hidden="true"></i>` : "";
  return `<span class="staff-growth ${info.cls}">${icon}${esc(info.text)}</span>`;
}

function renderPerformanceChart(months, orderCounts, bookingCounts) {
  if (!orderCounts.some(Boolean) && !bookingCounts.some(Boolean)) {
    return `
      <div class="staff-empty">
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
    <line class="staff-chart-grid" x1="${left}" y1="${y(value).toFixed(1)}" x2="${width - right}" y2="${y(value).toFixed(1)}"></line>
    <text class="staff-chart-axis-label" x="${left - 8}" y="${(y(value) + 3.5).toFixed(1)}" text-anchor="end">${value}</text>`).join("");

  const linePath = (values) => values
    .map((value, index) => `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${y(value).toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath(orderCounts)} L ${x(orderCounts.length - 1).toFixed(1)} ${(top + chartHeight).toFixed(1)} L ${x(0).toFixed(1)} ${(top + chartHeight).toFixed(1)} Z`;

  const dots = (values, color) => values.map((value, index) => `
    <circle cx="${x(index).toFixed(1)}" cy="${y(value).toFixed(1)}" r="4" fill="#ffffff" stroke="${color}" stroke-width="2.5">
      <title>${esc(months[index].name)}: ${value}</title>
    </circle>`).join("");

  const labels = months.map((month, index) => `
    <text class="staff-chart-axis-label" x="${x(index).toFixed(1)}" y="${height - 10}" text-anchor="middle">${esc(month.label)}</text>`).join("");

  return `
    <div class="staff-chart-wrap">
      <svg class="staff-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Orders and diagnostics bookings over the last six months">
        <defs>
          <linearGradient id="staffOrderArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0b2c59" stop-opacity="0.24"></stop>
            <stop offset="100%" stop-color="#0b2c59" stop-opacity="0.02"></stop>
          </linearGradient>
        </defs>
        ${grid}
        <path d="${areaPath}" fill="url(#staffOrderArea)"></path>
        <path d="${linePath(bookingCounts)}" fill="none" stroke="#2f7bc4" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></path>
        ${dots(bookingCounts, "#2f7bc4")}
        <path d="${linePath(orderCounts)}" fill="none" stroke="#0b2c59" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"></path>
        ${dots(orderCounts, "#0b2c59")}
        ${labels}
      </svg>
    </div>
    <div class="staff-chart-legend">
      <span><i style="background:#0b2c59"></i>Orders</span>
      <span><i style="background:#2f7bc4"></i>Diagnostics bookings</span>
    </div>`;
}

function renderFinance(paidOrders) {
  const rows = FINANCE_CHANNELS.map((channel) => ({
    ...channel,
    value: paidOrders
      .filter((order) => order.channel === channel.key)
      .reduce((total, order) => total + numeric(order.total_amount), 0),
  }));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  let cursor = 0;
  const stops = rows
    .filter((row) => row.value > 0)
    .map((row) => {
      const start = cursor;
      cursor += total ? (row.value / total) * 100 : 0;
      return `${row.color} ${start.toFixed(2)}% ${cursor.toFixed(2)}%`;
    });
  const background = stops.length
    ? `conic-gradient(${stops.join(", ")})`
    : "conic-gradient(#dfe8f2 0 100%)";

  const legend = rows.map((row) => `
    <div class="staff-fin-row">
      <i style="background:${row.color}"></i>
      <span>${esc(row.label)}</span>
      <strong>${total ? ((row.value / total) * 100).toFixed(1) : "0.0"}%</strong>
    </div>`).join("");

  return `
    <div class="staff-card-body">
      <div class="staff-donut-wrap">
        <div class="staff-donut" style="background:${background}" role="img" aria-label="Paid revenue share by business line">
          <div class="staff-donut-center">
            <strong>${esc(compactMoney(total))}</strong>
            <span>Paid revenue</span>
          </div>
        </div>
        <div class="staff-fin-legend">${legend}</div>
      </div>
    </div>`;
}

function iconForOrderChannel(channel) {
  if (channel === "retail") return "fa-bag-shopping";
  if (channel === "wholesale") return "fa-boxes-stacked";
  return "fa-capsules";
}

function renderRecentActivities(orders, bookings, products) {
  const events = [
    ...orders.map((order) => ({
      at: order.created_at,
      icon: iconForOrderChannel(order.channel),
      tone: "orders",
      title: `New ${CHANNEL_LABELS[order.channel] || humanize(order.channel)} order ${order.order_code || ""}`.trim(),
      meta: `${order.customer_name || "Customer"} · ${money(order.total_amount)}`,
    })),
    ...bookings.map((booking) => ({
      at: booking.created_at,
      icon: "fa-flask-vial",
      tone: "bookings",
      title: `New booking ${booking.reference || ""}`.trim(),
      meta: `${booking.test_name || "Diagnostics test"} · ${booking.patient_name || "Patient"}`,
    })),
    ...products.map((product) => ({
      at: product.created_at,
      icon: "fa-box",
      tone: "products",
      title: `Product added: ${product.name || "Product"}`,
      meta: `${humanize(product.business) || "Catalogue"} · ${money(product.price)}`,
    })),
  ]
    .filter((event) => event.at)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 5);

  if (!events.length) {
    return `
      <div class="staff-empty is-compact">
        <i class="fas fa-bolt" aria-hidden="true"></i>
        <strong>No recent activity</strong>
        <span>New orders, bookings, and products will show up here.</span>
      </div>`;
  }

  return `
    <div class="staff-feed">
      ${events.map((event) => `
        <div class="staff-feed-item">
          <span class="staff-feed-icon is-${event.tone}" aria-hidden="true"><i class="fas ${event.icon}"></i></span>
          <div class="staff-feed-copy">
            <strong>${esc(event.title)}</strong>
            <span>${esc(event.meta)}</span>
          </div>
          <span class="staff-feed-time">${esc(relativeTime(event.at))}</span>
        </div>`).join("")}
    </div>`;
}

function renderPendingActions(pendingOrders, pendingBookings) {
  const actions = [
    ...pendingOrders.map((order) => ({
      at: order.created_at,
      icon: iconForOrderChannel(order.channel),
      title: `Order ${order.order_code || ""}`.trim(),
      meta: `${CHANNEL_LABELS[order.channel] || humanize(order.channel)} · ${order.customer_name || "Customer"} · ${money(order.total_amount)}`,
      status: order.status,
    })),
    ...pendingBookings.map((booking) => ({
      at: booking.created_at,
      icon: "fa-flask-vial",
      title: `Booking ${booking.reference || ""}`.trim(),
      meta: `${booking.test_name || "Diagnostics test"} · ${booking.patient_name || "Patient"}`,
      status: booking.status,
    })),
  ]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 5);

  if (!actions.length) {
    return `
      <div class="staff-empty is-compact">
        <i class="fas fa-circle-check" aria-hidden="true"></i>
        <strong>All caught up</strong>
        <span>There are no pending orders or bookings right now.</span>
      </div>`;
  }

  return `
    <div class="staff-feed">
      ${actions.map((action) => `
        <div class="staff-action-item">
          <span class="staff-action-icon" aria-hidden="true"><i class="fas ${action.icon}"></i></span>
          <div class="staff-action-copy">
            <strong>${esc(action.title)}</strong>
            <span>${esc(action.meta)}</span>
          </div>
          ${statusPill(action.status)}
        </div>`).join("")}
    </div>`;
}

function renderBars(months, counts) {
  if (!counts.some(Boolean)) {
    return `
      <div class="staff-empty is-compact">
        <i class="fas fa-chart-simple" aria-hidden="true"></i>
        <strong>No order trend yet</strong>
        <span>Monthly order volume will build up here.</span>
      </div>`;
  }
  const max = Math.max(1, ...counts);
  return `
    <div class="staff-bars" role="img" aria-label="Monthly order volume over the last six months">
      ${months.map((month, index) => {
        const height = counts[index] ? Math.max(8, Math.round((counts[index] / max) * 100)) : 0;
        return `
          <div class="staff-bar-col">
            <span class="staff-bar-value">${counts[index]}</span>
            <span class="staff-bar-track">${counts[index] ? `<span class="staff-bar-fill" style="height:${height}%"></span>` : ""}</span>
            <span class="staff-bar-label">${esc(month.label)}</span>
          </div>`;
      }).join("")}
    </div>`;
}

function kpiCard(icon, label, value, sub) {
  return `
    <article class="staff-kpi">
      <span class="staff-kpi-icon" aria-hidden="true"><i class="fas ${icon}"></i></span>
      <div class="staff-kpi-copy">
        <span class="staff-kpi-label">${esc(label)}</span>
        <strong class="staff-kpi-value">${esc(value)}</strong>
        <span class="staff-kpi-sub">${esc(sub)}</span>
      </div>
    </article>`;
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
    <article class="staff-sub-card">
      <div class="staff-sub-top">
        <span class="staff-sub-icon" aria-hidden="true"><i class="fas ${entity.icon}"></i></span>
        <div class="staff-sub-copy">
          <strong>${esc(entity.name)}</strong>
          <span>${esc(entity.desc)}</span>
        </div>
      </div>
      <p class="staff-sub-meta">${esc(entity.meta)}</p>
      <a class="staff-sub-link" href="${entity.href}">View <i class="fas fa-arrow-right" aria-hidden="true"></i></a>
    </article>`).join("");
}

function renderBusinessPerformance(monthStats, products, tests, branches) {
  const activeProducts = (business) => products.filter((product) => product.is_active && product.business === business).length;
  const activeTests = tests.filter((test) => test.is_active).length;
  const activeBranches = branches.filter((branch) => branch.is_active).length;

  const rows = [
    {
      label: "Pharmacy",
      icon: "fa-capsules",
      current: monthStats.channels.pharmacy.current,
      previous: monthStats.channels.pharmacy.previous,
      meta: `${activeProducts("pharmacy")} active products`,
    },
    {
      label: "Diagnostics",
      icon: "fa-microscope",
      current: monthStats.bookings.current,
      previous: monthStats.bookings.previous,
      meta: `${activeTests} active tests · ${activeBranches} branches`,
    },
    {
      label: "Retail",
      icon: "fa-bag-shopping",
      current: monthStats.channels.retail.current,
      previous: monthStats.channels.retail.previous,
      meta: `${activeProducts("retail")} active products`,
    },
    {
      label: "Wholesale",
      icon: "fa-boxes-stacked",
      current: monthStats.channels.wholesale.current,
      previous: monthStats.channels.wholesale.previous,
      meta: `${activeProducts("wholesale")} active products`,
    },
    {
      label: "Properties",
      icon: "fa-building",
      neutral: "Portfolio",
      meta: "Real estate & development",
    },
    {
      label: "Enterprises",
      icon: "fa-briefcase",
      neutral: "Portfolio",
      meta: "Business ventures",
    },
  ];

  return `
    <div class="staff-perf-grid">
      ${rows.map((row) => {
        const growth = row.neutral
          ? `<span class="staff-growth is-flat">${esc(row.neutral)}</span>`
          : renderGrowth(growthInfo(row.current, row.previous));
        return `
          <div class="staff-perf-row">
            <span class="staff-perf-icon" aria-hidden="true"><i class="fas ${row.icon}"></i></span>
            <div class="staff-perf-copy">
              <strong>${esc(row.label)}</strong>
              <span>${esc(row.meta)}</span>
            </div>
            ${growth}
          </div>`;
      }).join("")}
    </div>`;
}

function renderDirectory(staff) {
  if (!staff.length) {
    const hint = state.owner
      ? "Add approved staff emails from Prime Admin &rarr; Staff."
      : "The prime admin can add approved staff accounts from Prime Admin.";
    return `
      <div class="staff-body">
        <div class="staff-empty">
          <i class="fas fa-user-group" aria-hidden="true"></i>
          <strong>No staff accounts yet</strong>
          <span>${hint}</span>
        </div>
      </div>`;
  }

  const rows = staff.map((member) => {
    const name = member.full_name || member.email || "Staff member";
    const active = member.status === "active";
    return `
      <tr>
        <td>
          <div class="staff-person">
            <span class="staff-person-avatar" aria-hidden="true">${esc(initials(name, member.email))}</span>
            <div class="staff-person-copy">
              <strong>${esc(name)}</strong>
              <span>${esc(member.email || "")}</span>
            </div>
          </div>
        </td>
        <td>${esc(ROLE_LABELS[member.role] || humanize(member.role) || "Staff")}</td>
        <td>${esc(member.department || "—")}</td>
        <td><span class="staff-pill ${active ? "is-done" : "is-neutral"}">${active ? "Active" : "Inactive"}</span></td>
        <td>${esc(formatDate(member.created_at))}</td>
      </tr>`;
  }).join("");

  const note = state.owner
    ? `Manage approved staff emails, roles, and active status in <a href="admin.html">Prime Admin &rarr; Staff</a>.`
    : `Staff access is managed by the prime admin. To update your details, contact <a href="mailto:Mistikalgroup@gmail.com">Mistikalgroup@gmail.com</a>.`;

  return `
    <div class="staff-table-wrap">
      <table class="staff-table">
        <thead>
          <tr>
            <th>Staff member</th>
            <th>Role</th>
            <th>Department</th>
            <th>Status</th>
            <th>Added</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="staff-directory-note">${note}</p>`;
}

// ---------------------------------------------------------------------------
// Dashboard render
// ---------------------------------------------------------------------------
function renderDashboard() {
  const now = new Date();
  const todayStart = startOfDay(now);
  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const months = lastMonths(6);

  const { orders, bookings, products, tests, branches, staff } = state.data;

  const isToday = (value) => {
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date >= todayStart;
  };
  const inMonth = (value, month) => inRange(value, month.start, month.end);

  const ordersToday = orders.filter((order) => isToday(order.created_at));
  const bookingsToday = bookings.filter((booking) => isToday(booking.created_at));
  const paidOrders = orders.filter((order) => order.payment_status === "paid" && order.status !== "cancelled");
  const paidRevenue = paidOrders.reduce((total, order) => total + numeric(order.total_amount), 0);
  const pendingOrders = orders.filter((order) => PENDING_ORDER_STATUSES.has(order.status));
  const pendingBookings = bookings.filter((booking) => PENDING_BOOKING_STATUSES.has(booking.status));
  const pendingCount = pendingOrders.length + pendingBookings.length;
  const activeStaff = staff.filter((member) => member.status === "active").length;

  const monthlyOrders = months.map((month) => orders.filter((order) => inMonth(order.created_at, month)).length);
  const monthlyBookings = months.map((month) => bookings.filter((booking) => inMonth(booking.created_at, month)).length);

  const countOrders = (list, start, end) => list.filter((order) => inRange(order.created_at, start, end)).length;
  const channelStats = {};
  for (const channel of ["pharmacy", "retail", "wholesale"]) {
    const list = orders.filter((order) => order.channel === channel);
    channelStats[channel] = {
      current: countOrders(list, currentMonthStart, nextMonthStart),
      previous: countOrders(list, previousMonthStart, currentMonthStart),
    };
  }
  const monthStats = {
    channels: channelStats,
    bookings: {
      current: bookings.filter((booking) => inRange(booking.created_at, currentMonthStart, nextMonthStart)).length,
      previous: bookings.filter((booking) => inRange(booking.created_at, previousMonthStart, currentMonthStart)).length,
    },
  };

  const welcome = welcomeTitle();
  const roleLabel = state.owner ? "Prime Admin" : (ROLE_LABELS[state.staff?.role] || "Staff member");
  const department = state.staff?.department || (state.owner ? "Executive" : "—");
  const email = state.user?.email || "";
  const activeSubs = 6;
  const warning = state.warning
    ? `<div class="staff-load-warning" role="alert"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div>${esc(state.warning)}</div></div>`
    : "";

  const subsidiaryCards = renderSubsidiaries(products, orders, tests, bookings);
  const performanceChart = renderPerformanceChart(months, monthlyOrders, monthlyBookings);

  root.innerHTML = `
    ${warning}

    <section class="staff-hero" aria-labelledby="staffWelcomeTitle">
      <img class="staff-hero-bg" src="assets/hero-office.jpg" alt="" aria-hidden="true">
      <div class="staff-hero-overlay" aria-hidden="true"></div>
      <div class="staff-hero-copy">
        <span class="staff-hero-mark" aria-hidden="true"></span>
        <div>
          <p class="staff-hero-eyebrow">MISTIKAL GROUP &middot; STAFF WORKSPACE</p>
          <h2 id="staffWelcomeTitle">${esc(welcome)}</h2>
          <p>Here is your Mistikal Group staff overview &middot; live from the Neon database.</p>
        </div>
      </div>
      <span class="staff-hero-badge"><i class="fas fa-circle" aria-hidden="true"></i> Live data</span>
    </section>

    <section class="staff-kpis" aria-label="Key staff metrics">
      ${kpiCard("fa-building-columns", "Total Subsidiaries", String(activeSubs), "Active business lines")}
      ${kpiCard("fa-users", "Active Staff", String(activeStaff), "Approved staff accounts")}
      ${kpiCard("fa-bag-shopping", "Orders Today", String(ordersToday.length), `${pendingOrders.length} awaiting action`)}
      ${kpiCard("fa-flask-vial", "Bookings Today", String(bookingsToday.length), `${pendingBookings.length} in progress`)}
      ${kpiCard("fa-wallet", "Paid Revenue", money(paidRevenue), `${paidOrders.length} paid order${paidOrders.length === 1 ? "" : "s"}`)}
    </section>

    <div class="staff-grid">
      <section class="staff-card staff-span-7" id="staffPerformance" aria-labelledby="staffPerformanceTitle">
        <header class="staff-card-head">
          <div class="staff-card-heading">
            <i class="fas fa-chart-column" aria-hidden="true"></i>
            <div>
              <h3 id="staffPerformanceTitle">Group Performance</h3>
              <p>Orders and diagnostics bookings &middot; last 6 months</p>
            </div>
          </div>
          <span class="staff-head-tag">Last 6 months</span>
        </header>
        <div class="staff-card-body">${performanceChart}</div>
      </section>

      <section class="staff-card staff-span-5" id="staffSubsidiaries" aria-labelledby="staffSubsidiariesTitle">
        <header class="staff-card-head">
          <div class="staff-card-heading">
            <i class="fas fa-building-columns" aria-hidden="true"></i>
            <div>
              <h3 id="staffSubsidiariesTitle">Subsidiaries Overview</h3>
              <p>Mistikal Group business lines</p>
            </div>
          </div>
          <span class="staff-head-tag">6 business lines</span>
        </header>
        <div class="staff-subs-grid">${subsidiaryCards}</div>
      </section>
    </div>

    <div class="staff-grid">
      <section class="staff-card staff-span-4" aria-labelledby="staffFinanceTitle">
        <header class="staff-card-head">
          <div class="staff-card-heading">
            <i class="fas fa-sack-dollar" aria-hidden="true"></i>
            <div>
              <h3 id="staffFinanceTitle">Financial Summary</h3>
              <p>Paid revenue share by channel</p>
            </div>
          </div>
          <span class="staff-head-tag">Live orders</span>
        </header>
        ${renderFinance(paidOrders)}
      </section>

      <section class="staff-card staff-span-4" id="staffOperations" aria-labelledby="staffActivitiesTitle">
        <header class="staff-card-head">
          <div class="staff-card-heading">
            <i class="fas fa-bolt" aria-hidden="true"></i>
            <div>
              <h3 id="staffActivitiesTitle">Recent Activities</h3>
              <p>Latest storefront and diagnostics events</p>
            </div>
          </div>
          <span class="staff-head-tag">${orders.length + bookings.length} total</span>
        </header>
        <div class="staff-card-body">${renderRecentActivities(orders, bookings, products)}</div>
      </section>

      <section class="staff-card staff-span-4" aria-labelledby="staffPendingTitle">
        <header class="staff-card-head">
          <div class="staff-card-heading">
            <i class="fas fa-list-check" aria-hidden="true"></i>
            <div>
              <h3 id="staffPendingTitle">Pending Actions</h3>
              <p>Orders and bookings needing attention</p>
            </div>
          </div>
          <span class="staff-head-tag">${pendingCount} open</span>
        </header>
        <div class="staff-card-body">${renderPendingActions(pendingOrders, pendingBookings)}</div>
      </section>
    </div>

    <div class="staff-grid">
      <section class="staff-card staff-span-4" aria-labelledby="staffGrowthTitle">
        <header class="staff-card-head">
          <div class="staff-card-heading">
            <i class="fas fa-chart-simple" aria-hidden="true"></i>
            <div>
              <h3 id="staffGrowthTitle">Group Growth Trend</h3>
              <p>Monthly order volume &middot; 6 months</p>
            </div>
          </div>
          <span class="staff-head-tag">${monthlyOrders.reduce((sum, value) => sum + value, 0)} orders</span>
        </header>
        <div class="staff-card-body">${renderBars(months, monthlyOrders)}</div>
      </section>

      <section class="staff-card staff-span-4" aria-labelledby="staffBusinessTitle">
        <header class="staff-card-head">
          <div class="staff-card-heading">
            <i class="fas fa-briefcase" aria-hidden="true"></i>
            <div>
              <h3 id="staffBusinessTitle">Key Business Performance</h3>
              <p>This month compared with last month</p>
            </div>
          </div>
          <span class="staff-head-tag">Live</span>
        </header>
        <div class="staff-card-body">${renderBusinessPerformance(monthStats, products, tests, branches)}</div>
      </section>

      <section class="staff-quote-card staff-span-4" aria-label="Mistikal Group vision">
        <span class="staff-quote-icon" aria-hidden="true"><i class="fas fa-trophy"></i></span>
        <div class="staff-quote-copy">
          <strong>Building a Stronger Tomorrow</strong>
          <span>Innovation &middot; Excellence &middot; Growth &middot; Service to people and communities.</span>
        </div>
      </section>
    </div>

    <section class="staff-card staff-directory" id="staffDirectory" aria-labelledby="staffDirectoryTitle">
      <header class="staff-card-head">
        <div class="staff-card-heading">
          <i class="fas fa-people-group" aria-hidden="true"></i>
          <div>
            <h3 id="staffDirectoryTitle">Staff Directory</h3>
            <p>Approved accounts with access to this workspace</p>
          </div>
        </div>
        <span class="staff-head-tag">${activeStaff} active</span>
      </header>
      ${renderDirectory(staff)}
    </section>

    <section class="staff-card staff-settings" id="staffSettings" aria-labelledby="staffSettingsTitle">
      <header class="staff-card-head">
        <div class="staff-card-heading">
          <i class="fas fa-gear" aria-hidden="true"></i>
          <div>
            <h3 id="staffSettingsTitle">Your Workspace Access</h3>
            <p>Account details for this staff session</p>
          </div>
        </div>
        <span class="staff-head-tag">${esc(roleLabel)}</span>
      </header>
      <div class="staff-card-body">
        <div class="staff-settings-grid">
          <div class="staff-setting"><span>Name</span><strong>${esc(state.staff?.full_name || state.user?.name || "Prime Admin")}</strong></div>
          <div class="staff-setting"><span>Email</span><strong title="${esc(email)}">${esc(email || "—")}</strong></div>
          <div class="staff-setting"><span>Workspace role</span><strong>${esc(roleLabel)}</strong></div>
          <div class="staff-setting"><span>Department</span><strong>${esc(department)}</strong></div>
          <div class="staff-setting"><span>Status</span><strong>${state.staff?.status === "inactive" ? "Inactive" : "Active"}</strong></div>
          <div class="staff-setting"><span>Access</span><strong>${state.owner ? "Owner admin + staff workspace" : "Staff workspace"}</strong></div>
        </div>
        <div class="staff-settings-actions">
          <button type="button" class="staff-btn staff-btn-soft" data-staff-action="refresh"><i class="fas fa-rotate" aria-hidden="true"></i>Refresh data</button>
          ${state.owner ? `<a class="staff-btn staff-btn-primary" href="admin.html"><i class="fas fa-shield-halved" aria-hidden="true"></i>Open Prime Admin</a>` : ""}
          <button type="button" class="staff-btn staff-btn-primary" data-staff-action="sign-out"><i class="fas fa-right-from-bracket" aria-hidden="true"></i>Sign out</button>
          <a class="staff-btn staff-btn-ghost" href="home.html"><i class="fas fa-arrow-left" aria-hidden="true"></i>Main website</a>
        </div>
        <p class="staff-settings-note">Staff names, roles, departments, and active status are managed by the prime admin in Prime Admin &rarr; Staff. The staff workspace is read-only for operational data; order, booking, catalogue, and content changes stay in the owner-only business portals and admin dashboard.</p>
      </div>
    </section>
  `;

  updateChrome();
  updateBell(pendingCount);
}

// ---------------------------------------------------------------------------
// Events and boot
// ---------------------------------------------------------------------------
function bindStaticEvents() {
  $("staffSignInForm").addEventListener("submit", handleSignIn);

  $("staffMenuBtn").addEventListener("click", () => {
    setSidebarOpen(!document.body.classList.contains("staff-sidebar-open"));
  });
  $("staffSidebarBackdrop").addEventListener("click", () => setSidebarOpen(false));
  $("staffSignOutSidebar").addEventListener("click", () => {
    void signOutAndRedirect();
  });

  document.querySelectorAll("[data-staff-target]").forEach((button) => {
    button.addEventListener("click", () => {
      const targetId = button.dataset.staffTarget;
      const target = document.getElementById(targetId);
      if (!target || $("staffDashboard").hidden) return;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      setActiveNav(targetId);
      setSidebarOpen(false);
    });
  });

  $("staffBell").addEventListener("click", () => {
    const target = $("staffOperations");
    if (!target || $("staffDashboard").hidden) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveNav("staffOperations");
    setSidebarOpen(false);
  });

  document.addEventListener("click", async (event) => {
    const trigger = event.target.closest("[data-staff-action]");
    if (!trigger) return;
    const action = trigger.dataset.staffAction;

    if (action === "reload") {
      window.location.reload();
      return;
    }

    if (action === "gate-sign-out") {
      trigger.disabled = true;
      await signOutToGate();
      trigger.disabled = false;
      return;
    }

    if (action === "sign-out") {
      trigger.disabled = true;
      await signOutToGate();
      trigger.disabled = false;
      return;
    }

    if (action === "refresh") {
      if (state.loading) return;
      trigger.disabled = true;
      await loadData();
      trigger.disabled = false;
    }
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 960) setSidebarOpen(false);
  });
}

async function boot() {
  setTopbarDate();
  bindStaticEvents();

  if (!accountApi.isConfigured()) {
    setGate("unconfigured");
    return;
  }

  setGate("loading");
  try {
    const sessionResult = await accountApi.getSession();
    const data = sessionResult?.data || {};
    const session = data.session || null;
    const user = data.user || session?.user || null;
    if (!session || !user) {
      state.user = null;
      updateChrome();
      setGate("signin");
      return;
    }
    state.user = user;
    state.client = accountApi.getClient();
    updateChrome();
    await resolveAccess();
  } catch (error) {
    $("staffErrorText").textContent = error?.message || "The staff workspace could not start. Please refresh and try again.";
    setGate("error");
  }
}

void boot();
