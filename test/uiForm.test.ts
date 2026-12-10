/**
 * Phase 4 interface tests (Section 25.5).
 *
 * The tests cover the rules behind the form: live classification, the reason
 * dialog, the blocked message, the chip text and the Scan History row.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTHORIZATION_LABEL,
  MIN_REASON_LENGTH,
  SCOPE_RISK_SENTENCE,
  blockedTargetMessage,
  classifyInput,
  evaluateFormTarget,
  isScopeDialogValid,
  normalizeReason,
  validateScopeDialog,
} from "../src/ui/scopeForm.ts";
import {
  scopeChipDetail,
  scopeChipText,
  sessionFromRecord,
  toHistoryRows,
} from "../src/ui/session.ts";

test("the live note names each address class", () => {
  assert.equal(classifyInput("").note, null);
  assert.equal(classifyInput("http://127.0.0.1:8080").note, "Detected: loopback address");
  assert.equal(classifyInput("http://192.168.1.10").note, "Detected: private address");
  assert.equal(classifyInput("http://169.254.20.10").note, "Detected: link-local address");
  assert.equal(classifyInput("http://100.64.0.5").note, "Detected: carrier-grade NAT address");
  assert.equal(classifyInput("https://example.com").note?.startsWith("Detected: public hostname"), true);
});

test("the live note marks local names and always-blocked classes", () => {
  const local = classifyInput("http://localhost:3000");
  assert.equal(local.note, "Detected: local hostname");
  assert.equal(local.needsDns, true);

  const metadata = classifyInput("http://169.254.169.254/latest/meta-data");
  assert.equal(metadata.tone, "blocked");
  assert.equal(metadata.className, "cloud metadata address");

  const docs = classifyInput("http://192.0.2.10");
  assert.equal(docs.tone, "blocked");
});

test("the dialog refuses an empty reason", () => {
  const errors = validateScopeDialog({ reason: "   ", authorized: true });
  assert.equal(errors.reason, "Enter a reason. Mapper refuses an empty reason.");
  assert.equal(errors.authorized, undefined);
});

test("the dialog refuses a reason shorter than the minimum", () => {
  const short = "x".repeat(MIN_REASON_LENGTH - 1);
  const errors = validateScopeDialog({ reason: short, authorized: true });
  assert.equal(errors.reason, `Enter at least ${MIN_REASON_LENGTH} characters. You wrote ${short.length}.`);
  assert.equal(isScopeDialogValid({ reason: short, authorized: true }), false);
});

test("the dialog needs the authorization checkbox", () => {
  const errors = validateScopeDialog({ reason: "Home lab, owner authorized.", authorized: false });
  assert.equal(errors.authorized, "Confirm that you have authorization to assess this host.");
});

test("a long reason with the checkbox passes", () => {
  assert.deepEqual(validateScopeDialog({ reason: "Home lab, owner authorized.", authorized: true }), {});
  assert.equal(isScopeDialogValid({ reason: "Home lab, owner authorized.", authorized: true }), true);
});

test("the dialog keeps short sentences and fixed label text", () => {
  assert.equal(normalizeReason("  Home   lab,\n owner authorized.  "), "Home lab, owner authorized.");
  assert.equal(AUTHORIZATION_LABEL, "I have authorization to assess this host.");
  assert.equal(SCOPE_RISK_SENTENCE.includes("written authorization"), true);
});

test("the switch off blocks a private target and names the class", () => {
  const decision = evaluateFormTarget("http://192.168.1.10", { localScope: false });
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, "blocked-local-scope-disabled");
  const message = blockedTargetMessage(decision);
  assert.match(message, /because the address is private/);
  assert.match(message, /Address class: private address\./);
});

test("the switch on allows a private target", () => {
  const decision = evaluateFormTarget("http://192.168.1.10", {
    localScope: true,
    localScopeReason: "Home lab, owner authorized.",
  });
  assert.equal(decision.allowed, true);
  assert.equal(decision.record.localScopeReason, "Home lab, owner authorized.");
});

test("cloud metadata stays blocked with the switch on", () => {
  const decision = evaluateFormTarget("http://169.254.169.254", {
    localScope: true,
    localScopeReason: "Home lab, owner authorized.",
  });
  assert.equal(decision.allowed, false);
  assert.match(blockedTargetMessage(decision), /Address class: cloud metadata address\./);
});

test("the chip says the state in words, not only in colour", () => {
  const off = evaluateFormTarget("https://example.com", { localScope: false }).record;
  const offSession = sessionFromRecord(off, new Date("2026-12-09T10:00:00Z"));
  assert.equal(scopeChipText(offSession), "Local scope off");
  assert.match(scopeChipDetail(offSession), /public addresses only/);

  const on = evaluateFormTarget("http://127.0.0.1", {
    localScope: true,
    localScopeReason: "Local test server, owner authorized.",
  }).record;
  const onSession = sessionFromRecord(on, new Date("2026-12-09T10:05:00Z"));
  assert.equal(scopeChipText(onSession), "Local scope on");
  assert.match(scopeChipDetail(onSession), /Local test server, owner authorized\./);
  assert.equal(onSession.policyVersion, "1.0");
});

test("Scan History keeps a local scope column and starts with the newest row", () => {
  const older = sessionFromRecord(
    evaluateFormTarget("https://example.com", { localScope: false }).record,
    new Date("2026-12-09T09:00:00Z"),
  );
  const newer = sessionFromRecord(
    evaluateFormTarget("http://localhost:3000", {
      localScope: true,
      localScopeReason: "Local dev server, owner authorized.",
    }).record,
    new Date("2026-12-09T11:00:00Z"),
  );

  const rows = toHistoryRows([older, newer]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sessionId, newer.sessionId);
  assert.equal(rows[0].localScope, "Yes");
  assert.equal(rows[0].reason, "Local dev server, owner authorized.");
  assert.equal(rows[1].localScope, "No");
  assert.equal(rows[1].reason, "");
  assert.equal(rows[0].policyVersion, "1.0");
});
