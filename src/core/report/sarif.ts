import type { ReportInput } from "./types.ts";

function sarifLevel(severity: string): "error" | "warning" | "note" {
  if (severity === "high") return "error";
  if (severity === "medium") return "warning";
  return "note";
}

/** Render findings as a SARIF v2.1.0 JSON report (never includes unredacted secret values). */
export function renderSarifReport(input: ReportInput): string {
  const findings = input.artifacts?.findings ?? [];
  const rulesMap = new Map<string, { id: string; name: string; shortDescription: { text: string } }>();

  for (const finding of findings) {
    if (!rulesMap.has(finding.category)) {
      rulesMap.set(finding.category, {
        id: finding.category,
        name: finding.category,
        shortDescription: { text: `Mapper ${finding.category} finding` },
      });
    }
  }

  const results = findings.map((finding) => ({
    ruleId: finding.category,
    level: sarifLevel(finding.severity),
    message: {
      text: `${finding.title}${finding.evidence ? ` — Evidence: ${finding.evidence}` : ""}`,
    },
    locations: [
      {
        physicalLocation: {
          artifactLocation: {
            uri: finding.sourceUrl ?? input.target.url,
          },
          ...(finding.line !== null && finding.line !== undefined
            ? {
                region: {
                  startLine: finding.line,
                  ...(finding.column !== null && finding.column !== undefined ? { startColumn: finding.column } : {}),
                },
              }
            : {}),
        },
      },
    ],
  }));

  return JSON.stringify(
    {
      $schema: "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
      version: "2.1.0",
      runs: [
        {
          tool: {
            driver: {
              name: "Mapper",
              version: "0.3.0",
              rules: [...rulesMap.values()],
            },
          },
          results,
        },
      ],
    },
    null,
    2,
  );
}
