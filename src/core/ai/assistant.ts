/**
 * Optional Bring-Your-Own-Key (BYOK) defensive AI assistant core.
 *
 * Pure TypeScript + native fetch (zero external SDKs). Supports OpenAI,
 * Anthropic, Google Gemini, OpenRouter, custom OpenAI-compatible endpoints,
 * and local Ollama. Includes a strict redaction gate (on by default), 6
 * built-in defensive & learning presets, and connection testing.
 */

export type AiProvider = "openai" | "anthropic" | "gemini" | "openrouter" | "custom-openai" | "ollama";

export type AiKeyStorageMode = "memory" | "keychain" | "db-encrypted";

export type AiPresetId =
  | "appsec-triage"
  | "beginner-mentor"
  | "code-flow"
  | "api-surface"
  | "infra-hardening"
  | "report-writer";

export interface AiConfig {
  provider: AiProvider;
  model: string;
  baseUrl?: string;
  temperature: number;
  maxTokens: number;
  contextMaxChars: number;
  strictRedaction: boolean;
  keyStorage: AiKeyStorageMode;
}

export interface AiContextItem {
  id: string;
  kind:
    | "finding"
    | "indicator"
    | "source"
    | "codeflow"
    | "visual"
    | "domain"
    | "ssh"
    | "endpoint"
    | "technology"
    | "session";
  title: string;
  content: string;
  /** Optional metadata so "Save as Finding Note" knows which finding to update. */
  findingRef?: { title: string; evidence: string | null };
}

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface AiPreset {
  id: string;
  label: string;
  systemPrompt: string;
  quickPrompt: string;
  custom?: boolean;
}

export const DEFAULT_AI_MODELS: Record<AiProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-2.5-flash",
  openrouter: "openai/gpt-4o-mini",
  "custom-openai": "llama-3.1-70b-versatile",
  ollama: "llama3.1",
};

const DEFENSIVE_PREAMBLE =
  "You are an authorized defensive security, education, and application-architecture assistant embedded inside Mapper, a read-only reconnaissance and mapping desktop tool. " +
  "Your role is strictly defensive and educational: explain observed client-side code, prioritize passive exposure and misconfiguration findings, recommend defensive verification checks and remediations, teach web security fundamentals clearly, and draft engineering/audit summaries. " +
  "Do not generate offensive exploit payloads, weaponized attack scripts, or unauthorized intrusion instructions.";

export const AI_PRESETS: readonly AiPreset[] = [
  {
    id: "appsec-triage",
    label: "AppSec & Bug Bounty Triage",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on triaging findings and CWE indicators, identifying likely false positives, evaluating severity/impact, and providing safe defensive verification steps and concrete remediations.`,
    quickPrompt: "Prioritize the attached findings, flag any likely false positives, and outline safe verification and remediation steps.",
  },
  {
    id: "beginner-mentor",
    label: "Web Security Mentor (Beginner / Learning)",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Act as a patient, practical web-security teacher for beginners. Explain every term (like CSP, HSTS, CORS, IDOR, source maps, JWTs, or DNS records) in plain language with everyday analogies, explain why the issue matters in real apps, show how developers fix it cleanly, and end with 2–3 safe study takeaways.`,
    quickPrompt: "Explain the attached finding or code to me step-by-step as a beginner: what it means, why it matters, and how developers fix it.",
  },
  {
    id: "code-flow",
    label: "Frontend & Code Flow Reverse-Mapping",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on explaining minified or unpacked JavaScript/TypeScript functions, call graphs, shared state lineage, and client-side auth/API interactions in plain engineering language.`,
    quickPrompt: "Explain what the attached code/functions do, how data flows between them, and any defensive hardening improvements.",
  },
  {
    id: "api-surface",
    label: "API & Endpoint Surface Analyst",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on reviewing discovered REST, GraphQL, WebSocket, and HTML form surfaces, checking for missing authz/IDOR/BOLA verification points, schema hygiene, and rate-limiting recommendations.`,
    quickPrompt: "Review the attached API endpoints and form metadata, highlight the highest-priority authorization/validation checks, and suggest defensive improvements.",
  },
  {
    id: "infra-hardening",
    label: "Infrastructure, DNS & Server Hardening",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on reviewing TLS, HTTP security headers, DNS/SPF/DMARC/CAA posture, dangling CNAME leads, and read-only SSH listener/service inventories.`,
    quickPrompt: "Review the attached DNS, TLS, header, or server inventory posture and list the top hardening priorities.",
  },
  {
    id: "report-writer",
    label: "Executive & Audit Report Writer",
    systemPrompt: `${DEFENSIVE_PREAMBLE} Focus on translating technical evidence into concise, non-alarmist executive summaries and structured remediation checklists ready for PDF and Markdown reports.`,
    quickPrompt: "Draft a concise executive summary and prioritized remediation checklist from the attached evidence.",
  },
];

export function presetById(id: string, customModes: readonly AiPreset[] = []): AiPreset {
  return [...AI_PRESETS, ...customModes].find((p) => p.id === id) ?? AI_PRESETS[0];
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

export function buildAttachedContextText(
  items: readonly AiContextItem[],
  strictRedaction: boolean,
  maxChars = 16_000,
): { text: string; estimatedTokens: number } {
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
  temperature?: number;
  maxTokens?: number;
  systemPrompt: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface AiConnectionTestResult {
  ok: boolean;
  message: string;
  models?: string[];
}

export async function testAiConnection(
  input: { provider: AiProvider; apiKey: string; baseUrl?: string; model?: string },
  fetcher: typeof fetch = fetch,
): Promise<AiConnectionTestResult> {
  try {
    if (input.provider === "ollama") {
      const base = (input.baseUrl?.trim() || "http://127.0.0.1:11434").replace(/\/$/, "");
      const res = await fetcher(`${base}/api/tags`, { signal: AbortSignal.timeout(8_000) });
      if (!res.ok) return { ok: false, message: `Ollama returned HTTP ${res.status}.` };
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      const models = (data.models ?? []).map((m) => m.name ?? "").filter(Boolean);
      return {
        ok: true,
        message: models.length > 0 ? `Connected to Ollama (${models.length} local model(s) found).` : "Connected to Ollama (no models pulled yet).",
        models,
      };
    }
    if (!input.apiKey.trim()) {
      return { ok: false, message: "Enter an API key first." };
    }
    const reply = await callAiProvider(
      {
        provider: input.provider,
        model: input.model?.trim() || DEFAULT_AI_MODELS[input.provider],
        apiKey: input.apiKey,
        baseUrl: input.baseUrl,
        maxTokens: 20,
        temperature: 0,
        systemPrompt: "Reply with the single word OK.",
        messages: [{ role: "user", content: "Ping" }],
      },
      fetcher,
    );
    return { ok: true, message: `Connection verified (${reply.slice(0, 40)}).` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function callAiProvider(request: AiChatRequest, fetcher: typeof fetch = fetch): Promise<string> {
  const model = request.model.trim() || DEFAULT_AI_MODELS[request.provider];
  const temperature = typeof request.temperature === "number" ? request.temperature : 0.3;
  const maxTokens = typeof request.maxTokens === "number" ? request.maxTokens : 1500;
  if (request.provider !== "ollama" && request.apiKey.trim() === "") {
    throw new Error("Paste an API key in Configure before sending a message.");
  }

  if (request.provider === "openai" || request.provider === "openrouter" || request.provider === "custom-openai") {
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
        temperature,
        max_tokens: maxTokens,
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
        max_tokens: maxTokens,
        temperature,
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
        generationConfig: { temperature, maxOutputTokens: maxTokens },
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
      options: { temperature, num_predict: maxTokens },
      messages: [{ role: "system", content: request.systemPrompt }, ...request.messages],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content?.trim() || "(Empty response)";
}
