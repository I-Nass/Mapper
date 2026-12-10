import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { GuardError } from "../src/core/net/guard.ts";
import { isPlaywrightAvailable, renderGuarded } from "../src/core/net/playwrightAdapter.ts";

test("isPlaywrightAvailable returns a boolean and does not throw", async () => {
  const available = await isPlaywrightAvailable();
  assert.equal(typeof available, "boolean");
});

test("renderGuarded reports a typed error when Playwright is absent", async (context) => {
  if (await isPlaywrightAvailable()) {
    context.skip("Playwright is installed in this environment.");
    return;
  }

  await assert.rejects(
    renderGuarded("http://127.0.0.1:1/"),
    (error: unknown) => {
      assert.ok(error instanceof GuardError);
      assert.equal(error.code, "invalid-configuration");
      assert.match(error.message, /Playwright is not installed/);
      return true;
    },
  );
});

test("a real page blocks an off-scope image", async (context) => {
  if (process.env.MAPPER_PLAYWRIGHT !== "1") {
    context.skip("Set MAPPER_PLAYWRIGHT=1 to run the real Playwright test.");
    return;
  }
  if (!(await isPlaywrightAvailable())) {
    context.skip("Playwright is not installed.");
    return;
  }

  const hits: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    hits.push(path);

    if (path === "/off-scope.png") {
      response.writeHead(200, { "content-type": "image/png" });
      response.end("not-a-real-image");
      return;
    }

    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      "<!doctype html><html><body><h1>Mapper</h1><img src=\"http://169.254.169.254/latest/meta-data/\"></body></html>",
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  try {
    const result = await renderGuarded(`http://127.0.0.1:${port}/`, {
      localScope: true,
      localScopeReason: "Home lab server, owner authorized.",
    });

    assert.equal(result.status, 200);
    assert.ok(result.html.includes("Mapper"));
    assert.ok(result.blocked.some((entry) => entry.reason === "blocked-cloud-metadata"));
    assert.ok(!hits.includes("/off-scope.png"));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
