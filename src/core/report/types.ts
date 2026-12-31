/**
 * Report input (Section 25.7, Phase 5).
 *
 * One shape feeds every export: HTML, PDF, JSON and CSV. The scope values and
 * the decision rows come from the session evidence, so a report can say what
 * Mapper contacted and what it blocked.
 */

export interface ReportDecision {
  url: string;
  host?: string | null;
  /** "allowed" or "blocked". */
  decision: "allowed" | "blocked";
  /** Policy reason code, for example "blocked-cloud-metadata". */
  reason: string;
  addressClass?: string | null;
  addresses?: readonly string[];
  evaluatedAt?: string | null;
}

export interface ReportArtifacts {
  annotations?: Array<{ evidenceId: string; note: string; updatedAt?: string }>;
  routes: Array<{ path: string; observed: boolean; confidence: string; source?: string }>;
  resources: Array<{ url: string; kind: string; bytes?: number | null; sha256?: string | null }>;
  endpoints?: Array<{
    url: string; method: string; kind: string; sourceUrl?: string; evidence?: string;
    parameters?: Array<{ name: string; location: "path" | "query" | "form"; confidence: "inferred" }>;
    requestBody?: { contentType: string; fields: string[]; confidence: "inferred" };
    formBehavior?: { fields: Array<{ name: string; type: string }>; confidence: "observed" };
  }>;
  serviceWorkers?: Array<{ scriptUrl: string; targetUrl?: string; scope: string | null; sourceUrl: string; confidence: string }>;
  cookieAttributes?: Array<{ route: string; name: string; domain: string | null; path: string | null; sameSite: string | null; secure: boolean; httpOnly: boolean; partitioned: boolean; valueStored: false }>;
  clientHintObservation?: { userAgent: string; accept: string; clientHintsSent: Array<{ name: string; value: string }>; note: string };
  trackers?: Array<{ name: string; category: string; sourceUrl?: string; evidence?: string; line?: number }>;
  sourceMaps?: Array<{ mapUrl: string; sourcesCount: number; componentsCount: number; routesCount: number }>;
  indicators?: Array<{
    severity: string;
    confidence: string;
    cwe: string;
    title: string;
    detail?: string;
    sourceUrl?: string | null;
    line?: number | null;
    evidence?: string;
    remediation?: string;
  }>;
  tls?: { protocol?: string | null; cipher?: string | null; issuer?: string | null; validTo?: string | null } | null;
  headerGrade?: string | null;
  domainSummary?: { domain: string; subdomains: string[]; recordCount: number; completedAt: string } | null;
  sshSummary?: { host: string; port: number; username: string; exitCode: number; collectedAt: string; stdout: string } | null;
  technologies: Array<{ name: string; category?: string; confidence?: string; evidence?: readonly string[] }>;
  findings: Array<{
    category: string;
    severity: string;
    title: string;
    detail?: string | null;
    evidence?: string | null;
    redacted?: boolean;
    status?: string;
    note?: string | null;
    confidenceScore?: number;
    sourceUrl?: string | null;
    line?: number | null;
    column?: number | null;
  }>;
  reconstructions: Array<{ route: string; classification: string; device?: string }>;
}

export interface ReportInput {
  target: {
    url: string;
    domain?: string | null;
    authorizationReference?: string | null;
  };
  session: {
    sessionId?: string;
    scanKind?: "web" | "domain" | "ssh";
    type?: string;
    status?: string;
    startedAt: string;
    completedAt?: string | null;
    roleProfileName?: string | null;
    parentSessionId?: string | null;
  };
  scope: {
    enabled: boolean;
    reason?: string | null;
    /** Time the operator turned the switch on. */
    enabledAt?: string | null;
    policyVersion: string;
    /** Per-session TLS option for a local server. */
    tlsVerificationDisabled?: boolean;
  };
  decisions?: readonly ReportDecision[];
  /** Discovered artifacts from the database, when the caller loads them. */
  artifacts?: ReportArtifacts;
  coverage?: { attempted: number; fetched: number; failed: number; skipped: number; capped: number; cancelled: boolean; reasons: readonly string[] };
  /** Time the export was made. Default is the current time. */
  generatedAt?: string;
}
