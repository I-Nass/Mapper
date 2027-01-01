/**
 * Local UI configuration & 3-mode secure key storage for the BYOK AI Side-Chat:
 *   1. memory       — held strictly in memory for the current session
 *   2. keychain     — encrypted via Electron safeStorage (OS keychain)
 *   3. db-encrypted — AES-256-GCM encrypted inside local PGlite (never plaintext)
 */

import {
  DEFAULT_AI_MODELS,
  type AiConfig,
  type AiKeyStorageMode,
  type AiProvider,
} from "../core/ai/assistant.ts";
import {
  deleteEncryptedAiKey,
  loadEncryptedAiKey,
  saveEncryptedAiKey,
} from "../core/db/aiRepository.ts";
import { getDatabase } from "./db.ts";

const STORAGE_KEY = "mapper.ai.config.v2";
const DEVICE_SALT_KEY = "mapper.ai.vault.seed";

const DEFAULT_CONFIG: AiConfig = {
  provider: "openai",
  model: DEFAULT_AI_MODELS.openai,
  baseUrl: "",
  temperature: 0.3,
  maxTokens: 1500,
  contextMaxChars: 16_000,
  strictRedaction: true,
  keyStorage: "memory",
};

const memoryKeys = new Map<AiProvider, string>();

function localVaultPassphrase(customPassphrase?: string): string {
  if (customPassphrase && customPassphrase.trim() !== "") return customPassphrase.trim();
  try {
    let seed = window.localStorage.getItem(DEVICE_SALT_KEY);
    if (!seed) {
      const buf = globalThis.crypto.getRandomValues(new Uint8Array(24));
      seed = Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
      window.localStorage.setItem(DEVICE_SALT_KEY, seed);
    }
    return `mapper-local-vault:${seed}`;
  } catch {
    return "mapper-local-vault-session";
  }
}

export function loadAiConfig(): AiConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem("mapper.ai.config.v1");
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiConfig & { rememberKeyInKeychain?: boolean }>;
    const provider: AiProvider =
      parsed.provider && parsed.provider in DEFAULT_AI_MODELS ? parsed.provider : "openai";
    const keyStorage: AiKeyStorageMode =
      parsed.keyStorage === "keychain" || parsed.keyStorage === "db-encrypted" || parsed.keyStorage === "memory"
        ? parsed.keyStorage
        : parsed.rememberKeyInKeychain
          ? "keychain"
          : "memory";
    return {
      provider,
      model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model : DEFAULT_AI_MODELS[provider],
      baseUrl: typeof parsed.baseUrl === "string" ? parsed.baseUrl : "",
      temperature: typeof parsed.temperature === "number" ? Math.max(0, Math.min(1, parsed.temperature)) : 0.3,
      maxTokens: typeof parsed.maxTokens === "number" ? Math.max(200, Math.min(8000, parsed.maxTokens)) : 1500,
      contextMaxChars:
        typeof parsed.contextMaxChars === "number" ? Math.max(4000, Math.min(48000, parsed.contextMaxChars)) : 16_000,
      strictRedaction: parsed.strictRedaction !== false,
      keyStorage,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveAiConfig(config: AiConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors.
  }
}

export function getMemoryApiKey(provider: AiProvider): string {
  return memoryKeys.get(provider) ?? "";
}

export function setMemoryApiKey(provider: AiProvider, key: string): void {
  if (key.trim() === "") memoryKeys.delete(provider);
  else memoryKeys.set(provider, key.trim());
}

interface AiKeyBridge {
  aiSaveKey?: (payload: { provider: AiProvider; apiKey: string }) => Promise<{ saved: boolean; reason?: string }>;
  aiLoadKey?: (provider: AiProvider) => Promise<string | null>;
  aiClearKey?: (provider: AiProvider) => Promise<boolean>;
}

export async function resolveApiKey(provider: AiProvider, passphrase?: string): Promise<string> {
  const mem = getMemoryApiKey(provider);
  if (mem) return mem;
  const api = (window as unknown as { electronAPI?: AiKeyBridge }).electronAPI;
  if (api?.aiLoadKey) {
    const loaded = await api.aiLoadKey(provider);
    if (loaded) {
      setMemoryApiKey(provider, loaded);
      return loaded;
    }
  }
  try {
    const db = await getDatabase();
    const decrypted = await loadEncryptedAiKey(db, provider, localVaultPassphrase(passphrase));
    if (decrypted) {
      setMemoryApiKey(provider, decrypted);
      return decrypted;
    }
  } catch {
    // Wrong passphrase or DB unavailable.
  }
  return "";
}

export async function persistApiKeyByMode(
  provider: AiProvider,
  key: string,
  mode: AiKeyStorageMode,
  passphrase?: string,
): Promise<{ saved: boolean; note: string }> {
  setMemoryApiKey(provider, key);
  const api = (window as unknown as { electronAPI?: AiKeyBridge }).electronAPI;

  if (mode === "memory") {
    if (api?.aiClearKey) await api.aiClearKey(provider);
    try {
      const db = await getDatabase();
      await deleteEncryptedAiKey(db, provider);
    } catch { /* ignore */ }
    return { saved: false, note: "Key kept in memory only (cleared when Mapper closes)." };
  }

  if (mode === "keychain") {
    try {
      const db = await getDatabase();
      await deleteEncryptedAiKey(db, provider);
    } catch { /* ignore */ }
    if (!api?.aiSaveKey) {
      return { saved: false, note: "OS keychain is only available in the desktop app; key kept in memory." };
    }
    const res = await api.aiSaveKey({ provider, apiKey: key });
    return { saved: res.saved, note: res.reason ?? "API key encrypted in OS keychain (safeStorage)." };
  }

  // db-encrypted
  if (api?.aiClearKey) await api.aiClearKey(provider);
  if (key.trim() === "") {
    try {
      const db = await getDatabase();
      await deleteEncryptedAiKey(db, provider);
    } catch { /* ignore */ }
    return { saved: false, note: "Cleared encrypted key from local DB." };
  }
  try {
    const db = await getDatabase();
    await saveEncryptedAiKey(db, provider, key, localVaultPassphrase(passphrase));
    return { saved: true, note: "API key encrypted (AES-256-GCM) in local PGlite DB." };
  } catch (err) {
    return {
      saved: false,
      note: `Could not encrypt key in local DB (${err instanceof Error ? err.message : String(err)}); kept in memory.`,
    };
  }
}
