/**
 * Local encoding/decoding & security workbench utilities.
 *
 * Pure TypeScript + standard Web APIs (TextDecoder, DecompressionStream,
 * crypto.subtle). Output is always plain data — never executed or rendered as
 * active markup.
 */

export type EncodingKind =
  | "base64"
  | "base64url"
  | "hex"
  | "url"
  | "html"
  | "jwt"
  | "unicode"
  | "basic-auth"
  | "query-string"
  | "cookie"
  | "data-uri"
  | "timestamp"
  | "uuid-ulid"
  | "punycode"
  | "pem"
  | "base32"
  | "base58"
  | "binary"
  | "octal"
  | "rot13"
  | "js-charcode"
  | "quoted-printable";

export type EncodeKind = "base64" | "base64url" | "hex" | "url" | "html" | "unicode" | "binary" | "rot13";

export interface EncodingCandidate {
  kind: EncodingKind;
  label: string;
  confidence: "high" | "possible";
  reason: string;
}

export interface EncodingDetection {
  candidates: EncodingCandidate[];
  hashHint: string | null;
}

export interface PeelStep {
  layer: number;
  kind: EncodingKind;
  label: string;
  output: string;
}

function decodeBase64Bytes(value: string, urlSafe: boolean): Uint8Array {
  let normalized = value.trim().replace(/\s+/g, "");
  if (urlSafe) normalized = normalized.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 === 1) {
    throw new Error("Input is not valid Base64.");
  }
  normalized = normalized.replace(/=+$/, "");
  normalized += "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeBase64(value: string, urlSafe: boolean): string {
  const bytes = decodeBase64Bytes(value, urlSafe);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return `Decoded ${bytes.length} bytes, but the content is not valid UTF-8. Hex:\n${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ")}`;
  }
}

function decodeHex(value: string): string {
  const normalized = value.trim().replace(/^0x/i, "").replace(/[\s:,-]/g, "");
  if (!/^(?:[0-9a-f]{2})+$/i.test(normalized)) {
    throw new Error("Hex input must contain an even number of hexadecimal digits.");
  }
  const bytes = Uint8Array.from(normalized.match(/.{2}/g) ?? [], (pair) => Number.parseInt(pair, 16));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return `Decoded ${bytes.length} bytes, but the content is not valid UTF-8. Hex:\n${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ")}`;
  }
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", colon: ":", sol: "/",
    period: ".", comma: ",", semi: ";", equals: "=", quest: "?", num: "#", commat: "@",
    plus: "+", dollar: "$", percnt: "%", excl: "!", lpar: "(", rpar: ")", ast: "*",
    tab: "\t", newline: "\n",
  };
  return value.replace(/&(#(?:x[0-9a-f]+|\d+)|[a-z][a-z0-9]+);/gi, (entity, key: string) => {
    if (key[0] === "#") {
      const hex = key[1]?.toLowerCase() === "x";
      const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return named[key.toLowerCase()] ?? entity;
  });
}

function decodeJwtDetailed(value: string): string {
  const parts = value.trim().split(".");
  if (parts.length < 2) throw new Error("A JWT needs at least header and payload segments.");
  const header = JSON.parse(decodeBase64(parts[0], true)) as Record<string, unknown>;
  const payload = JSON.parse(decodeBase64(parts[1], true)) as Record<string, unknown>;
  const notes: string[] = [];
  const alg = String(header.alg ?? "");
  if (alg.toLowerCase() === "none") notes.push("WARNING: alg is 'none' (unsigned token).");
  if (header.jku || header.x5u) notes.push("Header contains external key URL (jku/x5u) — verify allowlisting.");
  for (const field of ["iat", "nbf", "exp"] as const) {
    const raw = payload[field];
    if (typeof raw === "number" && Number.isFinite(raw)) {
      const iso = new Date(raw * 1000).toISOString();
      const extra = field === "exp" ? (raw * 1000 < Date.now() ? " (EXPIRED)" : " (active)") : "";
      notes.push(`${field}: ${iso}${extra}`);
    }
  }
  const sensitiveKeys = Object.keys(payload).filter((k) => /role|admin|perm|scope|email|tenant|org/i.test(k));
  if (sensitiveKeys.length > 0) notes.push(`Noteworthy claims: ${sensitiveKeys.join(", ")}`);

  return [
    `Header:\n${JSON.stringify(header, null, 2)}`,
    `Payload:\n${JSON.stringify(payload, null, 2)}`,
    notes.length > 0 ? `Inspection notes:\n- ${notes.join("\n- ")}` : "",
    "Signature: not verified (JWT decoding does not establish authenticity).",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function decodeBase32(value: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = value.trim().toUpperCase().replace(/=+$/, "").replace(/[\s-]/g, "");
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) throw new Error("Input is not valid Base32.");
  let bits = 0;
  let buffer = 0;
  const out: number[] = [];
  for (const ch of clean) {
    buffer = (buffer << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(out));
}

function decodeBase58(value: string): string {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const clean = value.trim();
  if (!clean) throw new Error("Empty Base58 input.");
  let num = 0n;
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) throw new Error(`Invalid Base58 character: ${ch}`);
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  for (const ch of clean) {
    if (ch === "1") bytes.unshift(0);
    else break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(bytes));
}

function decodeBinary(value: string): string {
  const bits = value.trim().replace(/[^01]/g, "");
  if (bits.length === 0 || bits.length % 8 !== 0) throw new Error("Binary input must be a multiple of 8 bits.");
  const bytes = new Uint8Array(bits.length / 8);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function decodeOctal(value: string): string {
  if (/\\[0-7]{1,3}/.test(value)) {
    return value.replace(/\\([0-7]{1,3})/g, (_m, oct: string) => String.fromCharCode(Number.parseInt(oct, 8)));
  }
  const tokens = value.trim().split(/\s+/);
  if (!tokens.every((t) => /^[0-7]{2,3}$/.test(t))) throw new Error("Input is not valid octal bytes.");
  return tokens.map((t) => String.fromCharCode(Number.parseInt(t, 8))).join("");
}

function rot13(value: string): string {
  return value.replace(/[A-Za-z]/g, (c) => {
    const base = c <= "Z" ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

function decodeTimestamp(value: string): string {
  const raw = value.trim();
  const num = Number(raw);
  if (!Number.isFinite(num)) throw new Error("Enter a numeric Unix epoch (seconds or milliseconds).");
  const ms = raw.length >= 13 ? num : num * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) throw new Error("Invalid timestamp value.");
  return `UTC: ${date.toISOString()}\nLocal: ${date.toLocaleString()}\nEpoch (s): ${Math.floor(ms / 1000)}\nEpoch (ms): ${Math.floor(ms)}`;
}

function decodeUuidOrUlid(value: string): string {
  const raw = value.trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
    const version = Number.parseInt(raw[14] ?? "0", 16);
    const lines = [`Format: UUID v${version}`];
    if (version === 7) {
      const hexTs = raw.replace(/-/g, "").slice(0, 12);
      const ms = Number.parseInt(hexTs, 16);
      lines.push(`Embedded timestamp: ${new Date(ms).toISOString()} (${ms} ms)`);
    } else if (version === 1) {
      lines.push("UUIDv1 embeds timestamp + node ID (potentially predictable/sequential).");
    } else if (version === 4) {
      lines.push("UUIDv4 is randomly generated (122 bits of randomness).");
    }
    return lines.join("\n");
  }
  if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(raw)) {
    const crockford = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    let ms = 0;
    for (const ch of raw.slice(0, 10).toUpperCase()) {
      ms = ms * 32 + crockford.indexOf(ch);
    }
    return `Format: ULID\nEmbedded timestamp: ${new Date(ms).toISOString()} (${ms} ms)\nRandomness suffix: ${raw.slice(10)}`;
  }
  throw new Error("Input is not a standard UUID or 26-character ULID.");
}

function decodePunycodeLabel(label: string): string {
  if (!label.toLowerCase().startsWith("xn--")) return label;
  try {
    return new URL(`https://${label}`).hostname;
  } catch {
    return label;
  }
}

/** Decode common text & security encodings locally. Output is plain data. */
export function decodeEncodedValue(mode: EncodingKind, value: string): string {
  if (value.length > 100_000) throw new Error("Input is over the 100 KB decoder limit.");
  if (mode === "base64") return decodeBase64(value, false);
  if (mode === "base64url") return decodeBase64(value, true);
  if (mode === "hex") return decodeHex(value);
  if (mode === "url") return decodeURIComponent(value.trim().replace(/\+/g, "%20"));
  if (mode === "html") return decodeHtmlEntities(value);
  if (mode === "unicode") {
    if (!/(?:\\u[0-9a-f]{4}|\\x[0-9a-f]{2})/i.test(value)) throw new Error("No JavaScript or JSON Unicode escape sequences were found.");
    return value.replace(/\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_m, cp: string | undefined, w: string | undefined, b: string | undefined) => {
      const n = Number.parseInt(cp ?? w ?? b ?? "", 16);
      return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : _m;
    });
  }
  if (mode === "jwt") return decodeJwtDetailed(value);
  if (mode === "basic-auth") {
    const token = value.trim().replace(/^authorization:\s*/i, "").replace(/^basic\s+/i, "");
    const decoded = decodeBase64(token, false);
    const colon = decoded.indexOf(":");
    if (colon < 0) return decoded;
    return `Username: ${decoded.slice(0, colon)}\nPassword: ${decoded.slice(colon + 1)}`;
  }
  if (mode === "query-string") {
    const q = value.includes("?") ? value.slice(value.indexOf("?") + 1) : value.trim();
    const params = new URLSearchParams(q);
    const rows: string[] = [];
    for (const [k, v] of params.entries()) rows.push(`${k} = ${v}`);
    if (rows.length === 0) throw new Error("No query parameters found.");
    return rows.join("\n");
  }
  if (mode === "cookie") {
    const raw = value.trim().replace(/^(?:set-)?cookie:\s*/i, "");
    return raw.split(/;\s*/).map((part) => `- ${part}`).join("\n");
  }
  if (mode === "data-uri") {
    const m = /^data:([^;,]+)?(?:;(base64))?,([\s\S]*)$/i.exec(value.trim());
    if (!m) throw new Error("Input is not a valid data: URI.");
    const mime = m[1] || "text/plain";
    const isB64 = Boolean(m[2]);
    const body = isB64 ? decodeBase64(m[3], false) : decodeURIComponent(m[3]);
    return `MIME: ${mime}\nEncoding: ${isB64 ? "base64" : "percent/plain"}\n\n${body}`;
  }
  if (mode === "timestamp") return decodeTimestamp(value);
  if (mode === "uuid-ulid") return decodeUuidOrUlid(value);
  if (mode === "punycode") {
    return value.trim().split(".").map(decodePunycodeLabel).join(".");
  }
  if (mode === "pem") {
    const m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----/.exec(value);
    if (!m) throw new Error("No PEM block found.");
    const b64 = m[2].replace(/\s+/g, "");
    const bytes = decodeBase64Bytes(b64, false);
    return `PEM Block Type: ${m[1]}\nDER Payload Size: ${bytes.byteLength} bytes\nWarning: ${/PRIVATE/i.test(m[1]) ? "Contains PRIVATE KEY material — handle as sensitive." : "Public certificate/key block."}`;
  }
  if (mode === "base32") return decodeBase32(value);
  if (mode === "base58") return decodeBase58(value);
  if (mode === "binary") return decodeBinary(value);
  if (mode === "octal") return decodeOctal(value);
  if (mode === "rot13") return rot13(value);
  if (mode === "js-charcode") {
    const nums = [...value.matchAll(/\b(\d{1,5})\b/g)].map((m) => Number(m[1])).filter((n) => n >= 0 && n <= 0x10ffff);
    if (nums.length === 0) throw new Error("No character codes found (e.g. String.fromCharCode(72, 105)).");
    return String.fromCodePoint(...nums);
  }
  // quoted-printable
  return value
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-F]{2})/gi, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** Encode plain text into common web/security formats. */
export function encodeValue(mode: EncodeKind, value: string): string {
  const bytes = new TextEncoder().encode(value);
  if (mode === "base64" || mode === "base64url") {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin);
    return mode === "base64url" ? b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : b64;
  }
  if (mode === "hex") return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  if (mode === "url") return encodeURIComponent(value);
  if (mode === "html") {
    return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] ?? ch));
  }
  if (mode === "unicode") {
    return Array.from(value, (ch) => `\\u${ch.codePointAt(0)!.toString(16).padStart(4, "0")}`).join("");
  }
  if (mode === "binary") return Array.from(bytes, (b) => b.toString(2).padStart(8, "0")).join(" ");
  return rot13(value);
}

/** Suggest likely text transforms. Detection is heuristic and never verifies authenticity. */
export function detectEncodings(value: string): EncodingDetection {
  const input = value.trim();
  const candidates: EncodingCandidate[] = [];
  const add = (kind: EncodingKind, label: string, confidence: EncodingCandidate["confidence"], reason: string) => {
    if (!candidates.some((candidate) => candidate.kind === kind)) candidates.push({ kind, label, confidence, reason });
  };
  if (!input) return { candidates, hashHint: null };

  if (/^-----BEGIN [A-Z0-9 ]+-----/.test(input)) add("pem", "PEM block", "high", "Starts with PEM header.");
  if (/^data:[^,]+,/i.test(input)) add("data-uri", "Data URI", "high", "Starts with data: URI prefix.");
  if (/^(?:authorization:\s*)?basic\s+[A-Za-z0-9+/=]{6,}$/i.test(input)) add("basic-auth", "HTTP Basic Auth", "high", "Matches Basic Base64 authorization format.");
  const jwtParts = input.split(".");
  if (jwtParts.length === 3 && jwtParts.slice(0, 2).every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    add("jwt", "JWT header + payload", "high", "Three dot-separated Base64URL-like segments.");
  }
  if (/(?:%[0-9a-f]{2})/i.test(input)) add("url", "URL percent encoding", "high", "Contains percent-escaped byte sequences.");
  if (/[?&][^=&]+=[^&]+/.test(input)) add("query-string", "Query string / params", "possible", "Contains key=value query pairs.");
  if (/^(?:set-)?cookie:/i.test(input) || /;\s*(?:httponly|secure|samesite|path=)/i.test(input)) add("cookie", "Cookie / Set-Cookie", "high", "Contains cookie attributes.");
  if (/&(?:#(?:x[0-9a-f]+|\d+)|[a-z][a-z0-9]+);/i.test(input)) add("html", "HTML entities", "high", "Contains named or numeric HTML entities.");
  if (/(?:\\u[0-9a-f]{4}|\\u\{[0-9a-f]{1,6}\}|\\x[0-9a-f]{2})/i.test(input)) add("unicode", "Unicode / JavaScript escapes", "high", "Contains escaped Unicode or byte sequences.");
  if (/String\.fromCharCode\s*\(/i.test(input)) add("js-charcode", "JS CharCode", "high", "Contains String.fromCharCode() call.");
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input) || /^[0-9A-HJKMNP-TV-Z]{26}$/i.test(input)) {
    add("uuid-ulid", "UUID / ULID", "high", "Matches UUID or ULID identifier structure.");
  }
  if (/^\d{10}(?:\d{3})?$/.test(input)) add("timestamp", "Unix Timestamp", "possible", "10-digit (s) or 13-digit (ms) epoch number.");
  if (/\bxn--[a-z0-9-]+/i.test(input)) add("punycode", "Punycode / IDN", "high", "Contains xn-- Punycode domain label.");
  if (/^(?:[01]{8}\s*){2,}$/.test(input)) add("binary", "Binary bytes", "high", "Composed of 8-bit binary groups.");
  if (/^(?:0x)?(?:[0-9a-f]{2}[\s:,\-]?){4,}$/i.test(input)) add("hex", "Hex bytes", "possible", "The input is composed of paired hexadecimal digits.");
  if (/^[A-Z2-7]{16,}={0,6}$/.test(input)) add("base32", "Base32", "possible", "Matches RFC 4648 Base32 alphabet.");
  if (/^[A-Za-z0-9_-]+={0,2}$/.test(input) && input.length >= 8) {
    const urlSafe = /[-_]/.test(input);
    add(urlSafe ? "base64url" : "base64", urlSafe ? "Base64URL" : "Base64", "possible", "The character set and length are compatible with Base64 text.");
  }

  const hashHint =
    /^\$2[aby]\$\d{2}\$/.test(input) ? "bcrypt password hash (one-way)." :
    /^\$argon2(?:i|d|id)\$/.test(input) ? "Argon2 password hash (one-way)." :
    /^(?:[a-f0-9]{32})$/i.test(input) ? "Possible MD5 or NTLM hash (32 hex chars; one-way)." :
    /^(?:[a-f0-9]{40})$/i.test(input) ? "Possible SHA-1 hash (40 hex chars; one-way)." :
    /^(?:[a-f0-9]{64})$/i.test(input) ? "Possible SHA-256 hash (64 hex chars; one-way)." :
    /^(?:[a-f0-9]{128})$/i.test(input) ? "Possible SHA-512 hash (128 hex chars; one-way)." : null;

  return { candidates, hashHint };
}

/**
 * CyberChef-style recursive auto-peel: unwraps layered encodings (up to 5
 * layers) such as URL -> Base64 -> JWT or URL -> HTML -> Base64.
 */
export function autoPeelEncoded(value: string, maxLayers = 5): PeelStep[] {
  const steps: PeelStep[] = [];
  let current = value.trim();
  const safeAutoKinds: EncodingKind[] = ["url", "html", "unicode", "basic-auth", "data-uri", "jwt", "base64url", "base64", "hex"];

  for (let layer = 1; layer <= maxLayers; layer += 1) {
    const detected = detectEncodings(current);
    const pick = detected.candidates.find((c) => safeAutoKinds.includes(c.kind));
    if (!pick) break;
    try {
      const next = decodeEncodedValue(pick.kind, current);
      if (!next || next === current || next.startsWith("Decoded ")) break;
      steps.push({ layer, kind: pick.kind, label: pick.label, output: next });
      current = next;
      if (pick.kind === "jwt" || pick.kind === "basic-auth") break;
    } catch {
      break;
    }
  }
  return steps;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
