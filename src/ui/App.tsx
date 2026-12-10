import { useMemo, useState } from "react";

import { FirstRunNote } from "./components/FirstRunNote.tsx";
import { StatusBar } from "./components/StatusBar.tsx";
import { TargetForm } from "./components/TargetForm.tsx";
import { TopNav, type TabId } from "./components/TopNav.tsx";
import { markFirstRunSeen, shouldShowFirstRunNote } from "./firstRun.ts";
import { Help } from "./views/Help.tsx";
import { scanPage } from "./scanBrowser.ts";
import { persistScan } from "./data.ts";
import { setBrowserScope } from "./guardedFetch.ts";
import { Reports } from "./views/Reports.tsx";
import { ScanHistory } from "./views/ScanHistory.tsx";
import { SessionView as SessionPanel } from "./views/SessionView.tsx";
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
  const [scanning, setScanning] = useState(false);

  function handleStart(next: SessionView) {
    const all = [...sessions, next];
    setSessions(all);
    saveSessions(storage, all);
    setSession(next);
    setBrowserScope(next);
    setScanResult(null);
    setScanning(true);
    setTab("structure");

    void (async () => {
      const result = await scanPage(next.targetUrl, {
        localScope: next.localScopeEnabled,
        localScopeReason: next.localScopeReason,
      });
      setScanResult(result);
      setScanning(false);
      void persistScan(next, result as never, storage);
    })();
  }

  function handleOpen(entry: SessionView) {
    setSession(entry);
    setBrowserScope(entry);
    setScanResult(null);
    setScanning(false);
    setTab("structure");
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
        {tab === "structure" ? <SessionPanel session={session} view="structure" result={scanResult} scanning={scanning} /> : null}
        {tab === "resources" ? <SessionPanel session={session} view="resources" result={scanResult} scanning={scanning} /> : null}
        {tab === "findings" ? <SessionPanel session={session} view="findings" result={scanResult} scanning={scanning} /> : null}
        {tab === "history" ? <ScanHistory sessions={sessions} onOpen={handleOpen} /> : null}
        {tab === "reports" ? <Reports sessions={sessions} current={session} /> : null}
        {tab === "help" ? <Help /> : null}
        </div>
      </main>

      <StatusBar session={session} />
    </div>
  );
}
