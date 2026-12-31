import { useEffect, useMemo, useState } from "react";

import {
  AI_PRESETS,
  buildAttachedContextText,
  callAiProvider,
  presetById,
  type AiChatRequest,
  type AiContextItem,
  type AiMessage,
  type AiPresetId,
} from "../../core/ai/assistant.ts";
import { loadAiConfig, resolveApiKey } from "../aiConfig.ts";
import { CopyButton } from "./CopyButton.tsx";
import { downloadFile } from "../download.ts";

interface AiSideChatProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  contextItems: readonly AiContextItem[];
  onRemoveContext: (id: string) => void;
  onClearContext: () => void;
}

export function AiSideChat({
  open,
  onClose,
  onOpenSettings,
  contextItems,
  onRemoveContext,
  onClearContext,
}: AiSideChatProps) {
  const [presetId, setPresetId] = useState<AiPresetId>("appsec-triage");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [config, setConfig] = useState(() => loadAiConfig());

  useEffect(() => {
    if (open) setConfig(loadAiConfig());
  }, [open]);

  const preset = presetById(presetId);
  const attached = useMemo(
    () => buildAttachedContextText(contextItems, config.strictRedaction),
    [contextItems, config.strictRedaction],
  );

  if (!open) return null;

  async function handleSend(promptOverride?: string): Promise<void> {
    const prompt = (promptOverride ?? input).trim();
    if (!prompt || sending) return;
    setError(null);
    setSending(true);
    const activeConfig = loadAiConfig();
    setConfig(activeConfig);

    const userMsg: AiMessage = {
      role: "user",
      content: prompt,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!promptOverride) setInput("");

    try {
      const apiKey = activeConfig.provider === "ollama" ? "" : await resolveApiKey(activeConfig.provider);
      const contextBlock = buildAttachedContextText(contextItems, activeConfig.strictRedaction).text;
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
        apiKey,
        baseUrl: activeConfig.baseUrl,
        systemPrompt: preset.systemPrompt,
        messages: apiMessages,
      };

      const bridge = (
        window as unknown as { electronAPI?: { aiChat?: (p: AiChatRequest) => Promise<string> } }
      ).electronAPI?.aiChat;
      const reply = bridge ? await bridge(payload) : await callAiProvider(payload);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: reply, createdAt: new Date().toISOString() },
      ]);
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
    <aside className="ai-drawer" role="complementary" aria-label="AI Assistant side chat">
      <div className="ai-drawer-head">
        <div>
          <strong>AI Assistant (BYOK)</strong>
          <p className="panel-note" style={{ margin: 0 }}>
            {config.provider} · {config.model} · {config.strictRedaction ? "Strict redaction ON" : "Raw context"}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.35rem" }}>
          <button type="button" className="button button-secondary" onClick={onOpenSettings}>
            Configure
          </button>
          <button type="button" className="button button-secondary" onClick={onClose} aria-label="Close AI side chat">
            ✕
          </button>
        </div>
      </div>

      <div className="ai-drawer-controls">
        <label htmlFor="ai-preset" className="panel-note" style={{ margin: 0 }}>
          Focus preset
        </label>
        <select
          id="ai-preset"
          value={presetId}
          onChange={(e) => setPresetId(e.target.value as AiPresetId)}
        >
          {AI_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button button-secondary"
          disabled={sending}
          onClick={() => void handleSend(preset.quickPrompt)}
        >
          Run preset
        </button>
      </div>

      {contextItems.length > 0 ? (
        <div className="ai-context-basket">
          <div className="visual-pane-header" style={{ marginBottom: "0.35rem" }}>
            <span>
              Attached context ({contextItems.length} · ~{attached.estimatedTokens} tokens)
            </span>
            <div style={{ display: "flex", gap: "0.35rem" }}>
              <button
                type="button"
                className="link-button"
                onClick={() => setShowPreview((v) => !v)}
              >
                {showPreview ? "Hide payload" : "Preview"}
              </button>
              <button type="button" className="link-button" onClick={onClearContext}>
                Clear all
              </button>
            </div>
          </div>
          <div className="ai-context-chips">
            {contextItems.map((item) => (
              <span key={item.id} className="ai-context-chip">
                <span className="kind-badge">{item.kind}</span> {item.title.slice(0, 38)}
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
        <p className="panel-note" style={{ padding: "0.5rem 0.85rem", margin: 0 }}>
          Use <strong>Send to AI</strong> on any finding, indicator, code snippet, visual element, domain, or SSH result to attach context here.
        </p>
      )}

      <div className="ai-messages">
        {messages.length === 0 ? (
          <p className="panel-note">
            Hidden by default. Requests go directly to your chosen provider (or local Ollama) with a defensive security system prompt.
          </p>
        ) : (
          messages.map((msg, idx) => (
            <article key={idx} className={`ai-msg ai-msg-${msg.role}`}>
              <div className="ai-msg-meta">
                <strong>{msg.role === "user" ? "You" : "AI Assistant"}</strong>
                {msg.role === "assistant" ? <CopyButton label="Copy" value={msg.content} /> : null}
              </div>
              <pre className="ai-msg-body">{msg.content}</pre>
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
          placeholder="Ask about findings, code flow, headers, remediation, or report summaries…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <div className="ai-composer-actions">
          <div style={{ display: "flex", gap: "0.35rem" }}>
            <button type="button" className="button button-secondary" onClick={exportTranscript} disabled={messages.length === 0}>
              Export MD
            </button>
            <button type="button" className="button button-secondary" onClick={() => setMessages([])} disabled={messages.length === 0}>
              Clear chat
            </button>
          </div>
          <button type="submit" className="button button-primary" disabled={sending || input.trim() === ""}>
            {sending ? "Thinking…" : "Send"}
          </button>
        </div>
      </form>
    </aside>
  );
}
