import { trackPageView } from "./storefront-api.mjs?v=20261219d";

const SESSION_KEY = "mistikal.site.session";
const OWNER_ONLY_RE = /\/(?:admin|staff|provider-diagnostics)\.html$/i;

function isTrackedPage() {
  const path = window.location.pathname || "";
  if (OWNER_ONLY_RE.test(path)) return false;
  if (/\/business\//i.test(path)) return false;
  return path.startsWith("/");
}

function getSessionId() {
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const randomPart = window.crypto?.randomUUID
      ? window.crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    const id = randomPart.slice(0, 48);
    window.sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return "";
  }
}

function getReferrer() {
  const raw = document.referrer || "";
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.origin === window.location.origin) {
      return `${url.pathname}${url.search}`;
    }
    return `${url.origin}${url.pathname}`;
  } catch {
    return raw;
  }
}

let sent = false;

async function recordPageView() {
  if (sent || !isTrackedPage()) return;
  sent = true;
  try {
    await trackPageView({
      pagePath: window.location.pathname,
      pageTitle: (document.title || "").trim(),
      referrer: getReferrer(),
      sessionId: getSessionId(),
    });
  } catch {
    // Page view tracking must never interrupt the page.
  }
}

if (document.visibilityState === "prerender") {
  document.addEventListener("prerenderingchange", () => void recordPageView(), { once: true });
} else {
  void recordPageView();
}

// Dynamically reveal Staff navigation links for verified owners and staff.
if (document.querySelector("[data-staff-link]")) {
  void import("./staff-link.mjs?v=20261219d").catch(() => {});
}
