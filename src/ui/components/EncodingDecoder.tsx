import { useEffect, useRef, useState } from "react";

import { decodeEncodedValue, type EncodingKind } from "../../core/analysis/encoding.ts";
import { CopyButton } from "./CopyButton.tsx";

type DecodeMode = EncodingKind;

const MODES: Array<{ value: DecodeMode; label: string }> = [
  { value: "base64", label: "Base64" },
  { value: "base64url", label: "Base64URL" },
  { value: "hex", label: "Hex bytes" },
  { value: "url", label: "URL percent encoding" },
  { value: "html", label: "HTML entities" },
  { value: "jwt", label: "JWT header + payload" },
];

export function EncodingDecoder({ seed }: { seed?: { value: string; key: number } | null }) {
  const [mode, setMode] = useState<DecodeMode>("base64");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDetailsElement | null>(null);

  useEffect(() => {
    if (!seed) return;
    setInput(seed.value);
    setOutput(null);
    setError(null);
    rootRef.current?.setAttribute("open", "");
    rootRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [seed]);

  function decode(): void {
    try {
      setOutput(decodeEncodedValue(mode, input));
      setError(null);
    } catch (reason) {
      setOutput(null);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <details ref={rootRef} className="advanced-section">
      <summary>Decode common encodings (local, read-only)</summary>
      <p className="panel-note">Decode selected evidence or copied text. JWT signatures are not verified; decoded content is untrusted input.</p>
      <div className="endpoint-controls">
        <label>
          Encoding{" "}
          <select aria-label="Encoding to decode" value={mode} onChange={(event) => setMode(event.target.value as DecodeMode)}>
            {MODES.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
          </select>
        </label>
        <button type="button" className="button button-secondary" onClick={decode}>Decode</button>
      </div>
      <label className="field">
        <span>Encoded value</span>
        <textarea rows={4} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Paste a value to decode…" />
      </label>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      {output !== null ? (
        <div>
          <div className="table-actions"><strong>Decoded output</strong><CopyButton value={output} label="Copy decoded text" /></div>
          <pre className="encoding-decoder-output">{output}</pre>
        </div>
      ) : null}
    </details>
  );
}
