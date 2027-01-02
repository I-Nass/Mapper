/**
 * Network guard (Section 25, Phase 2).
 *
 * Every HTTP request goes through this module. The guard:
 *   1. applies the scope policy to the URL (Phase 1),
 *   2. resolves the host and checks every address in the answer,
 *   3. connects only to an address that it checked (no DNS rebinding),
 *   4. re-checks every redirect hop and stops after a fixed number,
 *   5. keeps a record of each decision for the session and the report.
 *
 * Read only. No request body. No method other than GET.
 */

import { Agent as HttpAgent, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import { lookup as systemLookup } from "node:dns";
import type { LookupFunction } from "node:net";

import { classifyAddress, isLocalAddressClass, type AddressClass } from "../scope/address.ts";
import { isAllowedReason, type PolicyReason, type ScopeRecord } from "../scope/policy.ts";
import { evaluateTarget } from "../scope/policy.ts";
import { parseTarget } from "../scope/target.ts";

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type AddressResolver = (host: string) => Promise<ResolvedAddress[]>;

export interface GuardOptions {
  /** The operator turned on local and private scope for this target. */
  localScope?: boolean;
  /** Why the operator turned it on. */
  localScopeReason?: string | null;
  /** Turn off TLS certificate checking. Needs localScope. Phase 2 per-session flag. */
  allowSelfSignedCertificates?: boolean;
  /** Redirect hops before Mapper stops. Default 5. */
  maxRedirects?: number;
  /** Time limit for one request. Default 15 seconds. */
  timeoutMs?: number;
  /** Largest response body Mapper keeps. Default 5 MB. */
  maxResponseBytes?: number;
  /** Requests that one session may send in one minute. Default 60. The limit is the same in both modes. */
  maxRequestsPerMinute?: number;
  /** One limiter for a whole session. Use this to keep the limit across many requests. */
  limiter?: RequestLimiter;
  /** Overrides the User-Agent header. */
  userAgent?: string;
  /** Extra request headers for an authorized authenticated session. */
  headers?: Record<string, string>;
  /** Cookies for an authorized authenticated session. Held in memory only. */
  cookies?: Array<{ name: string; value: string; domain?: string }>;
  /** Test hook. Default is the system resolver. */
  resolver?: AddressResolver;
}

export interface GuardCheck {
  allowed: boolean;
  reason: PolicyReason;
  message: string;
  addressClass: AddressClass | "hostname";
  /** Addresses Mapper validated. The connection goes to one of these. */
  addresses: string[];
  dnsValidationRequired: boolean;
  record: ScopeRecord;
}

export type GuardErrorCode =
  | "blocked"
  | "too-many-redirects"
  | "response-too-large"
  | "request-timeout"
  | "request-failed"
  | "rate-limited"
  | "invalid-configuration";

export class GuardError extends Error {
  readonly code: GuardErrorCode;
  readonly url: string | null;
  readonly check: GuardCheck | null;

  constructor(
    code: GuardErrorCode,
    message: string,
    details: { url?: string | null; check?: GuardCheck | null } = {},
  ) {
    super(message);
    this.name = "GuardError";
    this.code = code;
    this.url = details.url ?? null;
    this.check = details.check ?? null;
  }
}

export const systemResolver: AddressResolver = (host) =>
  new Promise((resolve, reject) => {
    systemLookup(host, { all: true, verbatim: true }, (error, addresses) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(addresses.map((entry) => ({ address: entry.address, family: entry.family })));
    });
  });

export interface RequestLimiter {
  /** Count one request. Throws GuardError with code "rate-limited" at the limit. */
  begin(url?: string): void;
}

/** A sliding one-minute window. One limiter belongs to one session. */
export function createRequestLimiter(maxRequestsPerMinute = 60): RequestLimiter {
  if (!Number.isInteger(maxRequestsPerMinute) || maxRequestsPerMinute < 1) {
    throw new GuardError("invalid-configuration", "The request limit must be a whole number of 1 or more.");
  }

  const times: number[] = [];

  return {
    begin(url = ""): void {
      const now = Date.now();
      const cutoff = now - 60_000;

      while (times.length > 0 && times[0] <= cutoff) {
        times.shift();
      }

      if (times.length >= maxRequestsPerMinute) {
        const retrySeconds = Math.max(1, Math.ceil((times[0] + 60_000 - now) / 1000));
        throw new GuardError(
          "rate-limited",
          `Mapper reached the limit of ${maxRequestsPerMinute} requests per minute. Wait ${retrySeconds} seconds.`,
          { url },
        );
      }

      times.push(now);
    },
  };
}

export interface Guard {
  options: ResolvedGuardOptions;
  /** Decide if Mapper may contact this URL. */
  checkUrl(url: string): Promise<GuardCheck>;
  /** Count one request. Throws GuardError with code "rate-limited" at the limit. */
  beginRequest(url?: string): void;
}

export interface ResolvedGuardOptions {
  localScope: boolean;
  localScopeReason: string | null;
  allowSelfSignedCertificates: boolean;
  maxRedirects: number;
  timeoutMs: number;
  maxResponseBytes: number;
  maxRequestsPerMinute: number;
  limiter: RequestLimiter;
  userAgent: string;
  headers: Record<string, string>;
  cookies: Array<{ name: string; value: string; domain?: string }>;
  resolver: AddressResolver;
}

function resolveOptions(options: GuardOptions): ResolvedGuardOptions {
  const localScope = options.localScope === true;
  const allowSelfSignedCertificates = options.allowSelfSignedCertificates === true;

  if (allowSelfSignedCertificates && !localScope) {
    throw new GuardError(
      "invalid-configuration",
      "Mapper can turn off TLS certificate checks only when local scope is on.",
    );
  }

  const maxRequestsPerMinute = options.maxRequestsPerMinute ?? 60;
  if (!Number.isInteger(maxRequestsPerMinute) || maxRequestsPerMinute < 1) {
    throw new GuardError("invalid-configuration", "The request limit must be a whole number of 1 or more.");
  }

  return {
    localScope,
    localScopeReason: localScope ? (options.localScopeReason ?? null) : null,
    allowSelfSignedCertificates,
    maxRedirects: options.maxRedirects ?? 5,
    timeoutMs: options.timeoutMs ?? 15_000,
    maxResponseBytes: options.maxResponseBytes ?? 5_000_000,
    maxRequestsPerMinute,
    limiter: options.limiter ?? createRequestLimiter(maxRequestsPerMinute),
    userAgent: options.userAgent ?? "Mapper/0.1 (authorized reconnaissance)",
    headers: options.headers ?? {},
    cookies: options.cookies ?? [],
    resolver: options.resolver ?? systemResolver,
  };
}

export function createGuard(options: GuardOptions = {}): Guard {
  const resolved = resolveOptions(options);

  const blockedCheck = (url: string, decision: ReturnType<typeof evaluateTarget>): GuardCheck => ({
    allowed: false,
    reason: decision.reason,
    message: decision.message,
    addressClass: decision.addressClass,
    addresses: [],
    dnsValidationRequired: decision.dnsValidationRequired,
    record: decision.record,
  });

  return {
    options: resolved,

    beginRequest(url = ""): void {
      resolved.limiter.begin(url);
    },

    async checkUrl(url: string): Promise<GuardCheck> {
      const decision = evaluateTarget(url, {
        localScope: resolved.localScope,
        localScopeReason: resolved.localScopeReason,
      });

      if (!decision.allowed) {
        return blockedCheck(url, decision);
      }

      const parsed = parseTarget(url);
      if (!parsed.ok) {
        return blockedCheck(url, decision);
      }

      const target = parsed.target;

      // An address literal needs no resolution. Mapper already classified it.
      if (target.hostKind !== "hostname") {
        return {
          allowed: true,
          reason: decision.reason,
          message: decision.message,
          addressClass: target.addressClass,
          addresses: [target.host],
          dnsValidationRequired: false,
          record: decision.record,
        };
      }

      let answers: ResolvedAddress[];
      try {
        answers = await resolved.resolver(target.host);
      } catch {
        return {
          allowed: false,
          reason: "blocked-unresolvable-host",
          message: "Mapper could not resolve this host, so it sent no request.",
          addressClass: "hostname",
          addresses: [],
          dnsValidationRequired: true,
          record: { ...decision.record, decision: "blocked", reason: "blocked-unresolvable-host" },
        };
      }

      if (answers.length === 0) {
        return {
          allowed: false,
          reason: "blocked-unresolvable-host",
          message: "The DNS answer was empty, so Mapper sent no request.",
          addressClass: "hostname",
          addresses: [],
          dnsValidationRequired: true,
          record: { ...decision.record, decision: "blocked", reason: "blocked-unresolvable-host" },
        };
      }

      // Every address in the answer must pass. One private answer blocks the host.
      for (const answer of answers) {
        const addressClass = classifyAddress(answer.address);
        const reason = evaluateResolvedAddressFor(answer.address, resolved.localScope);
        if (!isAllowedReason(reason)) {
          const message =
            reason === "blocked-cloud-metadata"
              ? "Mapper blocked this host because a DNS answer points at a cloud metadata service."
              : "Mapper blocked this host because a DNS answer points at a private address. Turn on local scope only if you are authorized to assess this host.";
          return {
            allowed: false,
            reason,
            message,
            addressClass,
            addresses: answers.map((entry) => entry.address),
            dnsValidationRequired: true,
            record: { ...decision.record, decision: "blocked", reason },
          };
        }
      }

      // Every answer passed. Record the class that Mapper will contact, not the
      // word "hostname", so the report can name the address class.
      const classes = [
        ...new Set(answers.map((entry) => classifyAddress(entry.address) as AddressClass)),
      ];
      const hasLocal = classes.some((entry) => isLocalAddressClass(entry));
      const addressClass: AddressClass | "hostname" =
        classes.length === 1 ? classes[0] : hasLocal ? "private" : "public";
      const reason: PolicyReason = hasLocal ? "allowed-local-scope" : "allowed-public";

      return {
        allowed: true,
        reason,
        message: "Every address in the DNS answer is allowed by the scope policy.",
        addressClass,
        addresses: answers.map((entry) => entry.address),
        dnsValidationRequired: true,
        record: { ...decision.record, addressClass, reason },
      };
    },
  };
}

/** Local copy of the resolver rule, so this module owns no policy secret. */
function evaluateResolvedAddressFor(address: string, localScope: boolean): PolicyReason {
  const addressClass = classifyAddress(address);
  if (addressClass === "public") {
    return "allowed-public";
  }
  if (addressClass === "private" || addressClass === "loopback" || addressClass === "link-local" || addressClass === "carrier-grade-nat") {
    return localScope ? "allowed-local-scope" : "blocked-local-scope-disabled";
  }
  if (addressClass === "cloud-metadata") return "blocked-cloud-metadata";
  if (addressClass === "documentation") return "blocked-documentation-address";
  if (addressClass === "multicast") return "blocked-multicast-address";
  if (addressClass === "unspecified") return "blocked-unspecified-address";
  return "blocked-reserved-address";
}

interface LookupCallbackArguments {
  all?: boolean;
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | Array<{ address: string; family: number }>,
  family?: number,
) => void;

/** Resolve to the addresses that Mapper already checked, never to a new answer. */
function createPinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries = addresses.map((address) => ({
    address,
    family: address.includes(":") ? 6 : 4,
  }));

  const lookup = (
    _hostname: string,
    options: LookupCallbackArguments | number,
    callback: LookupCallback,
  ): void => {
    if (entries.length === 0) {
      const error = new Error("Mapper has no validated address for this host.") as NodeJS.ErrnoException;
      error.code = "ENOTFOUND";
      callback(error, "", 4);
      return;
    }

    const wantsAll = typeof options === "object" && options !== null && options.all === true;
    if (wantsAll) {
      callback(null, entries);
      return;
    }

    const first = entries[0];
    callback(null, first.address, first.family);
  };

  return lookup as unknown as LookupFunction;
}

interface RawResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
  bodyBuffer: Buffer;
  location: string | null;
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

function sendOnce(targetUrl: string, check: GuardCheck, options: ResolvedGuardOptions): Promise<RawResponse> {
  const url = new URL(targetUrl);
  const isHttps = url.protocol === "https:";
  const lookup = createPinnedLookup(check.addresses);

  const agent = isHttps
    ? new HttpsAgent({ lookup, rejectUnauthorized: !options.allowSelfSignedCertificates })
    : new HttpAgent({ lookup });

  const hostname = url.hostname.replace(/^\[/, "").replace(/\]$/, "");
  const requestFn = isHttps ? httpsRequest : httpRequest;

  return new Promise((resolve, reject) => {
    const request = requestFn(
      {
        protocol: url.protocol,
        hostname,
        port: url.port === "" ? (isHttps ? 443 : 80) : Number(url.port),
        path: `${url.pathname}${url.search}`,
        method: "GET",
        agent,
        headers: {
          ...options.headers,
          host: url.host,
          "user-agent": options.userAgent,
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          ...(options.cookies.length === 0
            ? {}
            : { cookie: options.cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") }),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let settled = false;

        response.on("data", (chunk: Buffer) => {
          if (settled) {
            return;
          }
          total += chunk.byteLength;
          if (total > options.maxResponseBytes) {
            settled = true;
            response.destroy();
            request.destroy();
            reject(
              new GuardError(
                "response-too-large",
                `The response is larger than ${options.maxResponseBytes} bytes.`,
                { url: targetUrl },
              ),
            );
            return;
          }
          chunks.push(chunk);
        });

        response.on("end", () => {
          if (settled) {
            return;
          }
          settled = true;
          const location = typeof response.headers.location === "string"
            ? new URL(response.headers.location, targetUrl).toString()
            : null;
          const raw = Buffer.concat(chunks);
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: raw.toString("utf8"),
            bodyBuffer: raw,
            location,
          });
        });

        response.on("error", (error: Error) => {
          if (settled) {
            return;
          }
          settled = true;
          reject(new GuardError("request-failed", error.message, { url: targetUrl }));
        });
      },
    );

    request.setTimeout(options.timeoutMs, () => {
      request.destroy();
      reject(new GuardError("request-timeout", `No answer within ${options.timeoutMs} ms.`, { url: targetUrl }));
    });

    request.on("error", (error: Error) => {
      reject(new GuardError("request-failed", error.message, { url: targetUrl }));
    });

    request.end();
  });
}

export interface SecureFetchResult {
  /** The final URL after redirects. */
  url: string;
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
  /** Raw unmodified bytes for binary assets (images, fonts, etc.). */
  bodyBuffer?: Buffer;
  /** Each redirect target, in order. */
  redirects: string[];
  /** The scope record of every hop. Keep these with the session evidence. */
  checks: GuardCheck[];
}

/**
 * Fetch one resource through the guard.
 * Throws GuardError with code "blocked" when the scope policy refuses a hop.
 */
export async function secureFetch(rawUrl: string, options: GuardOptions = {}): Promise<SecureFetchResult> {
  const guard = createGuard(options);
  const checks: GuardCheck[] = [];
  const redirects: string[] = [];

  let current = rawUrl;

  for (let hop = 0; hop <= guard.options.maxRedirects; hop += 1) {
    const check = await guard.checkUrl(current);
    checks.push(check);

    if (!check.allowed) {
      throw new GuardError("blocked", check.message, { url: current, check });
    }

    guard.beginRequest(current);
    const response = await sendOnce(current, check, guard.options);

    if (REDIRECT_STATUS.has(response.status) && response.location !== null) {
      redirects.push(response.location);
      current = response.location;
      continue;
    }

    return {
      url: current,
      status: response.status,
      headers: response.headers,
      body: response.body,
      bodyBuffer: response.bodyBuffer,
      redirects,
      checks,
    };
  }

  throw new GuardError(
    "too-many-redirects",
    `Mapper stopped after ${guard.options.maxRedirects} redirects.`,
    { url: current },
  );
}
