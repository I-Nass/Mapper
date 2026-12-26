export type EncodingKind = "base64" | "base64url" | "hex" | "url" | "html" | "jwt" | "unicode";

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

function decodeBase64(value: string, urlSafe: boolean): string {
  let normalized = value.trim().replace(/\s+/g, "");
  if (urlSafe) normalized = normalized.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 === 1) {
    throw new Error("Input is not valid Base64.");
  }
  normalized = normalized.replace(/=+$/, "");
  normalized += "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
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

/** Decode common text encodings locally. Output is data, never executed or rendered as markup. */
export function decodeEncodedValue(mode: EncodingKind, value: string): string {
  if (value.length > 100_000) throw new Error("Input is over the 100 KB decoder limit.");
  if (mode === "base64") return decodeBase64(value, false);
  if (mode === "base64url") return decodeBase64(value, true);
  if (mode === "hex") return decodeHex(value);
  if (mode === "url") return decodeURIComponent(value.trim().replace(/\+/g, "%20"));
  if (mode === "html") return decodeHtmlEntities(value);
  if (mode === "unicode") {
    if (!/(?:\\u[0-9a-f]{4}|\\x[0-9a-f]{2})/i.test(value)) throw new Error("No JavaScript or JSON Unicode escape sequences were found.");
    return value.replace(/\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_match, codePoint: string | undefined, word: string | undefined, byte: string | undefined) => {
      const number = Number.parseInt(codePoint ?? word ?? byte ?? "", 16);
      if (!Number.isFinite(number) || number > 0x10ffff) return _match;
      return String.fromCodePoint(number);
    });
  }
  const parts = value.trim().split(".");
  if (parts.length < 2) throw new Error("A JWT needs at least header and payload segments.");
  return `Header:\n${JSON.stringify(JSON.parse(decodeBase64(parts[0], true)), null, 2)}\n\nPayload:\n${JSON.stringify(JSON.parse(decodeBase64(parts[1], true)), null, 2)}\n\nSignature: not verified (JWT decoding does not establish authenticity).`;
}

/** Suggest likely text transforms. Detection is heuristic and never verifies authenticity. */
export function detectEncodings(value: string): EncodingDetection {
  const input = value.trim();
  const candidates: EncodingCandidate[] = [];
  const add = (kind: EncodingKind, label: string, confidence: EncodingCandidate["confidence"], reason: string) => {
    if (!candidates.some((candidate) => candidate.kind === kind)) candidates.push({ kind, label, confidence, reason });
  };
  if (!input) return { candidates, hashHint: null };

  const jwtParts = input.split(".");
  if (jwtParts.length === 3 && jwtParts.slice(0, 2).every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    add("jwt", "JWT header + payload", "high", "Three dot-separated Base64URL-like segments.");
  }
  if (/(?:%[0-9a-f]{2})/i.test(input)) add("url", "URL percent encoding", "high", "Contains percent-escaped byte sequences.");
  if (/&(?:#(?:x[0-9a-f]+|\d+)|[a-z][a-z0-9]+);/i.test(input)) add("html", "HTML entities", "high", "Contains named or numeric HTML entities.");
  if (/(?:\\u[0-9a-f]{4}|\\u\{[0-9a-f]{1,6}\}|\\x[0-9a-f]{2})/i.test(input)) add("unicode", "Unicode / JavaScript escapes", "high", "Contains escaped Unicode or byte sequences.");
  if (/^(?:0x)?(?:[0-9a-f]{2}[\s:,\-]?){4,}$/i.test(input)) add("hex", "Hex bytes", "possible", "The input is composed of paired hexadecimal digits.");
  if (/^[A-Za-z0-9_-]+={0,2}$/.test(input) && input.length >= 8) {
    const urlSafe = /[-_]/.test(input);
    add(urlSafe ? "base64url" : "base64", urlSafe ? "Base64URL" : "Base64", "possible", "The character set and length are compatible with Base64 text.");
  }
  const hashHint = /^(?:[a-f0-9]{32})$/i.test(input) ? "Possible MD5-shaped hash; hashes are one-way." :
    /^(?:[a-f0-9]{40})$/i.test(input) ? "Possible SHA-1-shaped hash; hashes are one-way." :
    /^(?:[a-f0-9]{64})$/i.test(input) ? "Possible SHA-256-shaped hash; hashes are one-way." :
    /^(?:[a-f0-9]{128})$/i.test(input) ? "Possible SHA-512-shaped hash; hashes are one-way." : null;
  return { candidates, hashHint };
}
