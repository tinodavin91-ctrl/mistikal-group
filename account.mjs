import accountApi from "./customer-account.mjs?v=20261219b";
import { versionedUrl } from "./owner-access.mjs?v=20261219b";

const $ = (id) => document.getElementById(id);

async function recordMemberEvent(eventName) {
  try {
    await Promise.race([
      accountApi.trackMemberEvent(eventName),
      new Promise((resolve) => window.setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Activity tracking must never block account actions.
  }
}

const els = {
  configNotice: $("configNotice"),
  gateView: $("gateView"),
  gateMessage: $("gateMessage"),
  dashboardView: $("dashboardView"),
  dashboardMessage: $("dashboardMessage"),
  dashboardGreeting: $("dashboardGreeting"),
  dashboardEmail: $("dashboardEmail"),
  profileForm: $("profileForm"),
  profileMessage: $("profileMessage"),
  profileName: $("profileName"),
  profilePhone: $("profilePhone"),
  profileEmail: $("profileEmail"),
  saveProfileBtn: $("saveProfileBtn"),
  addressList: $("addressList"),
  addressForm: $("addressForm"),
  addressFormTitle: $("addressFormTitle"),
  addressFormMessage: $("addressFormMessage"),
  addressMessage: $("addressMessage"),
  addAddressBtn: $("addAddressBtn"),
  cancelAddressBtn: $("cancelAddressBtn"),
  saveAddressBtn: $("saveAddressBtn"),
  addressLabel: $("addressLabel"),
  addressRecipient: $("addressRecipient"),
  addressRecipientPhone: $("addressRecipientPhone"),
  addressLine: $("addressLine"),
  addressCity: $("addressCity"),
  addressRegion: $("addressRegion"),
  addressDigital: $("addressDigital"),
  addressDefault: $("addressDefault"),
  signOutBtn: $("signOutBtn"),
  historyMessage: $("historyMessage"),
  orderHistoryList: $("orderHistoryList"),
  bookingHistoryList: $("bookingHistoryList"),
};

const PHONE_PATTERN = /^\+?[0-9\s()-]{7,24}$/;
const DIGITAL_ADDRESS_PATTERN = /^[A-Za-z0-9 -]{1,40}$/;

const state = {
  session: null,
  profile: null,
  addresses: [],
  editingAddressId: null,
};

function setMessage(element, text, kind = "") {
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

function showView(view) {
  els.gateView.hidden = view !== "gate";
  els.dashboardView.hidden = view !== "dashboard";
}

function displayName() {
  return (state.profile && state.profile.fullName)
    || state.session?.user?.user_metadata?.full_name
    || "";
}

function renderDashboardHeader() {
  const email = state.session?.user?.email || "";
  const name = displayName();
  els.dashboardGreeting.textContent = name ? `Hello, ${name.split(/\s+/)[0]}` : "Your account";
  els.dashboardEmail.textContent = email ? `Signed in as ${email}` : "";
}

function renderProfileForm() {
  const metadata = state.session?.user?.user_metadata || {};
  els.profileName.value = (state.profile && state.profile.fullName) || metadata.full_name || "";
  els.profilePhone.value = (state.profile && state.profile.phone) || metadata.phone || "";
  els.profileEmail.value = state.session?.user?.email || "";
}

function addressCard(address) {
  const item = document.createElement("article");
  item.className = "account-address-item" + (address.isDefault ? " is-default" : "");

  const header = document.createElement("div");
  header.className = "account-address-header";
  const title = document.createElement("strong");
  title.textContent = address.label;
  header.append(title);
  if (address.isDefault) {
    const badge = document.createElement("span");
    badge.className = "account-badge";
    badge.textContent = "Default";
    header.append(badge);
  }
  item.append(header);

  const lines = document.createElement("p");
  lines.className = "account-address-lines";

  const line1 = document.createElement("span");
  line1.textContent = address.addressLine;
  lines.append(line1);

  const locality = [address.city, address.region].filter(Boolean).join(", ");
  if (locality) {
    const line2 = document.createElement("span");
    line2.textContent = locality;
    lines.append(line2);
  }

  if (address.digitalAddress) {
    const line3 = document.createElement("span");
    line3.textContent = `Digital address: ${address.digitalAddress}`;
    lines.append(line3);
  }

  if (address.recipientName || address.recipientPhone) {
    const line4 = document.createElement("span");
    const recipient = [address.recipientName, address.recipientPhone].filter(Boolean).join(" · ");
    line4.textContent = `Recipient: ${recipient}`;
    lines.append(line4);
  }
  item.append(lines);

  const actions = document.createElement("div");
  actions.className = "account-address-actions";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.textContent = "Edit";
  editBtn.addEventListener("click", () => openAddressForm(address));
  actions.append(editBtn);

  if (!address.isDefault) {
    const defaultBtn = document.createElement("button");
    defaultBtn.type = "button";
    defaultBtn.textContent = "Set as default";
    defaultBtn.addEventListener("click", () => handleSetDefault(address));
    actions.append(defaultBtn);
  }

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.className = "is-danger";
  deleteBtn.textContent = "Delete";
  deleteBtn.addEventListener("click", () => handleDeleteAddress(address));
  actions.append(deleteBtn);

  item.append(actions);
  return item;
}

function renderAddresses() {
  els.addressList.replaceChildren();
  if (!state.addresses.length) {
    const empty = document.createElement("p");
    empty.className = "account-address-empty";
    empty.textContent = "You have not saved any delivery addresses yet. Add an address to get started.";
    els.addressList.append(empty);
    return;
  }
  state.addresses.forEach((address) => els.addressList.append(addressCard(address)));
}

function openAddressForm(address = null) {
  state.editingAddressId = address ? address.id : null;
  els.addressFormTitle.textContent = address ? `Edit "${address.label}"` : "Add a new address";
  els.addressLabel.value = address?.label || "";
  els.addressRecipient.value = address?.recipientName || "";
  els.addressRecipientPhone.value = address?.recipientPhone || "";
  els.addressLine.value = address?.addressLine || "";
  els.addressCity.value = address?.city || "";
  els.addressRegion.value = address?.region || "";
  els.addressDigital.value = address?.digitalAddress || "";
  els.addressDefault.checked = address ? Boolean(address.isDefault) : state.addresses.length === 0;
  els.addressDefault.disabled = Boolean(address?.isDefault);
  els.saveAddressBtn.textContent = address ? "Update address" : "Save address";
  setMessage(els.addressFormMessage, "");
  els.addressForm.hidden = false;
  els.addressLabel.focus();
}

function closeAddressForm() {
  state.editingAddressId = null;
  els.addressForm.reset();
  els.addressDefault.disabled = false;
  els.addressForm.hidden = true;
  setMessage(els.addressFormMessage, "");
}

function historyItem(title, meta, lines, status) {
  const item = document.createElement("article");
  item.className = "account-history-item";

  const header = document.createElement("div");
  header.className = "account-history-item-head";
  const strong = document.createElement("strong");
  strong.textContent = title;
  header.append(strong);
  if (status) {
    const badge = document.createElement("span");
    badge.className = "account-badge";
    badge.textContent = status;
    header.append(badge);
  }
  item.append(header);

  if (meta) {
    const metaLine = document.createElement("p");
    metaLine.className = "account-history-meta";
    metaLine.textContent = meta;
    item.append(metaLine);
  }
  lines.filter(Boolean).forEach((line) => {
    const p = document.createElement("p");
    p.className = "account-history-line";
    p.textContent = line;
    item.append(p);
  });
  return item;
}

function formatHistoryDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GH", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatMoney(value, currency = "GHS") {
  const amount = Number(value || 0);
  return `${currency || "GHS"} ${amount.toFixed(2)}`;
}

async function loadHistory() {
  const client = accountApi.getClient();
  const userId = state.session?.user?.id;
  if (!client || !userId) return;
  els.orderHistoryList.replaceChildren();
  els.bookingHistoryList.replaceChildren();

  const [ordersResult, bookingsResult] = await Promise.all([
    client
      .from("business_orders")
      .select("id, order_code, channel, items_summary, total_amount, currency, status, payment_status, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(25),
    client
      .from("diagnostics_bookings")
      .select("id, reference, test_name, branch, appointment_date, appointment_time, collection_type, collection_address, status, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  if (ordersResult.error || bookingsResult.error) {
    setMessage(els.historyMessage, "Your recent orders and bookings could not be loaded right now.", "error");
  } else {
    setMessage(els.historyMessage, "");
  }

  const orders = Array.isArray(ordersResult.data) ? ordersResult.data : [];
  if (!orders.length) {
    const empty = document.createElement("p");
    empty.className = "account-address-empty";
    empty.textContent = "No orders yet. Orders placed while signed in will appear here.";
    els.orderHistoryList.append(empty);
  } else {
    orders.forEach((order) => {
      els.orderHistoryList.append(historyItem(
        order.order_code || "Order",
        `${String(order.channel || "").replace(/\b\w/g, (c) => c.toUpperCase())} · ${formatHistoryDate(order.created_at)}`,
        [
          order.items_summary || "",
          `${formatMoney(order.total_amount, order.currency)} · Payment: ${order.payment_status || "unpaid"}`,
        ],
        order.status || "pending"
      ));
    });
  }

  const bookings = Array.isArray(bookingsResult.data) ? bookingsResult.data : [];
  if (!bookings.length) {
    const empty = document.createElement("p");
    empty.className = "account-address-empty";
    empty.textContent = "No diagnostics bookings yet. Bookings made while signed in will appear here.";
    els.bookingHistoryList.append(empty);
  } else {
    bookings.forEach((booking) => {
      const appointment = [booking.appointment_date, booking.appointment_time].filter(Boolean).join(" ");
      els.bookingHistoryList.append(historyItem(
        booking.reference || "Booking",
        booking.test_name || "Diagnostic test",
        [
          `Branch: ${booking.branch || "Not selected"}`,
          appointment ? `Appointment: ${appointment}` : "",
          booking.collection_type === "home" ? `Home collection: ${booking.collection_address || ""}` : "",
        ],
        booking.status || "pending"
      ));
    });
  }
}

async function loadAccount() {
  setMessage(els.dashboardMessage, "Loading your account…");
  const { data, error } = await accountApi.getAccount();
  if (error) {
    setMessage(els.dashboardMessage, error.message || "Your account could not be loaded.", "error");
    return false;
  }
  state.profile = data.profile || null;
  state.addresses = Array.isArray(data.addresses) ? data.addresses : [];
  renderDashboardHeader();
  renderProfileForm();
  renderAddresses();
  setMessage(els.dashboardMessage, "");
  return true;
}

async function enterDashboard(session) {
  state.session = session;
  showView("dashboard");
  renderDashboardHeader();
  renderProfileForm();
  renderAddresses();
  els.orderHistoryList.replaceChildren();
  els.bookingHistoryList.replaceChildren();
  await Promise.all([loadAccount(), loadHistory()]);
}

function showGate(message = "") {
  state.session = null;
  state.profile = null;
  state.addresses = [];
  closeAddressForm();
  setMessage(els.dashboardMessage, "");
  setMessage(els.profileMessage, "");
  setMessage(els.addressMessage, "");
  setMessage(els.historyMessage, "");
  els.orderHistoryList.replaceChildren();
  els.bookingHistoryList.replaceChildren();
  showView("gate");
  setMessage(els.gateMessage, message, message ? "success" : "");
  els.signOutBtn.disabled = false;
}

async function handleSetDefault(address) {
  setMessage(els.addressMessage, "Updating default address…");
  const { error } = await accountApi.setDefaultAddress(address.id);
  if (error) {
    setMessage(els.addressMessage, error.message, "error");
    return;
  }
  await loadAccount();
  setMessage(els.addressMessage, `"${address.label}" is now your default address.`, "success");
}

async function handleDeleteAddress(address) {
  const confirmed = window.confirm(`Delete the saved address "${address.label}"?`);
  if (!confirmed) return;
  setMessage(els.addressMessage, "Deleting address…");
  const { error } = await accountApi.deleteAddress(address.id);
  if (error) {
    setMessage(els.addressMessage, error.message, "error");
    return;
  }
  if (state.editingAddressId === address.id) closeAddressForm();
  await loadAccount();
  setMessage(els.addressMessage, "Address deleted.", "success");
}

function bindMobileMenu() {
  const toggle = $("mobileMenuBtn");
  const nav = $("mainNav");
  if (!toggle || !nav) return;
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      nav.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    });
  });
}

function bindDashboard() {
  els.signOutBtn.addEventListener("click", async () => {
    els.signOutBtn.disabled = true;
    try {
      await recordMemberEvent("signed_out");
      await accountApi.signOut();
      showGate("You have been signed out.");
    } catch {
      els.signOutBtn.disabled = false;
      setMessage(els.dashboardMessage, "Could not sign out. Please try again.", "error");
    }
  });

  els.profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fullName = els.profileName.value.trim();
    const phone = els.profilePhone.value.trim();
    if (fullName.length < 2 || fullName.length > 120) {
      setMessage(els.profileMessage, "Enter your full name (2 to 120 characters).", "error");
      return;
    }
    if (phone.length < 7 || phone.length > 24 || !PHONE_PATTERN.test(phone)) {
      setMessage(els.profileMessage, "Enter a valid phone number, for example +233 20 123 4567.", "error");
      return;
    }

    els.saveProfileBtn.disabled = true;
    setMessage(els.profileMessage, "Saving profile…");
    try {
      const { data, error } = await accountApi.updateProfile({ fullName, phone });
      if (error) {
        setMessage(els.profileMessage, error.message, "error");
        return;
      }
      state.profile = data.profile;
      renderDashboardHeader();
      renderProfileForm();
      setMessage(els.profileMessage, "Profile saved.", "success");
    } finally {
      els.saveProfileBtn.disabled = false;
    }
  });

  els.addAddressBtn.addEventListener("click", () => openAddressForm(null));
  els.cancelAddressBtn.addEventListener("click", () => closeAddressForm());

  els.addressForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      label: els.addressLabel.value.trim(),
      recipientName: els.addressRecipient.value.trim(),
      recipientPhone: els.addressRecipientPhone.value.trim(),
      addressLine: els.addressLine.value.trim(),
      city: els.addressCity.value.trim(),
      region: els.addressRegion.value.trim(),
      digitalAddress: els.addressDigital.value.trim(),
      isDefault: els.addressDefault.checked,
    };

    if (payload.label.length < 1 || payload.label.length > 40) {
      setMessage(els.addressFormMessage, "Give this address a short label (1 to 40 characters), such as Home or Work.", "error");
      return;
    }
    if (payload.recipientName && (payload.recipientName.length < 2 || payload.recipientName.length > 120)) {
      setMessage(els.addressFormMessage, "Recipient name must be between 2 and 120 characters.", "error");
      return;
    }
    if (payload.recipientPhone && (payload.recipientPhone.length < 7 || payload.recipientPhone.length > 24 || !PHONE_PATTERN.test(payload.recipientPhone))) {
      setMessage(els.addressFormMessage, "Enter a valid recipient phone number, or leave it blank.", "error");
      return;
    }
    if (payload.addressLine.length < 3 || payload.addressLine.length > 250) {
      setMessage(els.addressFormMessage, "Enter the street address, landmark, or house details (3 to 250 characters).", "error");
      return;
    }
    if (payload.city.length < 2 || payload.city.length > 100) {
      setMessage(els.addressFormMessage, "Enter your city or town (2 to 100 characters).", "error");
      return;
    }
    if (payload.digitalAddress && !DIGITAL_ADDRESS_PATTERN.test(payload.digitalAddress)) {
      setMessage(els.addressFormMessage, "Enter a valid digital address, such as GA-123-4567, or leave it blank.", "error");
      return;
    }

    const wasEditing = Boolean(state.editingAddressId);
    if (wasEditing) payload.id = state.editingAddressId;

    els.saveAddressBtn.disabled = true;
    setMessage(els.addressFormMessage, wasEditing ? "Updating address…" : "Saving address…");
    try {
      const { error } = await accountApi.saveAddress(payload);
      if (error) {
        setMessage(els.addressFormMessage, error.message, "error");
        return;
      }
      closeAddressForm();
      await loadAccount();
      setMessage(els.addressMessage, wasEditing ? "Address updated." : "Address saved.", "success");
    } finally {
      els.saveAddressBtn.disabled = false;
    }
  });
}

function showConfigUnavailable() {
  els.configNotice.textContent = "Online accounts are not active yet. Sign in and sign up will work once the account backend is configured. Please call +233 594 381 777 for help with bookings or orders.";
  els.configNotice.hidden = false;
}

async function init() {
  bindMobileMenu();
  bindDashboard();

  if (!accountApi.isConfigured()) {
    showConfigUnavailable();
    showGate();
    return;
  }

  // Auth email links (recovery or errors) are handled on login.html.
  const hash = window.location.hash;
  if (hash.includes("type=recovery") || hash.includes("error=")) {
    window.location.replace(versionedUrl("login.html" + window.location.search) + hash);
    return;
  }

  accountApi.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !els.dashboardView.hidden) {
      showGate();
    }
  });

  const { data } = await accountApi.getSession();
  const session = data?.session || null;
  if (session) {
    const user = data.user || session.user || null;
    if (accountApi.isOwnerEmail(user?.email)) {
      window.location.replace(versionedUrl("staff.html"));
      return;
    }
    await enterDashboard(session);
  } else {
    showGate();
  }
}

void init();
