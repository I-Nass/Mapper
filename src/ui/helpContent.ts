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
  "Mapper reads a web target and records what it finds. This page explains the local and private scope switch.";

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
      "Structure & Code Flow: Visual route tree/graph/3D map, External origins, and Code Flow (traces JS function calls and shared variable writer → reader lineage).",
      "Visual: Safe HTML/CSS reconstruction with Refresh & Re-check, automatic CSS-in-JS extraction, route-scoped components, and Playwright screenshot comparison.",
      "Resources: Every fetched HTML, CSS, JS, and unpacked source-map file (e.g. src/App.js, src/firebaseConfig.js) with highlighted preview and direct Code Flow links.",
      "Endpoints: Discovered REST, GraphQL, WebSocket, and form endpoints plus unpacked source-map folder trees, exportable to OpenAPI, Postman, Bruno, and Burp/ZAP.",
      "Findings: Passive exposure findings, Vulnerability & Susceptibility Indicators, Per-Route Header Matrix, Framework Security Checklists, and Local White-Box Correlator—each with highlighted Inspect context and Trace in Code Flow.",
    ],
  },
];

export const GLOSSARY_ITEMS: readonly GlossaryItem[] = [
  { term: "Observed", meaning: "Directly seen in an HTTP response, DOM, header, or fetched bundle during the crawl." },
  { term: "Inferred", meaning: "Derived heuristically from JS strings, source maps, or patterns; requires authorized verification." },
  { term: "Reconstructed", meaning: "Recovered from an exposed .js.map source map or synthesized from bundle evidence." },
  { term: "ARC Score", meaning: "Application Reconstruction Confidence across Structural, Visual, Resource, and Route evidence (0–100%)." },
  { term: "CSR / SSR / Hybrid", meaning: "Client-Side Rendered (JS mounts DOM), Server-Side Rendered (HTML arrives complete), or Hybrid hydration." },
  { term: "Source-Map Exposure", meaning: "A public .js.map file that reveals original unminified source files (e.g. src/App.js, configs, comments)." },
  { term: "Confidence Score", meaning: "0–100% heuristic score weighted by pattern specificity and Shannon entropy to reduce false positives." },
  { term: "CWE", meaning: "Common Weakness Enumeration identifier categorizing a passive vulnerability indicator (e.g. CWE-639 IDOR, CWE-79 XSS)." },
  { term: "Code Flow", meaning: "Static call-graph and shared-variable tracer showing which JS functions call each other and read/write shared state." },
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

export const HELP_TAB_LABEL = "Local scope help";
