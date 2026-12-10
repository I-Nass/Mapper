/**
 * Local test application (Section 25.10, Phase 6).
 *
 * A small HTTP server with known pages. A test can bind it to 127.0.0.1 or to
 * a private address, then check what the guard lets through.
 *
 * It binds to a host that the test names. It never binds to 0.0.0.0.
 */

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";

export interface TestApp {
  base: string;
  host: string;
  port: number;
  /** Request paths in order. A blocked request must not add a row. */
  hits: string[];
  close: () => Promise<void>;
}

export interface TestAppOptions {
  /** Default is 127.0.0.1. */
  host?: string;
  /** Size of the /big page. Default 2 MB. */
  bigBytes?: number;
}

export async function startTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const host = options.host ?? "127.0.0.1";
  const bigBytes = options.bigBytes ?? 2_000_000;
  const hits: string[] = [];

  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    hits.push(path);

    if (path === "/big") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("x".repeat(bigBytes));
      return;
    }

    if (path.startsWith("/redirect")) {
      const target = new URL(path, `http://${host}`).searchParams.get("to") ?? "/";
      response.writeHead(302, { location: target });
      response.end();
      return;
    }

    if (path === "/dashboard") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><html><body><h1>Dashboard</h1></body></html>");
      return;
    }

    response.writeHead(200, { "content-type": "text/html" });
    response.end("<!doctype html><html><body><h1>Mapper test app</h1></body></html>");
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://${host}:${port}`,
    host,
    port,
    hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** A private IPv4 address of this machine, or null when there is none. */
export function privateAddressOf(): string | null {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) {
        continue;
      }
      const [first, second] = entry.address.split(".").map(Number);
      if (first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168)) {
        return entry.address;
      }
    }
  }
  return null;
}
