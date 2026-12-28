/**
 * Help text (Section 25.10, Phase 7).
 *
 * The help page and the tests read the same text, so the page cannot drift
 * away from the switch.
 */

import { AUTHORIZATION_LABEL, MIN_REASON_LENGTH, TOGGLE_LABEL } from "./scopeForm.ts";

export interface HelpCommand {
  label: string;
  command: string;
}

export interface HelpSection {
  title: string;
  paragraphs: string[];
  steps?: string[];
  commands?: HelpCommand[];
}

export const HELP_INTRO =
  "Mapper reads an authorized web target and records routes, resources, endpoints, findings, and evidence. It can target an IP and explicit HTTP(S) port, but it does not discover open ports. This guide explains scope, scan setup, evidence confidence, limits, saved sessions, and exports.";

export const HELP_SECTIONS: readonly HelpSection[] = [
  {
    title: "What the switch does",
    paragraphs: [
      "The switch allows Mapper to contact a host on this machine or in your local network.",
      "The switch is off for each new target. Mapper contacts public addresses only until an operator turns it on.",
      "The switch applies to one target only. Mapper has no global override.",
      "Cloud metadata addresses, documentation addresses, multicast addresses and reserved addresses stay blocked in every mode.",
    ],
  },
  {
    title: "How to find the switch",
    paragraphs: ["The switch is on the New scan tab, under the target field."],
    steps: [
      "Open the New scan tab.",
      "Type the target URL.",
      `Turn on the switch with this label: ${TOGGLE_LABEL}.`,
      `Read the risk sentence, write a reason of ${MIN_REASON_LENGTH} characters or more, and confirm: ${AUTHORIZATION_LABEL}`,
      "Select Start session. The Local scope chip shows in the top bar, the status bar and each view.",
    ],
  },
  {
    title: "The risk",
    paragraphs: [
      "A private or loopback host is not the public internet. Results from such a host describe one machine in one network.",
      "Use the switch only when you have written authorization to assess that host.",
      "Mapper records the reason, the time and the policy version in the session and in the report.",
    ],
  },
  {
    title: "What the chip means",
    paragraphs: [
      "A chip that reads Local scope means the session may contact private or loopback addresses.",
      "A chip that reads Local scope off means the session contacts public addresses only.",
      "The chip has text, so colour is not the only signal.",
    ],
  },
  {
    title: "Reports",
    paragraphs: [
      "A report of a local session shows a banner before the first finding. It lists the switch, the reason, the time, the address classes and the blocks.",
      "A report of a public session has no banner.",
    ],
  },
];

export const FIRST_RUN_NOTE =
  "Mapper blocks private and loopback targets by default. To assess a host on your machine or your local network, turn on the switch on the New scan tab. Use it only with written authorization.";

export const RELEASE_NOTE_SUMMARY = [
  "Local and private scope is off by default for each target.",
  "The switch needs a reason and a confirmation of authorization.",
  "Results from a local host describe a local network, not the public internet.",
];

export interface GlossaryItem {
  term: string;
  meaning: string;
}

export const OPERATOR_GUIDE_SECTIONS: readonly HelpSection[] = [
  {
    title: "Evidence and confidence",
    paragraphs: [
      "Observed means Mapper directly received or captured the item. Inferred means a static pattern or relationship suggests it may exist. Reconstructed means Mapper assembled a preview from captured evidence. Unavailable means the required evidence could not be collected.",
      "An inferred route, endpoint, role path, or call edge is a discovery lead. It does not prove that the path exists, that a role can access it, or that a vulnerability is exploitable.",
    ],
  },
  {
    title: "How to run effective scans",
    paragraphs: [
      "Choose a discovery mode on the New scan tab based on how the target is built:",
    ],
    steps: [
      "Direct (depth 2): Fast check of the start page and its immediate HTML links.",
      "Link crawl (depth 5): Follows HTML links deeper across traditional multi-page sites.",
      "JavaScript routes (depth 3): Unpacks JS bundles and public .js.map source maps to discover SPA routes, components, and API endpoints.",
      "Deep (depth 5): Combines JS route discovery with headless browser rendering (when Playwright is installed) to capture post-JS DOM and screenshots.",
      "Override Link depth (0–10), Max pages, Max JS size, or paste Manual seed URLs inside Crawl budget & path scope globs. Save reusable settings as a Saved profile (secrets are never saved).",
    ],
  },
  {
    title: "How the tabs connect",
    paragraphs: [
      "Mapper is designed as one connected reconnaissance workflow rather than isolated tabs:",
    ],
    steps: [
      "Overview: Session summary, ARC score gauge, TLS/WAF status, and Targeted refetch by role/keyword (e.g. admin, user, auth).",
      "Structure & Code Flow: Route tree/graph/3D, external origins, an evidence architecture map, role-focused child scans, and a static inferred JS call map. It labels same-function input/sink patterns and cross-function call-edge candidates separately; the latter do not prove value flow. Select a caller/callee, adjust map depth/direction, open fetched source context, copy a source reference, or export the focused graph as JSON or Mermaid. Analysis is capped at 200 extracted functions and the visible card list at 60.",
      "Visual: Sanitized reconstruction with captured, reconstructed, and missing evidence shown separately. Refresh & Re-check fetches the selected route; a Playwright screenshot is shown only when available.",
      "Resources: Every fetched HTML, CSS, JS, and unpacked source-map file (e.g. src/App.js, src/firebaseConfig.js) with highlighted preview and direct Code Flow links.",
      "Inspect refetch: Refetches one selected resource from its recorded URL within the current target scope and configured byte cap. The new body is available in the current view; it is not guaranteed to replace durable session history.",
      "Endpoints: Discovered REST, GraphQL, WebSocket, and form endpoints plus unpacked source-map folder trees. Forms show action, method, field names/types, and validation attributes without field values or submission. Endpoint exports include OpenAPI, Postman, Bruno, and Burp/ZAP.",
      "Passive inventories: Endpoints shows static service-worker registration clues, cookie names/attributes without values, and the request headers Mapper actually configured. Workers are not executed, browser client-hint emulation is not claimed, and cookie state is limited to captured responses.",
      "Source comment clues: Findings can include internal-sounding text from HTML, CSS, and JavaScript comments. These clues are informational and low confidence, and the Findings view hides them by default; enable Show source comments to review them.",
      "Client profile: New scan can select Mapper, desktop Chromium, Android-phone Chromium, or an iPhone-sized Chromium context with a Safari-like User-Agent. Deep mode applies viewport, touch, and locale settings when Playwright is installed. The iPhone-sized profile is not WebKit or physical iOS.",
      "SSH inventory: New scan has a separate desktop-only mode using system OpenSSH. It requires an authorization checkbox and trusted known_hosts entry, runs fixed read-only OS/account/socket/service inventory commands, does not request sudo or store credentials, and exports JSON. It is not a vulnerability scanner or general port scanner.",
      "Cross-scan impact: Reports comparison can show changed resource hashes, inferred endpoint field/schema clues, and finding severity changes alongside added/removed artifacts. A hash difference shows that bytes changed, not what behavior changed.",
      "Endpoint schemas: Report exports include inferred path/query/body fields and observed form metadata where available. These are not validated server contracts or response models.",
      "Runtime trace export: The Visual sandbox can export shim-reported request, console, page-error, and storage-key events to temporary JSON. It does not capture real network traffic or storage values and is not retained with the scan session.",
      "Desktop menus: File opens New scan or Reports; Edit provides standard text editing; View controls reload, zoom, and full screen; Settings stores the default discovery mode and client profile locally; Help opens the in-app guide.",
      "Findings: Passive exposure findings, Vulnerability & Susceptibility Indicators, Per-Route Header Matrix, Framework Security Checklists, Local White-Box Correlator, and a local decoder for Base64, Base64URL, hex, URL percent encoding, common HTML entities, and JWT header/payload. Decoding does not verify JWT signatures.",
      "Capture coverage: Overview and reports show attempted, fetched, failed, skipped, and capped counts where known. A zero skipped count does not mean every candidate URL was fetched.",
      "Saved views: Structure selections and filters, Visual settings, and report customization are saved locally for repeat use. Browser storage may be unavailable or cleared by the operator.",
      "Role sub-scans: Structure can start a separate child session from Admin, User, Manager, or a saved custom profile. Keywords and seed paths are hints; this does not prove a role exists or bypass authentication.",
      "Reports: Engineering, Audit, and Executive profiles set editable Markdown report defaults. HTML, PDF, JSON, CSV, Markdown, and SARIF exports remain available.",
      "Evidence annotations: Analyst notes are attached to evidence records and included in supported report and JSON evidence-bundle exports. They do not change the underlying observation or its confidence.",
      "Domain Recon: The New scan page has a separate passive lookup for certificate-transparency names, DNS, and RDAP registration metadata. It sends the entered domain and candidate names to crt.sh, Google Public DNS, IANA's RDAP bootstrap, and the assigned RDAP registry; caps candidate names at 40; reports failures; and does not probe web hosts. Select a candidate explicitly to place it in the normal web-scan target field.",
      "Domain Recon includes root A/AAAA/MX/NS/TXT/CAA/CNAME/SOA/HTTPS/SVCB answers and candidate A/AAAA/CNAME lookups. RDAP output omits registrant contact fields. Public DNS answers are records, not proof that a service is available.",
    ],
  },
  {
    title: "Troubleshooting empty or partial results",
    paragraphs: [
      "A completed view with no matches means no matching evidence was available to that view. It does not establish that the target has no such routes, resources, or technologies.",
      "A cancelled crawl or a reached page limit produces partial coverage. Review the Coverage panel and queued/capped counts before treating the map as complete.",
      "Code Flow needs retained JavaScript bodies. Reopened sessions may not retain those bodies, and the static tracer is limited to 200 analyzed functions. Source context is available only when matching source text was fetched or recovered from a source map.",
      "Visual previews are reconstructions. Screenshot evidence requires a successful supported Playwright capture. Missing CSS, scripts, protected routes, and client-only states can make the preview incomplete.",
      "Attempt to execute runs only in the sandboxed Visual reconstruction after consent. Mapper reports shim-reported console, storage-key, navigation, and mocked request attempts; it does not send those requests or record storage values. Exported traces are temporary and can be influenced by page code, so treat them as exploratory evidence, not authoritative telemetry.",
      "If a saved session opens without artifacts, check the database recovery warning and the session's stored-artifact status. A new scan can restore data that was never persisted.",
    ],
  },
  {
    title: "Session storage and report exports",
    paragraphs: [
      "Scan profiles and role profiles contain settings and paths, not authorization headers, cookies, or passwords. Authentication inputs are held in memory for the run.",
      "Saved views and role profiles use local browser storage. Scan artifacts and finding triage use the local embedded database. A session bundle is encrypted and must be imported with its passphrase.",
      "Reports reflect the artifacts stored for the selected session. Screenshots, full resource bodies, and every live reconstruction state are not currently guaranteed to be present in stored reports.",
      "A single-resource refetch updates the active inspection data. Treat it as a review capture; the stored session snapshot may still contain the earlier body.",
      "Domain Recon results are partial public-metadata evidence. A certificate name is not proof of a live service, ownership, authorization, or vulnerability. DNS lookups query Google Public DNS; RDAP uses IANA bootstrap and the assigned registry; candidate names come from crt.sh. These sources do not guarantee a complete inventory.",
      "Service-worker registration matches are static source clues; cache contents are not inspected. Cookie inventory omits values. Client-hint observations describe Mapper's Node request headers and do not reproduce browser-generated hints.",
      "OpenAPI, Postman, Bruno, and Burp/ZAP exports describe discovered endpoints. Mapper does not run an active vulnerability scan.",
    ],
  },
];

export const GLOSSARY_ITEMS: readonly GlossaryItem[] = [
  { term: "Target URL", meaning: "The HTTP or HTTPS address Mapper starts from. A hostname or IP literal is accepted; include a scheme and a non-default port explicitly, for example http://192.0.2.10:8080/." },
  { term: "User-Agent profile", meaning: "A selected request identity string. In desktop Chromium deep renders the profile can also set viewport and touch/mobile context; it does not change the browser engine or reproduce a physical device." },
  { term: "Source comment clue", meaning: "A low-confidence text match in a fetched HTML, CSS, or JavaScript comment. It may be stale or misleading and is hidden by default in Findings." },
  { term: "SSH inventory", meaning: "A separately authorized, read-only host inventory collected with the system OpenSSH client and fixed commands. It requires a trusted host key and is not a vulnerability assessment." },
  { term: "Call-edge candidate", meaning: "A heuristic where a function containing a recognized input source calls another function containing a recognized sink. Mapper does not prove argument or value flow across that call." },
  { term: "Port", meaning: "A numbered network endpoint on a host. Mapper connects to the port in an HTTP(S) target URL; it does not scan a range of ports or discover other services." },
  { term: "Origin", meaning: "The combination of scheme, hostname, and port. Same-origin crawl limits compare all three, so http://host:8080 and https://host:8080 are different origins." },
  { term: "Scope", meaning: "The target and address policy that determine which requests Mapper may make. The local-scope option permits a selected private target; it is not a general authorization check." },
  { term: "Route", meaning: "A web application path discovered from links, markup, scripts, maps, or browser-rendered content. A candidate route is not proof that the server returns a page there." },
  { term: "Resource", meaning: "A fetched or referenced document or file such as HTML, CSS, JavaScript, an image, or a source map." },
  { term: "Endpoint", meaning: "A URL or path that evidence suggests is used as an API, GraphQL, form, or WebSocket destination. Inferred endpoints are not necessarily live or accessible." },
  { term: "Source map", meaning: "A mapping file that can connect generated JavaScript or CSS to original source locations. If publicly served with source content, it may disclose source files." },
  { term: "Passive finding", meaning: "A security-relevant observation derived from content Mapper already fetched. It is not an exploit attempt or confirmation that a vulnerability is exploitable." },
  { term: "Active check", meaning: "A deliberate test request or interaction intended to validate behavior. Mapper's current passive findings workflow does not perform general active vulnerability testing." },
  { term: "Input source", meaning: "A location where data may enter a program, such as a URL parameter or form field. A source label alone does not show where that data flows." },
  { term: "Sink", meaning: "An operation that may be sensitive when it receives untrusted data, such as HTML interpretation or a network request. A static source/sink match is a candidate, not proof of taint flow." },
  { term: "Evidence annotation", meaning: "A saved analyst note linked to an evidence record. It adds review context; it does not alter the captured artifact." },
  { term: "Certificate-transparency candidate", meaning: "A hostname found in public certificate issuance records. It may be old, inactive, or unrelated to the current service; Mapper does not treat it as verified or authorized." },
  { term: "DNS-over-HTTPS", meaning: "A DNS query carried over HTTPS to a public resolver. Domain Recon sends lookups to Google Public DNS and records returned answers; an answer does not prove a web service is running." },
  { term: "RDAP", meaning: "Registration Data Access Protocol. Mapper uses IANA's bootstrap registry to find the assigned domain registry and displays selected name/status/event/nameserver fields, omitting registrant contact data." },
  { term: "Observed", meaning: "Directly seen in an HTTP response, DOM, header, or fetched bundle during the crawl." },
  { term: "Inferred", meaning: "Derived heuristically from JS strings, source maps, or patterns; requires authorized verification." },
  { term: "Reconstructed", meaning: "Content or source represented by Mapper using available evidence, such as files recovered from a source map or a synthesized visual preview. Check the evidence label to see which applies." },
  { term: "ARC Score", meaning: "Application Reconstruction Confidence across Structural, Visual, Resource, and Route evidence (0–100%)." },
  { term: "CSR / SSR / Hybrid", meaning: "Client-Side Rendered (JS mounts DOM), Server-Side Rendered (HTML arrives complete), or Hybrid hydration." },
  { term: "Source-Map Exposure", meaning: "A public .js.map file that reveals original unminified source files (e.g. src/App.js, configs, comments)." },
  { term: "Confidence Score", meaning: "A heuristic 0–100 score attached to some detector results. Secret-like token scores use pattern matching and string entropy; the score is not a probability or proof." },
  { term: "CWE", meaning: "Common Weakness Enumeration identifier categorizing a passive vulnerability indicator (e.g. CWE-639 IDOR, CWE-79 XSS)." },
  { term: "Code Flow", meaning: "Static call-graph and shared-variable tracer showing which JS functions call each other and read/write shared state." },
  { term: "Capture coverage", meaning: "Counts of page URLs attempted, fetched, failed, skipped, or left queued by a cap; it describes capture completeness, not target completeness." },
  { term: "Role sub-scan", meaning: "A separately stored child scan seeded by a role profile's keywords and paths. It does not confirm authorization or role access." },
];

export const PLATFORM_HELP_SECTIONS: readonly HelpSection[] = [
  {
    title: "Running the compiled app on Linux",
    paragraphs: [
      "Compiled Linux releases ship as .AppImage (portable), .deb (Ubuntu/Debian/Kali), and .rpm (Fedora/RHEL). No Node.js installation is required.",
      "Local PGlite scan history, triage notes, and saved scan profiles are stored under ~/.config/Mapper/. When using Findings → Local White-Box Correlator, enter a Linux folder path such as /home/<user>/projects/app.",
    ],
    commands: [
      { label: "Make AppImage executable", command: "chmod +x Mapper-*.AppImage" },
      { label: "Run AppImage", command: "./Mapper-*.AppImage" },
      {
        label: "Run AppImage if Chromium sandbox blocks root / Kali / Ubuntu 24.04",
        command: "./Mapper-*.AppImage --no-sandbox",
      },
      {
        label: "Run AppImage without FUSE (libfuse2)",
        command: "./Mapper-*.AppImage --appimage-extract-and-run",
      },
      { label: "Install .deb (Ubuntu / Debian / Kali)", command: "sudo apt install ./Mapper-*.deb" },
      { label: "Install .rpm (Fedora / RHEL)", command: "sudo dnf install ./Mapper-*.rpm" },
      { label: "Launch installed package", command: "mapper" },
      { label: "Launch installed package as root", command: "mapper --no-sandbox" },
    ],
  },
  {
    title: "Running the compiled app on Windows",
    paragraphs: [
      "Compiled Windows releases ship as a Portable .exe (run anywhere, no install) and a Setup .exe (Start Menu and Desktop shortcuts). No Node.js installation is required.",
      "Local PGlite scan history, triage notes, and saved scan profiles are stored under %APPDATA%\\Mapper\\.",
    ],
    steps: [
      "Download Mapper-*.exe (portable) or Mapper Setup *.exe (installer) from GitHub Releases.",
      "If Windows SmartScreen warns on an unsigned open-source build, click More info → Run anyway.",
      "To scan local targets such as http://localhost:3000 or LAN hosts, turn on the Local scope switch on the New scan tab.",
      "For Findings → Local White-Box Correlator, enter a Windows repository path such as C:\\Users\\<you>\\Projects\\app.",
    ],
  },
  {
    title: "Quick workflow shortcuts (Windows & Linux)",
    paragraphs: ["Use these shortcuts and actions across both desktop platforms:"],
    steps: [
      "Ctrl+K opens the Command Palette to jump directly to any tab, route, endpoint, finding, or saved session.",
      "Visual → Refresh & Re-check forces a fresh fetch and re-runs CSS-in-JS extraction and ARC scoring.",
      "Structure → Code Flow traces JS function calls, behavioral tags, and shared variable writer → reader lineage.",
      "Overview → Check for updates queries the latest GitHub Release tag on demand.",
    ],
  },
];

export const HELP_TAB_LABEL = "Help";
