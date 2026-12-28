import assert from "node:assert/strict";
import test from "node:test";

import { isSubdomainOf, normalizeReconDomain, runDomainRecon } from "../src/core/domain/recon.ts";

test("domain recon normalizes and validates a public fully qualified domain", () => {
  assert.equal(normalizeReconDomain("Example.ORG."), "example.org");
  assert.throws(() => normalizeReconDomain("http://example.org/path"), /bare public domain/);
  assert.throws(() => normalizeReconDomain("127.0.0.1"), /not an IP address/);
  assert.throws(() => normalizeReconDomain("app.local"), /public domain/);
  assert.equal(isSubdomainOf("api.example.org", "example.org"), true);
  assert.equal(isSubdomainOf("example.org.attacker.net", "example.org"), false);
});

test("domain recon bounds CT names, enforces the domain suffix, and records DNS evidence", async () => {
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === "data.iana.org") return new Response(JSON.stringify({ services: [[ ["org"], ["https://rdap.example/" ] ]] }), { status: 200 });
    if (url.hostname === "rdap.example") return new Response(JSON.stringify({ ldhName: "EXAMPLE.ORG", status: ["active"], events: [{ eventAction: "registration", eventDate: "2020-01-01" }], nameservers: [{ ldhName: "ns1.example.org" }], secureDNS: { delegationSigned: true }, entities: [{ vcardArray: ["vcard", [["email", {}, "text", "must-not-display@example.org"]]] }] }), { status: 200 });
    if (url.hostname === "crt.sh") {
      return new Response(JSON.stringify([
        { name_value: "example.org\napi.example.org\n*.shop.example.org" },
        { name_value: "example.org.attacker.net" },
      ]), { status: 200 });
    }
    const name = url.searchParams.get("name") ?? "";
    const type = url.searchParams.get("type") ?? "A";
    const typeNumber = ({ A: 1, NS: 2, MX: 15, TXT: 16, AAAA: 28, CAA: 257 } as Record<string, number>)[type] ?? 1;
    return new Response(JSON.stringify({ Answer: [{ type: typeNumber, data: name === "example.org" ? "192.0.2.9" : "192.0.2.10" }] }), { status: 200 });
  };
  const result = await runDomainRecon("example.org", fetcher);
  assert.deepEqual(result.subdomains, ["api.example.org", "example.org", "shop.example.org"]);
  assert.ok(result.records.some((record) => record.name === "example.org" && record.type === "A"));
  assert.equal(result.rdap?.delegationSigned, true);
  assert.deepEqual(result.rdap?.nameservers, ["ns1.example.org"]);
  assert.ok(!result.records.some((record) => record.name === "example.org.attacker.net"));
  assert.equal(result.failedLookups.length, 0);
});
