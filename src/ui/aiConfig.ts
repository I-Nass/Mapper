/**
 * Local UI configuration for the optional BYOK AI Side-Chat.
 *
 * Non-secret preferences (provider, model, baseUrl, strictRedaction) are saved
 * in localStorage. API keys are kept strictly in memory unless the user opts
 * into Electron OS keychain encryption (safeStorage).
 */

import {
  DEFAULT_AI_MODELS,
  type AiConfig,
  type AiProvider,
} from "../core/ai/assistant.ts";

const STORAGE_KEY = "mapper.ai.config.v1";

const DEFAULT_CONFIG: AiConfig = {
  provider: "openai",
  model: DEFAULT_AI_MODELS.openai,
  baseUrl: "",
  strictRedaction: true,
  rememberKeyInKeychain: false,
};

const memoryKeys = new Map<AiProvider, string>();

export function loadAiConfig(): AiConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    const provider: AiProvider =
      parsed.provider && parsed.provider in DEFAULT_AI_MODELS ? parsed.provider : "openai";
    return {
      provider,
      model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model : DEFAULT_AI_MODELS[provider],
      baseUrl: typeof parsed.baseUrl === "string" ? parsed.baseUrl : "",
      strictRedaction: parsed.strictRedaction !== false,
      rememberKeyInKeychain: parsed.rememberKeyInKeychain === true,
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

export async function resolveApiKey(provider: AiProvider): Promise<string> {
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
  return "";
}

export async function persistApiKeyIfOptedIn(
  provider: AiProvider,
  key: string,
  rememberInKeychain: boolean,
): Promise<{ saved: boolean; reason?: string }> {
  setMemoryApiKey(provider, key);
  const api = (window as unknown as { electronAPI?: AiKeyBridge }).electronAPI;
  if (!rememberInKeychain) {
    if (api?.aiClearKey) await api.aiClearKey(provider);
    return { saved: false };
  }
  if (!api?.aiSaveKey) {
    return { saved: false, reason: "OS keychain storage is available in the desktop app; key kept in memory only." };
  }
  return api.aiSaveKey({ provider, apiKey: key });
}
