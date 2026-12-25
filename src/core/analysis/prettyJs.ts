/**
 * Lightweight pure-TypeScript JavaScript pretty-printer.
 *
 * Formats minified single-line bundles into indented, readable lines without
 * adding external parser dependencies. Preserves strings, template literals,
 * escape sequences, and comments.
 */

export function prettyPrintJs(code: string, maxChars = 120_000): string {
  const input = code.length > maxChars ? code.slice(0, maxChars) : code;
  const truncated = code.length > maxChars;
  const out: string[] = [];
  let indent = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  let parenDepth = 0;

  const pushNewline = (): void => {
    while (out.length > 0 && out[out.length - 1] === " ") out.pop();
    out.push("\n");
    if (indent > 0) out.push("  ".repeat(Math.min(indent, 16)));
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] as string;
    const next = input[i + 1] ?? "";

    if (inLineComment) {
      out.push(ch);
      if (ch === "\n") {
        inLineComment = false;
        if (indent > 0) out.push("  ".repeat(Math.min(indent, 16)));
      }
      continue;
    }

    if (inBlockComment) {
      out.push(ch);
      if (ch === "*" && next === "/") {
        out.push("/");
        i += 1;
        inBlockComment = false;
      }
      continue;
    }

    if (inSingle || inDouble || inTemplate) {
      out.push(ch);
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (inSingle && ch === "'") {
        inSingle = false;
      } else if (inDouble && ch === '"') {
        inDouble = false;
      } else if (inTemplate && ch === "`") {
        inTemplate = false;
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      out.push("//");
      i += 1;
      inLineComment = true;
      continue;
    }
    if (ch === "/" && next === "*") {
      out.push("/*");
      i += 1;
      inBlockComment = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out.push(ch);
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out.push(ch);
      continue;
    }
    if (ch === "`") {
      inTemplate = true;
      out.push(ch);
      continue;
    }

    if (ch === "(") {
      parenDepth += 1;
      out.push(ch);
      continue;
    }
    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      out.push(ch);
      continue;
    }
    if (ch === "{") {
      out.push("{");
      if (next !== "}") {
        indent += 1;
        pushNewline();
      }
      continue;
    }
    if (ch === "}") {
      if (out[out.length - 1] !== "{") {
        indent = Math.max(0, indent - 1);
        pushNewline();
      }
      out.push("}");
      if (next && next !== ";" && next !== "," && next !== ")" && next !== "}" && next !== "]") {
        pushNewline();
      }
      continue;
    }
    if (ch === ";" && parenDepth === 0) {
      out.push(";");
      if (next !== "\n" && next !== "\r") {
        pushNewline();
      }
      continue;
    }
    if (ch === "\r") {
      continue;
    }
    if (ch === "\n") {
      pushNewline();
      continue;
    }

    out.push(ch);
  }

  let formatted = out.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  if (truncated) {
    formatted += "\n/* ... truncated for preview ... */";
  }
  return formatted;
}
