import {
  createClient,
  BetterAuthVanillaAdapter,
} from "https://cdn.jsdelivr.net/npm/@neon/neon-js@0.10.3/+esm";

const neonConfig = window.MISTIKAL_NEON_CONFIG || {};
const authUrl = typeof neonConfig.authUrl === "string"
  ? neonConfig.authUrl.trim().replace(/\/+$/, "")
  : "";
const dataApiUrl = typeof neonConfig.dataApiUrl === "string"
  ? neonConfig.dataApiUrl.trim().replace(/\/+$/, "")
  : "";
const configured = Boolean(authUrl && dataApiUrl);

const neon = configured
  ? createClient({
      auth: {
        url: authUrl,
        allowAnonymous: true,
        adapter: BetterAuthVanillaAdapter({
          fetchOptions: { credentials: "include" },
        }),
      },
      dataApi: { url: dataApiUrl },
    })
  : null;

const UNCONFIGURED_MESSAGE =
  "The online store is not active yet. Please call +233 594 381 777.";

function errorMessage(error, fallback) {
  if (!error) return fallback;
  if (typeof error === "string") return error;
  const message = error.message || error.error_description || error.details || "";
  return String(message || fallback);
}

function unwrap({ data, error }, fallback) {
  if (error) return { data: null, error: errorMessage(error, fallback) };
  return { data, error: null };
}

function numberValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function serializeProduct(row) {
  return {
    id: String(row.id || ""),
    business: String(row.business || ""),
    name: String(row.name || ""),
    category: String(row.category || "General"),
    description: String(row.description || ""),
    price: numberValue(row.price),
    stock: Math.max(0, Math.trunc(numberValue(row.stock))),
    isActive: Boolean(row.is_active),
  };
}

function serializeTest(row) {
  return {
    id: String(row.id || ""),
    code: String(row.code || ""),
    name: String(row.name || ""),
    department: String(row.department || "General"),
    sampleType: String(row.sample_type || ""),
    turnaround: String(row.turnaround || ""),
    price: numberValue(row.price),
    description: String(row.description || ""),
    isActive: Boolean(row.is_active),
  };
}

function serializeBranch(row) {
  return {
    id: String(row.id || ""),
    name: String(row.name || ""),
    city: String(row.city || ""),
    address: String(row.address || ""),
    phone: String(row.phone || ""),
    hours: String(row.hours || ""),
    isActive: Boolean(row.is_active),
  };
}

async function listProducts(business) {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const query = neon
    .from("business_products")
    .select("id, business, name, category, description, price, stock, is_active")
    .eq("is_active", true)
    .order("category", { ascending: true })
    .order("name", { ascending: true });
  if (business) query.eq("business", business);
  const result = await query;
  const out = unwrap(result, "Products could not be loaded right now.");
  return out.error ? out : { data: (out.data || []).map(serializeProduct), error: null };
}

async function listTests() {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const result = await neon
    .from("diagnostics_tests")
    .select("id, code, name, department, sample_type, turnaround, price, description, is_active")
    .eq("is_active", true)
    .order("department", { ascending: true })
    .order("name", { ascending: true });
  const out = unwrap(result, "Diagnostic tests could not be loaded right now.");
  return out.error ? out : { data: (out.data || []).map(serializeTest), error: null };
}

async function listBranches() {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const result = await neon
    .from("diagnostics_branches")
    .select("id, name, city, address, phone, hours, is_active")
    .eq("is_active", true)
    .order("city", { ascending: true })
    .order("name", { ascending: true });
  const out = unwrap(result, "Diagnostics branches could not be loaded right now.");
  return out.error ? out : { data: (out.data || []).map(serializeBranch), error: null };
}

async function getSiteContent(page) {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const query = neon.from("site_content").select("key, page, label, value");
  if (page) query.eq("page", page);
  const result = await query;
  const out = unwrap(result, "Website content could not be loaded right now.");
  return out.error
    ? out
    : {
        data: (out.data || []).map((row) => ({
          key: String(row.key || ""),
          page: String(row.page || ""),
          label: String(row.label || ""),
          value: String(row.value || ""),
        })),
        error: null,
      };
}

async function createOrder(order) {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const items = Array.isArray(order?.items) ? order.items : [];
  const payload = {
    channel: String(order?.channel || "retail"),
    customer_name: String(order?.customerName || "").trim(),
    customer_phone: String(order?.customerPhone || "").trim(),
    customer_email: String(order?.customerEmail || "").trim(),
    organization_name: String(order?.organizationName || "").trim(),
    delivery_address: String(order?.deliveryAddress || "").trim(),
    delivery_city: String(order?.deliveryCity || "").trim(),
    notes: String(order?.notes || "").trim(),
    items: items.map((item) => ({
      product_id: String(item.productId || item.id || ""),
      quantity: Math.trunc(numberValue(item.quantity)),
    })),
  };
  const result = await neon.rpc("create_public_order", payload);
  const out = unwrap(result, "Your order could not be submitted. Please try again.");
  if (out.error) return out;
  const row = Array.isArray(out.data) ? out.data[0] : out.data;
  return {
    data: {
      reference: String(row?.reference || ""),
      total: numberValue(row?.total),
      status: String(row?.status || "pending"),
    },
    error: null,
  };
}

async function lookupOrder(reference, contact) {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const result = await neon.rpc("lookup_public_order", {
    reference: String(reference || "").trim().toUpperCase(),
    contact: String(contact || "").trim(),
  });
  const out = unwrap(result, "Order status could not be checked right now.");
  if (out.error) return out;
  const row = Array.isArray(out.data) ? out.data[0] : out.data;
  return { data: row || null, error: null };
}

async function createBooking(booking) {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const payload = {
    patient_name: String(booking?.patientName || "").trim(),
    test_name: String(booking?.testName || "").trim(),
    patient_phone: String(booking?.patientPhone || "").trim(),
    patient_email: String(booking?.patientEmail || "").trim(),
    branch: String(booking?.branch || "").trim(),
    appointment_date: String(booking?.appointmentDate || "").trim() || null,
    appointment_time: String(booking?.appointmentTime || "").trim(),
    collection_type: String(booking?.collectionType || "branch"),
    collection_address: String(booking?.collectionAddress || "").trim(),
    notes: String(booking?.notes || "").trim(),
  };
  const result = await neon.rpc("create_public_booking", payload);
  const out = unwrap(result, "Your booking could not be submitted. Please try again.");
  if (out.error) return out;
  const row = Array.isArray(out.data) ? out.data[0] : out.data;
  return {
    data: {
      reference: String(row?.reference || ""),
      status: String(row?.status || "pending"),
      testName: String(row?.test_name || payload.test_name),
      branch: String(row?.branch || payload.branch),
      appointmentDate: String(row?.appointment_date || payload.appointment_date || ""),
      appointmentTime: String(row?.appointment_time || payload.appointment_time || ""),
      collectionType: String(row?.collection_type || payload.collection_type || "branch"),
      collectionAddress: String(row?.collection_address || payload.collection_address || ""),
    },
    error: null,
  };
}

async function lookupBooking(reference) {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  const result = await neon.rpc("lookup_public_booking", {
    reference: String(reference || "").trim().toUpperCase(),
  });
  const out = unwrap(result, "Booking status could not be checked right now.");
  if (out.error) return out;
  const row = Array.isArray(out.data) ? out.data[0] : out.data;
  return {
    data: row
      ? {
          reference: String(row.reference || ""),
          status: String(row.status || "pending"),
          testName: String(row.test_name || ""),
          branch: String(row.branch || ""),
          appointmentDate: String(row.appointment_date || ""),
          appointmentTime: String(row.appointment_time || ""),
          collectionType: String(row.collection_type || "branch"),
          collectionAddress: String(row.collection_address || ""),
          notes: String(row.notes || ""),
          createdAt: String(row.created_at || ""),
        }
      : null,
    error: null,
  };
}

async function trackPageView({ pagePath, pageTitle, referrer, sessionId } = {}) {
  if (!neon) return { data: null, error: UNCONFIGURED_MESSAGE };
  try {
    const result = await neon.rpc("track_public_page_view", {
      p_page_path: String(pagePath || "").slice(0, 200),
      p_page_title: String(pageTitle || "").slice(0, 160),
      p_referrer: String(referrer || "").slice(0, 200),
      p_session_id: String(sessionId || "").slice(0, 64),
    });
    return unwrap(result, "Page view could not be tracked.");
  } catch (error) {
    return { data: null, error: errorMessage(error, "Page view could not be tracked.") };
  }
}

function formatMoney(value) {
  return "GHS " + numberValue(value).toFixed(2);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const storefront = {
  isConfigured: () => configured,
  getClient: () => neon,
  listProducts,
  listTests,
  listBranches,
  getSiteContent,
  createOrder,
  lookupOrder,
  createBooking,
  lookupBooking,
  trackPageView,
  formatMoney,
  escapeHtml,
};

window.MistikalStorefront = storefront;

export {
  configured,
  createBooking,
  createOrder,
  escapeHtml,
  formatMoney,
  getSiteContent,
  listBranches,
  listProducts,
  listTests,
  lookupBooking,
  lookupOrder,
  storefront,
  trackPageView,
};
export default storefront;
