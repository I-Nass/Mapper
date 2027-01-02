import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";

import type { AiContextItem } from "../core/ai/assistant.ts";
import { updateFindingNote } from "../core/db/artifactRepository.ts";
import { getDatabase } from "./db.ts";
import { readSavedView, writeSavedView } from "./savedViews.ts";
import { AiSideChat } from "./components/AiSideChat.tsx";
import { CommandPalette } from "./components/CommandPalette.tsx";
import { EncodingDecoder } from "./components/EncodingDecoder.tsx";
import { GlobalSearchModal } from "./components/GlobalSearchModal.tsx";
import { applyTheme, loadPreferences, savePreferences } from "./preferences.ts";
import { FirstRunNote } from "./components/FirstRunNote.tsx";
import { StatusBar } from "./components/StatusBar.tsx";
import { TargetForm } from "./components/TargetForm.tsx";
import { TopNav, type TabId } from "./components/TopNav.tsx";
import { markFirstRunSeen, shouldShowFirstRunNote } from "./firstRun.ts";
import { runScan, type ScanAuth } from "./scanBrowser.ts";
import { runCrawl, type CrawlChoice } from "./crawlBrowser.ts";
import type { CrawlProgress, CrawlResult } from "../core/discovery/crawler.ts";
import { reanalyseSingleResource } from "../core/discovery/reanalyseFile.ts";
import { loadPersistedScan, persistScan } from "./data.ts";
import { setBrowserScope } from "./guardedFetch.ts";
import { Overview } from "./views/Overview.tsx";
import { SessionView as SessionPanel } from "./views/SessionView.tsx";
import { loadSessions, saveSessions, type SessionView } from "./session.ts";
import type { RoleScanProfile } from "./roleProfiles.ts";
import { refetchResource } from "./resourceRefetch.ts";
import { SettingsDialog } from "./components/SettingsDialog.tsx";

const Structure = lazy(() => import("./views/Structure.tsx").then((m) => ({ default: m.Structure })));
const Visual = lazy(() => import("./views/Visual.tsx").then((m) => ({ default: m.Visual })));
const Endpoints = lazy(() => import("./views/Endpoints.tsx").then((m) => ({ default: m.Endpoints })));
const Technology = lazy(() => import("./views/Technology.tsx").then((m) => ({ default: m.Technology })));
const Design = lazy(() => import("./views/Design.tsx").then((m) => ({ default: m.Design })));
const ScanHistory = lazy(() => import("./views/ScanHistory.tsx").then((m) => ({ default: m.ScanHistory })));
const Reports = lazy(() => import("./views/Reports.tsx").then((m) => ({ default: m.Reports })));
const Help = lazy(() => import("./views/Help.tsx").then((m) => ({ default: m.Help })));

function storageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function App() {
  const storage = useMemo(storageOrNull, []);
  const [tab, setTab] = useState<TabId>("overview");
  const [session, setSession] = useState<SessionView | null>(null);
  const [sessions, setSessions] = useState<SessionView[]>(() => loadSessions(storage));
  const [firstRun, setFirstRun] = useState(() => shouldShowFirstRunNote(storage));
  const [scanResult, setScanResult] = useState<import("./scanBrowser.ts").ScanResult | null>(null);
  const [crawlResult, setCrawlResult] = useState<CrawlResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [crawlProgress, setCrawlProgress] = useState<CrawlProgress | null>(null);
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<{ beforeId: string | null; afterId: string | null }>({
    beforeId: null,
    afterId: null,
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [workbenchValue, setWorkbenchValue] = useState("");
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => loadPreferences().theme ?? "light");
  const [aiContext, setAiContext] = useState<AiContextItem[]>([]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  function handleToggleTheme() {
    const next: "light" | "dark" = theme === "dark" ? "light" : "dark";
    setTheme(next);
    const prefs = loadPreferences();
    savePreferences({ ...prefs, theme: next });
  }
  const [codeFlowRequest, setCodeFlowRequest] = useState<{ query: string; nonce: number } | null>(null);
  const crawlAbortRef = useRef<AbortController | null>(null);
  const lastStartRef = useRef<{ next: SessionView; auth?: ScanAuth; crawl?: CrawlChoice } | null>(null);

  function handleSendToAi(item: AiContextItem) {
    setAiContext((prev) => {
      const rest = prev.filter((entry) => entry.id !== item.id);
      return [...rest, item].slice(-12);
    });
    setAiChatOpen(true);
  }

  function handleInsertReportSummary(summary: string) {
    const current = readSavedView("report:settings", {
      sessionId: session?.sessionId ?? null,
      engagementTitle: "",
      organization: "",
      logoUrl: "",
      redactionProfile: "partial" as const,
      assessor: "",
      executiveSummary: "",
      includeScope: true,
      includeDecisions: true,
      includeArtifacts: true,
      includeFindings: true,
    });
    writeSavedView("report:settings", { ...current, executiveSummary: summary });
  }

  async function handleSaveFindingNoteFromAi(
    findingRef: { title: string; evidence: string | null },
    note: string,
  ): Promise<void> {
    setCrawlResult((current) => {
      if (!current) return current;
      return {
        ...current,
        findings: current.findings.map((f) =>
          f.title === findingRef.title && (f.evidence ?? null) === findingRef.evidence ? { ...f, note } : f,
        ),
      };
    });
    if (session?.dbSessionId) {
      try {
        const db = await getDatabase();
        await updateFindingNote(db, session.dbSessionId, findingRef.title, findingRef.evidence, note);
      } catch {
        // Non-fatal if DB write fails.
      }
    }
  }

  function handleOpenWorkbench(initialValue = "") {
    if (initialValue) setWorkbenchValue(initialValue);
    setWorkbenchOpen(true);
  }

  function cleanupTempClones() {
    const api = (window as unknown as { electronAPI?: { cleanupSiteClone?: (id: string) => Promise<boolean> } }).electronAPI;
    void api?.cleanupSiteClone?.("all");
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        setAiChatOpen((open) => !open);
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "d") {
        event.preventDefault();
        setWorkbenchOpen((open) => !open);
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setGlobalSearchOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const api = (window as unknown as { electronAPI?: { onMenuAction?: (listener: (action: string) => void) => () => void } }).electronAPI;
    return api?.onMenuAction?.((action) => {
      if (action === "new-scan") setTab("new");
      else if (action === "reports") setTab("reports");
      else if (action === "help" || action === "about") setTab("help");
      else if (action === "settings") setSettingsOpen(true);
    });
  }, []);

  function handleCancelCrawl() {
    crawlAbortRef.current?.abort();
  }

  function handleResumeCrawl() {
    if (!lastStartRef.current || !crawlResult?.remainingQueue?.length) return;
    const { next, auth, crawl } = lastStartRef.current;
    const controller = new AbortController();
    crawlAbortRef.current = controller;
    setScanning(true);
    void runCrawl(next.targetUrl, {
      localScope: next.localScopeEnabled,
      localScopeReason: next.localScopeReason,
      auth,
      mode: crawl?.mode,
      maxDepth: crawl?.maxDepth,
      maxPages: crawl?.maxPages,
      limiterPerMinute: crawl?.limiterPerMinute,
      sameOriginOnly: crawl?.sameOriginOnly,
      includeRobotsAndSitemap: crawl?.includeRobotsAndSitemap,
      adaptToHosting: crawl?.adaptToHosting,
      includePaths: crawl?.includePaths,
      excludePaths: crawl?.excludePaths,
      maxJsBytes: crawl?.maxJsBytes,
      userAgent: crawl?.userAgent,
      clientProfile: crawl?.clientProfile,
      seedUrls: crawl?.seedUrls,
      loginFlow: crawl?.loginFlow,
      initialQueue: crawlResult.remainingQueue,
      signal: controller.signal,
      onProgress: (p) => setCrawlProgress(p),
    }).then((resumed) => {
      setCrawlResult(resumed);
      setScanning(false);
      setCrawlProgress(null);
    });
  }

  function handleRerunLast() {
    if (lastStartRef.current !== null) {
      const { next, auth, crawl } = lastStartRef.current;
      handleStart({ ...next, sessionId: `session-${Date.now()}`, startedAt: new Date().toISOString() }, auth, crawl);
    }
  }

  function handleOpenCodeFlow(query: string) {
    setCodeFlowRequest({ query, nonce: Date.now() });
    setTab("structure");
  }

  function handleRefetchByKeyword(keyword: string) {
    const kw = keyword.trim().toLowerCase();
    if (!kw || !session) return;
    const matched = new Set<string>();
    for (const r of crawlResult?.routes ?? []) {
      if (r.path.toLowerCase().includes(kw)) matched.add(r.path);
    }
    for (const ep of crawlResult?.endpoints ?? []) {
      if (ep.url.toLowerCase().includes(kw)) matched.add(ep.url);
    }
    matched.add(`/${kw}`);
    matched.add(`/api/${kw}`);
    const last = lastStartRef.current;
    handleStart(
      { ...session, sessionId: `session-${Date.now()}`, startedAt: new Date().toISOString() },
      last?.auth,
      {
        ...(last?.crawl ?? { mode: "js" }),
        seedUrls: [...matched].slice(0, 25),
      },
    );
  }

  function handleCoverageRescan(seeds: string[]) {
    if (!session || seeds.length === 0) return;
    const last = lastStartRef.current;
    handleStart({
      ...session,
      sessionId: `coverage-${Date.now()}`,
      startedAt: new Date().toISOString(),
      parentSessionId: session.sessionId,
      scanLabel: "Coverage-guided rescan",
    }, last?.next.sessionId === session.sessionId ? last.auth : undefined, {
      ...(last?.crawl ?? { mode: "js" }),
      seedUrls: [...new Set(seeds)].slice(0, 40),
    });
  }

  function handleRoleSubscan(profile: RoleScanProfile, reuseAuthentication: boolean) {
    if (!session) return;
    const terms = profile.keywords.map((word) => word.toLowerCase()).filter(Boolean);
    const discovered = [
      ...(crawlResult?.routes.map((route) => route.path) ?? []),
      ...(crawlResult?.endpoints?.map((endpoint) => endpoint.url) ?? []),
    ].filter((value) => terms.some((term) => value.toLowerCase().includes(term)));
    const seeds = [...new Set([...profile.seedPaths, ...discovered])].slice(0, 40);
    const last = lastStartRef.current;
    handleStart({
      ...session,
      sessionId: `role-${Date.now()}`,
      startedAt: new Date().toISOString(),
      parentSessionId: session.sessionId,
      roleProfileName: profile.name,
      roleKeywords: profile.keywords,
    }, reuseAuthentication && last?.next.sessionId === session.sessionId ? last.auth : undefined, {
      ...(last?.crawl ?? { mode: "js" }),
      seedUrls: seeds,
      includePaths: profile.includePaths.length > 0 ? profile.includePaths : last?.crawl?.includePaths,
      excludePaths: [...new Set([...(last?.crawl?.excludePaths ?? []), ...profile.excludePaths])],
    });
  }

  function handleDeleteSession(sessionId: string) {
    cleanupTempClones();
    setSessions((current) => {
      const updated = current.filter((entry) => entry.sessionId !== sessionId);
      saveSessions(storage, updated);
      return updated;
    });
    if (session?.sessionId === sessionId) {
      setSession(null);
      setScanResult(null);
      setCrawlResult(null);
    }
  }

  function handleCompareSessions(beforeId: string, afterId: string) {
    setCompareIds({ beforeId, afterId });
    setTab("reports");
  }

  function handleStart(next: SessionView, auth?: ScanAuth, crawl?: CrawlChoice) {
    next = { ...next, authenticated: auth !== undefined };
    lastStartRef.current = { next, auth, crawl };
    crawlAbortRef.current?.abort();
    const controller = new AbortController();
    crawlAbortRef.current = controller;

    const all = [...sessions, next];
    setSessions(all);
    saveSessions(storage, all);
    setSession(next);
    setBrowserScope(next);
    setScanResult(null);
    setCrawlResult(null);
    setCrawlProgress(null);
    setSelectedRoute(null);
    setScanning(true);
    setTab("overview");

    void (async () => {
      const [scan, crawled] = await Promise.all([
        runScan(next.targetUrl, {
          localScope: next.localScopeEnabled,
          localScopeReason: next.localScopeReason,
          auth,
        }),
        runCrawl(next.targetUrl, {
          localScope: next.localScopeEnabled,
          localScopeReason: next.localScopeReason,
          auth,
          mode: crawl?.mode,
          maxDepth: crawl?.maxDepth,
          maxPages: crawl?.maxPages,
          limiterPerMinute: crawl?.limiterPerMinute,
          sameOriginOnly: crawl?.sameOriginOnly,
          includeRobotsAndSitemap: crawl?.includeRobotsAndSitemap,
          adaptToHosting: crawl?.adaptToHosting,
          includePaths: crawl?.includePaths,
          excludePaths: crawl?.excludePaths,
          maxJsBytes: crawl?.maxJsBytes,
          userAgent: crawl?.userAgent,
          clientProfile: crawl?.clientProfile,
          seedUrls: crawl?.seedUrls,
          loginFlow: crawl?.loginFlow,
          signal: controller.signal,
          onProgress: (progress) => setCrawlProgress(progress),
        }),
      ]);
      setScanResult(scan);
      setCrawlResult(crawled);
      const withCoverage = { ...next, captureCoverage: crawled.coverage };
      setSession((current) => current?.sessionId === next.sessionId ? withCoverage : current);
      setSessions((current) => {
        const updated = current.map((entry) => entry.sessionId === next.sessionId ? withCoverage : entry);
        saveSessions(storage, updated);
        return updated;
      });
      setScanning(false);
      setCrawlProgress(null);
      const api = (
        window as unknown as {
          electronAPI?: { saveArtifacts?: (payload: unknown) => Promise<unknown> };
        }
      ).electronAPI;
      void api?.saveArtifacts?.({ sessionId: next.sessionId, crawl: crawled });
      void (async () => {
        const dbSessionId = await persistScan(next, scan as never, storage, auth !== undefined, crawled);
        if (dbSessionId !== null) {
          setSession((current) =>
            current !== null && current.sessionId === next.sessionId ? { ...current, dbSessionId } : current,
          );
          setSessions((current) => {
            const updated = current.map((entry) =>
              entry.sessionId === next.sessionId ? { ...entry, dbSessionId } : entry,
            );
            saveSessions(storage, updated);
            return updated;
          });
        }
      })();
    })();
  }

  async function handleRefetchResource(
    url: string,
    maxResponseBytes: number,
  ): Promise<{ summary: string; diffPreview: string | null }> {
    if (!session) throw new Error("No active session is selected.");
    const last = lastStartRef.current;
    const auth = last?.next.sessionId === session.sessionId ? last.auth : undefined;
    const refreshed = await refetchResource({
      url,
      localScope: session.localScopeEnabled,
      localScopeReason: session.localScopeReason,
      headers: auth?.headers,
      cookies: auth?.cookies,
      maxResponseBytes,
    });
    const oldBody = crawlResult?.bodies?.[url] ?? null;
    const analysis = reanalyseSingleResource({
      url,
      targetUrl: session.targetUrl,
      newBody: refreshed.body,
      oldBody,
      contentType: refreshed.contentType,
    });
    setCrawlResult((current) => {
      if (!current) return current;
      const prior = current.resources.find((entry) => entry.url === url);
      const resources = prior
        ? current.resources.map((entry) =>
            entry.url === url
              ? { ...entry, contentType: refreshed.contentType, bytes: refreshed.bytes, sha256: analysis.newHash }
              : entry,
          )
        : [
            ...current.resources,
            { url, kind: "other" as const, contentType: refreshed.contentType, bytes: refreshed.bytes, sha256: analysis.newHash },
          ];
      const keptFindings = current.findings.filter((f) => f.sourceUrl !== url && !(f.sourceUrl ?? "").startsWith(`${url}#`));
      const keptEndpoints = (current.endpoints ?? []).filter((e) => e.sourceUrl !== url && !e.sourceUrl.startsWith(`${url}#`));
      const keptIndicators = (current.indicators ?? []).filter((i) => i.sourceUrl !== url && !(i.sourceUrl ?? "").startsWith(`${url}#`));
      const keptComponents = current.components.filter((c) => c.sourceResourceUrl !== url);
      const keptMaps = (current.sourceMaps ?? []).filter((m) => m.mapUrl !== url);
      return {
        ...current,
        bodies: { ...(current.bodies ?? {}), [url]: refreshed.body, ...analysis.unpackedBodies },
        resources,
        findings: [...analysis.findings, ...keptFindings],
        endpoints: [...analysis.endpoints, ...keptEndpoints],
        indicators: [...analysis.indicators, ...keptIndicators],
        components: [...analysis.components, ...keptComponents],
        sourceMaps: analysis.sourceMap ? [analysis.sourceMap, ...keptMaps] : current.sourceMaps,
      };
    });
    if (refreshed.status < 200 || refreshed.status >= 400) {
      throw new Error(`Refetch returned HTTP ${refreshed.status}; the response body was captured for review.`);
    }
    return { summary: analysis.summary, diffPreview: analysis.diffPreview };
  }

  function handleRecordAuxiliarySession(entry: SessionView) {
    setSessions((current) => {
      const updated = [...current, entry];
      saveSessions(storage, updated);
      return updated;
    });
  }

  function handleOpen(entry: SessionView) {
    cleanupTempClones();
    setSession(entry);
    setBrowserScope(entry);
    setScanResult(null);
    setCrawlResult(null);
    setSelectedRoute(null);
    if (entry.scanKind === "domain" || entry.scanKind === "ssh") {
      setScanning(false);
      setTab("overview");
      return;
    }
    setScanning(true);
    setTab("structure");

    void (async () => {
      const stored = await loadPersistedScan(entry);
      setCrawlResult(stored);
      if (stored?.coverage) {
        const restored = { ...entry, captureCoverage: stored.coverage };
        setSession(restored);
        setSessions((current) => {
          const updated = current.map((item) => item.sessionId === restored.sessionId ? restored : item);
          saveSessions(storage, updated);
          return updated;
        });
      }
      setScanning(false);
    })();
  }

  function handleSelectRoute(route: string) {
    setSelectedRoute(route);
    setTab("visual");
  }

  function handleDismissFirstRun() {
    markFirstRunSeen(storage);
    setFirstRun(false);
  }

  return (
    <div className="app">
      <TopNav
        tab={tab}
        onTab={setTab}
        session={session}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
        onOpenWorkbench={() => handleOpenWorkbench("")}
        onToggleAiChat={() => setAiChatOpen((v) => !v)}
        aiChatOpen={aiChatOpen}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onTab={setTab}
        onSelectRoute={handleSelectRoute}
        onOpenSession={handleOpen}
        crawl={crawlResult}
        sessions={sessions}
      />

      <main className="app-main">
        <div className="app-column">
          {firstRun ? (
            <FirstRunNote onDismiss={handleDismissFirstRun} onOpenHelp={() => setTab("help")} />
          ) : null}
        <Suspense fallback={<section className="panel"><p className="panel-note">Loading view…</p></section>}>
        {tab === "overview" ? (
          <Overview
            session={session}
            sessions={sessions}
            result={scanResult}
            crawl={crawlResult}
            scanning={scanning}
            progress={crawlProgress}
            onCancel={handleCancelCrawl}
            onResume={handleResumeCrawl}
            onRerunLast={handleRerunLast}
            onRefetchKeyword={handleRefetchByKeyword}
            onOpenCodeFlow={handleOpenCodeFlow}
            onSendToAi={handleSendToAi}
            onNavigate={setTab}
            onOpenSession={handleOpen}
            onRescanSeeds={handleCoverageRescan}
          />
        ) : null}
        {tab === "new" ? <TargetForm onStart={handleStart} onRecordSession={handleRecordAuxiliarySession} onSendToAi={handleSendToAi} /> : null}
        {tab === "structure" ? (
          <Structure
            session={session}
            crawl={crawlResult}
            scanning={scanning}
            onSelect={handleSelectRoute}
            sessions={sessions}
            codeFlowRequest={codeFlowRequest}
            onRoleSubscan={handleRoleSubscan}
            onRefetchResource={handleRefetchResource}
            onSendToAi={handleSendToAi}
          />
        ) : null}
        {tab === "visual" ? (
          <Visual session={session} crawl={crawlResult} route={selectedRoute} onSendToAi={handleSendToAi} />
        ) : null}
        {tab === "resources" ? (
          <SessionPanel
            session={session}
            view="resources"
            result={scanResult}
            crawl={crawlResult}
            scanning={scanning}
            onOpenCodeFlow={handleOpenCodeFlow}
            onRefetchResource={handleRefetchResource}
            onSendToAi={handleSendToAi}
          />
        ) : null}
        {tab === "endpoints" ? (
          <Endpoints session={session} crawl={crawlResult} scanning={scanning} onOpenCodeFlow={handleOpenCodeFlow} onSendToAi={handleSendToAi} />
        ) : null}
        {tab === "technology" ? <Technology session={session} result={scanResult} crawl={crawlResult} onOpenCodeFlow={handleOpenCodeFlow} onRefetchResource={handleRefetchResource} onSendToAi={handleSendToAi} /> : null}
        {tab === "design" ? <Design session={session} result={scanResult} crawl={crawlResult} /> : null}
        {tab === "findings" ? (
          <SessionPanel
            session={session}
            view="findings"
            result={scanResult}
            crawl={crawlResult}
            scanning={scanning}
            onOpenCodeFlow={handleOpenCodeFlow}
            onRefetchResource={handleRefetchResource}
            onSendToAi={handleSendToAi}
            onDecodeValue={handleOpenWorkbench}
          />
        ) : null}
        {tab === "history" ? (
          <ScanHistory
            sessions={sessions}
            onOpen={handleOpen}
            onDelete={handleDeleteSession}
            onCompare={handleCompareSessions}
          />
        ) : null}
        {tab === "reports" ? (
          <Reports
            sessions={sessions}
            current={session}
            activeCrawl={crawlResult}
            initialBeforeId={compareIds.beforeId}
            initialAfterId={compareIds.afterId}
          />
        ) : null}
        {tab === "help" ? <Help /> : null}
        </Suspense>
        </div>
      </main>

      <StatusBar session={session} />
      <AiSideChat
        open={aiChatOpen}
        onClose={() => setAiChatOpen(false)}
        contextItems={aiContext}
        onRemoveContext={(id) => setAiContext((prev) => prev.filter((item) => item.id !== id))}
        onClearContext={() => setAiContext([])}
        onInsertReportSummary={handleInsertReportSummary}
        onSaveFindingNote={handleSaveFindingNoteFromAi}
      />
      {workbenchOpen ? (
        <EncodingDecoder
          asModal
          initialValue={workbenchValue}
          onSendToAi={handleSendToAi}
          onClose={() => setWorkbenchOpen(false)}
        />
      ) : null}
      <GlobalSearchModal
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        session={session}
        crawl={crawlResult}
        onTab={setTab}
        onSelectRoute={handleSelectRoute}
        onSendToAi={handleSendToAi}
        onDecodeValue={handleOpenWorkbench}
      />
      {settingsOpen ? <SettingsDialog onClose={() => setSettingsOpen(false)} /> : null}
    </div>
  );
}
