import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { secureFetch } from "../src/core/net/guard.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

test("an injected cookie reaches the app but stays out of decisions", async () => {
  const seen: Array<string | undefined> = [];

  const server = createServer((request, response) => {
    seen.push(request.headers.cookie);
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<!doctype html><title>Authenticated</title><p>ok</p>");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const secret = "session=abc123secret";

  try {
    const result = await secureFetch(`http://127.0.0.1:${port}/account`, {
      ...LAB,
      cookies: [{ name: "session", value: "abc123secret" }],
      headers: { "x-mapper-test": "yes" },
    });

    assert.equal(result.status, 200);
    assert.deepEqual(seen, [secret]);

    const serialised = JSON.stringify(result.checks);
    assert.ok(!serialised.includes("abc123secret"));
    assert.ok(!serialised.includes("session=abc123secret"));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
