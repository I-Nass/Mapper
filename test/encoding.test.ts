import test from "node:test";
import assert from "node:assert/strict";

import {
  autoPeelEncoded,
  decodeEncodedValue,
  detectEncodings,
  encodeValue,
  sha256Hex,
} from "../src/core/analysis/encoding.ts";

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

test("expanded decoder supports Basic Auth, timestamps, UUID/ULID, Base32, binary, ROT13, CharCode, encode, and auto-peel", async () => {
  assert.match(decodeEncodedValue("basic-auth", "Basic YWRtaW46cGFzcw=="), /Username: admin/);
  assert.match(decodeEncodedValue("timestamp", "1735742400"), /UTC: 2025-01-01/);
  assert.match(decodeEncodedValue("uuid-ulid", "01ARZ3NDEKTSV4RRFFQ69G5FAV"), /Format: ULID/);
  assert.equal(decodeEncodedValue("base32", "JBSWY3DPEBLW64TMMQ======"), "Hello World");
  assert.equal(decodeEncodedValue("binary", "01001000 01101001"), "Hi");
  assert.equal(decodeEncodedValue("rot13", "Uryyb"), "Hello");
  assert.equal(decodeEncodedValue("js-charcode", "String.fromCharCode(72, 105)"), "Hi");
  assert.equal(encodeValue("base64", "Mapper"), "TWFwcGVy");
  assert.equal(encodeValue("hex", "Hi"), "4869");

  const layered = encodeURIComponent(btoa("hello-mapper!"));
  const peeled = autoPeelEncoded(layered);
  assert.ok(peeled.length >= 2);
  assert.equal(peeled[peeled.length - 1].output, "hello-mapper!");

  const hash = await sha256Hex("mapper");
  assert.equal(hash.length, 64);
});
