import { useEffect, useMemo, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import { listScanProfiles, saveScanProfile, type ScanProfileRow } from "../../core/db/artifactRepository.ts";
import { CRAWL_MODES, DEFAULT_MODE, presetOf, type DiscoveryMode } from "../../core/discovery/modes.ts";
import { getDatabase } from "../db.ts";
import {
  TOGGLE_LABEL,
  blockedTargetMessage,
  classifyInput,
  evaluateFormTarget,
} from "../scopeForm.ts";
import { sessionFromRecord, type SessionView } from "../session.ts";
import type { ScanAuth } from "../scanBrowser.ts";
import type { CrawlChoice } from "../crawlBrowser.ts";
import { ScopeDialog } from "./ScopeDialog.tsx";
import { DomainReconPanel } from "./DomainReconPanel.tsx";
import { SshInventoryPanel } from "./SshInventoryPanel.tsx";
import { loadPreferences } from "../preferences.ts";
import { getClientProfile, listClientProfiles, type ClientProfileId } from "../../core/net/clientProfiles.ts";

interface TargetFormProps {
  onStart: (session: SessionView, auth?: ScanAuth, crawl?: CrawlChoice) => void;
  onRecordSession?: (session: SessionView) => void;
  onSendToAi?: (item: AiContextItem) => void;
}

/** New Reconnaissance form (Section 25.5). */
export function TargetForm({ onStart, onRecordSession, onSendToAi }: TargetFormProps) {
  const preferences = useMemo(() => loadPreferences(), []);
  const [url, setUrl] = useState("");
  const [localScope, setLocalScope] = useState(false);
  const [reason, setReason] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [enabledAt, setEnabledAt] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [authHeader, setAuthHeader] = useState("");
  const [cookieName, setCookieName] = useState("");
  const [cookieValue, setCookieValue] = useState("");
  const [mode, setMode] = useState<DiscoveryMode>(preferences.defaultMode || DEFAULT_MODE);
  const [requestProfile, setRequestProfile] = useState<ClientProfileId>(preferences.requestProfile);
  const [depth, setDepth] = useState<number>(presetOf(preferences.defaultMode || DEFAULT_MODE).depth);
  const [maxPages, setMaxPages] = useState<number>(40);
  const [limiterPerMinute, setLimiterPerMinute] = useState<number>(60);
  const [sameOriginOnly, setSameOriginOnly] = useState<boolean>(true);
  const [includeRobotsAndSitemap, setIncludeRobotsAndSitemap] = useState<boolean>(true);
  const [adaptToHosting, setAdaptToHosting] = useState<boolean>(true);
  const [includePathsText, setIncludePathsText] = useState<string>("");
  const [excludePathsText, setExcludePathsText] = useState<string>("");
  const [maxJsMb, setMaxJsMb] = useState<number>(25);
  const [seedUrlsText, setSeedUrlsText] = useState<string>("");
  const [profiles, setProfiles] = useState<ScanProfileRow[]>([]);
  const [profileName, setProfileName] = useState<string>("");
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [extraHeaders, setExtraHeaders] = useState<Array<{ name: string; value: string }>>([]);
  const [extraCookies, setExtraCookies] = useState<Array<{ name: string; value: string }>>([]);
  const [loginFlowEnabled, setLoginFlowEnabled] = useState<boolean>(false);
  const [loginUrl, setLoginUrl] = useState<string>("");
  const [usernameSelector, setUsernameSelector] = useState<string>("input[name='email']");
  const [passwordSelector, setPasswordSelector] = useState<string>("input[name='password']");
  const [submitSelector, setSubmitSelector] = useState<string>("button[type='submit']");
  const [loginUsername, setLoginUsername] = useState<string>("");
  const [loginPassword, setLoginPassword] = useState<string>("");
  const [captureNote, setCaptureNote] = useState<string | null>(null);

  const classification = classifyInput(url);

  useEffect(() => {
    void (async () => {
      try {
        const db = await getDatabase();
        setProfiles(await listScanProfiles(db));
      } catch {
        // Ignore when DB is unavailable.
      }
    })();
  }, []);

  function applyProfile(profile: ScanProfileRow) {
    const cfg = profile.config_json ?? {};
    if (typeof cfg.mode === "string") setMode(cfg.mode as DiscoveryMode);
    if (typeof cfg.depth === "number") setDepth(cfg.depth);
    if (typeof cfg.maxPages === "number") setMaxPages(cfg.maxPages);
    if (typeof cfg.limiterPerMinute === "number") setLimiterPerMinute(cfg.limiterPerMinute);
    if (typeof cfg.sameOriginOnly === "boolean") setSameOriginOnly(cfg.sameOriginOnly);
    if (typeof cfg.includeRobotsAndSitemap === "boolean") setIncludeRobotsAndSitemap(cfg.includeRobotsAndSitemap);
    if (typeof cfg.adaptToHosting === "boolean") setAdaptToHosting(cfg.adaptToHosting);
    if (typeof cfg.includePathsText === "string") setIncludePathsText(cfg.includePathsText);
    if (typeof cfg.excludePathsText === "string") setExcludePathsText(cfg.excludePathsText);
    if (typeof cfg.maxJsMb === "number") setMaxJsMb(cfg.maxJsMb);
    if (cfg.requestProfile === "mapper" || cfg.requestProfile === "desktop-chromium" || cfg.requestProfile === "android-phone" || cfg.requestProfile === "iphone-safari-like") setRequestProfile(cfg.requestProfile);
    if (typeof cfg.seedUrlsText === "string") setSeedUrlsText(cfg.seedUrlsText);
    setProfileMsg(`Loaded profile "${profile.name}".`);
  }

  async function handleSaveProfile() {
    const name = profileName.trim();
    if (!name) return;
    try {
      const db = await getDatabase();
      // Never store secret values (auth headers, cookies, passwords) in profiles.
      const saved = await saveScanProfile(db, name, {
        mode,
        depth,
        maxPages,
        limiterPerMinute,
        sameOriginOnly,
        includeRobotsAndSitemap,
      adaptToHosting,
        includePathsText,
        excludePathsText,
        maxJsMb,
        seedUrlsText,
        requestProfile,
      });
      setProfiles((prev) => {
        const rest = prev.filter((p) => p.name !== saved.name);
        return [...rest, saved].sort((a, b) => a.name.localeCompare(b.name));
      });
      setProfileName("");
      setProfileMsg(`Saved profile "${saved.name}" (without secrets).`);
    } catch {
      setProfileMsg("Could not save profile to local database.");
    }
  }

  function handleMode(next: DiscoveryMode) {
    setMode(next);
    setDepth(presetOf(next).depth);
  }

  function handleToggle(next: boolean) {
    setBlocked(null);
    if (next) {
      setDialogOpen(true);
      return;
    }
    setLocalScope(false);
    setEnabledAt(null);
  }

  function handleConfirm(values: { reason: string; authorized: boolean }) {
    setReason(values.reason);
    setAuthorized(values.authorized);
    setLocalScope(true);
    setEnabledAt(new Date().toISOString());
    setDialogOpen(false);
  }

  function handleCancel() {
    setDialogOpen(false);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const decision = evaluateFormTarget(url, {
      localScope,
      localScopeReason: reason,
    });

    if (!decision.allowed) {
      setBlocked(blockedTargetMessage(decision));
      return;
    }

    setBlocked(null);
    const auth: ScanAuth = {};
    const mergedHeaders: Record<string, string> = {};
    if (authHeader.trim() !== "") {
      mergedHeaders.authorization = authHeader.trim();
    }
    for (const row of extraHeaders) {
      if (row.name.trim() !== "" && row.value.trim() !== "") {
        mergedHeaders[row.name.trim().toLowerCase()] = row.value.trim();
      }
    }
    if (Object.keys(mergedHeaders).length > 0) {
      auth.headers = mergedHeaders;
    }

    const mergedCookies: Array<{ name: string; value: string }> = [];
    if (cookieName.trim() !== "" && cookieValue.trim() !== "") {
      mergedCookies.push({ name: cookieName.trim(), value: cookieValue.trim() });
    }
    for (const row of extraCookies) {
      if (row.name.trim() !== "" && row.value.trim() !== "") {
        mergedCookies.push({ name: row.name.trim(), value: row.value.trim() });
      }
    }
    if (mergedCookies.length > 0) {
      auth.cookies = mergedCookies;
    }

    const splitGlobs = (raw: string): string[] | undefined => {
      const list = raw
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter((s) => s !== "");
      return list.length > 0 ? list : undefined;
    };

    onStart(
      sessionFromRecord(decision.record, new Date(), enabledAt),
      auth.headers === undefined && auth.cookies === undefined ? undefined : auth,
      {
        mode,
        maxDepth: depth,
        maxPages,
        limiterPerMinute,
        sameOriginOnly,
        includeRobotsAndSitemap,
      adaptToHosting,
        includePaths: splitGlobs(includePathsText),
        excludePaths: splitGlobs(excludePathsText),
        maxJsBytes: Math.max(1, Math.min(100, maxJsMb)) * 1_000_000,
        userAgent: getClientProfile(requestProfile).userAgent,
        clientProfile: requestProfile,
        seedUrls: splitGlobs(seedUrlsText),
        loginFlow:
          loginFlowEnabled && loginUrl.trim() !== "" && loginUsername.trim() !== ""
            ? {
                loginUrl: loginUrl.trim(),
                usernameSelector: usernameSelector.trim() || "input[name='email']",
                passwordSelector: passwordSelector.trim() || "input[name='password']",
                submitSelector: submitSelector.trim() || "button[type='submit']",
                username: loginUsername,
                password: loginPassword,
              }
            : undefined,
      },
    );
  }

  return (
    <section className="panel" aria-labelledby="new-scan-title">
      <h1 id="new-scan-title">New Reconnaissance</h1>
      <p className="panel-note">
        Mapper reads the target and stops when the address class is not allowed.
      </p>

      <DomainReconPanel
        onSendToAi={onSendToAi}
        onUseTarget={(nextUrl) => {
          setUrl(nextUrl);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onRecorded={(recon) => {
          onRecordSession?.({
            sessionId: `domain-${Date.now().toString(36)}`,
            targetUrl: `domain://${recon.domain}`,
            scanKind: "domain",
            localScopeEnabled: false,
            localScopeReason: null,
            policyVersion: "1.0",
            addressClass: "public-domain",
            startedAt: recon.completedAt,
            scanLabel: `Domain recon (${recon.subdomains.length} subdomains, ${recon.records.length} records)`,
            domainSummary: {
              domain: recon.domain,
              subdomains: recon.subdomains,
              recordCount: recon.records.length,
              completedAt: recon.completedAt,
            },
          });
        }}
      />
      <SshInventoryPanel
        onSendToAi={onSendToAi}
        onRecorded={(inv) => {
          onRecordSession?.({
            sessionId: `ssh-${Date.now().toString(36)}`,
            targetUrl: `ssh://${inv.username}@${inv.host}:${inv.port}`,
            scanKind: "ssh",
            localScopeEnabled: true,
            localScopeReason: "Authorized read-only SSH server inventory",
            policyVersion: "1.0",
            addressClass: "ssh-host",
            startedAt: inv.collectedAt,
            scanLabel: `SSH inventory (exit ${inv.exitCode})`,
            sshSummary: {
              host: inv.host,
              port: inv.port,
              username: inv.username,
              exitCode: inv.exitCode,
              collectedAt: inv.collectedAt,
              stdout: inv.stdout,
            },
          });
        }}
      />

      <form onSubmit={handleSubmit} noValidate>
        <div className="endpoint-controls" style={{ marginTop: 0 }}>
          <label>
            Saved profile{" "}
            <select
              aria-label="Load saved scan profile"
              defaultValue=""
              onChange={(e) => {
                const chosen = profiles.find((p) => p.name === e.target.value);
                if (chosen) applyProfile(chosen);
              }}
            >
              <option value="">Choose profile…</option>
              {profiles.map((p) => (
                <option key={p.profile_id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <input
            type="text"
            className="endpoint-search"
            aria-label="Profile name"
            placeholder="Profile name (no secrets saved)"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
          />
          <button type="button" className="button button-secondary" onClick={() => void handleSaveProfile()}>
            Save profile
          </button>
          {profileMsg ? <span className="panel-note">{profileMsg}</span> : null}
        </div>
        <div className="field">
          <label htmlFor="target-url">Target URL</label>
          <input
            id="target-url"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            aria-describedby="target-note"
            placeholder="https://example.com"
          />
          <p
            id="target-note"
            className={`target-note target-note-${classification.tone}`}
            aria-live="polite"
          >
            {classification.note ?? "Detected: nothing yet. Type a URL or an address."}
          </p>
        </div>

        <div className="field field-check">
          <input
            id="local-scope-toggle"
            type="checkbox"
            role="switch"
            checked={localScope}
            onChange={(event) => handleToggle(event.target.checked)}
            aria-describedby="local-scope-help"
          />
          <label htmlFor="local-scope-toggle">{TOGGLE_LABEL}</label>
          <p className="field-hint" id="local-scope-help">
            The default is off. The switch applies to this target only. There is no global override.
          </p>
        </div>

        {localScope ? (
          <div className="scope-summary" role="status">
            <strong>Local scope is on for this target.</strong>
            <p>Reason: {reason}</p>
            <p>Authorization confirmed: {authorized ? "yes" : "no"}</p>
            <button type="button" className="link-button" onClick={() => setDialogOpen(true)}>
              Edit the reason
            </button>
          </div>
        ) : null}

        <fieldset className="field auth-field">
          <legend>Discovery mode</legend>
          <label htmlFor="crawl-mode">Mode</label>
          <select
            id="crawl-mode"
            value={mode}
            onChange={(event) => handleMode(event.target.value as DiscoveryMode)}
          >
            {CRAWL_MODES.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          <label htmlFor="crawl-depth">
            Link depth (preset default: {presetOf(mode).depth}, max 10)
          </label>
          <input
            id="crawl-depth"
            type="number"
            min={0}
            max={10}
            value={depth}
            onChange={(event) =>
              setDepth(Math.max(0, Math.min(10, Number(event.target.value) || 0)))
            }
          />
          <p className="field-hint">
            Direct follows the start route and its links. The JavaScript modes also queue eligible
            routes found in bundles. Deep adds a headless browser render on a small number of pages.
          </p>

          <details className="advanced-section">
            <summary>Crawl budget & path scope globs</summary>
            <label htmlFor="request-profile">Client profile</label>
            <select id="request-profile" value={requestProfile} onChange={(event) => setRequestProfile(event.target.value as ClientProfileId)}>
              {listClientProfiles().map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
            </select>
            <p className="field-hint">Electron sends this User-Agent on guarded HTTP requests. Deep mode applies the matching Chromium context settings when Playwright is available. The iPhone option is Chromium with a Safari-like User-Agent, not WebKit or physical iOS. Browser-only fetch cannot override its User-Agent.</p>
            <div className="auth-cookie-row">
              <div>
                <label htmlFor="max-pages">Max pages</label>
                <input
                  id="max-pages"
                  type="number"
                  min={1}
                  max={250}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Math.max(1, Math.min(250, Number(e.target.value) || 40)))}
                />
              </div>
              <div>
                <label htmlFor="rate-limit">Requests / minute</label>
                <input
                  id="rate-limit"
                  type="number"
                  min={1}
                  max={300}
                  value={limiterPerMinute}
                  onChange={(e) => setLimiterPerMinute(Math.max(1, Math.min(300, Number(e.target.value) || 60)))}
                />
              </div>
            </div>
            <div className="field-check">
              <input
                id="same-origin-toggle"
                type="checkbox"
                checked={sameOriginOnly}
                onChange={(e) => setSameOriginOnly(e.target.checked)}
              />
              <label htmlFor="same-origin-toggle">Stay on same origin only</label>
            </div>
            <div className="field-check">
              <input
                id="robots-sitemap-toggle"
                type="checkbox"
                checked={includeRobotsAndSitemap}
                onChange={(e) => setIncludeRobotsAndSitemap(e.target.checked)}
              />
              <label htmlFor="robots-sitemap-toggle">Fetch robots.txt and sitemap.xml</label>
            </div>
            <div className="field-check">
              <input
                id="adapt-hosting-toggle"
                type="checkbox"
                checked={adaptToHosting}
                onChange={(e) => setAdaptToHosting(e.target.checked)}
              />
              <label htmlFor="adapt-hosting-toggle">
                Auto-adapt to hosting platform (Cloudflare / Vercel / Netlify / CDN polite pacing &amp; early challenge stop)
              </label>
            </div>
            <label htmlFor="include-globs">Include path globs (comma or newline separated)</label>
            <input
              id="include-globs"
              type="text"
              value={includePathsText}
              onChange={(e) => setIncludePathsText(e.target.value)}
              placeholder="/app/*, /dashboard/*"
            />
            <label htmlFor="exclude-globs">Exclude path globs (comma or newline separated)</label>
            <input
              id="exclude-globs"
              type="text"
              value={excludePathsText}
              onChange={(e) => setExcludePathsText(e.target.value)}
              placeholder="/logout, /static/*"
            />
            <label htmlFor="max-js-mb">Max JS / source-map fetch size (MB)</label>
            <input
              id="max-js-mb"
              type="number"
              min={1}
              max={100}
              value={maxJsMb}
              onChange={(e) => setMaxJsMb(Math.max(1, Math.min(100, Number(e.target.value) || 25)))}
            />
            <label htmlFor="seed-urls">Manual seed URLs / paths (one per line)</label>
            <textarea
              id="seed-urls"
              rows={3}
              value={seedUrlsText}
              onChange={(e) => setSeedUrlsText(e.target.value)}
              placeholder={"/dashboard\n/api/docs"}
            />
          </details>
        </fieldset>

        <fieldset className="field auth-field">
          <legend>Authorized session (optional)</legend>
          <label htmlFor="auth-header">Authorization header</label>
          <input
            id="auth-header"
            type="password"
            autoComplete="off"
            value={authHeader}
            onChange={(event) => setAuthHeader(event.target.value)}
            placeholder="Bearer token"
          />
          <div className="auth-cookie-row">
            <div>
              <label htmlFor="cookie-name">Cookie name</label>
              <input
                id="cookie-name"
                type="text"
                autoComplete="off"
                value={cookieName}
                onChange={(event) => setCookieName(event.target.value)}
                placeholder="session"
              />
            </div>
            <div>
              <label htmlFor="cookie-value">Cookie value</label>
              <input
                id="cookie-value"
                type="password"
                autoComplete="off"
                value={cookieValue}
                onChange={(event) => setCookieValue(event.target.value)}
              />
            </div>
          </div>
          <details className="advanced-section">
            <summary>Additional headers, cookies & Playwright login flow</summary>
            <div className="table-actions">
              <strong>Custom headers ({extraHeaders.length})</strong>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setExtraHeaders((rows) => [...rows, { name: "", value: "" }])}
              >
                Add header
              </button>
            </div>
            {extraHeaders.map((row, idx) => (
              <div className="auth-cookie-row" key={idx}>
                <input
                  type="text"
                  aria-label={`Header ${idx + 1} name`}
                  placeholder="X-Custom-Header"
                  value={row.name}
                  onChange={(e) =>
                    setExtraHeaders((rows) => rows.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))
                  }
                />
                <input
                  type="password"
                  aria-label={`Header ${idx + 1} value`}
                  placeholder="Value"
                  value={row.value}
                  onChange={(e) =>
                    setExtraHeaders((rows) => rows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                  }
                />
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setExtraHeaders((rows) => rows.filter((_, i) => i !== idx))}
                >
                  Remove
                </button>
              </div>
            ))}

            <div className="table-actions">
              <strong>Additional cookies ({extraCookies.length})</strong>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setExtraCookies((rows) => [...rows, { name: "", value: "" }])}
              >
                Add cookie
              </button>
            </div>
            {extraCookies.map((row, idx) => (
              <div className="auth-cookie-row" key={idx}>
                <input
                  type="text"
                  aria-label={`Cookie ${idx + 1} name`}
                  placeholder="cookie_name"
                  value={row.name}
                  onChange={(e) =>
                    setExtraCookies((rows) => rows.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))
                  }
                />
                <input
                  type="password"
                  aria-label={`Cookie ${idx + 1} value`}
                  placeholder="Value"
                  value={row.value}
                  onChange={(e) =>
                    setExtraCookies((rows) => rows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                  }
                />
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setExtraCookies((rows) => rows.filter((_, i) => i !== idx))}
                >
                  Remove
                </button>
              </div>
            ))}

            <div className="field-check">
              <input
                id="login-flow-toggle"
                type="checkbox"
                checked={loginFlowEnabled}
                onChange={(e) => setLoginFlowEnabled(e.target.checked)}
              />
              <label htmlFor="login-flow-toggle">Enable Playwright login-flow profile (Deep mode)</label>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  const api = (
                    window as unknown as {
                      electronAPI?: {
                        captureAuth?: (payload: unknown) => Promise<{
                          cookies: Array<{ name: string; value: string }>;
                          finalUrl: string;
                        }>;
                      };
                    }
                  ).electronAPI;
                  if (!api?.captureAuth) {
                    setCaptureNote("Interactive Playwright auth capture is available in the desktop app.");
                    return;
                  }
                  setCaptureNote("Opening guarded browser window for login…");
                  void api
                    .captureAuth({ url, localScope, localScopeReason: reason })
                    .then((res) => {
                      if (res.cookies.length > 0) {
                        setExtraCookies((prev) => [...prev, ...res.cookies]);
                        setCaptureNote(`Captured ${res.cookies.length} cookie(s) in memory from ${res.finalUrl}.`);
                      } else {
                        setCaptureNote("Browser closed with no cookies captured.");
                      }
                    })
                    .catch((err) => setCaptureNote(err instanceof Error ? err.message : String(err)));
                }}
              >
                Interactive browser login capture
              </button>
            </div>
            {captureNote ? <p className="panel-note">{captureNote}</p> : null}
            {loginFlowEnabled ? (
              <div className="login-flow-box">
                <label htmlFor="login-url">Login URL</label>
                <input
                  id="login-url"
                  type="url"
                  value={loginUrl}
                  onChange={(e) => setLoginUrl(e.target.value)}
                  placeholder="https://example.com/login"
                />
                <div className="auth-cookie-row">
                  <div>
                    <label htmlFor="login-user-sel">Username selector</label>
                    <input
                      id="login-user-sel"
                      type="text"
                      value={usernameSelector}
                      onChange={(e) => setUsernameSelector(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="login-pass-sel">Password selector</label>
                    <input
                      id="login-pass-sel"
                      type="text"
                      value={passwordSelector}
                      onChange={(e) => setPasswordSelector(e.target.value)}
                    />
                  </div>
                </div>
                <label htmlFor="login-submit-sel">Submit selector</label>
                <input
                  id="login-submit-sel"
                  type="text"
                  value={submitSelector}
                  onChange={(e) => setSubmitSelector(e.target.value)}
                />
                <div className="auth-cookie-row">
                  <div>
                    <label htmlFor="login-username">Username</label>
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="off"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="login-password">Password</label>
                    <input
                      id="login-password"
                      type="password"
                      autoComplete="off"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ) : null}
          </details>

          <p className="field-hint">
            Mapper keeps this value in memory for this scan only. It does not save it in the database,
            the decisions or the report. Use only an account and session that you are authorized to use.
          </p>
        </fieldset>

        {blocked !== null ? (
          <div className="blocked-message" role="alert">
            <strong>Mapper blocked this target.</strong>
            <p>{blocked}</p>
            <p>
              Check the address. Turn on local scope only if you are authorized to assess this host.
            </p>
          </div>
        ) : null}

        <div className="form-actions">
          <button type="submit" className="button button-primary">
            Start session
          </button>
        </div>
      </form>

      {dialogOpen ? (
        <ScopeDialog
          targetUrl={url}
          initialReason={reason}
          initialAuthorized={authorized}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        />
      ) : null}
    </section>
  );
}
