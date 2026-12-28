# Feature implementation status — v0.5.3 (current working tree)

This is a code-backed status of the major catalogue workstreams discussed for Mapper. “Implemented” means there is a current code path and a user-facing control or output. “Partial” means the user-facing path exists but evidence, coverage, persistence, or analysis is limited. This document does not claim that every idea from the earlier 76-item brainstorm is complete; that brainstorm was not maintained as a versioned acceptance checklist.

## Implemented

| Area | Current capability |
|---|---|
| Scope and guarded collection | Read-only, bounded discovery; target-scoped opt-in for local/private targets; guarded fetches, request/size limits, redirect checks, and recorded scope decisions. |
| Crawl controls | Four crawl modes, depth/page limits, include/exclude paths, cancellation, progress, and capture-coverage counts/reasons. |
| Route and resource mapping | HTML, sitemap, robots, JavaScript route candidates, source maps, resources, route tree/graph/3D, and Mermaid/JSON/SVG export. |
| Role-focused scans | Admin/User/Manager/custom profiles start labelled child scans linked to a parent. Seeds and keywords guide discovery; they are not proof of role existence or access. |
| Evidence map | Shared evidence records and a filtered 2D architecture map for routes, resources, endpoints, components, findings, technologies, and source files, with JSON/Mermaid export. |
| Code Flow | Static function/caller/callee map, behavior tags, shared-variable links, depth/direction controls, source context, copied references, and focused JSON/Mermaid export. |
| Source context | Open the captured file and context from Code Flow, findings, and tracker evidence; search/highlight and copy source references. |
| Preview tracing | Opt-in isolated preview trace reports shimmed request attempts, console/errors, storage key operations, and selected navigation/form interactions; values are not recorded. |
| Endpoints | API/GraphQL/form/WebSocket discovery, inferred API parameters/request-body fields, observed form action/method/field names/types/validation attributes (no values or submit), persistence, and existing OpenAPI/Burp/ZAP/Postman/Bruno exports. |
| Third-party evidence | Known tracker/SaaS signatures include source URL and context, with links into source inspection and Code Flow. |
| Findings | Passive exposure checks, evidence locations, redaction, analyst status/notes, and SARIF export. |
| Decoder | Detects likely Base64/Base64URL, hex, URL, HTML-entity, JWT, and Unicode-escape inputs; explicit local transforms are available. JWT signature verification is not performed. |
| Formatting | JavaScript/TypeScript uses the TypeScript parser on demand. JSON, CSS, HTML/XML, and GraphQL have local best-effort formatting. |
| Saved views and profiles | Structure/Visual/report settings persist locally; report profiles include Engineering, Audit, and Executive presets. |
| History and reports | Session history, per-origin timeline, manual two-session structural comparisons (now including endpoints, trackers, service-worker registration clues, and cookie attributes), coverage in reports, and PDF/HTML/JSON/CSV/Markdown/SARIF exports. PDF now includes every stored resource and endpoint. Encrypted session bundle and redacted JSON evidence-bundle exports remain available. |
| Resource review refetch | Inspect can refetch an individual selected resource through the guarded desktop bridge or browser path, with scope checks and byte caps. The result updates active inspection state; replacement of durable saved session bodies is not guaranteed. |
| Evidence annotations | Analyst notes are stored against evidence and included in supported report and redacted JSON evidence-bundle output. They do not change the underlying evidence or confidence. |
| Passive Domain Recon | New scan queries certificate-transparency names, Google Public DNS (A/AAAA/MX/NS/TXT/CAA/CNAME/SOA/HTTPS/SVCB), and assigned RDAP registry metadata via IANA bootstrap. It caps candidate names at 40, shows source/failures, omits RDAP registrant contacts, exports JSON, and never contacts discovered web hosts. It is not a complete asset inventory. |
| Source comment clues | HTML/CSS/JS comment text matching a small internal-wording heuristic is emitted as informational findings with confidence 25–30. Findings hides the `source-comment` category by default and offers an explicit checkbox to include it. These are contextual hints, not confirmed weaknesses. |
| Client profile | Electron scans can select Mapper, desktop Chromium, Android-phone Chromium, or iPhone-sized Chromium with a Safari-like User-Agent. HTTP requests use the selected User-Agent; Playwright deep renders also apply viewport, device scale, touch, and locale settings. Browser-only fetch cannot override its User-Agent. |
| SSH host inventory | Separate New scan desktop mode uses system OpenSSH and a fixed read-only command set for OS, account, listening sockets, and running service names. It requires explicit authorization and trusted `known_hosts`; credentials are not stored. Results are temporary and exportable as JSON. |
| Runtime trace export | The isolated Visual preview exports shim-reported request, console, page-error, and storage-key events to JSON. Operations are mocked and the export is not persisted to the scan database. |
| Cross-scan impact | Reports comparison detects changed stored resource hashes, endpoint schema clues, and finding severity, along with artifact additions/removals. It does not calculate semantic source behavior or dependency impact. |
| Desktop application menus | File: New scan/Reports/Quit; Edit: native text editing; View: reload, zoom, full screen; Settings: persist default discovery mode and User-Agent profile; Help: in-app guide. |
| Visual evidence separation | Visual view labels captured, reconstructed, and missing evidence and exposes evidence for a selected route. |
| Help and docs | Help covers evidence interpretation, coverage, role scans, saved views, exports, troubleshooting, target ports, and passive Domain Recon limits. Release notes and this status matrix record current limits. |

## Partial or heuristic

| Area | Limit in v0.5.3 |
|---|---|
| Input-to-sink analysis | Same-function patterns plus cross-function call-edge candidates when an input-bearing function calls a function containing a sink. The call edge does not prove argument/value flow. It does not track aliases, sanitizers, framework bindings, or complete cross-file taint. |
| Code Flow completeness | Heuristic extraction, a 200-function safety cap, and up to 60 visible cards. No complete AST call graph or whole-application control-flow graph. |
| Runtime trace | Preview shims capture selected attempted operations, not authoritative browser/network telemetry. Page code can influence the trace; it does not record sensitive storage values or prove server behavior. |
| Endpoint schemas | Parameters, request-body clues, and form metadata are included in reports and comparisons. Most fields are inferred from source patterns, not validated against live requests, server schemas, authentication rules, or response models. |
| Architecture map | Edges reflect collected evidence and heuristics; it is not a complete deployment, backend, or runtime architecture map. |
| Tracker trace | Built-in signatures cover selected products and can miss renamed, bundled, or unknown integrations. A match does not prove a tracker executed or transmitted data. |
| Library advisories | Small offline rule set. A zero count does not establish that dependencies are current or free of known vulnerabilities. |
| Cross-scan impact | Current diff reports added/removed artifact labels for selected sessions. It does not compute source-level semantic changes, severity deltas, dependency impact, or a continuously updated timeline of every artifact revision. |
| History timeline | Groups the sessions currently available to the UI by origin and shows coverage when present. It does not itself calculate drift; use the Reports comparison. Older sessions may lack newer stored evidence. |
| Evidence bundle | Redacted JSON export is available from Reports after stored artifacts load. It omits response bodies, screenshot bytes, technology detections not persisted as artifacts, and full preview state. It is not an encrypted/importable archive. |
| Source formatting | Only JS/TS uses a parser-backed formatter. Other supported formats are best effort; formatted line numbers may differ from original source locations. |
| Role coverage | Role profiles seed read-only public discovery. They do not create or validate authorization contexts for each role; login remains a separate explicit workflow. |
| Client profile | Playwright always runs Chromium. Mobile profiles change viewport, touch/mobile signals, locale, and User-Agent; iPhone mode is Safari-like identity on Chromium, not WebKit. Platform-specific APIs and real device behavior are not emulated. |
| Specialized inventories | Static service-worker registration clues, cookie attributes from fetched page Set-Cookie headers (values omitted), and configured request headers are persisted and reported. Cache contents, browser-generated hints, and WebSocket handshakes are not collected. |

## Not implemented

These are catalogue directions that still need design and implementation:

1. Interprocedural, cross-file, parser-backed taint analysis with source-to-sink paths and evidence confidence.
2. Runtime call stacks and reliable request-to-source attribution across the complete browser session.
3. Replayable interaction plans and stateful authenticated traces for multiple roles, with explicit per-role credentials/session handling.
4. Live endpoint validation, response schemas, authentication requirements, and OpenAPI import/round-trip validation.
5. Automatic persistent scan timeline snapshots and impact analysis for changed resource hashes, endpoint fields, findings, and source functions.
6. Complete source-map quality scoring, missing-map coverage, and source-to-minified mapping validation.
7. A maintained or refreshable vulnerability-advisory feed with package identity/version resolution and dependency-tree coverage.
8. Runtime tracing and cache inventory for service workers, permitted WebSocket handshake metadata, WebSocket messages behind a separately gated feature, and detailed redirect chains with source provenance.
9. Evidence-bundle selection, manifest/checksums, encrypted evidence export, bundle preview, and safe import/merge workflow.
10. Parser-backed formatting for CSS, HTML/XML, GraphQL, SQL, YAML, and other languages beyond JavaScript/TypeScript.
11. Additional decoder transforms such as gzip/deflate, UTF-16, and common obfuscation layers, with layered decode history.
12. Full saved-view sync across devices and durable named workspace/project management.
13. Automated evidence-to-documentation drift checks that compare implemented routes, controls, and limits against Help/README claims.
14. Full accessibility auditing with browser-computed contrast, keyboard-flow validation, and assistive-technology behavior.
15. Automatic report generation for cross-scan deltas with configurable evidence selection, audience redaction, and signed provenance manifests.
16. Persistent domain projects, candidate history and comparisons, plus additional passive sources beyond CT, IANA-bootstrap RDAP, and Google Public DNS. Current Domain Recon caps names at 40 and does not probe discovered web hosts.
17. General TCP/UDP port discovery and service identification. Specifying a port in an HTTP(S) target URL is supported, but is not a port scan.

## Documentation scope note

The Help page and README describe the current web-target workflow. `MAPPER_SPECIFICATION.md` is a proposed development specification and includes aspirational or historical material; do not use it as a release capability checklist. A zero Library Versions & Advisories count is not evidence that dependencies are current or free of vulnerabilities.

