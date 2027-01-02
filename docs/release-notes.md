# Mapper release notes

## 0.6.2

- Fixed dark/light theme contrast across alert banners, secondary buttons, forms, badges, graphs, and modals.
- Made **Create Custom Mode** collapsible in the AI Side-Chat **Modes** tab so built-in and custom modes have full room.
- Hardened the Visual **Offline Sandbox** and Full-Site Cloner: lossless binary asset fetching (`bodyBuffer`), Electron built-in Chromium hydration for SPAs, accurate HTML/CSS/`srcset` rewriting, `mapper-clone://` directory & route sanitization fixes, and clean `previewNetworkLock` / Inspect-mode lifecycle.
- Expanded passive WordPress reconnaissance with ecosystem signatures (WooCommerce, Elementor, Yoast SEO, Contact Form 7, WPForms, Divi, Jetpack, Wordfence), theme/plugin `?ver=` inventory, and passive posture findings (`X-Pingback`, `xmlrpc.php`, generator version, `/wp-json/wp/v2/users`, `debug.log`).
- Added adaptive hosting-aware scanning (`hostingProfile.ts`) for Cloudflare, Vercel, Netlify, AWS CloudFront, Akamai, Fastly, Firebase, GitHub Pages, Render, and Fly.io with polite `Retry-After` / slow-TTFB backoff, edge-noise skipping (`/cdn-cgi/*`, `/_next/image*`), and transparent early stop when anti-bot challenges are encountered.

## 0.6.1

- Overhauled the hidden-by-default BYOK AI Side-Chat with Docked/Wide/Full-Screen layouts, in-drawer Chat/Modes/Configure tabs, 6 built-in defensive & educational modes (including Web Security Mentor for beginners), PGlite-persisted custom modes, AES-256-GCM encrypted local DB API key storage (migration `0013_ai_vault_and_modes.sql`), Custom OpenAI-compatible endpoints, Ollama model auto-discovery, and per-reply Copy / Insert in Report (PDF & Markdown) / Save as Finding Note actions.
- Wired Send-to-AI buttons across Overview, Structure/Code Flow, Visual Offline Sandbox, Resources, Endpoints, Technology, Findings, Domain Recon, and SSH Inventory.
- Added temporary multi-page Full-Site Offline Sandbox Cloner (`siteClone.ts`, `cloneSiteCli.ts`, and Electron's read-only `mapper-clone://` protocol) in `os.tmpdir()` with automatic offload on session switch/close/quit, auto-navigation to the selected route, route switcher, and Browse vs. Inspect mode with computed styles.
- Expanded the offline Analyst Decoder & Security Workbench to 22 decode formats, 8 encode formats, CyberChef-style Auto-Peel recursive unwrapping, enhanced JWT inspection, CSP Evaluator, and live SHA-256 / Shannon entropy—accessible globally via TopNav / `Ctrl+Shift+D` and Findings Decode buttons.
- Added Global Evidence Search (`Ctrl+Shift+F`), Dark/Light theme toggle, Single-File Refetch Diff Drawer in Resources, and two-snapshot Domain Recon & SSH Inventory diffs in Reports.

## 0.6.0

- Expanded PDF report export with word-wrapping, template options, full finding details/status/notes, Vulnerability & Susceptibility Indicators, TLS & security header grade, unpacked source maps, trackers, and Domain/SSH summaries.
- Added single-file Refetch & Re-analyse (`reanalyseFile.ts`) in Resources to re-run exposure, endpoint, indicator, component, and source-map analysis on one file without re-crawling the site.
- Added migration `0012_scan_kind.sql` and unified `web` / `domain` / `ssh` / `role` scan-type badges and filter pills in Scan History and Overview.
- Added Visual Offline Sandbox Clone mode with Fit-to-Screen, click-to-inspect UI element overlay, Download Offline HTML, and passive defensive posture verification (clickjacking/framing, POST CSRF hints, reverse tabnabbing, iframe sandbox, mixed content).
- Added structured SSH inventory parser (`sshParser.ts` for public vs loopback listeners, services, containers, vhosts, and two-snapshot diffing) and Domain Recon DNS/Email security posture scorecard (`SPF`/`DMARC`/`CAA`/`DNSSEC`), provider/CDN clustering, and passive dangling CNAME hints.
- Added optional, hidden-by-default BYOK AI Side-Chat (`Ctrl+Shift+A` / TopNav toggle) supporting OpenAI, Anthropic, Google Gemini, OpenRouter, and local Ollama via Electron IPC, opt-in OS keychain encryption (`safeStorage`), strict secret/cookie/JWT redaction gate, defensive focus presets, and Send-to-AI buttons across the UI.
- Code-split heavy views with `React.lazy` + `Suspense` (bringing the main Vite chunk under 500 kB) and centralized build-time version injection (`__APP_VERSION__`).

## 0.5.4

- Added Chromium desktop, Android-phone, and iPhone-sized client contexts for desktop scans. The iPhone profile is a Safari-like User-Agent on Chromium, not WebKit or physical iOS.
- Added a separate SSH host inventory mode using system OpenSSH and fixed read-only commands. It requires explicit authorization and known-host trust, does not request sudo, and does not store credentials.
- Added JSON export for the isolated preview's shim-reported runtime events.
- Reports comparisons now include changed resource hashes, inferred endpoint-schema clues, and finding severity changes.
- Endpoint report exports include inferred path/query/body fields and observed form metadata. Domain Recon now uses IANA RDAP bootstrap/assigned registry metadata and additional root/candidate Google Public DNS record types; registrant contact fields are omitted.
- Input-to-sink mapping adds clearly labelled cross-function call-edge candidates; it does not prove argument/value propagation.
- SSH vulnerability assessment, general port scanning, RDAP registry detail, full cross-engine browser emulation, and complete interprocedural taint remain outside this change.
- Inspect can refetch an individual resource under the existing scope policy and a response-size cap. The refreshed body is available to the current review; saved session history is not rewritten automatically.
- Evidence annotations are exported with supported report formats and the redacted JSON evidence bundle.
- Help and README now distinguish an explicit HTTP(S) target port from port discovery, clarify TLS metadata collection, and define core evidence and network terms.
- Added a separate passive Domain Recon panel: certificate-transparency candidate names, DNS answers, source/failure labels, a 40-name cap, JSON export, and explicit selection into the normal web-scan field. It never probes discovered hosts.
- Endpoints now retain and display observed form action/method, field names and types, and basic validation attributes without recording field values or submitting forms.
- Added passive service-worker registration clues, cookie attribute summaries without values, and the actual request header profile used by the Node crawler. These do not represent worker runtime/cache behavior or browser client-hint emulation.
- Saved these passive inventory records with sessions, included them in HTML/PDF/JSON/Markdown reports and redacted JSON evidence bundles, and added service-worker/cookie changes to two-session comparisons. PDF exports now list every stored resource and endpoint.
- Endpoints now retain and display observed form action/method, field names and types, and basic validation attributes without recording field values or submitting the form.
- Persistent domain projects/history, active port/service discovery, and SSH vulnerability auditing remain unimplemented and are tracked separately in the feature status document. Read-only SSH inventory is available.

## 0.5.3

- Added a shared evidence index and a Structure architecture map for routes, resources, endpoints, components, findings, technologies, and recovered source files.
- Added capture-coverage counts and partial/capped reasons to Overview and exports, and retained coverage with stored sessions.
- Added Admin, User, Manager, and custom role profiles for separate child sub-scans linked to their parent session. Profiles use keywords and path seeds as discovery hints; secrets are not stored.
- Added Code Flow depth and direction controls, saved Structure/Visual/report settings, and Engineering, Audit, and Executive report presets.
- Visual now separates captured evidence, reconstructed content, and missing evidence for the selected route.
- Expanded Help with evidence interpretation, coverage, role sub-scans, saved views, report formats, and troubleshooting.
- Code Flow cards now open the matching fetched source with context, can copy source references, and export the current graph as JSON or Mermaid.
- Added a focused caller/callee map and corrected Code Flow’s counts to show the visible-card limit and analyzer cap.
- Source-context highlight rows now use dark text for readable contrast.
- Findings includes a local decoder for Base64, Base64URL, hex, URL percent encoding, common HTML entities, and JWT header/payload inspection. JWT signatures are not verified.
- Added a parser-backed, on-demand JS/TS formatter to source context, with syntax-recovery and size-limit notes; other supported source formats remain local best-effort transforms.
- Added database persistence for discovered endpoint schemas and third-party tracker evidence. Reports and cross-scan structural comparisons now include both collections.
- Added a per-origin Scan History timeline with role sub-scan labels and recorded capture coverage.
- Added a redacted JSON evidence-bundle export in Reports. It excludes response bodies, cookies, authentication headers, screenshot bytes, and finding reveal values.
- Added a source-verified implementation status matrix in `feature-status-v0.5.3.md`, including limits and catalogue work that remains unimplemented.

## 0.1.0 - local and private scope

### The switch

Mapper adds one switch for a local or private target: "Allow local and private addresses for this target only".

- The switch is off for each new target. This is the default.
- The switch applies to one target. There is no project-wide or application-wide override.
- The operator must write a reason of 10 characters or more and confirm that they have authorization.
- Mapper records the reason, the time, the policy version and the switch state in the session and in the report.

### The risk

A local host is not the public internet. Results from a local host describe a machine in one network. They do not describe the public internet.

Turn on the switch only when you have written authorization to assess the host.

### What stays blocked

These classes stay blocked in every mode, including with the switch on:

- Cloud metadata addresses.
- Documentation addresses.
- Multicast addresses.
- Reserved addresses.
- The unspecified address.

### What a report shows

A report of a local session shows a banner before the first finding. It lists the switch, the reason, the time, the address classes that Mapper contacted and each blocked address with a reason code.

A report of a public session has no banner.

### Help

The Help tab has the steps to find the switch and an explanation of the chip.

## 0.3.0 - structure, technology, visual and exposure

- Structure view with an accessible route tree, a 2D graph and an optional 3D view. Each node shows its confidence word.
- Visual view with a sanitised reconstruction for desktop, tablet and mobile, and ARC confidence scores.
- Technology view with React, Next.js, Vue and Angular signatures. Every match lists its evidence.
- Exposure findings for source maps, public configuration, secret-like tokens and HTML comments. Secret-like values are redacted.
- Optional authorized session fields for an authorization header and a cookie. Mapper keeps them in memory for one scan only.
- Reports can read decisions and artifacts from the stored session. Snapshots compare routes between two sessions.
- Guard closes a blocked WebSocket with code 1008 and blocks service-worker traffic. A Playwright adapter is available when Playwright is installed.
- Distribution config for Windows portable and NSIS, and Linux AppImage, DEB and RPM. Database recovery warns before a fresh start.

Playwright is not installed on the build machine. The real browser test is opt-in with `MAPPER_PLAYWRIGHT=1`.

## 0.4.0 - discovery and evidence hardening

- Raised JavaScript and source-map fetch limits and preserved page response headers.
- Added passive vulnerability indicators, endpoint collection exports, white-box correlation, and role comparison support.
- Improved severity ordering and artifact persistence through the desktop shell.

## 0.5.0 - workflow and Code Flow

- Added the Code Flow view, CSS-in-JS extraction, command palette, and workflow-state database migration.
- Added platform help for Windows and Linux and expanded saved scan-profile support.

## 0.5.1 - source maps and connected inspection

- Unpacked complete public source maps and connected source context to Code Flow.
- Added source-context highlighting, keyword refetch, and the Help glossary.
- Added context copy/export actions and clarified Code Flow analyzer/card limits.
