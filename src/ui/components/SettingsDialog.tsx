import { useEffect, useState } from "react";
import { DEFAULT_AI_MODELS, type AiConfig, type AiProvider } from "../../core/ai/assistant.ts";
import { CRAWL_MODES } from "../../core/discovery/modes.ts";
import { loadAiConfig, persistApiKeyIfOptedIn, resolveApiKey, saveAiConfig } from "../aiConfig.ts";
import { loadPreferences, savePreferences, type MapperPreferences } from "../preferences.ts";
import { listClientProfiles } from "../../core/net/clientProfiles.ts";

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [preferences, setPreferences] = useState<MapperPreferences>(() => loadPreferences());
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => loadAiConfig());
  const [apiKey, setApiKey] = useState("");
  const [keyNote, setKeyNote] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void resolveApiKey(aiConfig.provider).then((loaded) => setApiKey(loaded));
  }, [aiConfig.provider]);

  async function handleSave(): Promise<void> {
    savePreferences(preferences);
    saveAiConfig(aiConfig);
    const keyRes = await persistApiKeyIfOptedIn(
      aiConfig.provider,
      apiKey,
      aiConfig.rememberKeyInKeychain === true,
    );
    setKeyNote(keyRes.reason ?? (keyRes.saved ? "API key encrypted in OS keychain." : "API key held in memory for this session."));
    setSaved(true);
  }

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <h2 id="settings-title">Mapper preferences</h2>
        <p className="panel-note">These defaults are stored in this desktop profile. Scan authorization headers and cookies are never saved here.</p>
        <label htmlFor="pref-mode">Default discovery mode</label>
        <select id="pref-mode" value={preferences.defaultMode} onChange={(event) => { setPreferences((current) => ({ ...current, defaultMode: event.target.value as MapperPreferences["defaultMode"] })); setSaved(false); }}>
          {CRAWL_MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
        </select>
        <label htmlFor="pref-client">Default client profile</label>
        <select id="pref-client" value={preferences.requestProfile} onChange={(event) => { setPreferences((current) => ({ ...current, requestProfile: event.target.value as MapperPreferences["requestProfile"] })); setSaved(false); }}>
          {listClientProfiles().map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
        </select>
        <p className="field-hint">Deep scans apply Chromium viewport/touch settings when Playwright is available. The iPhone option is still Chromium, not WebKit or physical iOS.</p>

        <fieldset className="field auth-field" style={{ marginTop: "0.85rem" }}>
          <legend>Optional AI Assistant (BYOK · Hidden by default)</legend>
          <label htmlFor="ai-provider">Provider</label>
          <select
            id="ai-provider"
            value={aiConfig.provider}
            onChange={(e) => {
              const nextProvider = e.target.value as AiProvider;
              setAiConfig((cur) => ({ ...cur, provider: nextProvider, model: DEFAULT_AI_MODELS[nextProvider] }));
              setSaved(false);
            }}
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="gemini">Google Gemini</option>
            <option value="openrouter">OpenRouter</option>
            <option value="ollama">Local Ollama (100% offline)</option>
          </select>

          <label htmlFor="ai-model">Model name</label>
          <input
            id="ai-model"
            type="text"
            value={aiConfig.model}
            onChange={(e) => { setAiConfig((cur) => ({ ...cur, model: e.target.value })); setSaved(false); }}
          />

          {aiConfig.provider !== "ollama" ? (
            <>
              <label htmlFor="ai-key">API key (kept in memory unless keychain opt-in is checked)</label>
              <input
                id="ai-key"
                type="password"
                autoComplete="off"
                placeholder="Paste your provider API key…"
                value={apiKey}
                onChange={(e) => { setApiKey(e.target.value); setSaved(false); }}
              />
              <label className="field-check">
                <input
                  type="checkbox"
                  checked={aiConfig.rememberKeyInKeychain === true}
                  onChange={(e) => { setAiConfig((cur) => ({ ...cur, rememberKeyInKeychain: e.target.checked })); setSaved(false); }}
                />
                Encrypt and remember key in OS keychain (Electron safeStorage)
              </label>
            </>
          ) : (
            <>
              <label htmlFor="ai-baseurl">Ollama base URL</label>
              <input
                id="ai-baseurl"
                type="text"
                placeholder="http://127.0.0.1:11434"
                value={aiConfig.baseUrl ?? ""}
                onChange={(e) => { setAiConfig((cur) => ({ ...cur, baseUrl: e.target.value })); setSaved(false); }}
              />
            </>
          )}

          <label className="field-check">
            <input
              type="checkbox"
              checked={aiConfig.strictRedaction}
              onChange={(e) => { setAiConfig((cur) => ({ ...cur, strictRedaction: e.target.checked })); setSaved(false); }}
            />
            Strict redaction gate (strip cookies, auth headers, keys &amp; JWTs before sending)
          </label>
        </fieldset>

        {saved ? <p role="status" className="panel-note">Preferences saved. {keyNote ?? ""}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Close</button>
          <button type="button" className="button button-primary" onClick={() => void handleSave()}>Save preferences</button>
        </div>
      </section>
    </div>
  );
}
