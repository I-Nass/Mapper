/**
 * Extended JS intelligence: router configs, dynamic import() chunks,
 * GraphQL operations, WebSocket/Socket.IO events, and third-party trackers.
 */

export interface GraphqlOperation {
  type: "query" | "mutation" | "subscription";
  name: string;
  sourceUrl: string;
}

export interface RealtimeEvent {
  event: string;
  transport: "socketio" | "signalr" | "websocket";
  sourceUrl: string;
}

export interface TrackerMatch {
  name: string;
  category: "analytics" | "tag-manager" | "chat" | "payments" | "monitoring";
  evidence: string;
  sourceUrl: string;
  line?: number;
  matchedText?: string;
  context?: string;
  confidence?: "inferred";
}

export interface AdvancedJsAnalysis {
  routerPaths: string[];
  dynamicImports: string[];
  graphqlOperations: GraphqlOperation[];
  realtimeEvents: RealtimeEvent[];
  trackers: TrackerMatch[];
  workersAndWasm: Array<{ kind: "worker" | "shared-worker" | "wasm"; target: string; sourceUrl: string }>;
}

const TRACKER_RULES: ReadonlyArray<{
  name: string;
  category: TrackerMatch["category"];
  pattern: RegExp;
  evidence: string;
}> = [
  { name: "Google Analytics 4", category: "analytics", pattern: /googletagmanager\.com\/gtag\/js|G-[A-Z0-9]{8,}/, evidence: "gtag / G- measurement ID" },
  { name: "Google Tag Manager", category: "tag-manager", pattern: /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{6,}/, evidence: "gtm.js / GTM- container" },
  { name: "Segment", category: "analytics", pattern: /cdn\.segment\.com\/analytics\.js|analytics\.load\(/, evidence: "Segment analytics.js" },
  { name: "Mixpanel", category: "analytics", pattern: /cdn\.mxpnl\.com|mixpanel\.init\(/, evidence: "Mixpanel SDK" },
  { name: "Hotjar", category: "analytics", pattern: /static\.hotjar\.com|hjSetting/, evidence: "Hotjar script" },
  { name: "Intercom", category: "chat", pattern: /widget\.intercom\.io|Intercom\(['"]boot['"]/, evidence: "Intercom widget" },
  { name: "Stripe.js", category: "payments", pattern: /js\.stripe\.com\/v3|loadStripe\(/, evidence: "Stripe v3 SDK" },
  { name: "Sentry", category: "monitoring", pattern: /browser\.sentry-cdn\.com|Sentry\.init\(/, evidence: "Sentry browser SDK" },
];

export function analyseJsAdvanced(text: string, sourceUrl: string): AdvancedJsAnalysis {
  const routerPaths = new Set<string>();
  const dynamicImports = new Set<string>();
  const graphqlOperations: GraphqlOperation[] = [];
  const gqlKeys = new Set<string>();
  const realtimeEvents: RealtimeEvent[] = [];
  const rtKeys = new Set<string>();
  const trackers: TrackerMatch[] = [];
  const trackerKeys = new Set<string>();
  const workersAndWasm: AdvancedJsAnalysis["workersAndWasm"] = [];
  const wwKeys = new Set<string>();

  for (const m of text.matchAll(/\bnew\s+(SharedWorker|Worker)\(\s*["'`]([^"'`\s]+)["'`]/g)) {
    const kind = m[1] === "SharedWorker" ? "shared-worker" : "worker";
    const key = `${kind}:${m[2]}`;
    if (!wwKeys.has(key)) {
      wwKeys.add(key);
      workersAndWasm.push({ kind, target: m[2], sourceUrl });
    }
  }
  for (const m of text.matchAll(/["'`]([^"'`\s]+\.wasm(?:[?#][^"'`\s]*)?)["'`]/gi)) {
    const key = `wasm:${m[1]}`;
    if (!wwKeys.has(key)) {
      wwKeys.add(key);
      workersAndWasm.push({ kind: "wasm", target: m[1], sourceUrl });
    }
  }

  // Router config patterns: path: "/users/:id" or <Route path="/settings"
  for (const m of text.matchAll(/(?:\bpath\s*[:=]\s*["'`](\/[^"'`\s]*)["'`])/g)) {
    if (m[1].length > 1) routerPaths.add(m[1]);
  }

  // Dynamic import("./chunk") or import("...")
  for (const m of text.matchAll(/\bimport\(\s*["'`]([^"'`\s]+)["'`]\s*\)/g)) {
    dynamicImports.add(m[1]);
  }

  // GraphQL operations: query GetUsers, mutation CreateOrder, subscription OnMsg
  for (const m of text.matchAll(/\b(query|mutation|subscription)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\([^)]*\))?\s*\{/g)) {
    const type = m[1] as GraphqlOperation["type"];
    const name = m[2];
    const key = `${type}:${name}`;
    if (!gqlKeys.has(key)) {
      gqlKeys.add(key);
      graphqlOperations.push({ type, name, sourceUrl });
    }
  }

  // Socket.IO / SignalR event names: socket.on("event") / socket.emit("event") / connection.on("event")
  for (const m of text.matchAll(/\b(?:socket|io|hub|connection)\.(on|emit|invoke)\(\s*["'`]([^"'`\s]{2,60})["'`]/g)) {
    const ev = m[2];
    const transport: RealtimeEvent["transport"] = /hub|connection/i.test(m[0]) ? "signalr" : "socketio";
    const key = `${transport}:${ev}`;
    if (!rtKeys.has(key)) {
      rtKeys.add(key);
      realtimeEvents.push({ event: ev, transport, sourceUrl });
    }
  }

  for (const rule of TRACKER_RULES) {
    const match = rule.pattern.exec(text);
    if (match && !trackerKeys.has(rule.name)) {
      trackerKeys.add(rule.name);
      const index = match.index;
      const line = text.slice(0, index).split("\n").length;
      trackers.push({
        name: rule.name,
        category: rule.category,
        evidence: rule.evidence,
        sourceUrl,
        line,
        matchedText: match[0].slice(0, 180),
        context: text.slice(Math.max(0, index - 180), Math.min(text.length, index + match[0].length + 220)).replace(/\s+/g, " ").trim(),
        confidence: "inferred",
      });
    }
  }

  return {
    routerPaths: [...routerPaths],
    dynamicImports: [...dynamicImports],
    graphqlOperations,
    realtimeEvents,
    trackers,
    workersAndWasm,
  };
}
