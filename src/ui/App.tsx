import { useMemo, useState } from "react";

import { FirstRunNote } from "./components/FirstRunNote.tsx";
import { StatusBar } from "./components/StatusBar.tsx";
import { TargetForm } from "./components/TargetForm.tsx";
import { TopNav, type TabId } from "./components/TopNav.tsx";
import { markFirstRunSeen, shouldShowFirstRunNote } from "./firstRun.ts";
import { Help } from "./views/Help.tsx";
import { runScan, type ScanAuth } from "./scanBrowser.ts";
import { runCrawl, type CrawlChoice } from "./crawlBrowser.ts";
import type { CrawlResult } from "../core/discovery/crawler.ts";
import { loadPersistedScan, persistScan } from "./data.ts";
import { setBrowserScope } from "./guardedFetch.ts";
import { Reports } from "./views/Reports.tsx";
import { ScanHistory } from "./views/ScanHistory.tsx";
import { SessionView as SessionPanel } from "./views/SessionView.tsx";
import { Structure } from "./views/Structure.tsx";
import { Technology } from "./views/Technology.tsx";
import { Design } from "./views/Design.tsx";
import { Visual } from "./views/Visual.tsx";
import { loadSessions, saveSessions, type SessionView } from "./session.ts";

function storageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function App() {
  const storage = useMemo(storageOrNull, []);
  const [tab, setTab] = useState<TabId>("new");
  const [session, setSession] = useState<SessionView | null>(null);
  const [sessions, setSessions] = useState<SessionView[]>(() => loadSessions(storage));
  const [firstRun, setFirstRun] = useState(() => shouldShowFirstRunNote(storage));
  const [scanResult, setScanResult] = useState<import("./scanBrowser.ts").ScanResult | null>(null);
  const [crawlResult, setCrawlResult] = useState<CrawlResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);

  function handleStart(next: SessionView, auth?: ScanAuth, crawl?: CrawlChoice) {
    const all = [...sessions, next];
    setSessions(all);
    saveSessions(storage, all);
    setSession(next);
    setBrowserScope(next);
    setScanResult(null);
    setCrawlResult(null);
    setSelectedRoute(null);
    setScanning(true);
    setTab("structure");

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
        }),
      ]);
      setScanResult(scan);
      setCrawlResult(crawled);
      setScanning(false);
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

  function handleOpen(entry: SessionView) {
    setSession(entry);
    setBrowserScope(entry);
    setScanResult(null);
    setCrawlResult(null);
    setSelectedRoute(null);
    setScanning(true);
    setTab("structure");

    void (async () => {
      const stored = await loadPersistedScan(entry);
      setCrawlResult(stored);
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
      <TopNav tab={tab} onTab={setTab} session={session} />

      <main className="app-main">
        <div className="app-column">
          {firstRun ? (
            <FirstRunNote onDismiss={handleDismissFirstRun} onOpenHelp={() => setTab("help")} />
          ) : null}
        {tab === "new" ? <TargetForm onStart={handleStart} /> : null}
        {tab === "structure" ? (
          <Structure session={session} crawl={crawlResult} scanning={scanning} onSelect={handleSelectRoute} />
        ) : null}
        {tab === "visual" ? (
          <Visual session={session} crawl={crawlResult} route={selectedRoute} />
        ) : null}
        {tab === "resources" ? (
          <SessionPanel session={session} view="resources" result={scanResult} crawl={crawlResult} scanning={scanning} />
        ) : null}
        {tab === "technology" ? <Technology session={session} result={scanResult} crawl={crawlResult} /> : null}
        {tab === "design" ? <Design session={session} result={scanResult} crawl={crawlResult} /> : null}
        {tab === "findings" ? (
          <SessionPanel session={session} view="findings" result={scanResult} crawl={crawlResult} scanning={scanning} />
        ) : null}
        {tab === "history" ? <ScanHistory sessions={sessions} onOpen={handleOpen} /> : null}
        {tab === "reports" ? <Reports sessions={sessions} current={session} /> : null}
        {tab === "help" ? <Help /> : null}
        </div>
      </main>

      <StatusBar session={session} />
    </div>
  );
}
