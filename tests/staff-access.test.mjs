import test from "node:test";
import assert from "node:assert/strict";
import {
  STAFF_ROLES,
  getStaffScope,
  staffCanWrite,
} from "../staff-access.mjs";

test("every staff role has a defined scope", () => {
  for (const role of STAFF_ROLES) {
    const scope = getStaffScope(role);
    assert.ok(Array.isArray(scope.views));
    assert.ok(Array.isArray(scope.writes));
    assert.ok(Array.isArray(scope.channels));
  }
  assert.deepEqual(getStaffScope("unknown").writes, []);
});

test("laboratory staff only control diagnostics", () => {
  const scope = getStaffScope("laboratory");
  assert.deepEqual(scope.views, ["overview", "diagnostics"]);
  assert.deepEqual(scope.writes, ["diagnostics"]);
  assert.equal(staffCanWrite(scope, "diagnostics"), true);
  assert.equal(staffCanWrite(scope, "orders", "pharmacy"), false);
  assert.equal(staffCanWrite(scope, "products", "pharmacy"), false);
});

test("pharmacist and retail staff are restricted to their own channel", () => {
  const pharmacist = getStaffScope("pharmacist");
  assert.equal(staffCanWrite(pharmacist, "orders", "pharmacy"), true);
  assert.equal(staffCanWrite(pharmacist, "products", "pharmacy"), true);
  assert.equal(staffCanWrite(pharmacist, "orders", "retail"), false);
  assert.equal(staffCanWrite(pharmacist, "products", "wholesale"), false);
  assert.deepEqual(pharmacist.views.includes("diagnostics"), false);

  const retail = getStaffScope("retail");
  assert.equal(staffCanWrite(retail, "orders", "retail"), true);
  assert.equal(staffCanWrite(retail, "products", "retail"), true);
  assert.equal(staffCanWrite(retail, "orders", "pharmacy"), false);
  assert.deepEqual(retail.views.includes("diagnostics"), false);
});

test("manager and operations can write all operational channels but not owner-only areas", () => {
  for (const role of ["manager", "operations"]) {
    const scope = getStaffScope(role);
    for (const channel of ["pharmacy", "retail", "wholesale"]) {
      assert.equal(staffCanWrite(scope, "orders", channel), true);
      assert.equal(staffCanWrite(scope, "products", channel), true);
    }
    assert.equal(staffCanWrite(scope, "content"), false);
    assert.equal(staffCanWrite(scope, "staff"), false);
  }
  assert.equal(staffCanWrite(getStaffScope("manager"), "diagnostics"), true);
  assert.equal(staffCanWrite(getStaffScope("operations"), "diagnostics"), false);
  assert.equal(staffCanWrite(getStaffScope("laboratory"), "diagnostics"), true);
  assert.equal(staffCanWrite(getStaffScope("laboratory"), "orders", "pharmacy"), false);
  assert.equal(staffCanWrite(getStaffScope("pharmacist"), "diagnostics"), false);
  assert.equal(staffCanWrite(getStaffScope("retail"), "diagnostics"), false);
});

test("support staff are read-only in every area", () => {
  const scope = getStaffScope("support");
  for (const area of ["orders", "products", "diagnostics", "content", "staff"]) {
    assert.equal(staffCanWrite(scope, area, "pharmacy"), false);
  }
});
