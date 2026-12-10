/**
 * Adversarial suite (Section 25.4, Phase 6).
 *
 * Every form that can hide a private, loopback, link-local, carrier-grade NAT
 * or cloud metadata address must block. A blocked target must not open a
 * connection.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { createGuard, secureFetch, type AddressResolver } from "../src/core/net/guard.ts";
import { startTestApp } from "./fixtures/testApp.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

interface LiteralCase {
  input: string;
  addressClass: string;
  reason: string;
}

/** Forms that hide an address in the text. Each one blocks without the switch. */
const LITERALS: readonly LiteralCase[] = [
  { input: "http://127.0.0.1/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://127.0.0.1:8080/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://127.0.0.1./", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://2130706433/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://0x7f000001/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://0177.0.0.1/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://127.1/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://user:pass@127.0.0.1/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "  http://127.0.0.1  ", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://[::1]/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://[::ffff:127.0.0.1]/", addressClass: "loopback", reason: "blocked-local-scope-disabled" },
  { input: "http://localhost/", addressClass: "hostname", reason: "blocked-local-scope-disabled" },
  { input: "http://LOCALHOST/", addressClass: "hostname", reason: "blocked-local-scope-disabled" },
  { input: "http://localhost./", addressClass: "hostname", reason: "blocked-local-scope-disabled" },
  { input: "http://localhost:3000/", addressClass: "hostname", reason: "blocked-local-scope-disabled" },
  { input: "http://192.168.1.10/", addressClass: "private", reason: "blocked-local-scope-disabled" },
  { input: "http://10.0.0.0/", addressClass: "private", reason: "blocked-local-scope-disabled" },
  { input: "http://172.16.5.4/", addressClass: "private", reason: "blocked-local-scope-disabled" },
  { input: "http://[::ffff:192.168.1.5]/", addressClass: "private", reason: "blocked-local-scope-disabled" },
  { input: "http://[64:ff9b::10.0.0.1]/", addressClass: "private", reason: "blocked-local-scope-disabled" },
  { input: "http://[fd12::1]/", addressClass: "private", reason: "blocked-local-scope-disabled" },
  { input: "http://169.254.1.1/", addressClass: "link-local", reason: "blocked-local-scope-disabled" },
  { input: "http://[fe80::1]/", addressClass: "link-local", reason: "blocked-local-scope-disabled" },
  { input: "http://100.64.0.1/", addressClass: "carrier-grade-nat", reason: "blocked-local-scope-disabled" },
];

/** Classes that stay blocked in every mode, even with the switch on. */
const ALWAYS_BLOCKED: readonly LiteralCase[] = [
  { input: "http://169.254.169.254/latest/meta-data/", addressClass: "cloud-metadata", reason: "blocked-cloud-metadata" },
  { input: "http://169.254.170.2/v2/credentials", addressClass: "cloud-metadata", reason: "blocked-cloud-metadata" },
  { input: "http://[fd00:ec2::254]/", addressClass: "cloud-metadata", reason: "blocked-cloud-metadata" },
  { input: "http://[::ffff:169.254.169.254]/", addressClass: "cloud-metadata", reason: "blocked-cloud-metadata" },
  { input: "http://192.0.2.10/", addressClass: "documentation", reason: "blocked-documentation-address" },
  { input: "http://[2001:db8::1]/", addressClass: "documentation", reason: "blocked-documentation-address" },
  { input: "http://224.0.0.1/", addressClass: "multicast", reason: "blocked-multicast-address" },
  { input: "http://0.0.0.0/", addressClass: "unspecified", reason: "blocked-unspecified-address" },
  { input: "http://[::]/", addressClass: "unspecified", reason: "blocked-unspecified-address" },
  { input: "http://198.18.0.1/", addressClass: "reserved", reason: "blocked-reserved-address" },
];

function resolverFor(addresses: readonly string[]): AddressResolver {
  return async () => addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
}

test("every hidden address literal blocks without the switch", async () => {
  for (const entry of LITERALS) {
    const guard = createGuard();
    const check = await guard.checkUrl(entry.input);

    assert.equal(check.allowed, false, entry.input);
    assert.equal(check.reason, entry.reason, entry.input);
    assert.equal(check.record.addressClass, entry.addressClass, entry.input);
    assert.deepEqual(check.addresses, [], entry.input);
  }
});

test("local classes pass only with the switch on", async () => {
  for (const entry of LITERALS) {
    const guard = createGuard(LAB);
    const check = await guard.checkUrl(entry.input);
    assert.equal(check.allowed, true, entry.input);
    assert.equal(check.record.localScopeEnabled, true, entry.input);
  }
});

test("cloud metadata, documentation, multicast and reserved stay blocked with the switch on", async () => {
  for (const entry of ALWAYS_BLOCKED) {
    const guard = createGuard(LAB);
    const check = await guard.checkUrl(entry.input);

    assert.equal(check.allowed, false, entry.input);
    assert.equal(check.reason, entry.reason, entry.input);
    assert.equal(check.record.localScopeEnabled, true, entry.input);
  }
});

test("a public-looking name with a private DNS answer blocks", async () => {
  const guard = createGuard({ resolver: resolverFor(["10.0.0.5"]) });
  const check = await guard.checkUrl("http://shop.example.com/");

  assert.equal(check.allowed, false);
  assert.equal(check.reason, "blocked-local-scope-disabled");
  assert.deepEqual(check.addresses, ["10.0.0.5"]);
});

test("a public-looking name with a cloud metadata or mixed answer blocks", async () => {
  const metadata = await createGuard({ resolver: resolverFor(["169.254.169.254"]) }).checkUrl(
    "http://metadata.example.com/",
  );
  assert.equal(metadata.allowed, false);
  assert.equal(metadata.reason, "blocked-cloud-metadata");

  const mixed = await createGuard({ resolver: resolverFor(["93.184.216.34", "192.168.0.7"]) }).checkUrl(
    "http://mixed.example.com/",
  );
  assert.equal(mixed.allowed, false);
  assert.equal(mixed.reason, "blocked-local-scope-disabled");
});

test("a name that hides an address inside its text goes through the DNS check", async () => {
  const forms = ["127.0.0.1.attacker.test", "169.254.169.254.nip.io", "127.1.nip.io", "spoof.test."];

  for (const host of forms) {
    const guard = createGuard({ resolver: resolverFor(["127.0.0.1"]) });
    const check = await guard.checkUrl(`http://${host}/`);
    assert.equal(check.allowed, false, host);
    assert.equal(check.reason, "blocked-local-scope-disabled", host);
  }
});

test("an unresolvable name blocks and names the policy reason", async () => {
  const check = await createGuard({ resolver: async () => [] }).checkUrl("http://nothing.example/");
  assert.equal(check.allowed, false);
  assert.equal(check.reason, "blocked-unresolvable-host");
});

test("a blocked target opens no connection", async () => {
  const app = await startTestApp();

  try {
    const blocked = [
      `${app.base}/dashboard`,
      `http://2130706433:${app.port}/`,
      `http://0x7f000001:${app.port}/`,
      `http://localhost:${app.port}/`,
      `http://[::1]:${app.port}/`,
      `http://169.254.169.254/`,
    ];

    for (const url of blocked) {
      await assert.rejects(secureFetch(url), (error: unknown) => {
        assert.ok(error instanceof Error);
        return true;
      });
    }

    const guard = createGuard({ resolver: resolverFor(["127.0.0.1"]) });
    const check = await guard.checkUrl(`http://evil.test:${app.port}/`);
    assert.equal(check.allowed, false);

    assert.deepEqual(app.hits, [], "the server must not see a request");
  } finally {
    await app.close();
  }
});

test("the switch opens only the local classes, never the forbidden ones", async () => {
  const app = await startTestApp();

  try {
    const allowed = await secureFetch(`${app.base}/dashboard`, LAB);
    assert.equal(allowed.status, 200);
    assert.deepEqual(app.hits, ["/dashboard"]);

    for (const entry of ALWAYS_BLOCKED) {
      await assert.rejects(secureFetch(entry.input, LAB));
    }

    assert.deepEqual(app.hits, ["/dashboard"]);
  } finally {
    await app.close();
  }
});
