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

function fakeWebSocket(url: string) {
  const calls: Array<{ code?: number; reason?: string } | undefined> = [];
  return {
    route: {
      url: () => url,
      close: (options?: { code?: number; reason?: string }) => {
        calls.push(options);
      },
    },
    calls,
  };
}

test("a WebSocket to a private host is closed with code 1008", async () => {
  const guard = createBrowserGuard({ resolver: emptyResolver });
  const { route, calls } = fakeWebSocket("ws://192.168.1.10/socket");

  await guard.handleWebSocket(route);

  assert.deepEqual(calls, [{ code: 1008, reason: "blockedbyclient" }]);
  assert.equal(guard.blocked[0].reason, "blocked-local-scope-disabled");
});

test("a WebSocket to a cloud metadata address is closed in every mode", async () => {
  const guard = createBrowserGuard({ ...LAB, resolver: emptyResolver });
  const { route, calls } = fakeWebSocket("wss://169.254.169.254/socket");

  await guard.handleWebSocket(route);

  assert.deepEqual(calls, [{ code: 1008, reason: "blockedbyclient" }]);
  assert.equal(guard.blocked[0].reason, "blocked-cloud-metadata");
});

test("a public WebSocket stays open", async () => {
  const guard = createBrowserGuard({
    resolver: async () => [{ address: "93.184.216.34", family: 4 }],
  });
  const { route, calls } = fakeWebSocket("wss://example.com/socket");

  await guard.handleWebSocket(route);

  assert.deepEqual(calls, []);
  assert.equal(guard.checks.length, 1);
  assert.equal(guard.checks[0].allowed, true);
});

test("installWebSockets routes every WebSocket through the guard", async () => {
  let handler: ((route: ReturnType<typeof fakeWebSocket>["route"]) => void) | undefined;
  const patterns: string[] = [];

  const context = {
    routeWebSocket: (pattern: string, routeHandler: (route: ReturnType<typeof fakeWebSocket>["route"]) => void) => {
      patterns.push(pattern);
      handler = routeHandler;
    },
  };

  const guard = createBrowserGuard({ resolver: emptyResolver });
  guard.installWebSockets(context);
  assert.deepEqual(patterns, ["**/*"]);

  const { route, calls } = fakeWebSocket("ws://127.0.0.1/socket");
  handler?.(route);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(calls, [{ code: 1008, reason: "blockedbyclient" }]);
});

test("a service-worker request is aborted", async () => {
  const guard = createBrowserGuard({ resolver: emptyResolver });
  const route: BrowserRoute = {
    request: () => ({
      url: () => "http://127.0.0.1:3000/sw.js",
      resourceType: () => "serviceworker",
    }),
    abort: () => undefined,
    continue: () => undefined,
  };
  const calls: string[] = [];
  route.abort = (reason?: string) => {
    calls.push(reason ?? "");
  };

  await guard.handle(route);

  assert.deepEqual(calls, ["blockedbyclient"]);
  assert.equal(guard.blocked[0].reason, "blocked-service-worker");
});

test("blockServiceWorkers aborts only service-worker traffic", async () => {
  let handler: ((route: BrowserRoute) => void) | undefined;
  const context: BrowserRouteContext = {
    route: (_pattern, routeHandler) => {
      handler = routeHandler;
    },
  };

  const guard = createBrowserGuard({});
  guard.blockServiceWorkers(context);

  const serviceWorkerCalls: string[] = [];
  const serviceWorker: BrowserRoute = {
    request: () => ({
      url: () => "http://127.0.0.1:3000/sw.js",
      serviceWorker: () => ({}),
    }),
    abort: (reason?: string) => {
      serviceWorkerCalls.push(reason ?? "");
    },
    continue: () => undefined,
  };

  let continued = 0;
  const normal: BrowserRoute = {
    request: () => ({ url: () => "http://example.com/" }),
    abort: () => undefined,
    continue: () => {
      continued += 1;
    },
  };

  handler?.(serviceWorker);
  handler?.(normal);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(serviceWorkerCalls, ["blockedbyclient"]);
  assert.equal(continued, 1);
  assert.equal(guard.blocked[0].reason, "blocked-service-worker");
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
