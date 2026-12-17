import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const config = window.MISTIKAL_SUPABASE_CONFIG || {};
const supabaseUrl = typeof config.url === "string" ? config.url.trim().replace(/\/+$/, "") : "";
const anonKey = typeof config.anonKey === "string" ? config.anonKey.trim() : "";
const configured = Boolean(supabaseUrl && anonKey);

const supabase = configured
  ? createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

const UNCONFIGURED_MESSAGE = "Online accounts are not active yet. Please call +233 594 381 777.";

function sitePageUrl(path) {
  try {
    return new URL(path, window.location.href).href;
  } catch {
    return undefined;
  }
}

async function extractFunctionError(error) {
  if (error && error.context instanceof Response) {
    try {
      const body = await error.context.clone().json();
      if (typeof body.error === "string" && body.error) return body.error;
    } catch {
      // Fall through to the generic message below.
    }
  }
  return error && error.message ? error.message : "The request failed. Please try again.";
}

function friendlyAuthMessage(error) {
  const raw = error && error.message ? String(error.message) : "";
  const lower = raw.toLowerCase();
  if (lower.includes("invalid login credentials")) return "Incorrect email or password.";
  if (lower.includes("email not confirmed")) {
    return "Confirm your email address using the link we sent you, then sign in.";
  }
  if (lower.includes("already registered") || lower.includes("already been registered")) {
    return "An account with this email already exists. Sign in instead.";
  }
  if (lower.includes("password should be at least") || lower.includes("password is too short")) {
    return "Use a password with at least 8 characters.";
  }
  if (lower.includes("invalid email") || lower.includes("unable to validate email")) {
    return "Enter a valid email address.";
  }
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "We could not reach the account service. Check your connection and try again.";
  }
  return raw || "Something went wrong. Please try again.";
}

async function invokeAccount(body) {
  if (!supabase) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  const { data, error } = await supabase.functions.invoke("customer-account", { body });
  if (error) {
    return {
      configured: true,
      data: null,
      error: { message: await extractFunctionError(error) },
    };
  }
  return { configured: true, data, error: null };
}

async function signUp({ email, password, fullName, phone } = {}) {
  if (!supabase) return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };

  const metadata = {};
  if (typeof fullName === "string" && fullName.trim()) metadata.full_name = fullName.trim();
  if (typeof phone === "string" && phone.trim()) metadata.phone = phone.trim();

  const { data, error } = await supabase.auth.signUp({
    email: String(email || "").trim(),
    password: String(password || ""),
    options: {
      emailRedirectTo: sitePageUrl("account.html"),
      data: metadata,
    },
  });

  if (error) {
    return { configured: true, data: null, error: { message: friendlyAuthMessage(error) } };
  }
  return { configured: true, data, error: null, needsEmailConfirmation: !data.session };
}

async function signIn(email, password) {
  if (!supabase) return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(email || "").trim(),
    password: String(password || ""),
  });
  if (error) {
    return { configured: true, data: null, error: { message: friendlyAuthMessage(error) } };
  }
  return { configured: true, data, error: null };
}

async function signOut() {
  if (!supabase) return { configured: false, error: { message: UNCONFIGURED_MESSAGE } };
  const { error } = await supabase.auth.signOut();
  if (error) {
    return { configured: true, error: { message: friendlyAuthMessage(error) } };
  }
  return { configured: true, error: null };
}

async function resetPassword(email) {
  if (!supabase) return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  const { data, error } = await supabase.auth.resetPasswordForEmail(String(email || "").trim(), {
    redirectTo: sitePageUrl("login.html"),
  });
  if (error) {
    return { configured: true, data: null, error: { message: friendlyAuthMessage(error) } };
  }
  return { configured: true, data, error: null };
}

async function updatePassword(newPassword) {
  if (!supabase) return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  const { data, error } = await supabase.auth.updateUser({ password: String(newPassword || "") });
  if (error) {
    return { configured: true, data: null, error: { message: friendlyAuthMessage(error) } };
  }
  return { configured: true, data, error: null };
}

async function getSession() {
  if (!supabase) return { data: { session: null }, error: null };
  return supabase.auth.getSession();
}

function onAuthStateChange(callback) {
  if (!supabase) {
    return { data: { subscription: { unsubscribe() {} } } };
  }
  return supabase.auth.onAuthStateChange(callback);
}

async function getAccount() {
  return invokeAccount({ action: "get_account" });
}

async function updateProfile({ fullName, phone } = {}) {
  return invokeAccount({
    action: "update_profile",
    full_name: fullName,
    phone,
  });
}

async function saveAddress(address = {}) {
  const payload = {
    action: "save_address",
    label: address.label,
    recipient_name: address.recipientName || "",
    recipient_phone: address.recipientPhone || "",
    address_line: address.addressLine,
    city: address.city,
    region: address.region || "",
    digital_address: address.digitalAddress || "",
    is_default: Boolean(address.isDefault),
  };
  if (address.id) payload.address_id = address.id;
  return invokeAccount(payload);
}

async function deleteAddress(addressId) {
  return invokeAccount({ action: "delete_address", address_id: addressId });
}

async function setDefaultAddress(addressId) {
  return invokeAccount({ action: "set_default_address", address_id: addressId });
}

const customerAccount = {
  isConfigured: () => configured,
  getClient: () => supabase,
  signUp,
  signIn,
  signOut,
  resetPassword,
  updatePassword,
  getSession,
  onAuthStateChange,
  getAccount,
  updateProfile,
  saveAddress,
  deleteAddress,
  setDefaultAddress,
};

window.MistikalCustomerAccount = customerAccount;

export {
  configured,
  customerAccount,
  deleteAddress,
  getAccount,
  getSession,
  onAuthStateChange,
  resetPassword,
  saveAddress,
  setDefaultAddress,
  signIn,
  signOut,
  signUp,
  updatePassword,
  updateProfile,
};
export default customerAccount;
