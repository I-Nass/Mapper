import test from "node:test";
import assert from "node:assert/strict";

import { createBrowserGuard, type BrowserRoute, type BrowserRouteContext } from "../src/core/net/browserGuard.ts";
import type { AddressResolver } from "../src/core/net/guard.ts";

const LAB = {
  localScope: true,
  localScopeReason: "Home lab server, owner authorized.",
};

function fakeRoute(url: string) {
  const calls = { aborted: [] as Array<string | undefined>, continued: 0 };
  const route: BrowserRoute = {
    request: () => ({ url: () => url }),
    abort: (reason?: string) => {
      calls.aborted.push(reason);
    },
    continue: () => {
      calls.continued += 1;
    },
  };
  return { route, calls };
}

const emptyResolver: AddressResolver = async () => [{ address: "127.0.0.1", family: 4 }];

test("a blocked subresource is aborted and recorded", async () => {
  const guard = createBrowserGuard({ resolver: emptyResolver });
  const { route, calls } = fakeRoute("http://169.254.169.254/latest/meta-data/");

  await guard.handle(route);

  assert.deepEqual(calls.aborted, ["blockedbyclient"]);
  assert.equal(calls.continued, 0);
  assert.equal(guard.blocked.length, 1);
  assert.equal(guard.blocked[0].reason, "blocked-cloud-metadata");
});

test("a private subresource is blocked without the switch", async () => {
  const guard = createBrowserGuard({ resolver: emptyResolver });
  const { route, calls } = fakeRoute("http://192.168.1.10/app.js");

  await guard.handle(route);

  assert.deepEqual(calls.aborted, ["blockedbyclient"]);
  assert.equal(guard.blocked[0].reason, "blocked-local-scope-disabled");
});

test("a local subresource is allowed with the switch on", async () => {
  const guard = createBrowserGuard({ ...LAB, resolver: emptyResolver });
  const { route, calls } = fakeRoute("http://192.168.1.10/app.js");

  await guard.handle(route);

  assert.deepEqual(calls.aborted, []);
  assert.equal(calls.continued, 1);
  assert.equal(guard.blocked.length, 0);
});

test("data and blob URLs pass without a scope check", async () => {
  const guard = createBrowserGuard({});
  const data = fakeRoute("data:image/svg+xml;base64,AAAA");
  const blob = fakeRoute("blob:http://example.com/1234");

  await guard.handle(data.route);
  await guard.handle(blob.route);

  assert.equal(data.calls.continued, 1);
  assert.equal(blob.calls.continued, 1);
  assert.equal(guard.checks.length, 0);
});

test("install routes every request through the guard", async () => {
  let handler: ((route: BrowserRoute) => void) | undefined;
  const pattern: string[] = [];

  const context: BrowserRouteContext = {
    route: (routePattern, routeHandler) => {
      pattern.push(routePattern);
      handler = routeHandler;
    },
  };

  const guard = createBrowserGuard({ resolver: emptyResolver });
  guard.install(context);

  assert.deepEqual(pattern, ["**/*"]);
  assert.ok(handler !== null);

  const { route, calls } = fakeRoute("http://127.0.0.1:3000/");
  if (handler === undefined) {
    throw new Error("guard.install must register a route handler.");
  }
  handler(route);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(calls.aborted, ["blockedbyclient"]);
});

test("one hostname with a private DNS answer blocks in the browser too", async () => {
  const guard = createBrowserGuard({
    resolver: async () => [{ address: "10.0.0.7", family: 4 }],
  });
  const { route, calls } = fakeRoute("http://app.internal/dashboard");

  await guard.handle(route);

  assert.deepEqual(calls.aborted, ["blockedbyclient"]);
  assert.equal(guard.checks[0].reason, "blocked-local-scope-disabled");
});
