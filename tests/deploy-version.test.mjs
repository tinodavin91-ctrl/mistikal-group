import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ASSET_VERSION, versionedUrl } from "../owner-access.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

test("versionedUrl adds the deploy token only to HTML page URLs", () => {
  assert.equal(ASSET_VERSION, "20261219c");
  assert.equal(versionedUrl("staff.html"), `staff.html?v=${ASSET_VERSION}`);
  assert.equal(versionedUrl("staff.html#content"), `staff.html?v=${ASSET_VERSION}#content`);
  assert.equal(versionedUrl("login.html?token=abc"), `login.html?token=abc&v=${ASSET_VERSION}`);
  assert.equal(versionedUrl("staff.html?v=old"), "staff.html?v=old");
  assert.equal(versionedUrl("assets/favicon.svg"), "assets/favicon.svg");
  assert.equal(versionedUrl(""), "");
});

test("version.json, module tokens, and HTML deploy guards all match ASSET_VERSION", () => {
  const versionFile = path.join(root, "version.json");
  const manifest = JSON.parse(fs.readFileSync(versionFile, "utf8"));
  assert.equal(manifest.version, ASSET_VERSION);

  const files = walk(root);
  const htmlFiles = files.filter((file) => file.toLowerCase().endsWith(".html"));
  assert.ok(htmlFiles.length >= 20);

  const skippedDirs = new Set([".git", "node_modules", "tests"]);
  for (const file of files) {
    if (file.split(path.sep).some((part) => skippedDirs.has(part))) continue;
    if (!/\.(html|mjs|js|css)$/i.test(file)) continue;
    const content = fs.readFileSync(file, "utf8");
    const tokens = content.match(/\?v=([0-9A-Za-z._-]+)/g) || [];
    for (const token of tokens) {
      assert.equal(token, `?v=${ASSET_VERSION}`, `stale ?v token in ${path.relative(root, file)}`);
    }
  }

  for (const file of htmlFiles) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    const html = fs.readFileSync(file, "utf8");
    const depth = rel.split("/").length - 1;
    const versionPath = `${"../".repeat(depth)}version.json`;
    assert.match(
      html,
      new RegExp(`var pageVersion = "${ASSET_VERSION}";`),
      `missing pageVersion in ${rel}`,
    );
    assert.ok(
      html.includes(`fetch("${versionPath}?t=" + Date.now(), { cache: "no-store" })`),
      `missing deploy guard fetch for ${versionPath} in ${rel}`,
    );
  }
});
