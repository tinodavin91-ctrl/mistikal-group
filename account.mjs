import accountApi from "./customer-account.mjs";

const $ = (id) => document.getElementById(id);

const els = {
  configNotice: $("configNotice"),
  authView: $("authView"),
  recoveryView: $("recoveryView"),
  dashboardView: $("dashboardView"),
  tabs: Array.from(document.querySelectorAll("[data-auth-tab]")),
  signInForm: $("signInForm"),
  signUpForm: $("signUpForm"),
  forgotForm: $("forgotForm"),
  signInMessage: $("signInMessage"),
  signUpMessage: $("signUpMessage"),
  forgotMessage: $("forgotMessage"),
  recoveryForm: $("recoveryForm"),
  recoveryMessage: $("recoveryMessage"),
  recoveryPassword: $("recoveryPassword"),
  recoveryConfirm: $("recoveryConfirm"),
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
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s()-]{7,24}$/;
const DIGITAL_ADDRESS_PATTERN = /^[A-Za-z0-9 -]{1,40}$/;

const state = {
  session: null,
  profile: null,
  addresses: [],
  editingAddressId: null,
  recoveryMode: false,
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
  els.authView.hidden = view !== "auth";
  els.recoveryView.hidden = view !== "recovery";
  els.dashboardView.hidden = view !== "dashboard";
}

function setAuthMode(mode) {
  const isForgot = mode === "forgot";
  els.signInForm.hidden = mode !== "signin";
  els.signUpForm.hidden = mode !== "signup";
  els.forgotForm.hidden = !isForgot;
  els.tabs.forEach((tab) => {
    const tabMode = tab.dataset.authTab === "signup" ? "signup" : "signin";
    const active = !isForgot && tabMode === mode;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  showView("auth");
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
  state.recoveryMode = false;
  showView("dashboard");
  renderDashboardHeader();
  renderProfileForm();
  renderAddresses();
  await loadAccount();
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

function showAuthSignedOut(message = "") {
  state.session = null;
  state.profile = null;
  state.addresses = [];
  state.recoveryMode = false;
  closeAddressForm();
  els.signInForm.reset();
  els.signUpForm.reset();
  els.forgotForm.reset();
  setMessage(els.signInMessage, "");
  setMessage(els.signUpMessage, "");
  setMessage(els.forgotMessage, "");
  setMessage(els.dashboardMessage, "");
  setMessage(els.profileMessage, "");
  setMessage(els.addressMessage, "");
  setAuthMode("signin");
  if (message) setMessage(els.signInMessage, message, "success");
  els.signOutBtn.disabled = false;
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

function bindAuthForms() {
  els.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      setAuthMode(tab.dataset.authTab === "signup" ? "signup" : "signin");
    });
  });

  $("showForgotBtn").addEventListener("click", () => {
    setAuthMode("forgot");
    $("forgotEmail").value = $("signInEmail").value.trim();
    $("forgotEmail").focus();
  });

  $("backToSignInBtn").addEventListener("click", () => {
    setMessage(els.forgotMessage, "");
    setAuthMode("signin");
  });

  $("backToSignInFromSignUpBtn").addEventListener("click", () => {
    setMessage(els.signUpMessage, "");
    setAuthMode("signin");
  });

  els.signInForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = $("signInEmail").value.trim();
    const password = $("signInPassword").value;
    if (!EMAIL_PATTERN.test(email)) {
      setMessage(els.signInMessage, "Enter a valid email address.", "error");
      return;
    }
    if (!password) {
      setMessage(els.signInMessage, "Enter your password.", "error");
      return;
    }

    const button = els.signInForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage(els.signInMessage, "Signing in…");
    try {
      const { data, error } = await accountApi.signIn(email, password);
      if (error) {
        setMessage(els.signInMessage, error.message, "error");
        return;
      }
      els.signInForm.reset();
      setMessage(els.signInMessage, "");
      if (data.session) await enterDashboard(data.session);
    } finally {
      button.disabled = false;
    }
  });

  els.signUpForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fullName = $("signUpName").value.trim();
    const phone = $("signUpPhone").value.trim();
    const email = $("signUpEmail").value.trim();
    const password = $("signUpPassword").value;
    const confirm = $("signUpConfirm").value;

    if (fullName.length < 2 || fullName.length > 120) {
      setMessage(els.signUpMessage, "Enter your full name (2 to 120 characters).", "error");
      return;
    }
    if (phone.length < 7 || phone.length > 24 || !PHONE_PATTERN.test(phone)) {
      setMessage(els.signUpMessage, "Enter a valid phone number, for example +233 20 123 4567.", "error");
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setMessage(els.signUpMessage, "Enter a valid email address.", "error");
      return;
    }
    if (password.length < 8) {
      setMessage(els.signUpMessage, "Use a password with at least 8 characters.", "error");
      return;
    }
    if (password !== confirm) {
      setMessage(els.signUpMessage, "Passwords do not match.", "error");
      return;
    }

    const button = els.signUpForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage(els.signUpMessage, "Creating your account…");
    try {
      const { data, error, needsEmailConfirmation } = await accountApi.signUp({
        email,
        password,
        fullName,
        phone,
      });
      if (error) {
        setMessage(els.signUpMessage, error.message, "error");
        return;
      }

      els.signUpForm.reset();

      if (needsEmailConfirmation) {
        setAuthMode("signin");
        $("signInEmail").value = email;
        setMessage(
          els.signInMessage,
          `Account created. Check ${email} for a confirmation link, then sign in.`,
          "success",
        );
        return;
      }

      setMessage(els.signUpMessage, "");
      const session = data.session;
      state.session = session;
      const save = await accountApi.updateProfile({ fullName, phone });
      await enterDashboard(session);
      if (save.error) {
        setMessage(els.profileMessage, save.error.message, "error");
      } else {
        state.profile = save.data.profile;
        renderDashboardHeader();
        renderProfileForm();
        setMessage(els.profileMessage, "Profile saved.", "success");
      }
    } finally {
      button.disabled = false;
    }
  });

  els.forgotForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = $("forgotEmail").value.trim();
    if (!EMAIL_PATTERN.test(email)) {
      setMessage(els.forgotMessage, "Enter a valid email address.", "error");
      return;
    }

    const button = els.forgotForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage(els.forgotMessage, "Sending reset link…");
    try {
      const { error } = await accountApi.resetPassword(email);
      if (error) {
        setMessage(els.forgotMessage, error.message, "error");
        return;
      }
      setMessage(
        els.forgotMessage,
        "If an account exists for that email, a password reset link is on its way. Check your inbox and spam folder.",
        "success",
      );
    } finally {
      button.disabled = false;
    }
  });

  els.recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = els.recoveryPassword.value;
    const confirm = els.recoveryConfirm.value;
    if (password.length < 8) {
      setMessage(els.recoveryMessage, "Use a password with at least 8 characters.", "error");
      return;
    }
    if (password !== confirm) {
      setMessage(els.recoveryMessage, "Passwords do not match.", "error");
      return;
    }

    const button = els.recoveryForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage(els.recoveryMessage, "Updating password…");
    try {
      const { error } = await accountApi.updatePassword(password);
      if (error) {
        setMessage(els.recoveryMessage, error.message, "error");
        return;
      }
      els.recoveryForm.reset();
      setMessage(els.recoveryMessage, "");
      const sessionResult = await accountApi.getSession();
      const session = sessionResult?.data?.session || state.session;
      if (session) {
        await enterDashboard(session);
        setMessage(els.dashboardMessage, "Password updated. You are signed in.", "success");
      } else {
        setAuthMode("signin");
        setMessage(els.signInMessage, "Password updated. Sign in with your new password.", "success");
      }
    } finally {
      button.disabled = false;
    }
  });
}

function bindDashboard() {
  els.signOutBtn.addEventListener("click", async () => {
    els.signOutBtn.disabled = true;
    try {
      await accountApi.signOut();
      showAuthSignedOut("You have been signed out.");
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
  els.configNotice.textContent = "Online accounts are not active yet. Please call +233 594 381 777 for help with bookings or orders.";
  els.configNotice.hidden = false;
  document
    .querySelectorAll("#signInForm button[type='submit'], #signUpForm button[type='submit'], #forgotForm button[type='submit']")
    .forEach((button) => {
      button.disabled = true;
    });
  setAuthMode("signin");
}

function handleAuthLinkErrors() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const errorCode = hash.get("error_code") || query.get("error_code");
  const hasError = hash.get("error") || query.get("error");
  if (!hasError) return false;

  const expired = errorCode === "otp_expired";
  setAuthMode("signin");
  setMessage(
    els.signInMessage,
    expired
      ? "That email link has expired. Request a new confirmation or password reset email."
      : "That account link is invalid or has expired. Please request a new one.",
    "error",
  );
  try {
    window.history.replaceState(null, "", window.location.pathname);
  } catch {
    // Ignore history failures on restricted origins.
  }
  return true;
}

async function init() {
  bindMobileMenu();
  if (!accountApi.isConfigured()) {
    showConfigUnavailable();
    return;
  }

  bindAuthForms();
  bindDashboard();

  accountApi.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      state.recoveryMode = true;
      if (session) state.session = session;
      showView("recovery");
      setMessage(els.recoveryMessage, "Enter a new password for your account.");
      return;
    }
    if (event === "SIGNED_OUT") {
      state.session = null;
      if (!els.dashboardView.hidden) showAuthSignedOut();
    }
  });

  if (handleAuthLinkErrors()) return;

  const { data } = await accountApi.getSession();
  const session = data?.session || null;
  if (session) {
    if (state.recoveryMode) {
      state.session = session;
      showView("recovery");
    } else {
      await enterDashboard(session);
    }
  } else {
    setAuthMode("signin");
  }
}

void init();
