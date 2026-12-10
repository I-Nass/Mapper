/**
 * Hardening tests (Section 25.10, Phase 6).
 *
 * The request limit and the size limit are the same with the switch on and
 * off. The DNS test server proves a private answer for a public name blocks.
 * A test app on a private address runs only when the machine allows it.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  GuardError,
  createGuard,
  createRequestLimiter,
  secureFetch,
  type AddressResolver,
} from "../src/core/net/guard.ts";
import { startTestDnsServer, queryDns } from "./fixtures/dnsServer.ts";
import { privateAddressOf, startTestApp } from "./fixtures/testApp.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

test("the request limit is the same with the switch on and off", async () => {
  const app = await startTestApp();

  try {
    for (const options of [{}, LAB]) {
      const guard = createGuard({ ...options, maxRequestsPerMinute: 3 });
      assert.equal(guard.options.maxRequestsPerMinute, 3);

      for (let index = 0; index < 3; index += 1) {
        guard.beginRequest();
      }

      assert.throws(
        () => guard.beginRequest(`${app.base}/`),
        (error: unknown) => {
          assert.ok(error instanceof GuardError);
          assert.equal(error.code, "rate-limited");
          assert.match(error.message, /limit of 3 requests per minute/);
          return true;
        },
      );
    }

    assert.deepEqual(app.hits, [], "the limit needs no request");
  } finally {
    await app.close();
  }
});

test("the request limit stops a real fetch after the allowed count", async () => {
  const app = await startTestApp();

  try {
    // The switch is on, so Mapper may talk to the local test app.
    // One limiter stands for one session across several fetches.
    const limiter = createRequestLimiter(2);
    await assert.rejects(
      (async () => {
        for (let index = 0; index < 3; index += 1) {
          await secureFetch(`${app.base}/dashboard`, { ...LAB, limiter });
        }
      })(),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "rate-limited");
        return true;
      },
    );

    assert.equal(app.hits.length, 2, "the third request stops before the network");
  } finally {
    await app.close();
  }
});

test("the size limit applies with the switch on and has the same value with it off", async () => {
  const app = await startTestApp({ bigBytes: 8192 });

  try {
    await assert.rejects(
      secureFetch(`${app.base}/big`, { ...LAB, maxResponseBytes: 1024 }),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "response-too-large");
        return true;
      },
    );

    assert.equal(
      createGuard({ maxResponseBytes: 1024 }).options.maxResponseBytes,
      createGuard({ ...LAB, maxResponseBytes: 1024 }).options.maxResponseBytes,
    );
  } finally {
    await app.close();
  }
});

test("the switch changes no limit and no time limit", () => {
  const off = createGuard({ maxRedirects: 3, timeoutMs: 900, maxResponseBytes: 2048 });
  const on = createGuard({ ...LAB, maxRedirects: 3, timeoutMs: 900, maxResponseBytes: 2048 });

  for (const key of ["maxRedirects", "timeoutMs", "maxResponseBytes", "maxRequestsPerMinute"] as const) {
    assert.equal(on.options[key], off.options[key], key);
  }
  assert.equal(on.options.localScope, true);
  assert.equal(off.options.localScope, false);
});

test("a bad request limit is refused", () => {
  for (const value of [0, -1, 1.5]) {
    assert.throws(
      () => createGuard({ maxRequestsPerMinute: value }),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "invalid-configuration");
        return true;
      },
    );
  }
});

test("the test DNS server answers a private address for a public name", async () => {
  const dns = await startTestDnsServer([
    { name: "shop.example.com", address: "10.0.0.5" },
    { name: "local.mapper.test", address: "127.0.0.1" },
  ]);

  try {
    assert.equal(await queryDns(dns.port, "shop.example.com"), "10.0.0.5");
    assert.equal(await queryDns(dns.port, "unknown.example.com"), null);
    assert.deepEqual(dns.queries, ["shop.example.com", "unknown.example.com"]);
  } finally {
    await dns.close();
  }
});

test("a real DNS answer with a private address blocks without the switch", async () => {
  const dns = await startTestDnsServer([
    { name: "shop.example.com", address: "10.0.0.5" },
    { name: "metadata.example.com", address: "169.254.169.254" },
  ]);

  const resolver: AddressResolver = async (host) => {
    const address = await queryDns(dns.port, host);
    return address === null ? [] : [{ address, family: 4 }];
  };

  try {
    const privateAnswer = await createGuard({ resolver }).checkUrl("http://shop.example.com/");
    assert.equal(privateAnswer.allowed, false);
    assert.equal(privateAnswer.reason, "blocked-local-scope-disabled");

    const metadataAnswer = await createGuard({ resolver }).checkUrl("http://metadata.example.com/");
    assert.equal(metadataAnswer.allowed, false);
    assert.equal(metadataAnswer.reason, "blocked-cloud-metadata");

    const missing = await createGuard({ resolver }).checkUrl("http://missing.example.com/");
    assert.equal(missing.allowed, false);
    assert.equal(missing.reason, "blocked-unresolvable-host");
  } finally {
    await dns.close();
  }
});

test("the switch lets a local name through the DNS check", async () => {
  const app = await startTestApp();
  const dns = await startTestDnsServer([{ name: "local.mapper.test", address: "127.0.0.1" }]);

  const resolver: AddressResolver = async (host) => {
    const address = await queryDns(dns.port, host);
    return address === null ? [] : [{ address, family: 4 }];
  };

  try {
    await assert.rejects(secureFetch(`http://local.mapper.test:${app.port}/dashboard`, { resolver }));
    assert.deepEqual(app.hits, [], "no request without the switch");

    const result = await secureFetch(`http://local.mapper.test:${app.port}/dashboard`, { ...LAB, resolver });
    assert.equal(result.status, 200);
    assert.deepEqual(app.hits, ["/dashboard"]);
  } finally {
    await dns.close();
    await app.close();
  }
});

test("the test app can serve a private address when the machine allows it", async (context) => {
  const privateAddress = privateAddressOf();

  if (privateAddress === null) {
    context.skip("This machine has no private IPv4 address.");
    return;
  }
  if (process.env.MAPPER_TEST_PRIVATE !== "1") {
    context.skip("Set MAPPER_TEST_PRIVATE=1 to bind the test app to a private address.");
    return;
  }

  const app = await startTestApp({ host: privateAddress });

  try {
    assert.equal(app.host, privateAddress);
    const check = await createGuard(LAB).checkUrl(`${app.base}/dashboard`);
    assert.equal(check.allowed, true);
    assert.equal(check.record.addressClass, "private");

    const result = await secureFetch(`${app.base}/dashboard`, LAB);
    assert.equal(result.status, 200);
  } finally {
    await app.close();
  }
});
