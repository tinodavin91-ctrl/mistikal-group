import accountApi from "../customer-account.mjs?v=20261220a";
import { isOwnerEmail, versionedUrl } from "../owner-access.mjs?v=20261220a";
import { checkStaffAccess } from "../staff-access.mjs?v=20261220a";

const GATE_STYLE_ID = "portalGateStyles";
const rootUrl = new URL("../", import.meta.url);
const siteUrl = (path) => new URL(path, rootUrl).href;
const sitePage = (path) => siteUrl(versionedUrl(path));

function injectStyles() {
  if (document.getElementById(GATE_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = GATE_STYLE_ID;
  style.textContent = `
    .portal-gate {
      position: fixed;
      inset: 0;
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: rgba(6, 20, 44, 0.86);
      backdrop-filter: blur(6px);
      font-family: "Montserrat", system-ui, -apple-system, "Segoe UI", sans-serif;
    }
    .portal-gate[hidden] { display: none; }
    .portal-gate-card {
      width: min(460px, 100%);
      background: #ffffff;
      color: #10213d;
      border-radius: 18px;
      padding: 30px 28px;
      box-shadow: 0 30px 70px rgba(4, 15, 38, 0.45);
    }
    .portal-gate-card .portal-gate-brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 10px;
    }
    .portal-gate-card h2 {
      margin: 0 0 8px;
      font-size: 24px;
      line-height: 1.2;
    }
    .portal-gate-card p {
      margin: 0 0 16px;
      font-size: 14px;
      line-height: 1.55;
      color: #475569;
    }
    .portal-gate-card form { display: grid; gap: 14px; }
    .portal-gate-card label {
      display: grid;
      gap: 6px;
      font-size: 13px;
      font-weight: 600;
      color: #334155;
    }
    .portal-gate-card .portal-gate-check {
      display: flex;
      align-items: center;
      gap: 9px;
      font-size: 13px;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
    }
    .portal-gate-card .portal-gate-check input {
      width: 17px;
      height: 17px;
      padding: 0;
      margin: 0;
      accent-color: #1d4ed8;
    }
    .portal-gate-card input {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 11px 12px;
      font: inherit;
      font-size: 14px;
      color: #0f172a;
      background: #fff;
    }
    .portal-gate-card input:focus {
      outline: 2px solid rgba(37, 99, 235, 0.35);
      border-color: #2563eb;
    }
    .portal-gate-card button[type="submit"] {
      border: 0;
      border-radius: 10px;
      padding: 12px 16px;
      background: #2563eb;
      color: #fff;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .portal-gate-card button[type="submit"]:disabled { opacity: 0.65; cursor: wait; }
    .portal-gate-message {
      margin: 0;
      font-size: 13px;
      line-height: 1.5;
      color: #b91c1c;
    }
    .portal-gate-message[data-kind="info"] { color: #475569; }
    .portal-gate-message:empty { display: none; }
    .portal-gate-links {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid #e2e8f0;
      font-size: 13px;
    }
    .portal-gate-links a { color: #1d4ed8; font-weight: 600; text-decoration: none; }
    .portal-owner-chip {
      position: fixed;
      left: 16px;
      bottom: 16px;
      z-index: 4000;
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 10px 8px 14px;
      border-radius: 999px;
      border: 1px solid rgba(148, 163, 184, 0.4);
      background: rgba(9, 24, 49, 0.92);
      color: #e2e8f0;
      font-family: "Montserrat", system-ui, -apple-system, "Segoe UI", sans-serif;
      font-size: 12px;
      line-height: 1.2;
      box-shadow: 0 10px 28px rgba(2, 10, 26, 0.35);
    }
    .portal-owner-chip a { color: #93c5fd; text-decoration: none; font-weight: 600; }
    .portal-owner-chip button {
      border: 0;
      border-radius: 999px;
      padding: 6px 10px;
      background: rgba(148, 163, 184, 0.22);
      color: #f8fafc;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .portal-owner-chip button:hover { background: rgba(148, 163, 184, 0.38); }
  `;
  document.head.appendChild(style);
}

function createGate() {
  const gate = document.createElement("div");
  gate.className = "portal-gate";
  gate.id = "portalGate";
  gate.setAttribute("role", "dialog");
  gate.setAttribute("aria-modal", "true");
  gate.setAttribute("aria-labelledby", "portalGateTitle");
  gate.innerHTML = `
    <div class="portal-gate-card">
      <span class="portal-gate-brand"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> Mistikal Business Workspace</span>
      <h2 id="portalGateTitle">Owner sign-in required</h2>
      <p id="portalGateIntro">Checking your owner access…</p>
      <p class="portal-gate-message" id="portalGateMessage" role="status" aria-live="polite"></p>
      <form id="portalGateForm" hidden>
        <label>Owner email
          <input id="portalGateEmail" type="email" autocomplete="username" required placeholder="owner@example.com">
        </label>
        <label>Password
          <input id="portalGatePassword" type="password" autocomplete="current-password" required placeholder="Your password">
        </label>
        <label class="portal-gate-check" for="portalGateStaff">
          <input id="portalGateStaff" type="checkbox">
          <span>Are you a staff?</span>
        </label>
        <button type="submit" id="portalGateSubmit">Sign in</button>
      </form>
      <div class="portal-gate-links">
        <a href="${sitePage("login.html")}">Account sign-in</a>
        <a href="${sitePage("business/index.html")}">Business workspace</a>
        <a href="${sitePage("index.html")}">Main website</a>
      </div>
    </div>
  `;
  document.body.appendChild(gate);
  return gate;
}

function setGateMessage(gate, message, kind = "") {
  const el = gate.querySelector("#portalGateMessage");
  if (!el) return;
  el.textContent = message || "";
  if (kind) el.dataset.kind = kind;
  else delete el.dataset.kind;
}

function showOwnerChip(user) {
  if (document.getElementById("portalOwnerChip")) return;
  const chip = document.createElement("div");
  chip.className = "portal-owner-chip";
  chip.id = "portalOwnerChip";
  const label = document.createElement("span");
  label.textContent = `Owner: ${user.email}`;
  const admin = document.createElement("a");
  admin.href = sitePage("admin.html");
  admin.textContent = "Prime Admin";
  const signOut = document.createElement("button");
  signOut.type = "button";
  signOut.textContent = "Sign out";
  signOut.addEventListener("click", async () => {
    signOut.disabled = true;
    await accountApi.signOut();
    window.location.reload();
  });
  chip.append(label, admin, signOut);
  document.body.appendChild(chip);
}

let readyResolve;
const readyPromise = new Promise((resolve) => {
  readyResolve = resolve;
});

let gate = null;
let started = false;

async function currentOwner() {
  const { data } = await accountApi.getSession();
  const session = data?.session || null;
  const user = data?.user || session?.user || null;
  if (!session || !user) return null;
  return isOwnerEmail(user.email) ? user : null;
}

function grant(user) {
  injectStyles();
  if (gate) gate.hidden = true;
  showOwnerChip(user);
  readyResolve({ user, client: accountApi.getClient(), accountApi });
}

async function start() {
  injectStyles();
  gate = createGate();

  const intro = gate.querySelector("#portalGateIntro");
  const form = gate.querySelector("#portalGateForm");

  if (!accountApi.isConfigured()) {
    intro.textContent = "Online accounts are not active yet, so business workspaces cannot connect.";
    setGateMessage(gate, "Add the Neon Auth configuration before signing in as an owner.");
    return;
  }

  try {
    const { data } = await accountApi.getSession();
    const session = data?.session || null;
    const user = data?.user || session?.user || null;

    if (session && user) {
      if (isOwnerEmail(user.email)) {
        grant(user);
        return;
      }
      const availability = await checkStaffAccess(accountApi, user);
      if (availability.member) {
        window.location.replace(sitePage("staff.html"));
        return;
      }
      await accountApi.signOut();
      setGateMessage(gate, "That account is not an owner account. Owners can sign in here; approved staff can tick \u201cAre you a staff?\u201d to open the staff workspace.");
    }
  } catch {
    setGateMessage(gate, "Your session could not be checked. Please sign in again.");
  }

  intro.textContent = "Business dashboards use the live Mistikal Neon database. Sign in with an authorised owner account to continue.";
  form.hidden = false;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = gate.querySelector("#portalGateSubmit");
    const email = gate.querySelector("#portalGateEmail").value.trim();
    const password = gate.querySelector("#portalGatePassword").value;
    const wantsStaff = Boolean(gate.querySelector("#portalGateStaff")?.checked);
    submit.disabled = true;
    setGateMessage(gate, "Signing in…", "info");
    try {
      const result = await accountApi.signIn(email, password);
      if (result?.error) {
        setGateMessage(gate, result.error.message || "Sign-in failed.");
        return;
      }
      const { data: sessionData } = await accountApi.getSession();
      const session = sessionData?.session || null;
      const user = sessionData?.user || session?.user || null;
      if (!session || !user) {
        setGateMessage(gate, "Sign-in could not be confirmed. Please try again.");
        return;
      }
      if (isOwnerEmail(user.email)) {
        gate.querySelector("#portalGatePassword").value = "";
        grant(user);
        return;
      }
      if (wantsStaff) {
        const availability = await checkStaffAccess(accountApi, user);
        if (availability.member) {
          window.location.href = sitePage("staff.html");
          return;
        }
        await accountApi.signOut();
        setGateMessage(gate, "That account is not on the approved staff list. Ask the prime admin to add your email.");
        return;
      }
      await accountApi.signOut();
      setGateMessage(gate, "Only authorised owner accounts can open the business workspaces. Approved staff: tick \u201cAre you a staff?\u201d to open the staff workspace.");
    } catch {
      setGateMessage(gate, "Sign-in failed. Please try again.");
    } finally {
      submit.disabled = false;
    }
  });
}

function boot() {
  if (started) return;
  started = true;
  void start();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

export function whenReady() {
  injectStyles();
  if (!started) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
      boot();
    }
  }
  return readyPromise;
}

export async function refreshSession() {
  return currentOwner();
}

export default { whenReady, refreshSession };
