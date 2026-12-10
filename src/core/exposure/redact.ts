/**
 * Evidence redaction (Section 5.5 and 13.6, Phase 7).
 *
 * Keeps a short, stable fingerprint so two reports can be compared without
 * showing the secret value.
 */

function fingerprint(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function redact(value: string): string {
  if (value === "") {
    return "";
  }
  return `[redacted:${fingerprint(value)}]`;
}
