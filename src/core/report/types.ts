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

export interface ReportInput {
  target: {
    url: string;
    domain?: string | null;
    authorizationReference?: string | null;
  };
  session: {
    sessionId?: string;
    type?: string;
    status?: string;
    startedAt: string;
    completedAt?: string | null;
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
  /** Time the export was made. Default is the current time. */
  generatedAt?: string;
}
