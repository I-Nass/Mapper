/**
 * Optional Bring-Your-Own-Key (BYOK) defensive AI assistant core.
 *
 * Pure TypeScript + native fetch (zero external SDKs). Supports OpenAI,
 * Anthropic, Google Gemini, OpenRouter, and local Ollama. Includes a strict
 * redaction gate (on by default) and defensive authorized-audit system prompts.
 */

export type AiProvider = "openai" | "anthropic" | "gemini" | "openrouter" | "ollama";

export type AiPresetId = "appsec-triage" | "code-flow" | "infra-hardening" | "report-writer";

export interface AiConfig {
  provider: AiProvider;
  model: string;
  baseUrl?: string;
  strictRedaction: boolean;
  rememberKeyInKeychain?: boolean;
}

export interface AiContextItem {
  id: string;
  kind: "finding" | "indicator" | "source" | "codeflow" | "visual" | "domain" | "ssh" | "session";
  title: string;
  content: string;
}

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface AiPreset {
  id: AiPresetId;
  label: string;
  systemPrompt: string;
  quickPrompt: string;
}

export const DEFAULT_AI_MODELS: Record<AiProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-2.5-flash",
  openrouter: "openai/gpt-4o-mini",
  ollama: "llama3.1",
};

const DEFENSIVE_PREAMBLE =
  "You are an authorized defensive security and application-architecture assistant embedded inside Mapper, a read-only reconnaissance and mapping desktop tool. " +
  "Your role is strictly defensive: explain observed client-side code, prioritize passive exposure and misconfiguration findings, recommend defensive verification checks and remediations, and draft clear engineering/audit summaries. " +
  "Do not generate offensive exploit payloads, weaponized attack scripts, or unauthorized intrusion instructions.";

export const AI_PRESETS: readonly AiPreset[] = [
  {
    id: "appsec-triage",
    label: "Defensive AppSec Triage",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on triaging findings and CWE indicators, identifying likely false positives, explaining root causes, and providing concrete remediation steps.`,
    quickPrompt: "Prioritize the attached findings, flag any likely false positives, and outline defensive verification and remediation steps.",
  },
  {
    id: "code-flow",
    label: "Frontend & Code Flow Explainer",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on explaining JavaScript/TypeScript functions, call graphs, shared state lineage, and API interactions in plain engineering language.`,
    quickPrompt: "Explain what the attached code/functions do, how data flows between them, and any defensive hardening improvements.",
  },
  {
    id: "infra-hardening",
    label: "Infrastructure & DNS Hardening",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on reviewing TLS, HTTP security headers, DNS/SPF/DMARC/CAA posture, and read-only SSH listener/service inventories.`,
    quickPrompt: "Review the attached DNS, TLS, header, or server inventory posture and list the top hardening priorities.",
  },
  {
    id: "report-writer",
    label: "Executive & Audit Report Writer",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on translating technical evidence into concise, non-alarmist executive summaries and structured remediation checklists.`,
    quickPrompt: "Draft a concise executive summary and prioritized remediation checklist from the attached evidence.",
  },
];

export function presetById(id: AiPresetId): AiPreset {
  return AI_PRESETS.find((p) => p.id === id) ?? AI_PRESETS[0];
}

/**
 * Scrub credentials, cookies, auth headers, and common API keys before
 * sending context to an external AI provider.
 */
export function redactAiText(text: string): string {
  return text
    .replace(/\b(authorization\s*[:=]\s*(?:bearer|basic)\s+)[^\s"'`<>]+/gi, "$1[REDACTED]")
    .replace(/\b((?:set-)?cookie\s*[:=]\s*)[^\r\n]+/gi, "$1[REDACTED]")
    .replace(/\b(api[_-]?key|secret|token|password)\s*([:=]\s*["']?)[^"'\s,}]{6,}(["']?)/gi, "$1$2[REDACTED]$3")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED:AWS_KEY]")
    .replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, "[REDACTED:GOOGLE_KEY]")
    .replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/g, "[REDACTED:OPENAI_KEY]")
    .replace(/\b(?:pk|sk)_(?:live|test)_[0-9A-Za-z]{16,}\b/g, "[REDACTED:STRIPE_KEY]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[REDACTED:GITHUB_TOKEN]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED:JWT]");
}

export function buildAttachedContextText(items: readonly AiContextItem[], strictRedaction: boolean, maxChars = 16_000): {
  text: string;
  estimatedTokens: number;
} {
  if (items.length === 0) return { text: "", estimatedTokens: 0 };
  const chunks: string[] = [];
  let used = 0;
  for (const item of items) {
    const raw = `### [${item.kind.toUpperCase()}] ${item.title}\n${item.content.trim()}`;
    const body = strictRedaction ? redactAiText(raw) : raw;
    if (used + body.length > maxChars) {
      const remaining = Math.max(0, maxChars - used);
      if (remaining > 80) chunks.push(`${body.slice(0, remaining)}\n...[truncated]`);
      break;
    }
    chunks.push(body);
    used += body.length + 2;
  }
  const text = chunks.join("\n\n");
  return { text, estimatedTokens: Math.ceil(text.length / 4) };
}

export interface AiChatRequest {
  provider: AiProvider;
  model: string;
  apiKey: string;
  baseUrl?: string;
  systemPrompt: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}

export async function callAiProvider(request: AiChatRequest, fetcher: typeof fetch = fetch): Promise<string> {
  const model = request.model.trim() || DEFAULT_AI_MODELS[request.provider];
  if (request.provider !== "ollama" && request.apiKey.trim() === "") {
    throw new Error("Paste an API key in Settings → AI Assistant before sending a message.");
  }

  if (request.provider === "openai" || request.provider === "openrouter") {
    const endpoint =
      request.baseUrl?.trim() ||
      (request.provider === "openrouter"
        ? "https://openrouter.ai/api/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions");
    const res = await fetcher(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${request.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: request.systemPrompt }, ...request.messages],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`Provider returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content?.trim() || "(Empty response)";
  }

  if (request.provider === "anthropic") {
    const endpoint = request.baseUrl?.trim() || "https://api.anthropic.com/v1/messages";
    const res = await fetcher(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": request.apiKey.trim(),
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        system: request.systemPrompt,
        messages: request.messages,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`Anthropic returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
    const data = (await res.json()) as { content?: Array<{ text?: string }> };
    return data.content?.map((c) => c.text ?? "").join("").trim() || "(Empty response)";
  }

  if (request.provider === "gemini") {
    const base = request.baseUrl?.trim() || "https://generativelanguage.googleapis.com/v1beta";
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(request.apiKey.trim())}`;
    const res = await fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.systemPrompt }] },
        contents: request.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`Gemini returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
    const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() || "(Empty response)";
  }

  // Local Ollama
  const ollamaBase = (request.baseUrl?.trim() || "http://127.0.0.1:11434").replace(/\/$/, "");
  const res = await fetcher(`${ollamaBase}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [{ role: "system", content: request.systemPrompt }, ...request.messages],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content?.trim() || "(Empty response)";
}
