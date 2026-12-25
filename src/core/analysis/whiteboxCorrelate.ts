/**
 * Optional Local White-Box Source Correlator.
 *
 * Read-only scanner for an authorized local backend repository (PHP, Node/TS,
 * Python, C#, Ruby, Go). Correlates discovered frontend endpoints with backend
 * route handlers and checks for common static security anti-patterns.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

export interface WhiteboxMatch {
  endpoint: string;
  file: string;
  line: number;
  hasAuthGuard: boolean;
  snippet: string;
}

export interface WhiteboxStaticFinding {
  cwe: string;
  severity: "low" | "medium" | "high";
  title: string;
  file: string;
  line: number;
  evidence: string;
  remediation: string;
}

export interface WhiteboxCorrelationResult {
  rootDir: string;
  filesScanned: number;
  correlatedRoutes: WhiteboxMatch[];
  staticFindings: WhiteboxStaticFinding[];
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "dist-core", "vendor", "release", "build", ".next", "__pycache__"]);
const SOURCE_EXTS = new Set([".php", ".ts", ".js", ".mjs", ".cjs", ".py", ".cs", ".rb", ".go"]);

function collectFiles(root: string, maxFiles = 300): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 8 || out.length >= maxFiles) return;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (out.length >= maxFiles) break;
      if (SKIP_DIRS.has(name)) continue;
      const full = join(dir, name);
      try {
        const st = statSync(full);
        if (st.isDirectory()) {
          walk(full, depth + 1);
        } else if (st.isFile() && st.size <= 512 * 1024 && SOURCE_EXTS.has(extname(name).toLowerCase())) {
          out.push(full);
        }
      } catch {
        // Ignore unreadable entries.
      }
    }
  };
  walk(root, 0);
  return out;
}

const STATIC_RULES: ReadonlyArray<{
  cwe: string;
  severity: WhiteboxStaticFinding["severity"];
  title: string;
  pattern: RegExp;
  remediation: string;
}> = [
  {
    cwe: "CWE-89",
    severity: "high",
    title: "Potential raw SQL string interpolation",
    pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]{0,120}(?:\$\{[^}]+\}|\$[a-zA-Z_]\w*|\+\s*(?:req\.|params\.|query\.|\$_))/i,
    remediation: "Use parameterized queries / prepared statements instead of string concatenation or interpolation.",
  },
  {
    cwe: "CWE-915",
    severity: "medium",
    title: "Potential mass assignment from raw request payload",
    pattern: /::(?:create|update)\(\s*\$request->all\(\)\s*\)|Object\.assign\([^,]+,\s*req\.body\)/i,
    remediation: "Explicitly allowlist permitted fields (e.g., $request->only([...]) or validated DTOs).",
  },
  {
    cwe: "CWE-22",
    severity: "high",
    title: "Potential unsanitized file path from request input",
    pattern: /(?:file_get_contents|include|require|readFileSync|sendFile)\s*\([^)\n]*(?:\$_(?:GET|POST|REQUEST)|req\.(?:query|params|body))/i,
    remediation: "Resolve paths against a fixed base directory and validate against an allowlist.",
  },
  {
    cwe: "CWE-94",
    severity: "high",
    title: "Dynamic code execution or unsafe deserialization",
    pattern: /\b(?:eval|unserialize|pickle\.loads)\s*\([^)\n]*(?:\$_(?:GET|POST|REQUEST)|req\.(?:query|params|body))/i,
    remediation: "Avoid eval() and unsafe deserialization on untrusted input; use safe JSON parsing.",
  },
];

const AUTH_GUARD_PATTERN = /\b(?:auth|authenticate|isAuthenticated|requireAuth|Authorize|login_required|middleware\s*\(\s*['"]auth)/i;

export function correlateWhiteboxSource(rootDir: string, discoveredEndpoints: readonly string[]): WhiteboxCorrelationResult {
  const files = collectFiles(rootDir);
  const normalizedEndpoints = [...new Set(discoveredEndpoints.map((e) => e.split("?")[0].trim()).filter((e) => e.startsWith("/")))];
  const correlatedRoutes: WhiteboxMatch[] = [];
  const staticFindings: WhiteboxStaticFinding[] = [];

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = relative(rootDir, file).replace(/\\/g, "/");
    const lines = text.split("\n");

    // Correlate discovered frontend endpoints with backend route declarations
    for (const ep of normalizedEndpoints) {
      const idx = text.indexOf(ep);
      if (idx === -1) continue;
      const lineNum = text.slice(0, idx).split("\n").length;
      const windowText = lines.slice(Math.max(0, lineNum - 3), Math.min(lines.length, lineNum + 4)).join("\n");
      correlatedRoutes.push({
        endpoint: ep,
        file: rel,
        line: lineNum,
        hasAuthGuard: AUTH_GUARD_PATTERN.test(windowText),
        snippet: (lines[lineNum - 1] ?? "").trim().slice(0, 180),
      });
    }

    // Run static backend audit rules
    for (const rule of STATIC_RULES) {
      const m = rule.pattern.exec(text);
      if (!m) continue;
      const lineNum = text.slice(0, m.index).split("\n").length;
      staticFindings.push({
        cwe: rule.cwe,
        severity: rule.severity,
        title: rule.title,
        file: rel,
        line: lineNum,
        evidence: m[0].slice(0, 140),
        remediation: rule.remediation,
      });
    }
  }

  return {
    rootDir,
    filesScanned: files.length,
    correlatedRoutes,
    staticFindings,
  };
}
