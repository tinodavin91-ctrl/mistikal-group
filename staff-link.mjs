// Reveals the static Staff back-office links only for verified owners or
// approved active staff. The links stay hidden in the HTML by default.

import accountApi from "./customer-account.mjs?v=20261219e";
import { checkStaffAccess } from "./staff-access.mjs?v=20261219e";
import { versionedUrl } from "./owner-access.mjs?v=20261219e";

const STYLE_ID = "staffLinkVisibilityStyles";

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = "[data-staff-link][hidden] { display: none !important; }";
  document.head.appendChild(style);
}

function revealStaffLinks(access) {
  if (!access?.isOwner && !access?.member) return;
  const href = versionedUrl(access.isOwner ? "admin.html" : "staff.html");
  document.querySelectorAll("[data-staff-link]").forEach((link) => {
    link.setAttribute("href", href);
    link.removeAttribute("aria-hidden");
    link.hidden = false;
  });
}

let started = false;

export async function initStaffLinks() {
  if (started) return;
  started = true;
  ensureStyles();
  if (!document.querySelector("[data-staff-link]")) return;
  if (!accountApi.isConfigured()) return;

  try {
    const { data } = await accountApi.getSession();
    const session = data?.session || null;
    const user = data?.user || session?.user || null;
    if (!session || !user?.email) return;
    const access = await checkStaffAccess(accountApi, user);
    if (access.error) return;
    revealStaffLinks(access);
  } catch {
    // Keep the links hidden when access cannot be verified.
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void initStaffLinks(), { once: true });
} else {
  void initStaffLinks();
}
