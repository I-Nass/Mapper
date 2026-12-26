import test from "node:test";
import assert from "node:assert/strict";

import { decodeEncodedValue, detectEncodings } from "../src/core/analysis/encoding.ts";

test("decodes Base64, Base64URL, hex, URL and common HTML entities", () => {
  assert.equal(decodeEncodedValue("base64", "SGVsbG8g4pyT"), "Hello ✓");
  assert.equal(decodeEncodedValue("base64url", "eyJpZCI6NDJ9"), '{"id":42}');
  assert.equal(decodeEncodedValue("hex", "0x6869"), "hi");
  assert.equal(decodeEncodedValue("url", "a%2Fb+two"), "a/b two");
  assert.equal(decodeEncodedValue("html", "&lt;tag&gt; &#x1F512; &amp; &colon;&sol;"), "<tag> 🔒 & :/");
});

test("decodes JWT header and payload and states that the signature was not verified", () => {
  const encode = (value: string) => Buffer.from(value).toString("base64url");
  const jwt = `${encode('{"alg":"HS256","typ":"JWT"}')}.${encode('{"sub":"user-1","admin":false}')}.signature`;
  const decoded = decodeEncodedValue("jwt", jwt);
  assert.match(decoded, /"alg": "HS256"/);
  assert.match(decoded, /"sub": "user-1"/);
  assert.match(decoded, /Signature: not verified/);
});

test("rejects malformed values and input over the decoder limit", () => {
  assert.throws(() => decodeEncodedValue("base64", "not base64!"), /valid Base64/);
  assert.throws(() => decodeEncodedValue("hex", "abc"), /even number/);
  assert.throws(() => decodeEncodedValue("url", "%zz"), URIError);
  assert.throws(() => decodeEncodedValue("jwt", "only-one-part"), /at least header and payload/);
  assert.throws(() => decodeEncodedValue("base64", "x".repeat(100_001)), /100 KB/);
});

test("decodes Unicode escapes and suggests common encodings without claiming verification", () => {
  assert.equal(decodeEncodedValue("unicode", "hello\\u0020\\u{1F512}\\x21"), "hello 🔒!");
  const detected = detectEncodings("eyJhbGciOiJub25lIn0.eyJzdWIiOiJhIn0.signature");
  assert.equal(detected.candidates[0]?.kind, "jwt");
  assert.equal(detectEncodings("a".repeat(64)).hashHint?.includes("SHA-256"), true);
});
