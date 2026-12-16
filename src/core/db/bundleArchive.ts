/**
 * Encrypted session export / import bundle (.mapper).
 *
 * Uses WebCrypto (available in Node 22+ and modern browsers) with PBKDF2 +
 * AES-GCM-256 so session handoffs can be protected by a passphrase.
 */

export interface MapperBundlePayload {
  format: "mapper-session-bundle";
  version: 1;
  exportedAt: string;
  session: unknown;
  crawl: unknown;
}

export interface EncryptedMapperBundle {
  format: "mapper-encrypted-bundle";
  version: 1;
  salt: string;
  iv: string;
  ciphertext: string;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 100_000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function exportEncryptedSession(
  session: unknown,
  crawl: unknown,
  passphrase: string,
): Promise<string> {
  if (passphrase.trim().length < 4) {
    throw new Error("Passphrase must be at least 4 characters.");
  }
  const payload: MapperBundlePayload = {
    format: "mapper-session-bundle",
    version: 1,
    exportedAt: new Date().toISOString(),
    session,
    crawl,
  };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);

  const bundle: EncryptedMapperBundle = {
    format: "mapper-encrypted-bundle",
    version: 1,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
  return JSON.stringify(bundle, null, 2);
}

export async function importEncryptedSession(raw: string, passphrase: string): Promise<MapperBundlePayload> {
  const parsed = JSON.parse(raw) as EncryptedMapperBundle;
  if (parsed.format !== "mapper-encrypted-bundle" || parsed.version !== 1) {
    throw new Error("Unsupported bundle format.");
  }
  const salt = fromBase64(parsed.salt);
  const iv = fromBase64(parsed.iv);
  const ciphertext = fromBase64(parsed.ciphertext);
  const key = await deriveKey(passphrase, salt);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ciphertext as BufferSource,
  );
  const payload = JSON.parse(new TextDecoder().decode(decrypted)) as MapperBundlePayload;
  if (payload.format !== "mapper-session-bundle") {
    throw new Error("Invalid decrypted bundle payload.");
  }
  return payload;
}
