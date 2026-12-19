import accountApi from "./customer-account.mjs?v=20261219b";
import { versionedUrl } from "./owner-access.mjs?v=20261219b";

const triggers = Array.from(document.querySelectorAll("[data-gateway-signup]"));
const modal = document.getElementById("gatewaySignupModal");
const dialog = document.getElementById("gatewaySignupDialog");

const yearEl = document.getElementById("currentYear");
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

if (modal && dialog && triggers.length) {
  const els = {
    close: document.getElementById("gatewaySignupClose"),
    title: document.getElementById("gatewaySignupTitle"),
    context: document.getElementById("gatewaySignupContext"),
    configNotice: document.getElementById("gatewaySignupConfigNotice"),
    form: document.getElementById("gatewaySignUpForm"),
    message: document.getElementById("gatewaySignUpMessage"),
    submit: document.getElementById("gatewaySignUpSubmit"),
    success: document.getElementById("gatewaySignUpSuccess"),
    name: document.getElementById("gatewaySignUpName"),
    phone: document.getElementById("gatewaySignUpPhone"),
    email: document.getElementById("gatewaySignUpEmail"),
    password: document.getElementById("gatewaySignUpPassword"),
    confirm: document.getElementById("gatewaySignUpConfirm"),
    guest: document.getElementById("gatewayGuestContinue"),
  };

  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_PATTERN = /^\+?[0-9\s()-]{7,24}$/;

  const state = {
    trigger: null,
    destination: "home.html",
    destinationLabel: "Patients & Customers",
  };

  function setMessage(text, kind = "") {
    if (!text) {
      els.message.hidden = true;
      els.message.textContent = "";
      delete els.message.dataset.kind;
      return;
    }
    els.message.textContent = text;
    els.message.hidden = false;
    if (kind) els.message.dataset.kind = kind;
    else delete els.message.dataset.kind;
  }

  function resetDialog() {
    els.form.reset();
    els.form.hidden = false;
    els.success.hidden = true;
    els.title.textContent = "Create your account to continue";
    els.context.textContent = `Sign up to continue to ${state.destinationLabel}.`;
    els.context.hidden = false;
    els.guest.textContent = `Continue to ${state.destinationLabel} without an account`;
    els.guest.href = versionedUrl(state.destination);
    setMessage("");

    const configured = accountApi.isConfigured();
    els.configNotice.hidden = configured;
    if (!configured) {
      els.configNotice.textContent =
        "Online sign-up is not active yet. You can still continue without an account. Please call +233 594 381 777 for help.";
    }
    els.submit.disabled = !configured;
  }

  function openModal(trigger) {
    state.trigger = trigger;
    state.destination = trigger.dataset.destination || "home.html";
    state.destinationLabel = trigger.dataset.destinationLabel || "Patients & Customers";
    resetDialog();
    modal.hidden = false;
    document.body.classList.add("gateway-modal-open");
    els.name.focus();
  }

  function closeModal() {
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove("gateway-modal-open");
    if (state.trigger && typeof state.trigger.focus === "function") {
      state.trigger.focus();
    }
  }

  triggers.forEach((trigger) => {
    trigger.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      openModal(trigger);
    });
  });

  els.close.addEventListener("click", closeModal);
  modal.addEventListener("click", (event) => {
    if (event.target.closest("[data-gateway-modal-close]")) closeModal();
  });

  modal.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled])'),
    ).filter((element) => !element.hidden && element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  els.form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fullName = els.name.value.trim();
    const phone = els.phone.value.trim();
    const email = els.email.value.trim();
    const password = els.password.value;
    const confirm = els.confirm.value;

    if (fullName.length < 2 || fullName.length > 120) {
      setMessage("Enter your full name (2 to 120 characters).", "error");
      return;
    }
    if (phone.length < 7 || phone.length > 24 || !PHONE_PATTERN.test(phone)) {
      setMessage("Enter a valid phone number, for example +233 20 123 4567.", "error");
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setMessage("Enter a valid email address.", "error");
      return;
    }
    if (password.length < 8) {
      setMessage("Use a password with at least 8 characters.", "error");
      return;
    }
    if (password !== confirm) {
      setMessage("Passwords do not match.", "error");
      return;
    }

    els.submit.disabled = true;
    setMessage("Creating your account…");
    try {
      const { data, error, needsEmailConfirmation } = await accountApi.signUp({
        email,
        password,
        fullName,
        phone,
      });
      if (error) {
        setMessage(error.message, "error");
        return;
      }

      if (needsEmailConfirmation) {
        setMessage("");
        els.title.textContent = "Check your email";
        els.context.textContent =
          `We sent a verification message to ${email}. Complete the verification step, then sign in to continue to ${state.destinationLabel}.`;
        els.form.hidden = true;
        els.success.hidden = false;
        return;
      }

      if (data?.session) {
        await accountApi.updateProfile({ fullName, phone });
        const user = data.user || data.session.user || { email };
        try {
          await Promise.race([
            accountApi.trackMemberEvent("signed_up"),
            new Promise((resolve) => window.setTimeout(resolve, 1500)),
          ]);
        } catch {
          // Activity tracking must never block sign-up.
        }
        window.location.href = versionedUrl(accountApi.isOwnerEmail(user.email) ? "staff.html" : state.destination);
        return;
      }

      window.location.href = versionedUrl("login.html");
    } finally {
      els.submit.disabled = !accountApi.isConfigured();
    }
  });
}
