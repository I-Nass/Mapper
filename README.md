# Mapper

A local-first desktop tool for web reconnaissance and application reconstruction.
Mapper maps a web application's **structure, resources, technology and publicly
observable exposures** from evidence it can actually read — and keeps two
disciplines throughout: it stays inside the scope you authorise, and it never
states more confidence than the evidence supports.

Mapper is a read-only web reconnaissance tool. It starts from an HTTP(S) URL,
including a URL with an explicit port, and records evidence from bounded web
requests. It does not discover open ports or services, run active vulnerability
attacks, or write to the target. For HTTPS targets it records selected
connection and certificate details; it does not grade the TLS configuration.

The v0.5.3 implementation matrix lists what is implemented, partial, and still
unimplemented: [feature status](docs/feature-status-v0.5.3.md).

## Highlights

- **Structure mapping** — an accessible route tree (groupable by hierarchy, confidence, or discovery source), a 2D graph, and an optional CSS-3D view, with Mermaid/JSON/SVG exports and a node inspector. Every node carries an explicit confidence word (observed, reconstructed, partial, inferred, unavailable).
- **JavaScript, robots, sitemap & source-map discovery** — route candidates from `robots.txt`, `sitemap.xml`, and accessible JS bundles (plus unpacked `.map` files) feed the crawler's queue, with include/exclude path globs, configurable crawl budgets, live progress streaming, and cancellation.
- **Four discovery modes** — from a direct route-and-links crawl to a deep crawl that adds a bounded headless render (with optional Playwright screenshots and login-flow profiles).
- **Duplicate-state handling** — canonical-URL de-duplication plus content-hash duplicate detection, so a page is never mapped twice.
- **Resource & endpoint inventory** — HTML, CSS, JavaScript, images, fonts, manifests, and source maps with MIME/size/SHA-256 filters and an inline body inspector, plus API, GraphQL, form, and WebSocket endpoints. Inferred parameter names and request-body fields are stored with each session and exported through the existing OpenAPI 3.0.3 and Burp/ZAP workflows.
- **Visual reconstruction** — a sanitised, script-free preview for desktop, tablet, mobile, and custom viewports, offline wireframe synthesis for unavailable routes, static vs. Playwright DOM diffing, side-by-side Playwright screenshots, and ARC confidence scores.
- **Technology & design system** — evidence-backed signatures for React, Next.js, Vue, Angular, Svelte, Astro, Nuxt, Remix, Vite, Webpack, Tailwind CSS, and common auth providers, plus CSS color, typography, spacing, and responsive breakpoint extraction.
- **Code Flow** — a static, heuristic JS caller/callee map with depth and direction controls, shared-variable lineage, possible same-function input-to-sink clues, function source context, copyable references, and focused JSON/Mermaid exports. These links are candidates, not proven runtime data flow. Analysis is capped at 200 extracted functions; up to 60 cards are shown at once.
- **Exposure findings & triage** — 20+ passive detectors covering source maps (including unpacked `sourcesContent` scanning), public config files, secret-like tokens, staging/internal URLs, debug flags, stack traces, SRI gaps, and comment clues. HTML/CSS/JS comment clues are low-confidence informational findings hidden by default in Findings; reveal them with its opt-in checkbox. Findings include source locations, persistent triage status, and SARIF export.
- **Local encoding decoder** — inspect Base64, Base64URL, hex, URL percent encoding, common HTML entities, and JWT header/payload text. JWT signatures are not verified.
- **Reports and history** — PDF, HTML, JSON, CSV, Markdown (with customizable templates), SARIF, URL-list, and redacted evidence-bundle exports. Stored endpoint and third-party tracker evidence joins route, resource, technology, component, and finding snapshots for structural comparisons; Scan History includes a per-origin session timeline and capture coverage when available.
- **Source context formatting** — local JavaScript/TypeScript formatting uses the TypeScript parser on demand. JSON, CSS, HTML/XML, and GraphQL use local best-effort formatters; source locations refer to the captured original and can shift in formatted output.
- **Resource review refetch** — Inspect can refetch one selected resource within the target scope and response-size cap. This updates the active review data; it does not guarantee durable replacement of the saved session artifact.
- **Evidence annotations** — analyst notes can be attached to evidence and are included in supported report and redacted evidence-bundle exports. Notes do not change evidence confidence.
- **Passive Domain Recon** — the New scan page queries certificate-transparency names, Google Public DNS record types, and selected RDAP registration fields through IANA bootstrap. It caps candidates, excludes RDAP contact data, shows source and failures, and never probes discovered hosts automatically. It is not a complete asset inventory.
- **Passive web inventories** — form fields and validation hints, static service-worker registrations, cookie attributes without values, and the Node crawler's request headers appear in Endpoints and saved evidence. Selected-session comparisons and PDF/HTML/JSON/Markdown reports include the additional stored evidence.
- **Client profiles** — desktop scans select Mapper or Chromium desktop/mobile profiles. Electron requests use the profile User-Agent; Playwright deep renders also apply viewport, touch, and locale context. The iPhone-sized Safari-like profile remains Chromium, not WebKit or physical iOS.
- **SSH server inventory** — a separate, explicitly authorized desktop mode uses system OpenSSH and fixed read-only commands to inventory OS, account, listening sockets, and running service names. It requires trusted host keys, stores no credentials, and is not a vulnerability scanner.
- **SSH inventory CLI** — `npm run server:inventory -- '{"host":"server.example.org","username":"mapper","authorized":true}'` runs the same fixed inventory through system OpenSSH. Add `port` or `privateKeyPath` fields only when needed; the key is referenced by path and is not copied into Mapper.
- **Runtime trace export and impact diffs** — the isolated preview exports mocked runtime events as JSON; Reports comparisons include changed resource hashes, endpoint schema clues, and finding severity changes.
- **Desktop menus and preferences** — File, Edit, View, Settings, and Help provide scan/report navigation, standard text editing, window controls, locally saved default scan mode and client profile, and the in-app guide.

## Discovery modes

Each mode is a preset over three knobs: link depth, whether JavaScript route
candidates join the crawl queue, and whether a headless browser adds what it
finds on the pages it reads.

| Mode | Link depth | JavaScript routes | Browser render |
|---|---|---|---|
| Direct — start route and its links | 2 | No | No |
| Link crawl — follow links to an adjustable depth | 5 | No | No |
| JavaScript routes — analyse bundles and queue them | 3 | Yes | No |
| Deep — JavaScript routes and a browser render | 5 | Yes | Yes |

Crawl depth is always adjustable on the New scan form, so "JavaScript routes,
four deep" is a valid run. The mode picks the strategy; the depth field bounds it.

## Requirements

- **Node.js** 22.6.0 or newer (the tests use `--experimental-strip-types`).
- **npm**.
- **Optional:** Playwright and its browser binary, only for the deep mode's
  headless render. Without it, Mapper reports that Playwright is not installed
  and every other mode still works.

## Getting started

```bash
npm install

# Develop the interface in a browser at 127.0.0.1:5173
npm run dev

# Type-check, test and build
npm run typecheck
npm test
npm run build

# Run the desktop shell on the built files
npm run desktop
```

The browser view and the desktop app show the same interface. The desktop app is
the one that runs the Node crawler in a guarded process; the browser build keeps
a best-effort fallback.

To enable the deep mode's browser render:

```bash
npm run playwright:install
```

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Vite dev server (renderer only). |
| `npm run build` | Production build of the renderer into `dist/`. |
| `npm run preview` | Preview the built renderer. |
| `npm run desktop` | Launch the Electron shell on `dist/`. |
| `npm run desktop:dev` | Launch Electron against the dev server. |
| `npm test` | Run the test suite (`node --test`). |
| `npm run test:scope` | Run only the scope tests. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run dist:win` | Windows portable and NSIS builds into `release/`. |
| `npm run dist:linux` | Linux AppImage, DEB and RPM builds into `release/`. |
| `npm run playwright:install` | Download the Playwright browser binary. |

## Tabs

Overview, New scan, Structure, Visual, Resources, Endpoints, Technology, Design,
Findings, Scan History, Reports, Help.

## Project layout

```
electron/            Electron main and preload (the desktop shell).
src/core/            Framework-free TypeScript. No React.
  scope/             Address classifier, target parser, policy evaluator.
  net/               Request guard, DNS check, redirect check, browser guard.
  discovery/         Crawler, crawl modes, URL canonicalisation, parsers.
  scan/              Page scan and HTML parsing.
  structure/         Route hierarchy, component grouping, 2D and 3D layout.
  evidence/          Shared evidence records and architecture-map relationships.
  visual/            Reconstruction model, ARC scoring, resource bundling.
  technology/        Framework signatures and detection.
  exposure/          Exposure detection and evidence redaction.
  rendering/         Rendering-model classification.
  report/            PDF, HTML, JSON, CSV, URL list and comparison.
  db/                PGlite schema, migrations and repositories.
src/ui/              React interface and the browser-side wiring.
test/                Unit and integration tests (node:test).
docs/                Distribution and release notes.
```

`src/core` holds all logic and none of it touches React. In the desktop app every
request goes through the guard in `src/core/net`, so the scope policy and the
request limit apply to every page and every resource. The browser build has no
guard process, so it repeats the crawl with a plain request and a scope check on
every URL — best effort, because a browser cannot read a response the site does
not allow.

Coverage counts describe URLs the crawler attempted and fetched. They do not
prove that every application route was discoverable. Role-focused sub-scans use
profile keywords and path seeds as hints and are saved as separate child
sessions. The Visual tab labels captured evidence separately from reconstructed
content; a reconstruction is not a pixel-identical live page.

## Documentation

- [MAPPER_SPECIFICATION.md](MAPPER_SPECIFICATION.md) — the full specification.
- [docs/distribution.md](docs/distribution.md) — build, packaging and recovery.
- [docs/release-notes.md](docs/release-notes.md) — release notes.

## Scope and safety

Mapper refuses local and private targets by default. One switch, per target,
turns them on; it requires a written reason and an authorization confirmation,
and the reason, time, policy version and switch state are recorded in the
session and in the report.

These classes stay blocked in every mode, even with the switch on: cloud
metadata, documentation, multicast and reserved addresses, and the unspecified
address.

The URL-list export is the read-only bridge to another tool such as Burp Suite
or OWASP ZAP: Mapper maps the application, and the other tool performs any
further, in-depth action. Mapper itself runs no active scan.

## Status

Version 0.6.2. The interface ships the Overview, New scan, Structure, Visual,
Resources, Endpoints, Technology, Design, Findings, Scan History, Reports and Help
views, with an embedded PGlite database for stored sessions, finding triage,
snapshots and comparisons. Structure supports linked role-focused child scans,
an evidence architecture map, and saved view settings. Capture coverage and
visual evidence separation clarify partial and reconstructed results. Playwright is optional: without it, Mapper reports
that it is not installed and the deep mode skips its browser render. See
[MAPPER_SPECIFICATION.md](MAPPER_SPECIFICATION.md) for current behavior and the historical phase plan and
[docs/release-notes.md](docs/release-notes.md) for what shipped.

## License

Released under the [MIT License](LICENSE). Use Mapper only on systems, domains, and hosts you own or have explicit written authorization to assess.
