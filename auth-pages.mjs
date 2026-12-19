import accountApi from "./customer-account.mjs?v=20261219d";
import { checkStaffAccess } from "./staff-access.mjs?v=20261219d";
import { versionedUrl } from "./owner-access.mjs?v=20261219d";

const $ = (id) => document.getElementById(id);
const page = document.body.dataset.authPage || "";

async function recordMemberEvent(eventName) {
  try {
    await Promise.race([
      accountApi.trackMemberEvent(eventName),
      new Promise((resolve) => window.setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Activity tracking must never block authentication.
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s()-]{7,24}$/;

// Owners always start in the prime admin (admin.html). Approved active staff
// start in the scoped staff workspace (staff.html); everyone else goes to
// their customer account page.
async function destinationForUser(user, { wantsStaff = false, autoStaff = false } = {}) {
  if (!user || accountApi.isOwnerEmail(user.email)) return accountApi.postAuthDestination(user);
  if (wantsStaff || autoStaff) {
    const access = await checkStaffAccess(accountApi, user);
    if (access.member) return accountApi.postAuthDestination(user, { staff: true });
  }
  return accountApi.postAuthDestination(user);
}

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

function showOnly(viewId, viewIds) {
  viewIds.forEach((id) => {
    const element = $(id);
    if (element) element.hidden = id !== viewId;
  });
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

function showConfigUnavailable() {
  const notice = $("configNotice");
  if (notice) {
    notice.textContent = "Online accounts are not active yet. Please call +233 594 381 777 for help with bookings or orders.";
    notice.hidden = false;
  }
  document.querySelectorAll("form button[type='submit']").forEach((button) => {
    button.disabled = true;
  });
}

function readAuthLinkError() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const errorCode = hash.get("error_code") || query.get("error_code");
  const hasError = hash.get("error") || query.get("error");
  if (!hasError) return null;
  return errorCode === "otp_expired"
    ? "That email link has expired. Request a new confirmation or password reset email."
    : "That account link is invalid or has expired. Please request a new one.";
}

function clearUrlParams() {
  try {
    window.history.replaceState(null, "", window.location.pathname);
  } catch {
    // Ignore history failures on restricted origins.
  }
}

async function initLogin() {
  const views = ["loginView", "sessionView", "forgotView", "recoveryView"];
  const show = (id) => showOnly(id, views);
  const state = { recoveryMode: false, session: null };

  bindMobileMenu();
  show("loginView");

  if (!accountApi.isConfigured()) {
    showConfigUnavailable();
    return;
  }

  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  if (hash.get("type") === "recovery" || query.get("token")) state.recoveryMode = true;

  accountApi.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      state.recoveryMode = true;
      if (session) state.session = session;
      show("recoveryView");
      setMessage($("recoveryMessage"), "Enter a new password for your account.");
    }
  });

  const linkError = readAuthLinkError();
  if (linkError) {
    show("loginView");
    setMessage($("signInMessage"), linkError, "error");
    clearUrlParams();
    return;
  }

  // Switch to the recovery form first if the URL is a password reset link.
  if (state.recoveryMode) {
    show("recoveryView");
    setMessage($("recoveryMessage"), "Enter a new password for your account.");
  }

  bindLoginForms(show, state);

  const { data } = await accountApi.getSession();
  const session = data?.session || null;
  const user = data?.user || session?.user || null;
  if (session) {
    state.session = session;
    if (state.recoveryMode) {
      show("recoveryView");
    } else if (user?.email) {
      // Never silently bounce a signed-in visitor through a possibly cached
      // dashboard URL. Show who is signed in and an explicit continue action.
      const destination = await destinationForUser(user, { autoStaff: true });
      show("sessionView");
      const emailEl = $("sessionEmail");
      if (emailEl) emailEl.textContent = user.email;
      const continueBtn = $("sessionContinueBtn");
      if (continueBtn) {
        continueBtn.href = versionedUrl(destination);
        continueBtn.textContent = destination === "admin.html"
          ? "Open Prime Admin"
          : destination === "staff.html"
            ? "Open Staff Workspace"
            : "Open My Account";
      }
      const signOutBtn = $("sessionSignOutBtn");
      if (signOutBtn) {
        signOutBtn.addEventListener("click", async () => {
          signOutBtn.disabled = true;
          await accountApi.signOut();
          state.session = null;
          show("loginView");
          $("signInEmail").value = user.email || "";
          setMessage($("signInMessage"), "Signed out. You can sign in with a different account.", "success");
          signOutBtn.disabled = false;
        });
      }
    } else {
      window.location.replace(versionedUrl(await destinationForUser(user, { autoStaff: true })));
    }
  }
}

function bindLoginForms(show, state) {
  $("showForgotBtn").addEventListener("click", () => {
    $("forgotEmail").value = $("signInEmail").value.trim();
    setMessage($("signInMessage"), "");
    setMessage($("forgotMessage"), "");
    show("forgotView");
    $("forgotEmail").focus();
  });

  $("backToSignInBtn").addEventListener("click", () => {
    setMessage($("forgotMessage"), "");
    show("loginView");
    $("signInEmail").focus();
  });

  $("signInForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = $("signInEmail").value.trim();
    const password = $("signInPassword").value;
    const wantsStaff = Boolean($("signInIsStaff")?.checked);
    if (!EMAIL_PATTERN.test(email)) {
      setMessage($("signInMessage"), "Enter a valid email address.", "error");
      return;
    }
    if (!password) {
      setMessage($("signInMessage"), "Enter your password.", "error");
      return;
    }

    const button = $("signInForm").querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage($("signInMessage"), "Signing in…");
    try {
      const { data, error } = await accountApi.signIn(email, password);
      if (error) {
        setMessage($("signInMessage"), error.message, "error");
        return;
      }
      // Neon's sign-in response carries { token, user } and sets the session cookie;
      // confirm the session before routing the user.
      const sessionResult = await accountApi.getSession();
      const session = sessionResult?.data?.session || data?.session || null;
      const user = sessionResult?.data?.user || session?.user || data?.user || { email };
      if (session || data?.token || data?.user) {
        await recordMemberEvent("signed_in");
        window.location.href = versionedUrl(await destinationForUser(user, { wantsStaff }));
      } else {
        setMessage($("signInMessage"), "Sign in did not complete. Confirm your email address or try again.", "error");
      }
    } finally {
      button.disabled = false;
    }
  });

  $("forgotForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = $("forgotEmail").value.trim();
    if (!EMAIL_PATTERN.test(email)) {
      setMessage($("forgotMessage"), "Enter a valid email address.", "error");
      return;
    }

    const button = $("forgotForm").querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage($("forgotMessage"), "Sending reset link…");
    try {
      const { error } = await accountApi.resetPassword(email);
      if (error) {
        setMessage($("forgotMessage"), error.message, "error");
        return;
      }
      setMessage(
        $("forgotMessage"),
        "If an account exists for that email, a password reset link is on its way. Check your inbox and spam folder.",
        "success",
      );
    } finally {
      button.disabled = false;
    }
  });

  $("recoveryForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = $("recoveryPassword").value;
    const confirm = $("recoveryConfirm").value;
    if (password.length < 8) {
      setMessage($("recoveryMessage"), "Use a password with at least 8 characters.", "error");
      return;
    }
    if (password !== confirm) {
      setMessage($("recoveryMessage"), "Passwords do not match.", "error");
      return;
    }

    const button = $("recoveryForm").querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage($("recoveryMessage"), "Updating password…");
    try {
      const { error } = await accountApi.updatePassword(password);
      if (error) {
        setMessage($("recoveryMessage"), error.message, "error");
        return;
      }
      setMessage($("recoveryMessage"), "");
      clearUrlParams();
      const sessionResult = await accountApi.getSession();
      if (sessionResult?.data?.session) {
        state.recoveryMode = false;
        const user = sessionResult.data.user || sessionResult.data.session.user || null;
        window.location.href = versionedUrl(await destinationForUser(user, { autoStaff: true }));
        return;
      }
      $("recoveryForm").reset();
      show("loginView");
      setMessage($("signInMessage"), "Password updated. Sign in with your new password.", "success");
    } finally {
      button.disabled = false;
    }
  });
}

async function initSignup() {
  bindMobileMenu();
  $("signupView").hidden = false;

  if (!accountApi.isConfigured()) {
    showConfigUnavailable();
    return;
  }

  const { data } = await accountApi.getSession();
  if (data?.session) {
    const user = data.user || data.session.user || null;
    window.location.replace(versionedUrl(await destinationForUser(user, { autoStaff: true })));
    return;
  }

  $("signUpForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const fullName = $("signUpName").value.trim();
    const phone = $("signUpPhone").value.trim();
    const email = $("signUpEmail").value.trim();
    const password = $("signUpPassword").value;
    const confirm = $("signUpConfirm").value;
    const wantsStaff = Boolean($("signUpIsStaff")?.checked);

    if (fullName.length < 2 || fullName.length > 120) {
      setMessage($("signUpMessage"), "Enter your full name (2 to 120 characters).", "error");
      return;
    }
    if (phone.length < 7 || phone.length > 24 || !PHONE_PATTERN.test(phone)) {
      setMessage($("signUpMessage"), "Enter a valid phone number, for example +233 20 123 4567.", "error");
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setMessage($("signUpMessage"), "Enter a valid email address.", "error");
      return;
    }
    if (password.length < 8) {
      setMessage($("signUpMessage"), "Use a password with at least 8 characters.", "error");
      return;
    }
    if (password !== confirm) {
      setMessage($("signUpMessage"), "Passwords do not match.", "error");
      return;
    }

    const button = $("signUpSubmitBtn");
    button.disabled = true;
    setMessage($("signUpMessage"), "Creating your account…");
    try {
      const { data, error, needsEmailConfirmation } = await accountApi.signUp({
        email,
        password,
        fullName,
        phone,
      });
      if (error) {
        setMessage($("signUpMessage"), error.message, "error");
        return;
      }

      if (needsEmailConfirmation) {
        setMessage($("signUpMessage"), "");
        $("signUpSuccessText").textContent =
          `We sent a verification message to ${email}. Complete the verification step, then sign in.`;
        $("signUpForm").hidden = true;
        $("signUpSwitch").hidden = true;
        $("signUpSuccess").hidden = false;
        return;
      }

      const session = data?.session;
      if (session) {
        await accountApi.updateProfile({ fullName, phone });
        const user = data.user || session.user || { email };
        const routedUser = { ...user, email: user?.email || email };
        await recordMemberEvent("signed_up");
        window.location.href = versionedUrl(await destinationForUser(routedUser, { wantsStaff }));
        return;
      }

      window.location.href = versionedUrl("login.html");
    } finally {
      button.disabled = false;
    }
  });
}

const yearEl = $("currentYear");
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

if (page === "login") {
  void initLogin();
} else if (page === "signup") {
  void initSignup();
}
