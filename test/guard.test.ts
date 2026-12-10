import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { GuardError, createGuard, secureFetch, type AddressResolver } from "../src/core/net/guard.ts";

const LAB = {
  localScope: true,
  localScopeReason: "Home lab server, owner authorized.",
};

interface TestServer {
  base: string;
  hits: string[];
  close: () => Promise<void>;
}

async function startServer(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<TestServer> {
  const hits: string[] = [];
  const server = createServer((request, response) => {
    hits.push(request.url ?? "/");
    handler(request, response);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address() as AddressInfo;

  return {
    base: `http://127.0.0.1:${address.port}`,
    hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function resolverFor(answer: string | string[], onCall?: () => void): AddressResolver {
  const list = Array.isArray(answer) ? answer : [answer];
  return async () => {
    onCall?.();
    return list.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  };
}

test("a private target is blocked before any connection", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<html>ok</html>");
  });

  try {
    await assert.rejects(
      secureFetch(`${server.base}/`),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "blocked");
        assert.equal(error.check?.reason, "blocked-local-scope-disabled");
        return true;
      },
    );
    assert.equal(server.hits.length, 0, "the server must not see a request");
  } finally {
    await server.close();
  }
});

test("a local target works with the switch on and records the decision", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<html><body>dashboard</body></html>");
  });

  try {
    const result = await secureFetch(`${server.base}/dashboard`, LAB);

    assert.equal(result.status, 200);
    assert.ok(result.body.includes("dashboard"));
    assert.equal(result.redirects.length, 0);
    assert.equal(result.checks.length, 1);
    assert.equal(result.checks[0].record.localScopeEnabled, true);
    assert.equal(result.checks[0].record.localScopeReason, "Home lab server, owner authorized.");
    assert.equal(server.hits[0], "/dashboard");
  } finally {
    await server.close();
  }
});

test("Mapper follows a redirect inside the scope", async () => {
  const server = await startServer((request, response) => {
    if (request.url === "/start") {
      response.writeHead(302, { location: "/end" });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<html><body>final page</body></html>");
  });

  try {
    const result = await secureFetch(`${server.base}/start`, LAB);

    assert.equal(result.status, 200);
    assert.ok(result.body.includes("final page"));
    assert.deepEqual(result.redirects, [`${server.base}/end`]);
    assert.equal(result.checks.length, 2);
  } finally {
    await server.close();
  }
});

test("a redirect to a cloud metadata address is blocked", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
    response.end();
  });

  try {
    await assert.rejects(
      secureFetch(`${server.base}/`, LAB),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "blocked");
        assert.equal(error.check?.reason, "blocked-cloud-metadata");
        assert.equal(error.url, "http://169.254.169.254/latest/meta-data/");
        return true;
      },
    );
  } finally {
    await server.close();
  }
});

test("Mapper stops after the redirect limit", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(302, { location: "/loop" });
    response.end();
  });

  try {
    await assert.rejects(
      secureFetch(`${server.base}/loop`, { ...LAB, maxRedirects: 2 }),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "too-many-redirects");
        return true;
      },
    );
  } finally {
    await server.close();
  }
});

test("a hostname that resolves to a private address is blocked", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(200);
    response.end("should not load");
  });

  const port = new URL(server.base).port;
  let calls = 0;

  try {
    await assert.rejects(
      secureFetch(`http://internal.test:${port}/`, {
        localScope: false,
        resolver: resolverFor("192.168.1.10", () => {
          calls += 1;
        }),
      }),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "blocked");
        assert.equal(error.check?.reason, "blocked-local-scope-disabled");
        return true;
      },
    );
    assert.equal(calls, 1);
    assert.equal(server.hits.length, 0, "the server must not see a request");
  } finally {
    await server.close();
  }
});

test("one private address in a mixed answer blocks the host", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(200);
    response.end("should not load");
  });

  const port = new URL(server.base).port;

  try {
    await assert.rejects(
      secureFetch(`http://mixed.test:${port}/`, {
        localScope: false,
        resolver: resolverFor(["93.184.216.34", "192.168.1.10"]),
      }),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.check?.reason, "blocked-local-scope-disabled");
        return true;
      },
    );
    assert.equal(server.hits.length, 0);
  } finally {
    await server.close();
  }
});

test("Mapper connects to the checked address and resolves once", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<html><body>pinned</body></html>");
  });

  const port = new URL(server.base).port;
  let calls = 0;

  try {
    const result = await secureFetch(`http://rebind.test:${port}/`, {
      ...LAB,
      resolver: async () => {
        calls += 1;
        // A rebinding name: a public address first, a private address later.
        return calls === 1
          ? [{ address: "127.0.0.1", family: 4 }]
          : [{ address: "10.0.0.9", family: 4 }];
      },
    });

    assert.equal(result.status, 200);
    assert.equal(calls, 1, "Mapper must resolve one time per hop");
    assert.deepEqual(result.checks[0].addresses, ["127.0.0.1"]);
  } finally {
    await server.close();
  }
});

test("an empty or failed DNS answer sends no request", async () => {
  await assert.rejects(
    secureFetch("http://nothing.test/", {
      localScope: false,
      resolver: async () => [],
    }),
    (error: unknown) => {
      assert.ok(error instanceof GuardError);
      assert.equal(error.check?.reason, "blocked-unresolvable-host");
      return true;
    },
  );

  await assert.rejects(
    secureFetch("http://broken.test/", {
      localScope: false,
      resolver: async () => {
        throw new Error("getaddrinfo ENOTFOUND");
      },
    }),
    (error: unknown) => {
      assert.ok(error instanceof GuardError);
      assert.equal(error.check?.reason, "blocked-unresolvable-host");
      return true;
    },
  );
});

test("the response size limit stops the read", async () => {
  const server = await startServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("x".repeat(4096));
  });

  try {
    await assert.rejects(
      secureFetch(`${server.base}/big`, { ...LAB, maxResponseBytes: 512 }),
      (error: unknown) => {
        assert.ok(error instanceof GuardError);
        assert.equal(error.code, "response-too-large");
        return true;
      },
    );
  } finally {
    await server.close();
  }
});

test("an unsupported scheme is blocked", async () => {
  await assert.rejects(
    secureFetch("ftp://example.com/file"),
    (error: unknown) => {
      assert.ok(error instanceof GuardError);
      assert.equal(error.code, "blocked");
      assert.equal(error.check?.reason, "blocked-unsupported-scheme");
      return true;
    },
  );
});

test("self-signed certificates need the switch and are recorded", () => {
  assert.throws(
    () => createGuard({ allowSelfSignedCertificates: true }),
    (error: unknown) => {
      assert.ok(error instanceof GuardError);
      assert.equal(error.code, "invalid-configuration");
      return true;
    },
  );

  const guard = createGuard({ ...LAB, allowSelfSignedCertificates: true });
  assert.equal(guard.options.allowSelfSignedCertificates, true);
  assert.equal(guard.options.localScope, true);

  const strict = createGuard();
  assert.equal(strict.options.allowSelfSignedCertificates, false);
  assert.equal(strict.options.maxRedirects, 5);
});

test("the guard records a public target without the switch", async () => {
  const guard = createGuard({ resolver: resolverFor("93.184.216.34") });
  const check = await guard.checkUrl("https://example.com");

  assert.equal(check.allowed, true);
  assert.equal(check.record.localScopeEnabled, false);
  assert.equal(check.dnsValidationRequired, true);
  assert.deepEqual(check.addresses, ["93.184.216.34"]);
});
