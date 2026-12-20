function applyContent(rows) {
  const map = new Map();
  (rows || []).forEach((row) => {
    if (row && row.key && typeof row.value === "string" && row.value.trim() !== "") {
      map.set(row.key, row.value);
    }
  });
  document.querySelectorAll("[data-site-content]").forEach((element) => {
    const key = element.getAttribute("data-site-content");
    if (!key || !map.has(key)) return;
    const value = map.get(key);
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.value = value;
    } else if (element instanceof HTMLTitleElement) {
      element.textContent = value;
    } else {
      element.textContent = value;
    }
  });
  window.dispatchEvent(new CustomEvent("mistikal-site-content-loaded", {
    detail: { content: Object.fromEntries(map), rows: rows || [] },
  }));
  return map;
}

async function loadSiteContent() {
  if (!document.querySelector("[data-site-content]")) return null;
  try {
    const module = await import("./storefront-api.mjs?v=20261220a");
    const { data, error } = await module.getSiteContent();
    if (error || !data) return null;
    return applyContent(data);
  } catch {
    return null;
  }
}

const api = { applyContent, loadSiteContent };
window.MistikalSiteContent = api;

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => { void loadSiteContent(); });
} else {
  void loadSiteContent();
}

export { applyContent, loadSiteContent };
export default api;
