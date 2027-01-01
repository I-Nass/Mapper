import { useEffect, useMemo, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import {
  autoPeelEncoded,
  decodeEncodedValue,
  detectEncodings,
  encodeValue,
  sha256Hex,
  type EncodeKind,
  type EncodingKind,
} from "../../core/analysis/encoding.ts";
import { shannonEntropy } from "../../core/exposure/detect.ts";
import { analyseCsp } from "../../core/exposure/posture.ts";
import { CopyButton } from "./CopyButton.tsx";

const DECODE_MODES: ReadonlyArray<{ id: EncodingKind; label: string; group: string }> = [
  { id: "base64", label: "Base64", group: "Common" },
  { id: "base64url", label: "Base64URL", group: "Common" },
  { id: "jwt", label: "JWT Inspector", group: "Auth & Web" },
  { id: "basic-auth", label: "HTTP Basic Auth", group: "Auth & Web" },
  { id: "url", label: "URL Percent", group: "Auth & Web" },
  { id: "query-string", label: "Query String / Params", group: "Auth & Web" },
  { id: "cookie", label: "Cookie / Set-Cookie", group: "Auth & Web" },
  { id: "data-uri", label: "Data URI", group: "Auth & Web" },
  { id: "html", label: "HTML Entities", group: "Common" },
  { id: "unicode", label: "Unicode / JS Escapes", group: "Common" },
  { id: "hex", label: "Hex Bytes", group: "Common" },
  { id: "timestamp", label: "Unix Timestamp", group: "IDs & Crypto" },
  { id: "uuid-ulid", label: "UUID / ULID", group: "IDs & Crypto" },
  { id: "punycode", label: "Punycode / IDN", group: "IDs & Crypto" },
  { id: "pem", label: "PEM Certificate / Key", group: "IDs & Crypto" },
  { id: "base32", label: "Base32 (TOTP / IDs)", group: "Obfuscation" },
  { id: "base58", label: "Base58", group: "Obfuscation" },
  { id: "binary", label: "Binary (8-bit)", group: "Obfuscation" },
  { id: "octal", label: "Octal", group: "Obfuscation" },
  { id: "rot13", label: "ROT13", group: "Obfuscation" },
  { id: "js-charcode", label: "JS CharCode", group: "Obfuscation" },
  { id: "quoted-printable", label: "Quoted-Printable", group: "Obfuscation" },
];

const ENCODE_MODES: ReadonlyArray<{ id: EncodeKind; label: string }> = [
  { id: "base64", label: "Base64" },
  { id: "base64url", label: "Base64URL" },
  { id: "url", label: "URL Percent" },
  { id: "hex", label: "Hex" },
  { id: "html", label: "HTML Entities" },
  { id: "unicode", label: "Unicode \\u" },
  { id: "binary", label: "Binary" },
  { id: "rot13", label: "ROT13" },
];

interface EncodingDecoderProps {
  initialValue?: string;
  seed?: { value: string; key: number } | null;
  onSendToAi?: (item: AiContextItem) => void;
  asModal?: boolean;
  onClose?: () => void;
}

export function EncodingDecoder({
  initialValue = "",
  seed = null,
  onSendToAi,
  asModal = false,
  onClose,
}: EncodingDecoderProps) {
  const [toolTab, setToolTab] = useState<"decode" | "encode" | "csp" | "hash">("decode");
  const [mode, setMode] = useState<EncodingKind>("base64");
  const [encodeMode, setEncodeMode] = useState<EncodeKind>("base64");
  const [input, setInput] = useState(initialValue);
  const [output, setOutput] = useState("");
  const [peelSteps, setPeelSteps] = useState<ReturnType<typeof autoPeelEncoded>>([]);
  const [error, setError] = useState<string | null>(null);
  const [cspInput, setCspInput] = useState("");
  const [sha256Out, setSha256Out] = useState<string>("");

  useEffect(() => {
    const val = seed?.value || initialValue;
    if (val) {
      setInput(val);
      setToolTab("decode");
      const det = detectEncodings(val);
      if (det.candidates[0]) setMode(det.candidates[0].kind);
    }
  }, [initialValue, seed?.key, seed?.value]);

  const detection = useMemo(() => detectEncodings(input), [input]);
  const entropy = useMemo(() => (input.trim() ? shannonEntropy(input.trim()) : 0), [input]);
  const cspResult = useMemo(() => (cspInput.trim() ? analyseCsp(cspInput) : null), [cspInput]);

  useEffect(() => {
    if (toolTab !== "hash" || !input.trim()) {
      setSha256Out("");
      return;
    }
    let active = true;
    void sha256Hex(input).then((hex) => {
      if (active) setSha256Out(hex);
    });
    return () => {
      active = false;
    };
  }, [toolTab, input]);

  function runDecode(nextMode: EncodingKind = mode): void {
    setMode(nextMode);
    setPeelSteps([]);
    setError(null);
    if (!input.trim()) {
      setOutput("");
      return;
    }
    try {
      setOutput(decodeEncodedValue(nextMode, input));
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  function runAutoPeel(): void {
    setError(null);
    const steps = autoPeelEncoded(input, 5);
    setPeelSteps(steps);
    if (steps.length === 0) {
      setOutput("");
      setError("Auto-peel could not detect a supported encoding layer. Pick a format manually.");
    } else {
      setOutput(steps[steps.length - 1].output);
    }
  }

  function runEncode(nextMode: EncodeKind = encodeMode): void {
    setEncodeMode(nextMode);
    setError(null);
    try {
      setOutput(encodeValue(nextMode, input));
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  const content = (
    <div className="workbench-body">
      <div className="visual-pane-header" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
        <strong>Analyst Decoder &amp; Security Workbench (Offline)</strong>
        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
          {(
            [
              ["decode", "Decode & Auto-Peel"],
              ["encode", "Encode"],
              ["csp", "CSP Evaluator"],
              ["hash", "Hash & Entropy"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`button button-compact ${toolTab === id ? "button-primary" : "button-secondary"}`}
              onClick={() => {
                setToolTab(id);
                setError(null);
              }}
            >
              {label}
            </button>
          ))}
          {onClose ? (
            <button type="button" className="button button-compact button-secondary" onClick={onClose}>
              Close
            </button>
          ) : null}
        </div>
      </div>

      {toolTab === "decode" ? (
        <>
          <p className="panel-note">
            22 local formats (JWT, Basic Auth, Query Params, Cookies, Data URIs, Timestamps, UUID/ULID, Punycode, PEM, Base32/58/64, Hex, Binary, Octal, ROT13, JS CharCode). Output is plain text and never executed.
          </p>
          <textarea
            rows={4}
            aria-label="Encoded value to decode"
            placeholder="Paste a JWT, Base64, Basic Auth header, Data URI, timestamp, UUID/ULID, Cookie, Punycode, or obfuscated string…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            style={{ width: "100%" }}
          />
          {detection.candidates.length > 0 ? (
            <div className="keyword-chips">
              <span className="panel-note" style={{ margin: 0 }}>Detected:</span>
              {detection.candidates.slice(0, 6).map((c) => (
                <button
                  key={c.kind}
                  type="button"
                  className="button button-compact button-secondary"
                  title={c.reason}
                  onClick={() => runDecode(c.kind)}
                >
                  {c.label} ({c.confidence})
                </button>
              ))}
            </div>
          ) : null}
          {detection.hashHint ? <p className="panel-note">{detection.hashHint}</p> : null}

          <div className="endpoint-controls" style={{ margin: "0.6rem 0" }}>
            <label>
              Format{" "}
              <select aria-label="Decoder format" value={mode} onChange={(e) => setMode(e.target.value as EncodingKind)}>
                {DECODE_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.group} — {m.label}
                  </option>
                ))}
              </select>
            </label>
            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
              <button type="button" className="button button-primary" onClick={() => runDecode()}>
                Decode
              </button>
              <button type="button" className="button button-secondary" onClick={runAutoPeel}>
                Auto-Peel (Magic)
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setInput("");
                  setOutput("");
                  setPeelSteps([]);
                  setError(null);
                }}
              >
                Clear
              </button>
            </div>
          </div>

          {peelSteps.length > 1 ? (
            <details className="advanced-section" open>
              <summary>Auto-Peel Layers ({peelSteps.length})</summary>
              <ol className="help-steps">
                {peelSteps.map((step) => (
                  <li key={step.layer}>
                    <strong>Layer {step.layer} ({step.label}):</strong>{" "}
                    <code>{step.output.slice(0, 140)}</code>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </>
      ) : toolTab === "encode" ? (
        <>
          <p className="panel-note">Encode plain text into common web and security formats locally.</p>
          <textarea
            rows={4}
            aria-label="Plain text to encode"
            placeholder="Type or paste plain text…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            style={{ width: "100%" }}
          />
          <div className="endpoint-controls" style={{ margin: "0.6rem 0" }}>
            <label>
              Target format{" "}
              <select value={encodeMode} onChange={(e) => setEncodeMode(e.target.value as EncodeKind)}>
                {ENCODE_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="button button-primary" onClick={() => runEncode()}>
              Encode
            </button>
          </div>
        </>
      ) : toolTab === "csp" ? (
        <>
          <p className="panel-note">Paste any Content-Security-Policy header to inspect directives and potential weaknesses.</p>
          <textarea
            rows={3}
            aria-label="Content-Security-Policy header value"
            placeholder="default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.example.com"
            value={cspInput}
            onChange={(e) => setCspInput(e.target.value)}
            style={{ width: "100%" }}
          />
          {cspResult ? (
            <div className="overview-metric-box" style={{ marginTop: "0.6rem" }}>
              <strong>Weaknesses ({cspResult.weaknesses.length})</strong>
              {cspResult.weaknesses.length === 0 ? (
                <p className="panel-note">No obvious CSP weaknesses flagged.</p>
              ) : (
                <ul className="result-list">
                  {cspResult.weaknesses.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
              <strong>Directives</strong>
              <ul className="result-list">
                {Object.entries(cspResult.directives).map(([k, v]) => (
                  <li key={k}>
                    <code>{k}</code>: {v.join(" ") || "(empty)"}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <p className="panel-note">Compute local SHA-256 and Shannon entropy (useful for triaging secret-like strings and verifying SRI hashes).</p>
          <textarea
            rows={3}
            aria-label="Text for hash and entropy"
            placeholder="Paste any string, token, or snippet…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            style={{ width: "100%" }}
          />
          {input.trim() ? (
            <div className="overview-metric-box" style={{ marginTop: "0.6rem" }}>
              <p>
                <strong>Length:</strong> {input.length} chars · <strong>Shannon entropy:</strong>{" "}
                <code>{entropy}</code> bits/char ({entropy >= 3.8 ? "high randomness / secret-like" : entropy >= 3.0 ? "moderate" : "low / human text"})
              </p>
              {detection.hashHint ? <p><strong>Hash shape:</strong> {detection.hashHint}</p> : null}
              {sha256Out ? (
                <p className="resource-row">
                  <span><strong>SHA-256:</strong> <code className="cell-url">{sha256Out}</code></span>
                  <CopyButton label="Copy" value={sha256Out} />
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {error ? <p className="scope-error" role="alert">{error}</p> : null}

      {(toolTab === "decode" || toolTab === "encode") && output ? (
        <div style={{ marginTop: "0.6rem" }}>
          <div className="visual-pane-header">
            <strong>Output</strong>
            <div style={{ display: "flex", gap: "0.35rem" }}>
              <CopyButton label="Copy output" value={output} />
              {onSendToAi ? (
                <button
                  type="button"
                  className="button button-compact button-secondary"
                  onClick={() =>
                    onSendToAi({
                      id: `decoder:${Date.now()}`,
                      kind: "source",
                      title: `Decoded (${toolTab === "decode" ? mode : encodeMode})`,
                      content: `Transform: ${toolTab} (${toolTab === "decode" ? mode : encodeMode})\n\nOutput:\n${output.slice(0, 3500)}`,
                    })
                  }
                >
                  Send to AI
                </button>
              ) : null}
            </div>
          </div>
          <pre className="code-preview">{output}</pre>
        </div>
      ) : null}
    </div>
  );

  if (asModal) {
    return (
      <div
        className="cmd-palette-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Analyst Decoder & Security Workbench"
        onClick={onClose}
      >
        <div className="workbench-modal" onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }

  return (
    <details className="advanced-section">
      <summary>Analyst Decoder &amp; Security Workbench (22 formats, Auto-Peel, CSP, Hash &amp; Entropy)</summary>
      {content}
    </details>
  );
}
