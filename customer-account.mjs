import {
  createClient,
  BetterAuthVanillaAdapter,
} from "https://cdn.jsdelivr.net/npm/@neon/neon-js@0.10.3/+esm";
import {
  MAX_SAVED_ADDRESSES,
  canAddSavedAddress,
  isValidCustomerId,
  serializeAddress,
  serializeProfile,
  validateAddressInput,
  validateProfileInput,
} from "./supabase/functions/_shared/customer-account-policy.mjs?v=20261220a";
import {
  OWNER_EMAIL,
  isOwnerEmail,
  normalizeAccountEmail,
  postAuthDestination,
} from "./owner-access.mjs?v=20261220a";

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
        adapter: BetterAuthVanillaAdapter({
          fetchOptions: { credentials: "include" },
        }),
      },
      dataApi: { url: dataApiUrl },
    })
  : null;

const UNCONFIGURED_MESSAGE =
  "Online accounts are not active yet. Please call +233 594 381 777.";

const PROFILE_COLUMNS = "full_name, phone, created_at, updated_at";
const ADDRESS_COLUMNS =
  "id, label, recipient_name, recipient_phone, address_line, city, region, digital_address, is_default, created_at, updated_at";

function sitePageUrl(path) {
  try {
    return new URL(path, window.location.href).href;
  } catch {
    return undefined;
  }
}

const PENDING_PROFILE_KEY = "mistikal.pendingProfile";

function normalizeEmail(email) {
  return normalizeAccountEmail(email);
}

function rememberPendingProfile(email, profile) {
  try {
    window.sessionStorage.setItem(
      PENDING_PROFILE_KEY,
      JSON.stringify({
        email: normalizeEmail(email),
        fullName: String(profile?.fullName || "").trim(),
        phone: String(profile?.phone || "").trim(),
      }),
    );
  } catch {
    // Ignore storage failures (private mode, blocked storage).
  }
}

function readPendingProfile(email) {
  try {
    const raw = window.sessionStorage.getItem(PENDING_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || normalizeEmail(parsed.email) !== normalizeEmail(email)) return null;
    return { fullName: String(parsed.fullName || ""), phone: String(parsed.phone || "") };
  } catch {
    return null;
  }
}

function clearPendingProfile() {
  try {
    window.sessionStorage.removeItem(PENDING_PROFILE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function friendlyAuthMessage(error) {
  const raw = error && error.message ? String(error.message) : "";
  const code = error && typeof error.code === "string" ? error.code.toLowerCase() : "";
  const lower = raw.toLowerCase();

  if (code === "invalid_credentials" || lower.includes("invalid login credentials") || lower.includes("invalid email or password")) {
    return "Incorrect email or password.";
  }
  if (code === "email_not_verified" || lower.includes("email not verified") || lower.includes("verify your email")) {
    return "Confirm your email address using the link or code we sent you, then sign in.";
  }
  if (
    code === "user_already_exists"
    || lower.includes("already registered")
    || lower.includes("already exists")
  ) {
    return "An account with this email already exists. Sign in instead.";
  }
  if (code === "password_too_short" || lower.includes("password") && lower.includes("8")) {
    return "Use a password with at least 8 characters.";
  }
  if (code === "invalid_email" || code === "user_not_found" || lower.includes("invalid email") || lower.includes("unable to validate email")) {
    return "Enter a valid email address.";
  }
  if (code === "invalid_otp" || lower.includes("invalid otp") || lower.includes("invalid code")) {
    return "That code is not correct. Check the 6-digit code in your email and try again.";
  }
  if (code === "otp_expired" || lower.includes("otp expired") || lower.includes("code has expired")) {
    return "That code has expired. Request a new code and try again.";
  }
  if (code === "too_many_attempts" || lower.includes("too many attempts")) {
    return "Too many attempts. Request a new code and try again.";
  }
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "We could not reach the account service. Check your connection and try again.";
  }
  if (lower.includes("trusted origin") || lower.includes("invalid origin") || code === "invalid_origin") {
    return "This website is not allowed to use the account service yet. Please contact support.";
  }
  return raw || "Something went wrong. Please try again.";
}

function dataError(error, fallback) {
  const message = error && error.message ? String(error.message) : "";
  return { configured: true, data: null, error: { message: message || fallback } };
}

async function authCall(callback, fallback) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  try {
    const result = await callback();
    if (result && result.error) {
      return {
        configured: true,
        data: result.data ?? null,
        error: { message: friendlyAuthMessage(result.error) },
      };
    }
    return { configured: true, data: result?.data ?? null, error: null };
  } catch (error) {
    return {
      configured: true,
      data: null,
      error: { message: friendlyAuthMessage(error) || fallback },
    };
  }
}

async function signUp({ email, password, fullName, phone } = {}) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  const address = normalizeEmail(email);
  const pendingProfile = {
    fullName: String(fullName || "").trim(),
    phone: String(phone || "").trim(),
  };
  try {
    const { data, error } = await neon.auth.signUp.email({
      email: address,
      password: String(password || ""),
      name: pendingProfile.fullName || "Customer",
      callbackURL: sitePageUrl("login.html"),
    });
    if (error) {
      return {
        configured: true,
        data: null,
        error: { message: friendlyAuthMessage(error) },
      };
    }

    // Neon's sign-up response returns { token, user } and sets the session cookie when
    // "Verify at sign-up" is off; check the session explicitly so auto sign-in is
    // not mistaken for "we sent you a verification email".
    let sessionData = null;
    try {
      const sessionResult = await neon.auth.getSession();
      sessionData = sessionResult?.data || null;
    } catch {
      sessionData = null;
    }
    const hasSession = Boolean(sessionData?.session);
    const needsEmailConfirmation = !hasSession;
    if (needsEmailConfirmation) {
      rememberPendingProfile(address, pendingProfile);
    }
    const responseData = hasSession
      ? {
          ...(data || {}),
          session: sessionData.session,
          user: sessionData.user || data?.user || null,
        }
      : data;
    return {
      configured: true,
      data: responseData,
      error: null,
      needsEmailConfirmation,
      pendingProfile,
    };
  } catch (error) {
    return {
      configured: true,
      data: null,
      error: { message: friendlyAuthMessage(error) },
    };
  }
}

async function verifyEmail({ email, otp } = {}) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  const address = normalizeEmail(email);
  const code = String(otp || "").trim();
  if (!/^[0-9]{6}$/.test(code)) {
    return {
      configured: true,
      data: null,
      error: { message: "Enter the 6-digit code from your email." },
    };
  }
  try {
    const { data, error } = await neon.auth.emailOtp.verifyEmail({ email: address, otp: code });
    if (error) {
      return {
        configured: true,
        data: null,
        error: { message: friendlyAuthMessage(error) },
      };
    }
    const pending = readPendingProfile(address);
    if (pending) {
      await updateProfile(pending);
      clearPendingProfile();
    }
    return { configured: true, data, error: null };
  } catch (error) {
    return {
      configured: true,
      data: null,
      error: { message: friendlyAuthMessage(error) },
    };
  }
}

async function resendVerificationCode(email) {
  return authCall(
    () => neon.auth.emailOtp.sendVerificationOtp({
      email: normalizeEmail(email),
      type: "email-verification",
    }),
    "A new code could not be sent. Please try again in a moment.",
  );
}

async function signIn(email, password) {
  return authCall(
    () => neon.auth.signIn.email({
      email: String(email || "").trim(),
      password: String(password || ""),
    }),
    "Sign in failed. Please try again.",
  );
}

async function signOut() {
  if (!neon) return { configured: false, error: { message: UNCONFIGURED_MESSAGE } };
  try {
    const { error } = await neon.auth.signOut();
    if (error) {
      return { configured: true, error: { message: friendlyAuthMessage(error) } };
    }
    return { configured: true, error: null };
  } catch (error) {
    return { configured: true, error: { message: friendlyAuthMessage(error) } };
  }
}

async function trackMemberEvent(eventName) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  const event = String(eventName || "").trim().toLowerCase();
  if (!["signed_in", "signed_up", "signed_out"].includes(event)) {
    return { configured: true, data: null, error: { message: "Unknown account event." } };
  }
  try {
    const result = await neon.rpc("track_member_event", { p_event: event });
    if (result?.error) {
      return { configured: true, data: null, error: { message: friendlyAuthMessage(result.error) } };
    }
    return { configured: true, data: result?.data ?? null, error: null };
  } catch (error) {
    return { configured: true, data: null, error: { message: friendlyAuthMessage(error) } };
  }
}

async function resetPassword(email) {
  return authCall(
    () => neon.auth.requestPasswordReset({
      email: String(email || "").trim(),
      redirectTo: sitePageUrl("login.html"),
    }),
    "The reset email could not be sent. Please try again.",
  );
}

function readResetToken() {
  try {
    const query = new URLSearchParams(window.location.search);
    return query.get("token") || "";
  } catch {
    return "";
  }
}

async function updatePassword(newPassword, token) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  const resetToken = String(token || readResetToken() || "");
  if (!resetToken) {
    return {
      configured: true,
      data: null,
      error: { message: "That password reset link is invalid or has expired. Request a new one." },
    };
  }
  return authCall(
    () => neon.auth.resetPassword({
      newPassword: String(newPassword || ""),
      token: resetToken,
    }),
    "Your password could not be updated. Please request a new reset link.",
  );
}

async function getSession() {
  if (!neon) return { data: { session: null }, error: null };
  try {
    const { data, error } = await neon.auth.getSession();
    if (error) {
      return { data: { session: null }, error: { message: friendlyAuthMessage(error) } };
    }
    return { data: data ?? { session: null }, error: null };
  } catch (error) {
    return { data: { session: null }, error: { message: friendlyAuthMessage(error) } };
  }
}

function onAuthStateChange(callback) {
  if (!neon) {
    return { data: { subscription: { unsubscribe() {} } } };
  }

  let lastSignedIn = null;
  const check = async () => {
    const { data } = await getSession();
    const signedIn = Boolean(data?.session);
    if (lastSignedIn !== null && signedIn !== lastSignedIn) {
      callback(signedIn ? "SIGNED_IN" : "SIGNED_OUT", data?.session || null);
    }
    lastSignedIn = signedIn;
  };

  const onFocus = () => { void check(); };
  const onVisibility = () => {
    if (!document.hidden) void check();
  };

  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);
  void check();

  return {
    data: {
      subscription: {
        unsubscribe() {
          window.removeEventListener("focus", onFocus);
          document.removeEventListener("visibilitychange", onVisibility);
        },
      },
    },
  };
}

async function sessionContext() {
  const { data, error } = await getSession();
  if (error) return { error };
  const session = data?.session || null;
  const user = data?.user || session?.user || null;
  if (!user?.id) {
    return { error: { message: "Please sign in to continue." } };
  }
  return { userId: user.id, email: user.email || "", session };
}

async function getAccount() {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  const context = await sessionContext();
  if (context.error) return { configured: true, data: null, error: context.error };

  const [profileResult, addressesResult] = await Promise.all([
    neon
      .from("customer_profiles")
      .select(PROFILE_COLUMNS)
      .eq("user_id", context.userId)
      .maybeSingle(),
    neon
      .from("customer_addresses")
      .select(ADDRESS_COLUMNS)
      .eq("user_id", context.userId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  if (profileResult.error || addressesResult.error) {
    return dataError(
      profileResult.error || addressesResult.error,
      "Your account could not be loaded. Please try again.",
    );
  }

  return {
    configured: true,
    data: {
      profile: serializeProfile(profileResult.data, context.email),
      addresses: (addressesResult.data || []).map(serializeAddress),
    },
    error: null,
  };
}

async function updateProfile({ fullName, phone } = {}) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  const validated = validateProfileInput({ full_name: fullName, phone });
  if (!validated.ok) {
    return { configured: true, data: null, error: { message: validated.error } };
  }

  const context = await sessionContext();
  if (context.error) return { configured: true, data: null, error: context.error };

  const existing = await neon
    .from("customer_profiles")
    .select("user_id")
    .eq("user_id", context.userId)
    .maybeSingle();
  if (existing.error) {
    return dataError(existing.error, "Your profile could not be saved. Please try again.");
  }

  const record = {
    full_name: validated.value.full_name,
    phone: validated.value.phone,
  };

  const result = existing.data
    ? await neon
      .from("customer_profiles")
      .update(record)
      .eq("user_id", context.userId)
      .select(PROFILE_COLUMNS)
      .single()
    : await neon
      .from("customer_profiles")
      .insert({ ...record, user_id: context.userId })
      .select(PROFILE_COLUMNS)
      .single();

  if (result.error || !result.data) {
    return dataError(result.error, "Your profile could not be saved. Please try again.");
  }

  return {
    configured: true,
    data: { profile: serializeProfile(result.data, context.email) },
    error: null,
  };
}

async function saveAddress(address = {}) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }

  const validated = validateAddressInput({
    address_id: address.id || null,
    label: address.label,
    recipient_name: address.recipientName || "",
    recipient_phone: address.recipientPhone || "",
    address_line: address.addressLine,
    city: address.city,
    region: address.region || "",
    digital_address: address.digitalAddress || "",
    is_default: Boolean(address.isDefault),
  });
  if (!validated.ok) {
    return { configured: true, data: null, error: { message: validated.error } };
  }
  const value = validated.value;
  const addressId = value.address_id;

  const context = await sessionContext();
  if (context.error) return { configured: true, data: null, error: context.error };

  const { data: rows, error: listError } = await neon
    .from("customer_addresses")
    .select("id, is_default")
    .eq("user_id", context.userId);
  if (listError) {
    return dataError(listError, "Your address could not be saved. Please try again.");
  }

  const existingRows = rows || [];
  let existing = null;
  if (addressId) {
    existing = existingRows.find((row) => row.id === addressId) || null;
    if (!existing) {
      return { configured: true, data: null, error: { message: "That saved address was not found." } };
    }
  } else if (!canAddSavedAddress(existingRows.length)) {
    return {
      configured: true,
      data: null,
      error: {
        message: `You can save up to ${MAX_SAVED_ADDRESSES} addresses. Delete one before adding another.`,
      },
    };
  }

  const makeDefault = value.is_default
    || Boolean(existing?.is_default)
    || (!addressId && !existingRows.some((row) => row.is_default));

  if (makeDefault && existingRows.some((row) => row.is_default && row.id !== addressId)) {
    const { error: clearError } = await neon
      .from("customer_addresses")
      .update({ is_default: false })
      .eq("user_id", context.userId)
      .eq("is_default", true);
    if (clearError) {
      return dataError(clearError, "Your address could not be saved. Please try again.");
    }
  }

  const record = {
    label: value.label,
    recipient_name: value.recipient_name,
    recipient_phone: value.recipient_phone,
    address_line: value.address_line,
    city: value.city,
    region: value.region,
    digital_address: value.digital_address,
    is_default: makeDefault,
  };

  const result = addressId
    ? await neon
      .from("customer_addresses")
      .update(record)
      .eq("id", addressId)
      .eq("user_id", context.userId)
      .select(ADDRESS_COLUMNS)
      .single()
    : await neon
      .from("customer_addresses")
      .insert({ ...record, user_id: context.userId })
      .select(ADDRESS_COLUMNS)
      .single();

  if (result.error || !result.data) {
    return dataError(result.error, "Your address could not be saved. Please try again.");
  }

  return {
    configured: true,
    data: { address: serializeAddress(result.data) },
    error: null,
  };
}

async function deleteAddress(addressId) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  if (!isValidCustomerId(addressId)) {
    return { configured: true, data: null, error: { message: "The address identifier is invalid." } };
  }

  const context = await sessionContext();
  if (context.error) return { configured: true, data: null, error: context.error };

  const { data: deleted, error: deleteError } = await neon
    .from("customer_addresses")
    .delete()
    .eq("id", addressId)
    .eq("user_id", context.userId)
    .select("id, is_default")
    .maybeSingle();

  if (deleteError) {
    return dataError(deleteError, "Your address could not be deleted. Please try again.");
  }
  if (!deleted) {
    return { configured: true, data: null, error: { message: "That saved address was not found." } };
  }

  if (deleted.is_default) {
    const { data: nextRows } = await neon
      .from("customer_addresses")
      .select("id")
      .eq("user_id", context.userId)
      .order("updated_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1);
    const next = nextRows?.[0];
    if (next) {
      await neon
        .from("customer_addresses")
        .update({ is_default: true })
        .eq("id", next.id)
        .eq("user_id", context.userId);
    }
  }

  return { configured: true, data: { deleted: true, id: addressId }, error: null };
}

async function setDefaultAddress(addressId) {
  if (!neon) {
    return { configured: false, data: null, error: { message: UNCONFIGURED_MESSAGE } };
  }
  if (!isValidCustomerId(addressId)) {
    return { configured: true, data: null, error: { message: "The address identifier is invalid." } };
  }

  const context = await sessionContext();
  if (context.error) return { configured: true, data: null, error: context.error };

  const { data: target, error: targetError } = await neon
    .from("customer_addresses")
    .select("id")
    .eq("id", addressId)
    .eq("user_id", context.userId)
    .maybeSingle();
  if (targetError) {
    return dataError(targetError, "Your default address could not be updated. Please try again.");
  }
  if (!target) {
    return { configured: true, data: null, error: { message: "That saved address was not found." } };
  }

  const { error: clearError } = await neon
    .from("customer_addresses")
    .update({ is_default: false })
    .eq("user_id", context.userId)
    .eq("is_default", true)
    .neq("id", addressId);
  if (clearError) {
    return dataError(clearError, "Your default address could not be updated. Please try again.");
  }

  const { data: updated, error: setError } = await neon
    .from("customer_addresses")
    .update({ is_default: true })
    .eq("id", addressId)
    .eq("user_id", context.userId)
    .select(ADDRESS_COLUMNS)
    .single();
  if (setError || !updated) {
    return dataError(setError, "Your default address could not be updated. Please try again.");
  }

  return { configured: true, data: { address: serializeAddress(updated) }, error: null };
}

const customerAccount = {
  isConfigured: () => configured,
  getClient: () => neon,
  OWNER_EMAIL,
  isOwnerEmail,
  postAuthDestination,
  signUp,
  verifyEmail,
  resendVerificationCode,
  signIn,
  signOut,
  trackMemberEvent,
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
  OWNER_EMAIL,
  configured,
  customerAccount,
  deleteAddress,
  getAccount,
  getSession,
  isOwnerEmail,
  onAuthStateChange,
  postAuthDestination,
  resendVerificationCode,
  resetPassword,
  saveAddress,
  setDefaultAddress,
  signIn,
  signOut,
  signUp,
  trackMemberEvent,
  updatePassword,
  updateProfile,
  verifyEmail,
};
export default customerAccount;
