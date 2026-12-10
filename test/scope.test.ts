import test from "node:test";
import assert from "node:assert/strict";

import { classifyAddress, parseIPv4, parseIPv6 } from "../src/core/scope/address.ts";
import { parseTarget } from "../src/core/scope/target.ts";
import {
  SCOPE_POLICY_VERSION,
  evaluateResolvedAddress,
  evaluateTarget,
  isLocalHostname,
} from "../src/core/scope/policy.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

test("IPv4 parser accepts normal and rejects malformed text", () => {
  assert.equal(parseIPv4("192.168.1.1"), 3232235777);
  assert.equal(parseIPv4("0.0.0.0"), 0);
  assert.equal(parseIPv4("255.255.255.255"), 4294967295);
  assert.equal(parseIPv4("192.168.1"), null);
  assert.equal(parseIPv4("192.168.1.256"), null);
  assert.equal(parseIPv4("192.168.01.1"), null);
  assert.equal(parseIPv4("192.168.1.a"), null);
});

test("IPv6 parser accepts compressed, mapped and invalid forms", () => {
  assert.deepEqual(parseIPv6("::1"), [0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(parseIPv6("::"), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(parseIPv6("[fe80::1]"), [0xfe80, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(parseIPv6("::ffff:192.168.1.5"), [0, 0, 0, 0, 0, 0xffff, 0xc0a8, 0x0105]);
  assert.equal(parseIPv6("2001:db8::1::2"), null);
  assert.equal(parseIPv6("2001:db8::zz"), null);
  assert.equal(parseIPv6("1:2:3:4:5:6:7:8:9"), null);
});

test("IPv4 classes match Section 25.3", () => {
  const cases: Array<[string, string]> = [
    ["8.8.8.8", "public"],
    ["1.1.1.1", "public"],
    ["172.32.0.1", "public"],
    ["10.1.2.3", "private"],
    ["172.16.0.5", "private"],
    ["172.31.255.254", "private"],
    ["192.168.1.1", "private"],
    ["127.0.0.1", "loopback"],
    ["127.10.20.30", "loopback"],
    ["169.254.1.1", "link-local"],
    ["169.254.169.254", "cloud-metadata"],
    ["169.254.170.2", "cloud-metadata"],
    ["100.64.0.1", "carrier-grade-nat"],
    ["100.127.255.255", "carrier-grade-nat"],
    ["192.0.2.10", "documentation"],
    ["198.51.100.7", "documentation"],
    ["203.0.113.7", "documentation"],
    ["224.0.0.1", "multicast"],
    ["239.255.255.250", "multicast"],
    ["240.0.0.1", "reserved"],
    ["0.0.0.0", "unspecified"],
    ["0.1.2.3", "unspecified"],
    ["192.0.0.8", "reserved"],
    ["198.18.0.1", "reserved"],
  ];

  for (const [address, expected] of cases) {
    assert.equal(classifyAddress(address), expected, address);
  }
});

test("IPv6 classes match Section 25.3", () => {
  const cases: Array<[string, string]> = [
    ["2606:4700::1111", "public"],
    ["::1", "loopback"],
    ["::", "unspecified"],
    ["fe80::1", "link-local"],
    ["fd12:3456::1", "private"],
    ["fc00::1", "private"],
    ["ff02::1", "multicast"],
    ["2001:db8::1", "documentation"],
    ["2002::1", "reserved"],
    ["100::1", "reserved"],
    ["fd00:ec2::254", "cloud-metadata"],
    ["::ffff:192.168.1.5", "private"],
    ["::ffff:127.0.0.1", "loopback"],
    ["::ffff:169.254.169.254", "cloud-metadata"],
    ["64:ff9b::10.0.0.1", "private"],
    ["64:ff9b::8.8.8.8", "public"],
  ];

  for (const [address, expected] of cases) {
    assert.equal(classifyAddress(address), expected, address);
  }
});

test("classifyAddress separates names from addresses", () => {
  assert.equal(classifyAddress("example.com"), "hostname");
  assert.equal(classifyAddress("localhost"), "hostname");
  assert.equal(classifyAddress("::zz"), "invalid");
});

test("parseTarget normalises input", () => {
  const publicTarget = parseTarget("example.com");
  assert.equal(publicTarget.ok, true);
  if (publicTarget.ok) {
    assert.equal(publicTarget.target.scheme, "https");
    assert.equal(publicTarget.target.port, 443);
    assert.equal(publicTarget.target.host, "example.com");
    assert.equal(publicTarget.target.hostKind, "hostname");
    assert.equal(publicTarget.target.schemeAssumed, true);
    assert.ok(publicTarget.target.warnings.some((warning) => warning.includes("https was assumed")));
  }

  const portTarget = parseTarget("http://192.168.1.10:8080/app");
  assert.equal(portTarget.ok, true);
  if (portTarget.ok) {
    assert.equal(portTarget.target.port, 8080);
    assert.equal(portTarget.target.host, "192.168.1.10");
    assert.equal(portTarget.target.hostKind, "ipv4");
    assert.equal(portTarget.target.addressClass, "private");
    assert.equal(portTarget.target.scheme, "http");
  }

  const ipv6Target = parseTarget("http://[::1]:3000/");
  assert.equal(ipv6Target.ok, true);
  if (ipv6Target.ok) {
    assert.equal(ipv6Target.target.host, "::1");
    assert.equal(ipv6Target.target.hostKind, "ipv6");
    assert.equal(ipv6Target.target.port, 3000);
  }

  const dotted = parseTarget("HTTPS://Example.COM./Path");
  assert.equal(dotted.ok, true);
  if (dotted.ok) {
    assert.equal(dotted.target.host, "example.com");
    assert.equal(dotted.target.scheme, "https");
  }

  const withCredentials = parseTarget("https://user:secret@example.com/");
  assert.equal(withCredentials.ok, true);
  if (withCredentials.ok) {
    assert.equal(withCredentials.target.url.includes("secret"), false);
    assert.ok(withCredentials.target.warnings.some((warning) => warning.includes("Credentials")));
  }
});

test("parseTarget rejects bad input", () => {
  const empty = parseTarget("");
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.equal(empty.reason, "empty-target");
  }

  const ftp = parseTarget("ftp://example.com");
  assert.equal(ftp.ok, false);
  if (!ftp.ok) {
    assert.equal(ftp.reason, "unsupported-scheme");
  }

  const file = parseTarget("file:///etc/passwd");
  assert.equal(file.ok, false);

  const broken = parseTarget("http://");
  assert.equal(broken.ok, false);
});

test("public targets are allowed without the switch", () => {
  const decision = evaluateTarget("https://example.com");
  assert.equal(decision.allowed, true);
  assert.equal(decision.reason, "allowed-pending-dns");
  assert.equal(decision.dnsValidationRequired, true);

  const literal = evaluateTarget("https://8.8.8.8/");
  assert.equal(literal.allowed, true);
  assert.equal(literal.reason, "allowed-public");
  assert.equal(literal.dnsValidationRequired, false);
});

test("private targets need the switch", () => {
  for (const target of ["http://192.168.1.10:8080/", "http://10.0.0.5/", "http://127.0.0.1:3000/", "http://[::1]:5173/"]) {
    const blocked = evaluateTarget(target);
    assert.equal(blocked.allowed, false, target);
    assert.equal(blocked.reason, "blocked-local-scope-disabled", target);
    assert.ok(blocked.message.includes("private"), target);

    const allowed = evaluateTarget(target, LAB);
    assert.equal(allowed.allowed, true, target);
    assert.equal(allowed.reason, "allowed-local-scope", target);
  }
});

test("local hostnames need the switch", () => {
  for (const host of ["localhost", "app.localhost", "nas.local", "db.internal", "printer.home.arpa", "pi.lan"]) {
    assert.equal(isLocalHostname(host), true, host);
  }
  assert.equal(isLocalHostname("example.com"), false);
  assert.equal(isLocalHostname("notlocalhost.com"), false);

  assert.equal(evaluateTarget("http://localhost:5173").allowed, false);
  assert.equal(evaluateTarget("http://localhost:5173", LAB).allowed, true);
  assert.equal(evaluateTarget("http://localhost:5173", LAB).reason, "allowed-local-scope");
});

test("cloud metadata stays blocked with the switch on", () => {
  const targets = [
    "http://169.254.169.254/latest/meta-data/",
    "http://[::ffff:169.254.169.254]/",
    "http://[fd00:ec2::254]/",
    "http://169.254.170.2/v2/credentials",
  ];

  for (const target of targets) {
    const decision = evaluateTarget(target, LAB);
    assert.equal(decision.allowed, false, target);
    assert.equal(decision.reason, "blocked-cloud-metadata", target);
  }
});

test("documentation, reserved, multicast and unspecified addresses stay blocked", () => {
  const cases: Array<[string, string]> = [
    ["http://192.0.2.1/", "blocked-documentation-address"],
    ["http://198.51.100.5/", "blocked-documentation-address"],
    ["http://203.0.113.9/", "blocked-documentation-address"],
    ["http://[2001:db8::1]/", "blocked-documentation-address"],
    ["http://198.18.1.1/", "blocked-reserved-address"],
    ["http://240.0.0.1/", "blocked-reserved-address"],
    ["http://224.0.0.1/", "blocked-multicast-address"],
    ["http://0.0.0.0/", "blocked-unspecified-address"],
  ];

  for (const [target, reason] of cases) {
    const decision = evaluateTarget(target, LAB);
    assert.equal(decision.allowed, false, target);
    assert.equal(decision.reason, reason, target);
  }
});

test("URL tricks cannot hide a private address", () => {
  // Integer form of 127.0.0.1.
  const integerHost = evaluateTarget("http://2130706433/", LAB);
  assert.equal(integerHost.allowed, true);
  assert.equal(integerHost.addressClass, "loopback");

  const integerBlocked = evaluateTarget("http://2130706433/");
  assert.equal(integerBlocked.allowed, false);
  assert.equal(integerBlocked.reason, "blocked-local-scope-disabled");

  // Trailing dot and uppercase.
  const dotted = evaluateTarget("http://LOCALHOST./", {});
  assert.equal(dotted.allowed, false);
  assert.equal(dotted.reason, "blocked-local-scope-disabled");

  // NAT64 wrapper around a private IPv4 address.
  const nat64 = evaluateTarget("http://[64:ff9b::192.168.1.5]/");
  assert.equal(nat64.allowed, false);
  assert.equal(nat64.reason, "blocked-local-scope-disabled");
  assert.equal(nat64.addressClass, "private");
});

test("a blocked target records the decision", () => {
  const decision = evaluateTarget("http://192.168.1.10/", {}, new Date("2026-12-09T12:00:00.000Z"));

  assert.equal(decision.record.decision, "blocked");
  assert.equal(decision.record.reason, "blocked-local-scope-disabled");
  assert.equal(decision.record.policyVersion, SCOPE_POLICY_VERSION);
  assert.equal(decision.record.addressClass, "private");
  assert.equal(decision.record.localScopeEnabled, false);
  assert.equal(decision.record.localScopeReason, null);
  assert.equal(decision.record.host, "192.168.1.10");
  assert.equal(decision.record.normalizedUrl, "http://192.168.1.10/");
  assert.equal(decision.record.evaluatedAt, "2026-12-09T12:00:00.000Z");
});

test("an allowed local target records the switch and the reason", () => {
  const decision = evaluateTarget("http://192.168.1.10:8080/dashboard", LAB, new Date("2026-12-09T12:00:00.000Z"));

  assert.equal(decision.allowed, true);
  assert.equal(decision.record.decision, "allowed");
  assert.equal(decision.record.localScopeEnabled, true);
  assert.equal(decision.record.localScopeReason, "Home lab server, owner authorized.");
  assert.equal(decision.record.policyVersion, SCOPE_POLICY_VERSION);
});

test("the switch without a reason is recorded with a warning", () => {
  const decision = evaluateTarget("http://10.0.0.10/", { localScope: true });
  assert.equal(decision.allowed, true);
  assert.equal(decision.record.localScopeReason, null);
  assert.ok(decision.warnings.some((warning) => warning.includes("no recorded reason")));
});

test("a failed target parse records a blocked decision", () => {
  const decision = evaluateTarget("ftp://example.com");
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, "blocked-unsupported-scheme");
  assert.equal(decision.record.normalizedUrl, null);
  assert.equal(decision.record.host, null);

  const empty = evaluateTarget("");
  assert.equal(empty.reason, "blocked-invalid-target");
});

test("the resolver check blocks private answers without the switch", () => {
  assert.equal(evaluateResolvedAddress("192.168.1.10"), "blocked-local-scope-disabled");
  assert.equal(evaluateResolvedAddress("192.168.1.10", LAB), "allowed-local-scope");
  assert.equal(evaluateResolvedAddress("10.0.0.1", { localScope: true }), "allowed-local-scope");
  assert.equal(evaluateResolvedAddress("169.254.169.254", LAB), "blocked-cloud-metadata");
  assert.equal(evaluateResolvedAddress("93.184.216.34"), "allowed-public");
  assert.equal(evaluateResolvedAddress("fe80::1", {}), "blocked-local-scope-disabled");
});
