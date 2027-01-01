/**
 * PGlite persistence for user-created AI custom modes and AES-256-GCM
 * encrypted API keys (never stored in plaintext, never exported in reports).
 */

import type { Database } from "./migrate.ts";

export interface CustomAiModeRow {
  mode_id: string;
  name: string;
  system_prompt: string;
  quick_prompt: string;
  created_at: string | Date;
}

export interface EncryptedAiKeyRow {
  provider: string;
  salt_b64: string;
  iv_b64: string;
  cipher_b64: string;
  updated_at: string | Date;
}

export async function listCustomAiModes(db: Database): Promise<CustomAiModeRow[]> {
  const res = await db.query<CustomAiModeRow>(
    `select mode_id, name, system_prompt, quick_prompt, created_at from ai_custom_mode order by name asc`,
  );
  return res.rows;
}

export async function saveCustomAiMode(
  db: Database,
  input: { name: string; systemPrompt: string; quickPrompt?: string },
): Promise<CustomAiModeRow> {
  const name = input.name.trim();
  const systemPrompt = input.systemPrompt.trim();
  if (!name) throw new Error("Custom mode name is required.");
  if (!systemPrompt) throw new Error("Custom mode system prompt is required.");
  const res = await db.query<CustomAiModeRow>(
    `insert into ai_custom_mode (name, system_prompt, quick_prompt)
     values ($1, $2, $3)
     on conflict (name) do update
       set system_prompt = excluded.system_prompt,
           quick_prompt = excluded.quick_prompt
     returning mode_id, name, system_prompt, quick_prompt, created_at`,
    [name, systemPrompt, (input.quickPrompt ?? "").trim()],
  );
  return res.rows[0];
}

export async function deleteCustomAiMode(db: Database, name: string): Promise<void> {
  await db.query(`delete from ai_custom_mode where name = $1`, [name.trim()]);
}

function toB64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function fromB64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function deriveVaultKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const material = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return globalThis.crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: 120_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function saveEncryptedAiKey(
  db: Database,
  provider: string,
  apiKey: string,
  passphrase: string,
): Promise<void> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveVaultKey(passphrase, salt);
  const encoded = new TextEncoder().encode(apiKey.trim());
  const cipher = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded));
  await db.query(
    `insert into ai_encrypted_key (provider, salt_b64, iv_b64, cipher_b64, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (provider) do update
       set salt_b64 = excluded.salt_b64,
           iv_b64 = excluded.iv_b64,
           cipher_b64 = excluded.cipher_b64,
           updated_at = now()`,
    [provider, toB64(salt), toB64(iv), toB64(cipher)],
  );
}

export async function loadEncryptedAiKey(
  db: Database,
  provider: string,
  passphrase: string,
): Promise<string | null> {
  const res = await db.query<EncryptedAiKeyRow>(
    `select provider, salt_b64, iv_b64, cipher_b64, updated_at from ai_encrypted_key where provider = $1`,
    [provider],
  );
  const row = res.rows[0];
  if (!row) return null;
  const salt = fromB64(row.salt_b64);
  const iv = fromB64(row.iv_b64);
  const cipher = fromB64(row.cipher_b64);
  const key = await deriveVaultKey(passphrase, salt);
  const plain = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    cipher as unknown as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

export async function deleteEncryptedAiKey(db: Database, provider: string): Promise<void> {
  await db.query(`delete from ai_encrypted_key where provider = $1`, [provider]);
}
