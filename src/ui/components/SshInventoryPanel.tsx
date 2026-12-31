import { useMemo, useState } from "react";
import type { AiContextItem } from "../../core/ai/assistant.ts";
import { parseSshInventory } from "../../core/server/sshParser.ts";
import { downloadFile } from "../download.ts";

export interface SshInventoryPanelResult {
  host: string;
  port: number;
  username: string;
  collectedAt: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  checks: string[];
  limitations: string[];
}
interface SshApi {
  sshInventory?: (payload: unknown) => Promise<SshInventoryPanelResult>;
  selectSshKey?: () => Promise<string | null>;
}

export function SshInventoryPanel({
  onRecorded,
  onSendToAi,
}: {
  onRecorded?: (result: SshInventoryPanelResult) => void;
  onSendToAi?: (item: AiContextItem) => void;
} = {}) {
  const [host, setHost] = useState("");
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState("");
  const [keyPath, setKeyPath] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SshInventoryPanelResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const api = (window as unknown as { electronAPI?: SshApi }).electronAPI;
  const parsed = useMemo(() => (result ? parseSshInventory(result.stdout) : null), [result]);

  async function run(): Promise<void> {
    setError(null); setResult(null);
    if (!api?.sshInventory) { setError("SSH inventory is available in the desktop app with OpenSSH installed."); return; }
    setBusy(true);
    try {
      const next = await api.sshInventory({ host, port, username, privateKeyPath: keyPath || undefined, authorized });
      setResult(next);
      onRecorded?.(next);
    }
    catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setBusy(false); }
  }

  return <details className="advanced-section ssh-inventory-panel">
    <summary id="ssh-inventory-title">SSH server inventory (separate mode)</summary>
    <div className="ssh-inventory-body">
    <p className="panel-note">Uses the system OpenSSH client to collect a small, fixed set of read-only OS, account, listening-socket, and running-service details. It does not run vulnerability checks, change configuration, request sudo, or store credentials. Host-key checking must already succeed in your system known_hosts file.</p>
    <div className="auth-cookie-row"><div><label htmlFor="ssh-host">Host name or IP</label><input id="ssh-host" value={host} onChange={(event) => setHost(event.target.value)} autoComplete="off" placeholder="server.example.org" /></div><div><label htmlFor="ssh-port">SSH port</label><input id="ssh-port" type="number" min={1} max={65535} value={port} onChange={(event) => setPort(Math.max(1, Math.min(65535, Number(event.target.value) || 22)))} /></div></div>
    <label htmlFor="ssh-user">SSH username</label><input id="ssh-user" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="off" />
    <label htmlFor="ssh-key">Private key path (optional; or use ssh-agent)</label><div className="auth-cookie-row"><input id="ssh-key" value={keyPath} onChange={(event) => setKeyPath(event.target.value)} autoComplete="off" placeholder="Use Browse or leave blank for ssh-agent" /><button type="button" className="button button-secondary" onClick={async () => { const selected = await api?.selectSshKey?.(); if (selected) setKeyPath(selected); }}>Browse…</button></div>
    <label className="field-check"><input type="checkbox" checked={authorized} onChange={(event) => setAuthorized(event.target.checked)} /> I am authorized to access this host and collect this inventory.</label>
    <button type="button" className="button button-primary" disabled={busy || !authorized || !host.trim() || !username.trim()} onClick={() => void run()}>{busy ? "Collecting inventory…" : "Run SSH inventory"}</button>
    {error ? <p className="scope-error" role="alert">{error}</p> : null}
    {result ? <div className="server-inventory-result"><h4>{result.username}@{result.host}:{result.port} · exit {result.exitCode}</h4><p className="panel-note">Collected {result.collectedAt}.{parsed?.osName ? ` OS: ${parsed.osName}.` : ""} Saved to Scan History.</p>{parsed && parsed.listeners.length > 0 ? <div style={{ margin: "0.6rem 0" }}><strong>Listening sockets ({parsed.listeners.length})</strong><div className="table-wrap"><table><thead><tr><th>Proto</th><th>Bind</th><th>Port</th><th>Exposure</th></tr></thead><tbody>{parsed.listeners.map((l, idx) => <tr key={idx}><td>{l.protocol}</td><td><code>{l.bindAddress}</code></td><td><code>{l.port}</code></td><td><span className={`severity-badge severity-${l.exposure === "public" ? "medium" : "info"}`}>{l.exposure}</span></td></tr>)}</tbody></table></div></div> : null}{parsed && parsed.services.length > 0 ? <details><summary>Running services ({parsed.services.length})</summary><ul className="result-list">{parsed.services.slice(0, 60).map((s) => <li key={s.unit}><code>{s.unit}</code>{s.description ? ` — ${s.description}` : ""}</li>)}</ul></details> : null}{parsed && parsed.containers.length > 0 ? <details><summary>Containers ({parsed.containers.length})</summary><ul className="result-list">{parsed.containers.map((c, idx) => <li key={idx}><code>{c}</code></li>)}</ul></details> : null}{parsed && parsed.vhosts.length > 0 ? <details><summary>Web server vhost files ({parsed.vhosts.length})</summary><ul className="result-list">{parsed.vhosts.map((v, idx) => <li key={idx}><code>{v}</code></li>)}</ul></details> : null}{result.stderr ? <details><summary>SSH output / errors</summary><pre>{result.stderr}</pre></details> : null}<details><summary>Raw inventory output</summary><pre className="server-inventory-output">{result.stdout || "No inventory output returned."}</pre></details><ul className="panel-note">{result.limitations.map((item) => <li key={item}>{item}</li>)}</ul><button type="button" className="button button-secondary" onClick={() => downloadFile("mapper-ssh-inventory.json", [JSON.stringify({ ...result, parsed }, null, 2)], "application/json;charset=utf-8")}>Export inventory JSON</button>{onSendToAi ? <>{" "}<button type="button" className="button button-secondary" onClick={() => onSendToAi({ id: `ssh:${result.host}:${result.port}`, kind: "ssh", title: `SSH ${result.username}@${result.host}`, content: `Host: ${result.host}:${result.port}\nOS: ${parsed?.osName ?? "unknown"}\nListeners:\n${(parsed?.listeners ?? []).map((l) => `- ${l.protocol} ${l.bindAddress}:${l.port} (${l.exposure})`).join("\n")}\nServices: ${(parsed?.services ?? []).slice(0, 20).map((s) => s.unit).join(", ")}` })}>Send to AI</button></> : null}</div> : null}
    </div>
  </details>;
}
