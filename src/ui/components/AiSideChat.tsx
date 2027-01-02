import { useEffect, useMemo, useState } from "react";

import {
  AI_PRESETS,
  DEFAULT_AI_MODELS,
  buildAttachedContextText,
  callAiProvider,
  presetById,
  testAiConnection,
  type AiChatRequest,
  type AiConfig,
  type AiContextItem,
  type AiKeyStorageMode,
  type AiMessage,
  type AiPreset,
  type AiProvider,
} from "../../core/ai/assistant.ts";
import {
  deleteCustomAiMode,
  listCustomAiModes,
  saveCustomAiMode,
} from "../../core/db/aiRepository.ts";
import {
  loadAiConfig,
  persistApiKeyByMode,
  resolveApiKey,
  saveAiConfig,
} from "../aiConfig.ts";
import { getDatabase } from "../db.ts";
import { downloadFile } from "../download.ts";
import { CopyButton } from "./CopyButton.tsx";

interface AiSideChatProps {
  open: boolean;
  onClose: () => void;
  contextItems: readonly AiContextItem[];
  onRemoveContext: (id: string) => void;
  onClearContext: () => void;
  onInsertReportSummary?: (summary: string) => void;
  onSaveFindingNote?: (findingRef: { title: string; evidence: string | null }, note: string) => Promise<void>;
}

function FormattedAiBody({ content }: { content: string }) {
  const segments = content.split(/(```[\s\S]*?```)/g);
  return (
    <div className="ai-msg-formatted">
      {segments.map((seg, i) => {
        if (seg.startsWith("```") && seg.endsWith("```")) {
          const inner = seg.slice(3, -3).replace(/^[a-z0-9_-]*\r?\n/i, "");
          return (
            <div key={i} className="ai-code-block">
              <div className="ai-code-block-bar">
                <span>Code</span>
                <CopyButton label="Copy" value={inner} />
              </div>
              <pre>{inner}</pre>
            </div>
          );
        }
        return (
          <div key={i} className="ai-msg-prose">
            {seg}
          </div>
        );
      })}
    </div>
  );
}

export function AiSideChat({
  open,
  onClose,
  contextItems,
  onRemoveContext,
  onClearContext,
  onInsertReportSummary,
  onSaveFindingNote,
}: AiSideChatProps) {
  const [layout, setLayout] = useState<"docked" | "wide" | "fullscreen">("docked");
  const [panelView, setPanelView] = useState<"chat" | "configure" | "modes">("chat");
  const [presetId, setPresetId] = useState<string>("appsec-triage");
  const [customModes, setCustomModes] = useState<AiPreset[]>([]);
  const [newModeName, setNewModeName] = useState("");
  const [newModeSystem, setNewModeSystem] = useState("");
  const [newModeQuick, setNewModeQuick] = useState("");
  const [modeNote, setModeNote] = useState<string | null>(null);

  const [config, setConfig] = useState<AiConfig>(() => loadAiConfig());
  const [apiKey, setApiKey] = useState("");
  const [configStatus, setConfigStatus] = useState<string | null>(null);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [testingConn, setTestingConn] = useState(false);

  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const loadedCfg = loadAiConfig();
    setConfig(loadedCfg);
    void resolveApiKey(loadedCfg.provider).then((k) => setApiKey(k));
    void (async () => {
      try {
        const db = await getDatabase();
        const rows = await listCustomAiModes(db);
        setCustomModes(
          rows.map((r) => ({
            id: `custom:${r.name}`,
            label: `${r.name} (Custom)`,
            systemPrompt: r.system_prompt,
            quickPrompt: r.quick_prompt || "Analyse the attached context using this custom mode.",
            custom: true,
          })),
        );
      } catch {
        // DB unavailable.
      }
    })();
  }, [open]);

  const allPresets = useMemo(() => [...AI_PRESETS, ...customModes], [customModes]);
  const preset = presetById(presetId, customModes);
  const attached = useMemo(
    () => buildAttachedContextText(contextItems, config.strictRedaction, config.contextMaxChars),
    [contextItems, config.strictRedaction, config.contextMaxChars],
  );
  const attachedFinding = useMemo(
    () => contextItems.find((item) => item.findingRef !== undefined)?.findingRef ?? null,
    [contextItems],
  );

  if (!open) return null;

  function flashToast(msg: string) {
    setActionToast(msg);
    window.setTimeout(() => setActionToast((cur) => (cur === msg ? null : cur)), 2500);
  }

  async function handleSaveConfig(): Promise<void> {
    saveAiConfig(config);
    const res = await persistApiKeyByMode(config.provider, apiKey, config.keyStorage);
    setConfigStatus(`Saved. ${res.note}`);
  }

  async function handleTestConnection(): Promise<void> {
    setTestingConn(true);
    setConfigStatus(null);
    try {
      const bridge = (
        window as unknown as {
          electronAPI?: {
            aiTest?: (p: { provider: AiProvider; apiKey: string; baseUrl?: string; model?: string }) => Promise<{
              ok: boolean;
              message: string;
              models?: string[];
            }>;
          };
        }
      ).electronAPI?.aiTest;
      const res = bridge
        ? await bridge({ provider: config.provider, apiKey, baseUrl: config.baseUrl, model: config.model })
        : await testAiConnection({ provider: config.provider, apiKey, baseUrl: config.baseUrl, model: config.model });
      setConfigStatus(res.message);
      if (res.models && res.models.length > 0) {
        setOllamaModels(res.models);
      }
    } finally {
      setTestingConn(false);
    }
  }

  async function handleCreateCustomMode(): Promise<void> {
    if (!newModeName.trim() || !newModeSystem.trim()) {
      setModeNote("Enter both a mode name and system instructions.");
      return;
    }
    try {
      const db = await getDatabase();
      const saved = await saveCustomAiMode(db, {
        name: newModeName,
        systemPrompt: newModeSystem,
        quickPrompt: newModeQuick,
      });
      const entry: AiPreset = {
        id: `custom:${saved.name}`,
        label: `${saved.name} (Custom)`,
        systemPrompt: saved.system_prompt,
        quickPrompt: saved.quick_prompt || "Analyse the attached context using this custom mode.",
        custom: true,
      };
      setCustomModes((prev) => [...prev.filter((m) => m.id !== entry.id), entry]);
      setPresetId(entry.id);
      setNewModeName("");
      setNewModeSystem("");
      setNewModeQuick("");
      setModeNote(`Saved custom mode "${saved.name}".`);
    } catch (err) {
      setModeNote(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDeleteCustomMode(name: string): Promise<void> {
    try {
      const db = await getDatabase();
      await deleteCustomAiMode(db, name);
      setCustomModes((prev) => prev.filter((m) => m.id !== `custom:${name}`));
      if (presetId === `custom:${name}`) setPresetId("appsec-triage");
    } catch {
      // Ignore.
    }
  }

  async function handleSend(promptOverride?: string): Promise<void> {
    const prompt = (promptOverride ?? input).trim();
    if (!prompt || sending) return;
    setError(null);
    setSending(true);
    const activeConfig = loadAiConfig();
    setConfig(activeConfig);

    const userMsg: AiMessage = { role: "user", content: prompt, createdAt: new Date().toISOString() };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!promptOverride) setInput("");

    try {
      const resolvedKey = activeConfig.provider === "ollama" ? "" : (apiKey.trim() || (await resolveApiKey(activeConfig.provider)));
      const contextBlock = buildAttachedContextText(
        contextItems,
        activeConfig.strictRedaction,
        activeConfig.contextMaxChars,
      ).text;
      const apiMessages = nextHistory.map((m, idx) => ({
        role: m.role,
        content:
          idx === nextHistory.length - 1 && contextBlock
            ? `Attached Mapper context (${activeConfig.strictRedaction ? "redacted" : "raw"}):\n\n${contextBlock}\n\nOperator request:\n${m.content}`
            : m.content,
      }));

      const payload: AiChatRequest = {
        provider: activeConfig.provider,
        model: activeConfig.model,
        apiKey: resolvedKey,
        baseUrl: activeConfig.baseUrl,
        temperature: activeConfig.temperature,
        maxTokens: activeConfig.maxTokens,
        systemPrompt: preset.systemPrompt,
        messages: apiMessages,
      };

      const bridge = (
        window as unknown as { electronAPI?: { aiChat?: (p: AiChatRequest) => Promise<string> } }
      ).electronAPI?.aiChat;
      const reply = bridge ? await bridge(payload) : await callAiProvider(payload);
      setMessages((prev) => [...prev, { role: "assistant", content: reply, createdAt: new Date().toISOString() }]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSending(false);
    }
  }

  function exportTranscript(): void {
    const md = messages
      .map((m) => `### ${m.role === "user" ? "Operator" : "AI Assistant"} (${m.createdAt})\n\n${m.content}`)
      .join("\n\n---\n\n");
    downloadFile("mapper-ai-chat.md", [md || "# Mapper AI Chat\n\n(No messages yet.)"], "text/markdown;charset=utf-8");
  }

  return (
    <aside className={`ai-drawer ai-drawer-${layout}`} role="complementary" aria-label="AI Assistant side chat">
      <div className="ai-drawer-head">
        <div style={{ minWidth: 0 }}>
          <strong>AI Assistant (BYOK)</strong>
          <p className="panel-note" style={{ margin: 0, fontSize: "0.78rem" }}>
            {config.provider} · <code>{config.model}</code> · {config.strictRedaction ? "Redaction ON" : "Raw"}
          </p>
        </div>
        <div className="ai-head-actions">
          <button
            type="button"
            className={`button button-compact ${layout === "wide" ? "button-primary" : "button-secondary"}`}
            onClick={() => setLayout((l) => (l === "wide" ? "docked" : "wide"))}
            title="Toggle wide view"
          >
            Wide
          </button>
          <button
            type="button"
            className={`button button-compact ${layout === "fullscreen" ? "button-primary" : "button-secondary"}`}
            onClick={() => setLayout((l) => (l === "fullscreen" ? "docked" : "fullscreen"))}
            title="Toggle full-screen view"
          >
            {layout === "fullscreen" ? "Exit full" : "Full screen"}
          </button>
          <button type="button" className="button button-compact button-secondary" onClick={onClose} aria-label="Close AI side chat">
            ✕
          </button>
        </div>
      </div>

      <div className="ai-subnav" role="tablist" aria-label="AI Assistant panels">
        <button
          type="button"
          className={`ai-subtab ${panelView === "chat" ? "ai-subtab-active" : ""}`}
          onClick={() => setPanelView("chat")}
        >
          Chat
        </button>
        <button
          type="button"
          className={`ai-subtab ${panelView === "modes" ? "ai-subtab-active" : ""}`}
          onClick={() => setPanelView("modes")}
        >
          Modes ({allPresets.length})
        </button>
        <button
          type="button"
          className={`ai-subtab ${panelView === "configure" ? "ai-subtab-active" : ""}`}
          onClick={() => setPanelView("configure")}
        >
          Configure
        </button>
      </div>

      {actionToast ? (
        <div className="ai-toast" role="status">
          {actionToast}
        </div>
      ) : null}

      {panelView === "configure" ? (
        <div className="ai-panel-scroll">
          <label htmlFor="side-ai-provider">Provider</label>
          <select
            id="side-ai-provider"
            value={config.provider}
            onChange={(e) => {
              const nextProvider = e.target.value as AiProvider;
              setConfig((cur) => ({ ...cur, provider: nextProvider, model: DEFAULT_AI_MODELS[nextProvider] }));
              void resolveApiKey(nextProvider).then((k) => setApiKey(k));
            }}
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="gemini">Google Gemini</option>
            <option value="openrouter">OpenRouter</option>
            <option value="custom-openai">Custom OpenAI-Compatible (Groq, DeepSeek, Mistral, LM Studio…)</option>
            <option value="ollama">Local Ollama (100% offline)</option>
          </select>

          <label htmlFor="side-ai-model">Model</label>
          <input
            id="side-ai-model"
            type="text"
            value={config.model}
            onChange={(e) => setConfig((cur) => ({ ...cur, model: e.target.value }))}
          />
          {ollamaModels.length > 0 && config.provider === "ollama" ? (
            <div className="keyword-chips" style={{ marginBottom: "0.5rem" }}>
              {ollamaModels.slice(0, 8).map((m) => (
                <button
                  key={m}
                  type="button"
                  className="button button-compact button-secondary"
                  onClick={() => setConfig((cur) => ({ ...cur, model: m }))}
                >
                  {m}
                </button>
              ))}
            </div>
          ) : null}

          {config.provider === "ollama" || config.provider === "custom-openai" ? (
            <>
              <label htmlFor="side-ai-baseurl">Endpoint / Base URL</label>
              <input
                id="side-ai-baseurl"
                type="text"
                placeholder={config.provider === "ollama" ? "http://127.0.0.1:11434" : "https://api.groq.com/openai/v1/chat/completions"}
                value={config.baseUrl ?? ""}
                onChange={(e) => setConfig((cur) => ({ ...cur, baseUrl: e.target.value }))}
              />
            </>
          ) : null}

          {config.provider !== "ollama" ? (
            <>
              <label htmlFor="side-ai-key">API key</label>
              <input
                id="side-ai-key"
                type="password"
                autoComplete="off"
                placeholder="Paste your provider API key…"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <label htmlFor="side-ai-storage">API key storage (never plaintext, never exported)</label>
              <select
                id="side-ai-storage"
                value={config.keyStorage}
                onChange={(e) => setConfig((cur) => ({ ...cur, keyStorage: e.target.value as AiKeyStorageMode }))}
              >
                <option value="memory">Memory only (cleared on exit)</option>
                <option value="keychain">OS Keychain (Electron safeStorage)</option>
                <option value="db-encrypted">Encrypted in local PGlite DB (AES-256-GCM)</option>
              </select>
            </>
          ) : null}

          <div className="auth-cookie-row" style={{ marginTop: "0.5rem" }}>
            <div>
              <label htmlFor="side-ai-temp">Temperature ({config.temperature})</label>
              <input
                id="side-ai-temp"
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={config.temperature}
                onChange={(e) => setConfig((cur) => ({ ...cur, temperature: Number(e.target.value) }))}
              />
            </div>
            <div>
              <label htmlFor="side-ai-max">Max output tokens</label>
              <input
                id="side-ai-max"
                type="number"
                min={200}
                max={8000}
                value={config.maxTokens}
                onChange={(e) => setConfig((cur) => ({ ...cur, maxTokens: Math.max(200, Math.min(8000, Number(e.target.value) || 1500)) }))}
              />
            </div>
          </div>

          <label htmlFor="side-ai-ctx">Context character budget</label>
          <select
            id="side-ai-ctx"
            value={config.contextMaxChars}
            onChange={(e) => setConfig((cur) => ({ ...cur, contextMaxChars: Number(e.target.value) }))}
          >
            <option value={4000}>Compact (4,000 chars ~1k tokens)</option>
            <option value={16000}>Balanced (16,000 chars ~4k tokens)</option>
            <option value={32000}>Deep (32,000 chars ~8k tokens)</option>
          </select>

          <label className="field-check" style={{ marginTop: "0.5rem" }}>
            <input
              type="checkbox"
              checked={config.strictRedaction}
              onChange={(e) => setConfig((cur) => ({ ...cur, strictRedaction: e.target.checked }))}
            />
            Strict redaction gate (scrubs cookies, auth headers, keys &amp; JWTs)
          </label>

          <div className="form-actions" style={{ marginTop: "0.75rem" }}>
            <button type="button" className="button button-primary" onClick={() => void handleSaveConfig()}>
              Save configuration
            </button>
            <button type="button" className="button button-secondary" disabled={testingConn} onClick={() => void handleTestConnection()}>
              {testingConn ? "Testing…" : "Test connection"}
            </button>
          </div>
          {configStatus ? <p className="panel-note" role="status">{configStatus}</p> : null}
        </div>
      ) : panelView === "modes" ? (
        <div className="ai-panel-scroll">
          <div className="visual-pane-header" style={{ marginBottom: 0 }}>
            <strong>Built-in &amp; Custom Modes ({allPresets.length})</strong>
          </div>
          <p className="panel-note" style={{ margin: "0 0 0.25rem" }}>
            Pick a built-in mode (including <strong>Web Security Mentor</strong> for learners) or expand below to create custom modes saved locally in PGlite.
          </p>

          <details className="advanced-section" style={{ marginTop: "0.2rem", marginBottom: "0.45rem" }}>
            <summary>+ Create Custom Mode</summary>
            <div className="field" style={{ marginTop: "0.6rem" }}>
              <label htmlFor="custom-mode-name">Mode name</label>
              <input
                id="custom-mode-name"
                type="text"
                placeholder="e.g. Bug Bounty Scope Reviewer"
                value={newModeName}
                onChange={(e) => setNewModeName(e.target.value)}
              />
            </div>
            <div className="field" style={{ marginTop: "0.6rem" }}>
              <label htmlFor="custom-mode-sys">System prompt</label>
              <textarea
                id="custom-mode-sys"
                rows={3}
                placeholder="Describe the assistant's focus, tone, and defensive output format…"
                value={newModeSystem}
                onChange={(e) => setNewModeSystem(e.target.value)}
              />
            </div>
            <div className="field" style={{ marginTop: "0.6rem" }}>
              <label htmlFor="custom-mode-quick">Quick-run prompt (optional)</label>
              <input
                id="custom-mode-quick"
                type="text"
                placeholder="One-click starter prompt for this mode…"
                value={newModeQuick}
                onChange={(e) => setNewModeQuick(e.target.value)}
              />
            </div>
            <button type="button" className="button button-primary" style={{ marginTop: "0.65rem" }} onClick={() => void handleCreateCustomMode()}>
              Save custom mode
            </button>
          </details>
          {modeNote ? <p className="panel-note" role="status" style={{ margin: "0 0 0.35rem" }}>{modeNote}</p> : null}

          <ul className="ai-modes-list">
            {allPresets.map((p) => (
              <li key={p.id} className={`ai-mode-card ${presetId === p.id ? "ai-mode-card-active" : ""}`}>
                <div className="ai-mode-card-body">
                  <div className="ai-mode-card-head">
                    <strong>{p.label}</strong>
                    {p.custom ? <span className="kind-badge">Custom</span> : null}
                  </div>
                  <p className="panel-note" style={{ margin: "0.2rem 0 0", fontSize: "0.8rem" }}>{p.quickPrompt}</p>
                </div>
                <div style={{ display: "flex", gap: "0.3rem", flexShrink: 0 }}>
                  <button
                    type="button"
                    className={`button button-compact ${presetId === p.id ? "button-primary" : "button-secondary"}`}
                    onClick={() => {
                      setPresetId(p.id);
                      setPanelView("chat");
                    }}
                  >
                    {presetId === p.id ? "Active" : "Use"}
                  </button>
                  {p.custom ? (
                    <button
                      type="button"
                      className="button button-compact button-secondary"
                      onClick={() => void handleDeleteCustomMode(p.id.replace(/^custom:/, ""))}
                    >
                      Delete
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <div className="ai-drawer-controls">
            <select
              aria-label="Active AI mode"
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
              style={{ flex: 1 }}
            >
              {allPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button button-compact button-secondary"
              disabled={sending}
              onClick={() => void handleSend(preset.quickPrompt)}
            >
              Run mode
            </button>
          </div>

          {contextItems.length > 0 ? (
            <div className="ai-context-basket">
              <div className="visual-pane-header" style={{ marginBottom: "0.35rem" }}>
                <span>
                  Attached ({contextItems.length} · ~{attached.estimatedTokens} tokens)
                </span>
                <div style={{ display: "flex", gap: "0.35rem" }}>
                  <button type="button" className="link-button" onClick={() => setShowPreview((v) => !v)}>
                    {showPreview ? "Hide payload" : "Preview"}
                  </button>
                  <button type="button" className="link-button" onClick={onClearContext}>
                    Clear
                  </button>
                </div>
              </div>
              <div className="ai-context-chips">
                {contextItems.map((item) => (
                  <span key={item.id} className="ai-context-chip">
                    <span className="kind-badge">{item.kind}</span> {item.title.slice(0, 34)}
                    <button
                      type="button"
                      className="ai-chip-remove"
                      aria-label={`Remove ${item.title}`}
                      onClick={() => onRemoveContext(item.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              {showPreview ? <pre className="code-preview" style={{ maxHeight: "150px", marginTop: "0.4rem" }}>{attached.text}</pre> : null}
            </div>
          ) : (
            <p className="panel-note" style={{ padding: "0.45rem 0.85rem", margin: 0, fontSize: "0.82rem" }}>
              Use <strong>Send to AI</strong> on Overview, Structure/Code Flow, Visual, Resources, Endpoints, Technology, Findings, Domain Recon, or SSH Inventory to attach context.
            </p>
          )}

          <div className="ai-messages">
            {messages.length === 0 ? (
              <p className="panel-note">
                Active mode: <strong>{preset.label}</strong>. Tip: Switch to <strong>Web Security Mentor</strong> for beginner-friendly explanations, or open <strong>Configure</strong> to set your provider &amp; encrypted key storage.
              </p>
            ) : (
              messages.map((msg, idx) => (
                <article key={idx} className={`ai-msg ai-msg-${msg.role}`}>
                  <div className="ai-msg-meta">
                    <strong>{msg.role === "user" ? "You" : "AI Assistant"}</strong>
                    {msg.role === "assistant" ? (
                      <div className="ai-reply-actions">
                        <CopyButton label="Copy" value={msg.content} />
                        {onInsertReportSummary ? (
                          <button
                            type="button"
                            className="button button-compact button-secondary"
                            onClick={() => {
                              onInsertReportSummary(msg.content);
                              flashToast("Inserted into Report Executive Summary (included in PDF & Markdown exports).");
                            }}
                          >
                            Insert in Report
                          </button>
                        ) : null}
                        {onSaveFindingNote && attachedFinding ? (
                          <button
                            type="button"
                            className="button button-compact button-secondary"
                            onClick={() => {
                              void onSaveFindingNote(attachedFinding, msg.content).then(() =>
                                flashToast(`Saved note on "${attachedFinding.title}" (included in PDF & Markdown exports).`),
                              );
                            }}
                          >
                            Save as Finding Note
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <FormattedAiBody content={msg.content} />
                </article>
              ))
            )}
            {error ? (
              <div className="blocked-message" role="alert">
                <strong>AI request failed</strong>
                <p>{error}</p>
              </div>
            ) : null}
          </div>

          <form
            className="ai-composer"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
          >
            <textarea
              rows={3}
              aria-label="Ask AI assistant"
              placeholder="Ask about findings, code flow, headers, remediation, or learning concepts…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <div className="ai-composer-actions">
              <div style={{ display: "flex", gap: "0.35rem" }}>
                <button type="button" className="button button-compact button-secondary" onClick={exportTranscript} disabled={messages.length === 0}>
                  Export MD
                </button>
                <button type="button" className="button button-compact button-secondary" onClick={() => setMessages([])} disabled={messages.length === 0}>
                  Clear chat
                </button>
              </div>
              <button type="submit" className="button button-primary" disabled={sending || input.trim() === ""}>
                {sending ? "Thinking…" : "Send"}
              </button>
            </div>
          </form>
        </>
      )}
    </aside>
  );
}
