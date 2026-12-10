/**
 * Target parsing and normalisation (Section 25.4).
 *
 * Turns operator input into one TargetSpec. The parser removes credentials,
 * detects the host kind and applies the same URL rules the browser uses.
 */

import { classifyAddress, type AddressClass } from "./address.ts";

export type HostKind = "ipv4" | "ipv6" | "hostname";

export interface TargetSpec {
  /** The text the operator typed. */
  input: string;
  /** The normalised absolute URL, without credentials. */
  url: string;
  scheme: "http" | "https";
  /** Lower-case host without brackets and without a trailing dot. */
  host: string;
  hostKind: HostKind;
  addressClass: AddressClass | "hostname";
  port: number;
  explicitScheme: boolean;
  schemeAssumed: boolean;
  warnings: string[];
}

export type TargetParseFailure =
  | "empty-target"
  | "malformed-url"
  | "unsupported-scheme"
  | "missing-host";

export interface TargetParseSuccess {
  ok: true;
  target: TargetSpec;
}

export interface TargetParseError {
  ok: false;
  reason: TargetParseFailure;
  message: string;
}

export type TargetParseResult = TargetParseSuccess | TargetParseError;

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function fail(reason: TargetParseFailure, message: string): TargetParseError {
  return { ok: false, reason, message };
}

export function parseTarget(input: string): TargetParseResult {
  const raw = input.trim();
  if (raw === "") {
    return fail("empty-target", "Enter a target URL or host.");
  }

  const explicitScheme = SCHEME.test(raw);
  const warnings: string[] = [];

  let url: URL;
  try {
    url = new URL(explicitScheme ? raw : `https://${raw}`);
  } catch {
    return fail("malformed-url", "This text is not a valid URL.");
  }

  const scheme = url.protocol.replace(":", "").toLowerCase();
  if (scheme !== "http" && scheme !== "https") {
    return fail("unsupported-scheme", "Mapper supports only http and https targets.");
  }

  if (url.hostname === "") {
    return fail("missing-host", "This URL has no host.");
  }

  if (url.username !== "" || url.password !== "") {
    url.username = "";
    url.password = "";
    warnings.push("Credentials in the URL were removed. Use the authenticated assessment form instead.");
  }

  let host = url.hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) {
    host = host.slice(1, -1);
  }
  if (host.endsWith(".")) {
    host = host.slice(0, -1);
  }

  const addressClass = classifyAddress(host);
  const hostKind: HostKind =
    addressClass === "hostname" || addressClass === "invalid"
      ? "hostname"
      : host.includes(":")
        ? "ipv6"
        : "ipv4";

  const port = url.port === "" ? (scheme === "https" ? 443 : 80) : Number(url.port);

  if (!explicitScheme) {
    warnings.push("No scheme was given, so https was assumed.");
  }

  return {
    ok: true,
    target: {
      input,
      url: url.toString(),
      scheme: scheme as "http" | "https",
      host,
      hostKind,
      addressClass,
      port,
      explicitScheme,
      schemeAssumed: !explicitScheme,
      warnings,
    },
  };
}
