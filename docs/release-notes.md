# Mapper release notes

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
