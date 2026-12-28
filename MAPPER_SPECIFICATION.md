# MAPPER
## Web Reconnaissance and Application Reconstruction Platform

**Project Documentation and Technical Specification**

**Version:** 1.0  
**Project status:** Proposed / Development specification  
**Application type:** Cross-platform desktop cybersecurity utility  
**Supported operating systems:** Windows and Linux  
**Primary purpose:** Web application reconnaissance, frontend structure discovery, resource analysis and visual reconstruction.

> **Status warning:** This is a historical design specification, not a description of the current v0.5.3 implementation. It contains proposed capabilities and must be read alongside `docs/feature-status-v0.5.3.md` for shipped behavior and known limits.

---

# 1. Executive Summary

Mapper is a cross-platform cybersecurity reconnaissance application designed to discover, analyse, map and visually reconstruct the publicly observable frontend structure of web applications.

The project addresses a particular challenge in web reconnaissance: understanding the architecture and appearance of web applications when certain pages are not directly accessible to an unauthenticated visitor.

Modern websites frequently expose frontend resources such as:

- HTML documents.
- CSS stylesheets.
- JavaScript bundles.
- Images and icons.
- Fonts.
- Public application manifests.
- Source maps, where publicly exposed.
- Static resources associated with individual application sections.

Although a particular webpage may be protected behind authentication, some of the resources used to construct that webpage may remain publicly accessible.

Mapper investigates these resources and attempts to establish relationships between them.

It analyses available evidence to identify:

- Potential application routes.
- Frontend components.
- Navigation structures.
- CSS styling rules.
- JavaScript dependencies.
- Application frameworks.
- Publicly referenced API paths.
- Images and other visual resources.
- Potential information disclosures.
- Relationships between pages and resources.

Using these discoveries, Mapper generates an application structure map and, where sufficient evidence exists, an approximate visual reconstruction of the identified pages.

The objective is not to defeat authentication or retrieve protected information. Instead, Mapper investigates what can legitimately be learned from available frontend resources.

Mapper also supports explicitly authorized authenticated reconnaissance, allowing security professionals to inspect application pages using dedicated test accounts where permitted.

The application will be distributed as a portable desktop utility for Windows and Linux. It will use an embedded PostgreSQL implementation through PGlite, eliminating the need for users to install or configure a separate database server.

## 1.1 Core proposition

Mapper transforms scattered frontend resources into an understandable representation of a web application's architecture and appearance.

Its central workflow is:

**Discover → Analyse → Correlate → Map → Reconstruct → Report.**

## 1.2 Product positioning

Mapper is an evidence-driven web application reconstruction and reconnaissance tool.

It is not intended to replace established web security testing platforms. Its focus is the structural and visual intelligence that can be obtained from accessible web application resources.

---

# 2. Problem Statement

Understanding a web application before conducting a security assessment can require considerable manual investigation.

A security analyst may encounter an application where:

- The homepage is publicly accessible.
- Administrative pages require authentication.
- Dashboard routes redirect to a login page.
- JavaScript bundles remain publicly accessible.
- Stylesheets reveal application layouts.
- Static resources expose component names and relationships.
- Public source maps reveal additional implementation details.

The analyst may know that an application contains a dashboard, user management interface or reporting section without being able to see those pages directly.

Existing reconnaissance tools can discover URLs, technologies, endpoints and resources. However, understanding how these resources combine to form the frontend application can require several tools and manual interpretation.

Mapper aims to consolidate this process.

## 2.1 Problems Mapper addresses

1. Fragmented frontend reconnaissance.
2. Difficulty identifying application structure.
3. Difficulty correlating JavaScript components with CSS and assets.
4. Limited visibility into inaccessible page layouts.
5. Manual reconstruction of frontend architecture.
6. Difficulty distinguishing actual discoveries from assumptions.
7. Limited visual representation of reconnaissance findings.
8. Time-consuming documentation of application resources.
9. Difficulty comparing application structures across authorized assessments.

---

# 3. Project Objectives

Mapper has eight primary objectives.

### 3.1 Web application discovery

Identify publicly observable resources and application entry points.

### 3.2 Route discovery

Extract and organize potential application routes from accessible HTML, JavaScript, manifests and browser observations.

### 3.3 Frontend resource analysis

Analyse CSS, JavaScript, HTML, images, fonts and other frontend resources.

### 3.4 Structural mapping

Generate a navigable representation of the application's potential pages, components and resource relationships.

### 3.5 Visual reconstruction

Use discovered frontend evidence to generate approximate representations of pages that cannot be directly observed.

### 3.6 Technology identification

Identify frontend frameworks, libraries, build systems and other publicly observable technologies.

### 3.7 Security intelligence

Identify potentially sensitive information unintentionally exposed through publicly accessible frontend resources.

### 3.8 Evidence-based reporting

Produce reports that distinguish confirmed observations, inferred relationships and unverified assumptions.

---

# 4. Scope and Functional Boundaries

Mapper will support two reconnaissance modes.

## 4.1 Unauthenticated reconnaissance

The application investigates resources accessible without authentication.

This includes:

- Public HTML.
- Public JavaScript.
- Public CSS.
- Public images and fonts.
- Public manifests.
- Publicly exposed source maps.
- Public application metadata.
- Redirect and authentication responses.
- Publicly referenced application routes.

The tool may infer the structure of inaccessible application sections when sufficient frontend evidence exists.

It must not represent inferred information as directly observed content.

Some authorized assessments involve servers that are not on the public internet. Examples are a personal server, a home lab, a development container or a staging host on the local network. By default Mapper refuses these targets. The operator can allow one target with the explicit switch **Local and private scope**. The switch is off by default. Section 25 defines its rules, its record and its report representation.

## 4.2 Authorized authenticated reconnaissance

Mapper will optionally support authenticated assessments using credentials or sessions explicitly provided by an authorized operator.

This enables inspection of pages that require legitimate authentication.

Capabilities include:

- Controlled browser sessions.
- Authorized login workflows.
- Session-based page inspection.
- DOM analysis.
- Resource collection.
- Screenshot capture.
- Role-specific page comparison.
- Authenticated route mapping.

Credentials and session material must be protected and must not be stored in plaintext.

The operator must have permission to assess the relevant application and account.

## 4.3 Explicit exclusions

Mapper is not an authentication-bypass tool.

The following activities are outside its intended functionality:

- Credential brute forcing.
- Password spraying.
- Session theft.
- Cookie theft.
- Authentication bypass.
- Unauthorized API access.
- Exploitation of discovered vulnerabilities.
- Unauthorized modification of remote application data.
- Malware deployment.
- Unauthorized collection of private user information.

Mapper is a reconnaissance and analysis utility, not an exploitation framework.

---

# 5. Core System Capabilities

Mapper will be organized around six major capabilities.

1. Structural Mapper.
2. Visual Mapper.
3. Resource Mapper.
4. Technology Mapper.
5. Exposure Mapper.
6. Reconnaissance Reporting.

## 5.1 Structural Mapper

Structural Mapper discovers and organizes the potential architecture of a web application.

It examines available evidence to identify:

- Application routes.
- Page names.
- Route hierarchies.
- Navigation references.
- Component names.
- Component relationships.
- Page sections.
- Shared layouts.
- Authentication-related routes.
- Resource dependencies.

Example discovered structure:

    Application
    |
    +-- Authentication
    |   +-- Login
    |   +-- Registration
    |   +-- Password Recovery
    |
    +-- Dashboard
    |   +-- Overview
    |   +-- Analytics
    |   +-- Notifications
    |
    +-- User Management
    |   +-- User List
    |   +-- User Profile
    |   +-- Permissions
    |
    +-- Settings
        +-- Account
        +-- Security
        +-- Preferences

The system must indicate whether each page or component was directly observed or inferred from resource analysis.

### Structural Mapper features

**A. Route discovery**

Identify potential routes from:

- HTML links.
- JavaScript route definitions.
- Navigation configuration.
- Public application manifests.
- Browser navigation observations.
- Explicitly authorized browser sessions.

Modern applications often build their navigation in JavaScript, so a plain link
crawl can miss most of the site. In the JavaScript-aware modes Mapper does not
stop at recording a JavaScript route string: an eligible candidate is resolved
against the bundle it came from and fed into the crawler's discovery queue. A
route that only a bundle named is then fetched and confirmed, or left inferred
when it cannot be read. This is the point where the discovery engine and the
crawler work together rather than in sequence.

**B. Component identification**

Identify potential frontend components using:

- JavaScript identifiers.
- Component exports.
- Framework metadata.
- CSS class references.
- HTML elements.
- Resource imports.

**C. Route hierarchy**

Group related routes into logical application sections.

Each node carries three independent labels so a list of inferred strings can be told apart:

- **Kind** — a heuristic on the path text alone: a view, a query variant, a static
  asset (image, script, stylesheet, font, map) or a fragment Mapper cannot place.
  It is an estimate, not an observation about the site.
- **Source** — how Mapper found the path: an HTML link, a JavaScript route string, a
  manifest or a browser observation. A path that is only a prefix of a deeper route
  has no source of its own.
- **Confidence** — the confidence word, as everywhere else. An inferred node never
  becomes observed.

The full path is shown on hover and in the detail pane, because a deep segment is
trimmed in the tree. Nothing is hidden by default: asset and fragment paths stay in
the map, and an operator may filter asset paths out on request.

**D. Component relationships**

Identify possible relationships between:

- Pages and components.
- Components and stylesheets.
- Components and images.
- Routes and JavaScript bundles.
- Pages and shared layouts.

**E. Interactive structure graph**

Provide an interactive visual representation of the discovered application.

**F. Discovery modes**

Mapper offers four discovery modes. Each mode is a preset over three knobs: how
deep to follow HTML links, whether eligible JavaScript route candidates join the
crawl queue, and whether a headless browser adds what it finds on the pages it
reads.

| Mode | Link depth | JavaScript routes | Browser render |
|---|---|---|---|
| Direct — start route and its links | 2 | No | No |
| Link crawl — follow links to an adjustable depth | 5 | No | No |
| JavaScript routes — analyse bundles and queue them | 3 | Yes | No |
| Deep — JavaScript routes and a browser render | 5 | Yes | Yes |

Crawl depth is always adjustable, so an operator may still run "JavaScript
routes, four deep". The mode chooses the strategy; the depth field bounds it.

The JavaScript-aware modes carry one discovery decision across the whole crawl:
a flag that comes from a bundle is fed to the crawler, the crawler reads it, and
the result joins the same structural map with the same confidence word. The
browser render in the deep mode is bounded, so a large site cannot be rendered
without limit.

**G. Duplicate-state handling**

Two spellings of one page — a trailing slash, a default port, a reordered query
string, a fragment, a different case in the host — must not be mapped twice.
Mapper applies two filters:

- A canonical key (lower-case host, no default port, sorted query, no fragment,
  no trailing slash) de-duplicates the crawl queue.
- A content hash marks a page whose body repeats another page already read. The
  repeat is recorded once, marked as a duplicate, and its links are not read
  again, so the crawl cannot loop on the same state.

The canonical key is only a de-duplication device. Mapper always requests the
URL it actually discovered.

---

## 5.2 Visual Mapper

Visual Mapper is one of Mapper's distinguishing features.

It attempts to reconstruct the approximate appearance of web pages using accessible frontend evidence.

The reconstruction engine should analyse:

- CSS stylesheets.
- CSS variables.
- Font declarations.
- Images.
- Icons.
- HTML structure.
- JavaScript component references.
- Layout properties.
- Responsive breakpoints.
- Publicly available page metadata.

### Visual reconstruction capabilities

**A. Layout reconstruction**

Identify and reproduce approximate:

- Headers.
- Sidebars.
- Navigation bars.
- Main content sections.
- Cards.
- Tables.
- Forms.
- Buttons.
- Modal structures.
- Grid layouts.
- Flexbox layouts.

**B. Styling reconstruction**

Extract:

- Background colours.
- Text colours.
- Font families.
- Font sizes.
- Spacing.
- Borders.
- Shadows.
- Border radii.
- Element dimensions.
- Responsive styling.

**C. Asset reconstruction**

Associate relevant images, logos, icons and fonts with discovered page components.

**D. Responsive reconstruction**

Where sufficient evidence exists, generate desktop, tablet and mobile previews using detected responsive breakpoints.

**E. Component reconstruction**

Generate visual approximations of identified components.

**F. Incomplete reconstruction handling**

When evidence is insufficient, Mapper must show missing sections rather than inventing page content.

A client-rendered shell with no static navigation, stylesheet or form is reported as
such; Mapper does not fabricate a page to make the preview look complete. Where a
stylesheet names a webfont Mapper never fetched (a remote import is stripped), Mapper
appends a system fallback so text still renders, and makes no new network request.

### Reconstruction classifications

- Observed: Directly rendered and inspected.
- Reconstructed: Generated using sufficient frontend evidence.
- Partially reconstructed: Some layout or component information is missing.
- Inferred: Based primarily on indirect evidence.
- Unavailable: Insufficient evidence to produce a meaningful representation.

---

## 5.3 Resource Mapper

Resource Mapper inventories and analyses resources associated with a target application.

### Supported resource categories

**HTML**
- Document structure.
- Metadata.
- Links.
- Script references.
- Stylesheet references.
- Image references.
- Forms and visible elements.

**CSS**
- Selectors.
- Classes.
- IDs.
- Variables.
- Typography.
- Layout rules.
- Responsive breakpoints.
- Component styling.

**JavaScript**
- Route definitions.
- Component references.
- Imports and exports.
- Public endpoint strings.
- Application configuration.
- Feature references.
- Asset references.
- Framework identification.

**Images and icons**
- Logos.
- Background images.
- Interface icons.
- Illustrations.
- Product images.
- SVG resources.

**Fonts**
- Font families.
- Font weights.
- Font formats.
- Font references.

**Manifests and metadata**
- Application manifests.
- Public metadata.
- Build identifiers.
- Framework-specific public metadata.

**Source maps**
- Detect publicly accessible source maps.
- Record associated application bundles.
- Identify whether additional implementation information is exposed.
- Record relevant security observations.

Mapper must apply file-size limits, content-type validation and safe parsing.

### Resource actions

Every listed resource — HTML, CSS, JavaScript, images, fonts, manifests and
source maps — carries its absolute URL. An operator can open it in a new tab or
copy the link. A single action copies the whole inventory as one absolute URL
per line, so another tool can take any further, in-depth action that Mapper
itself does not perform.

Mapper stays read-only. It exports evidence; it does not act on the target.

---

## 5.4 Technology Mapper

Technology Mapper identifies publicly observable technologies used by an application.

Potential fingerprints include:

- React.
- Vue.
- Angular.
- Next.js.
- Nuxt.
- Svelte.
- Astro.
- Express-related frontend indicators.
- Bootstrap.
- Tailwind CSS.
- Material UI.
- Other identifiable frontend libraries.

It may also identify:

- CDN providers.
- Build-system fingerprints.
- Publicly observable analytics integrations.
- Font providers.
- JavaScript package references.

Technology identification should include evidence and confidence.

A framework should not be declared present solely because of an ambiguous filename.

---

## 5.5 Exposure Mapper

Exposure Mapper analyses publicly accessible frontend resources for potentially sensitive information disclosure.

Potential findings include:

- Exposed development source maps.
- Internal-looking route references.
- Publicly exposed configuration values.
- Debug information.
- Verbose error messages.
- Unintended implementation metadata.
- Publicly embedded identifiers.
- Potentially sensitive frontend comments.
- References to internal development environments.

It should classify findings according to severity and confidence.

### Important security distinction

Finding an API path in JavaScript does not mean that the endpoint is vulnerable.

Finding a configuration value does not automatically mean it is a secret.

Mapper must distinguish:

- Observed exposure.
- Potential exposure.
- Confirmed sensitive disclosure.
- Unverified finding.

Secrets must be redacted from normal reports and handled through a protected evidence workflow.

---

## 5.6 Reconnaissance Reporting

Mapper should provide comprehensive assessment reports.

Reports should include:

1. Target information.
2. Assessment scope.
3. Scan configuration.
4. Application fingerprint.
5. Discovered routes.
6. Resource inventory.
7. Component relationships.
8. Structural application map.
9. Visual reconstruction previews.
10. Potential information disclosures.
11. Confidence classifications.
12. Evidence references.
13. Scan limitations.
14. Assessment timestamps.
15. Local scope record, where the switch was enabled.

### Export formats

- PDF.
- HTML.
- JSON.
- CSV.
- URL list — one absolute URL per line, for import into another tool.

The URL list is the read-only bridge to a tool such as Burp Suite or OWASP ZAP:
Mapper maps the application, and the other tool performs any further, in-depth
action. Mapper itself sends no write request and runs no active scan.

Reports must distinguish actual observations from inferred information.

---

# 6. Rendering Architecture Support

Mapper must support three major rendering architectures.

## 6.1 Client-Side Rendering (CSR)

In client-side rendering, the server sends an application shell and JavaScript that constructs the interface in the browser.

Mapper should:

- Retrieve accessible HTML.
- Identify JavaScript bundles.
- Parse available bundles.
- Identify route definitions.
- Extract component references.
- Identify CSS dependencies.
- Inspect dynamically loaded resources where observable.
- Render accessible pages using Playwright.
- Inspect the resulting DOM.
- Associate components with available styling.

For authentication-protected routes, Mapper may identify frontend references without claiming that the protected page was rendered.

## 6.2 Server-Side Rendering (SSR)

In server-side rendering, the server generates HTML and sends it to the browser.

Mapper should:

- Inspect actual HTTP responses.
- Analyse publicly returned HTML.
- Identify shared assets.
- Examine public metadata.
- Identify framework fingerprints.
- Analyse shared frontend styling.
- Compare accessible public page layouts.
- Document protected routes and their response behaviour.

If the server refuses to return protected content, Mapper must report the limitation.

It must not attempt to circumvent the authentication boundary.

## 6.3 Hybrid Rendering

Hybrid applications combine server-generated HTML and client-side hydration.

Mapper should combine:

- HTTP response analysis.
- Static HTML analysis.
- JavaScript analysis.
- CSS analysis.
- Browser-based inspection.
- DOM analysis.
- Resource dependency mapping.

It should associate information gathered from both static and dynamic analysis.

## 6.4 Rendering detection

Mapper should attempt to identify the likely rendering model before choosing its analysis strategy.

The classification may be:

- CSR.
- SSR.
- Hybrid.
- Static generation.
- Unknown or mixed.

A rendering classification must be treated as an evidence-based estimate because individual routes may use different rendering approaches.

---

# 7. Dual Analysis Engine

Mapper will have two complementary analysis engines.

## 7.1 Static Analysis Engine

The Static Analysis Engine examines resources without requiring full browser rendering.

Responsibilities:

- HTML parsing.
- CSS parsing.
- JavaScript AST analysis.
- Route extraction.
- Component identification.
- Asset discovery.
- Manifest analysis.
- Source-map detection.
- Framework fingerprinting.
- Resource dependency extraction.

It should operate efficiently and avoid executing untrusted JavaScript.

## 7.2 Dynamic Analysis Engine

The Dynamic Analysis Engine uses a controlled browser environment.

Playwright will provide:

- Browser navigation.
- DOM inspection.
- Public page rendering.
- Stylesheet inspection.
- Resource observation.
- Screenshot capture.
- Responsive viewport inspection.
- Authorized authenticated browsing.
- Client-side navigation observation.

Browser automation must run in an isolated context with controlled permissions.

Untrusted website scripts must not gain access to Mapper's local filesystem, database or application secrets.

## 7.3 Evidence Correlation Engine

The Evidence Correlation Engine combines findings from both analysis engines.

For example:

1. Static analysis discovers a component named UserManagement.
2. JavaScript references a stylesheet containing user-management selectors.
3. An image asset is associated with the component.
4. A route reference points to `/dashboard/users`.
5. Browser inspection confirms the shared application shell.

Mapper combines these findings to create a potential User Management page representation.

Each relationship must retain its evidence source.

---

# 8. Application Reconstruction Confidence (ARC)

ARC is a proposed Mapper-specific capability.

It communicates how much evidence supports a reconstructed page.

Each page receives separate confidence assessments.

### 8.1 Structural confidence

Measures the available evidence supporting the identified page structure.

### 8.2 Visual confidence

Measures the completeness of the visual reconstruction.

### 8.3 Resource confidence

Measures how reliably the associated resources have been identified.

### 8.4 Route confidence

Measures the evidence supporting the existence and association of a route.

### 8.5 Example output

| Page | Structural | Visual | Classification |
|---|---:|---:|---|
| Login | 100% | 100% | Observed |
| Dashboard | 85% | 65% | Partially reconstructed |
| User management | 70% | 40% | Inferred |
| Reports | 35% | 15% | Limited evidence |

These figures are illustrative.

The final scoring model must be calibrated using test applications with known ground truth.

Confidence should not simply be an average of discovered resources. Multiple weak clues should not automatically become strong evidence.

---

# 9. Desktop Application Interface

Mapper will use a desktop-first interface with a restrained grey, white and subtle blue visual identity.

## 9.1 Design philosophy

The interface should communicate:

- Technical precision.
- Clarity.
- Reliability.
- Professional cybersecurity tooling.
- Minimal visual distraction.
- Efficient information presentation.

It should avoid excessive gradients, bright neon colours and decorative elements.

Blue should be an accent rather than the dominant interface colour.

## 9.2 Colour scheme

| Element | Colour | Hex |
|---|---|---|
| Main background | Light grey | #F1F3F5 |
| Main surfaces | White | #FFFFFF |
| Secondary surfaces | Soft grey | #E9EDF1 |
| Borders | Neutral grey | #D7DDE3 |
| Primary text | Dark charcoal | #252B33 |
| Secondary text | Muted grey | #6B7280 |
| Primary blue | Muted blue | #477DAF |
| Light blue | Pale blue | #EAF2F9 |
| Success | Muted green | #39856B |
| Warning | Muted amber | #B9853D |
| Error | Muted red | #B85B5B |

### Colour usage

**Grey**
- Application backgrounds.
- Sidebars.
- Secondary panels.
- Dividers.
- Borders.
- Inactive controls.

**White**
- Main workspaces.
- Cards.
- Tables.
- Dialogues.
- Analysis panels.

**Blue**
- Primary actions.
- Selected navigation.
- Active tabs.
- Interactive graph nodes.
- Important links.
- Focus indicators.

Blue should be used sparingly.

## 9.3 Main application layout

The proposed interface contains:

**Left navigation sidebar**

- Overview.
- New Reconnaissance.
- Structure.
- Visual Reconstruction.
- Resources.
- Technology.
- Findings.
- Reports.
- Scan History.
- Settings.

**Top navigation**

- Current project.
- Current target.
- Scan status.
- Notifications.
- Application settings.

**Main workspace**

Changes according to the selected section.

**Bottom status area**

- Database status.
- Browser engine status.
- Current scan activity.
- Application version.

## 9.4 Main interface sections

### A. Overview

Displays:

- Total targets.
- Reconnaissance sessions.
- Discovered routes.
- Resources analysed.
- Components identified.
- Potential exposures.
- Recent activity.
- Previous assessments.

### B. New Reconnaissance

Allows the operator to:

- Enter the target URL.
- Define authorized domains and scope.
- Select reconnaissance mode.
- Configure request limits.
- Configure analysis depth.
- Enable or disable browser rendering.
- Select authenticated assessment when authorized.
- Start or cancel a reconnaissance session.

### C. Structure

Displays:

- Application hierarchy.
- Routes.
- Page relationships.
- Components.
- Shared layouts.
- Resource associations.

Support tree and graph views.

### D. Visual Reconstruction

Displays:

- Reconstructed pages.
- Desktop previews.
- Tablet previews.
- Mobile previews.
- Component previews.
- Missing evidence indicators.
- Confidence information.

### E. Resources

Displays:

- HTML documents.
- CSS files.
- JavaScript bundles.
- Images.
- Fonts.
- Manifests.
- Source maps.

Include search, filtering, file metadata and resource relationships.

### F. Technology

Displays:

- Detected frameworks.
- Frontend libraries.
- Build-system indicators.
- CDN references.
- Public integrations.
- Detection evidence.

### G. Findings

Displays potential information disclosures and their associated evidence.

### H. Reports

Allows export and review of reconnaissance results.

### I. Scan History

Displays previous assessments, scan configurations and changes between authorized snapshots.

---

# 10. Technical Architecture

Mapper will use a modular desktop architecture.

## 10.1 Technology stack

| Layer | Technology |
|---|---|
| Desktop framework | Electron |
| Frontend | React |
| Language | TypeScript |
| Application backend | Node.js |
| Browser automation | Playwright |
| HTML parser | Cheerio |
| CSS parser | PostCSS |
| JavaScript analysis | Babel AST |
| Database | PGlite |
| Graph visualization | React Flow |
| Screenshot generation | Playwright |
| Packaging | Electron Builder |

## 10.2 Architecture layers

### Layer 1: Presentation Layer

React provides the desktop user interface.

Responsibilities:

- Dashboard.
- Navigation.
- Reconnaissance controls.
- Application maps.
- Resource explorer.
- Reconstruction previews.
- Reports.
- Settings.

### Layer 2: Application Core

Node.js coordinates application operations.

Responsibilities:

- Job management.
- Database communication.
- Application configuration.
- Reconnaissance orchestration.
- File management.
- Logging.
- IPC communication.

### Layer 3: Reconnaissance Engines

Independent modules handle:

- Static analysis.
- Dynamic analysis.
- Rendering detection.
- Resource discovery.
- Route discovery.
- Technology identification.

### Layer 4: Intelligence Engines

Responsible for:

- Evidence correlation.
- Structural mapping.
- Visual reconstruction.
- Exposure analysis.
- Confidence calculations.
- Report generation.

### Layer 5: Persistence Layer

PGlite stores structured reconnaissance information.

The filesystem stores larger artifacts.

---

# 11. Embedded Database Architecture

Mapper will use PGlite as its embedded PostgreSQL implementation.

The objective is to provide PostgreSQL-compatible local storage without requiring a separate PostgreSQL server.

## 11.1 Database characteristics

- Local persistent storage.
- SQL-based data access.
- PostgreSQL compatibility.
- Node.js integration.
- No external database server installation.
- Offline access to historical reconnaissance data.
- Schema migrations.
- Local backups.

## 11.2 Proposed database entities

### Projects

Stores logical assessment projects.

Fields:
- project_id
- project_name
- description
- created_at
- updated_at

### Targets

Stores authorized assessment targets.

Fields:
- target_id
- project_id
- target_url
- target_domain
- scope_definition
- authorization_reference
- local_scope_enabled
- local_scope_reason
- local_scope_enabled_at
- created_at

### Reconnaissance Sessions

Stores individual assessment executions.

Fields:
- session_id
- target_id
- session_type
- rendering_classification
- scan_configuration
- local_scope_enabled
- local_scope_reason
- local_scope_record
- scope_policy_version
- started_at
- completed_at
- session_status

### Routes

Stores discovered routes.

Fields:
- route_id
- target_id
- session_id
- route_path
- route_name
- HTTP_status
- access_classification
- discovery_method
- confidence_score

### Resources

Stores discovered frontend resources.

Fields:
- resource_id
- target_id
- resource_url
- resource_type
- content_type
- file_size
- content_hash
- storage_reference
- discovery_timestamp

### Components

Stores identified frontend components.

Fields:
- component_id
- component_name
- component_type
- source_resource_id
- identification_method
- confidence_score

### Resource Relationships

Stores relationships between resources and components.

Fields:
- relationship_id
- source_id
- destination_id
- relationship_type
- evidence_reference

### Findings

Stores potential security observations.

Fields:
- finding_id
- target_id
- session_id
- finding_type
- severity
- description
- evidence_reference
- verification_status

### Reconnaissance Evidence

Stores evidence supporting individual discoveries.

Fields:
- evidence_id
- session_id
- evidence_type
- source_reference
- observed_value
- confidence
- timestamp

### Reconnaissance Snapshots

Stores historical assessment states.

Fields:
- snapshot_id
- target_id
- session_id
- snapshot_timestamp
- snapshot_reference

## 11.3 Artifact storage

Large resources should not automatically be stored as database blobs.

Use an application-managed directory structure:

    Mapper/
    |
    +-- database/
    |   +-- mapper-db/
    |
    +-- data/
    |   +-- projects/
    |   +-- resources/
    |   +-- screenshots/
    |   +-- reconstructions/
    |
    +-- reports/
    |
    +-- logs/
    |
    +-- backups/

Store metadata, hashes and file references in PostgreSQL.

Use content hashing to identify duplicate resources and prevent unnecessary repeated storage.

## 11.4 Database limitations

PGlite is intended for Mapper's local, single-user desktop workload.

It is not a replacement for a shared multi-user PostgreSQL server.

The application must manage database initialization, locking, backup and recovery carefully.

Database migrations must be versioned.

---

# 12. Cross-Platform Distribution

Mapper must support Windows and Linux.

## 12.1 Windows

Distribution formats:

- Portable executable.
- Windows installer.
- Optional MSI package.

The portable build should maintain its data in a user-selected or application-managed writable directory rather than assuming the executable's installation folder is writable.

## 12.2 Linux

Distribution formats:

- AppImage.
- DEB.
- RPM.

Linux builds must account for supported distribution dependencies and browser requirements.

## 12.3 Portable operation

Mapper should not require users to manually install:

- Node.js.
- PostgreSQL.
- Python.
- Browser automation dependencies.

All essential runtime dependencies must be packaged or provisioned by the application.

## 12.4 First-run initialization

On first launch:

1. Check operating system compatibility.
2. Create application data directories.
3. Initialize PGlite.
4. Apply database migrations.
5. Verify browser availability.
6. Create default configuration.
7. Open the main interface.

## 12.5 Offline functionality

Mapper should support offline access to:

- Previous reconnaissance sessions.
- Stored resources.
- Reconstruction previews.
- Historical comparisons.
- Reports.
- Project configurations.

Live web reconnaissance naturally requires network connectivity.

---

# 13. Application Security

Because Mapper is itself a cybersecurity utility that processes potentially untrusted websites, its own security is particularly important.

## 13.1 Browser isolation

The browser engine must operate with restricted permissions.

It should not have unrestricted access to:

- Local files.
- Mapper database files.
- Application secrets.
- Local administrative interfaces.
- Unrelated browser profiles.

Use isolated browser contexts and controlled permissions.

## 13.2 Network restrictions

Implement:

- Explicit target scope.
- Domain allowlists.
- Redirect validation.
- Request rate limits.
- Timeouts.
- Maximum response sizes.
- Content-type validation.
- Private and reserved IP restrictions.
- DNS resolution safeguards.
- Protection against SSRF.
- Restrictions on access to local and cloud metadata services.

Scope validation must apply to redirects and every subsequent resource request, not just the original URL.

The private and reserved address rules have one controlled exception: the per-target **Local and private scope** switch (Section 25). The switch is off by default. The operator turns it on for one target and gives a reason. Mapper records the switch state in the target, in the session and in every report. Cloud metadata addresses remain blocked in all modes.

## 13.3 Read-only reconnaissance

Unauthenticated reconnaissance must not submit forms, modify remote state or invoke state-changing operations.

Authenticated inspection must also be limited to explicitly authorized read-only activities.

## 13.4 Credential protection

Authenticated assessment credentials must:

- Never be written to ordinary logs.
- Never appear in exported reports.
- Be stored using appropriate operating-system protection where persistence is necessary.
- Be deleted when no longer required.
- Be isolated between targets and sessions.

## 13.5 Local application security

Electron must use:

- Context isolation.
- Disabled Node integration in renderer processes.
- Strict Content Security Policy.
- Validated IPC messages.
- Restricted preload APIs.
- Secure local file handling.
- Dependency auditing.

## 13.6 Evidence protection

Evidence may contain sensitive implementation details.

Mapper should provide:

- Evidence redaction.
- Protected local storage.
- Configurable retention.
- Secure deletion procedures.
- Access controls where appropriate.

---

# 14. Reconnaissance Workflow

The standard Mapper workflow will be:

### Step 1: Create a project

The operator creates a project and provides its name and description.

### Step 2: Register a target

The operator enters a target URL and defines the authorized assessment scope.

### Step 3: Select reconnaissance mode

Available modes:

- Unauthenticated reconnaissance.
- Authorized authenticated reconnaissance.

### Step 4: Perform initial discovery

Mapper identifies publicly accessible resources and application entry points.

### Step 5: Detect rendering architecture

Mapper estimates whether the application uses CSR, SSR, hybrid rendering or static generation.

### Step 6: Static analysis

The application analyses available HTML, JavaScript, CSS and other resources.

### Step 7: Dynamic analysis

Where enabled and authorized, Playwright inspects accessible pages and their rendered DOM.

### Step 8: Resource correlation

The system associates routes, components, stylesheets, scripts and assets.

### Step 9: Structural mapping

Mapper generates an application hierarchy and relationship graph.

### Step 10: Visual reconstruction

The reconstruction engine generates approximate page representations where sufficient evidence exists.

### Step 11: Exposure analysis

The system identifies potential information disclosures.

### Step 12: Confidence assessment

ARC calculates separate structural, visual, route and resource confidence.

### Step 13: Report generation

Mapper creates an assessment report.

### Step 14: Historical storage

The complete assessment is stored locally for future reference and comparison.

---

# 15. Historical Comparison

Mapper should support comparing reconnaissance sessions for the same authorized target.

This can reveal:

- Newly discovered routes.
- Removed routes.
- New JavaScript bundles.
- Changed CSS files.
- New component references.
- Changed application structure.
- New public resources.
- Changes in potential information disclosures.

Content hashes should be used to identify resource changes.

Historical comparison should distinguish genuine application changes from differences caused by cache variation, dynamic content or temporary network failures.

---

# 16. Performance and Resource Management

Mapper must operate reliably on ordinary desktop computers.

Recommended initial engineering targets:

- Configurable concurrent resource processing.
- Adjustable request rate.
- Configurable maximum resource size.
- Cancellation of running assessments.
- Resumable local analysis jobs where practical.
- Memory monitoring.
- Background processing.
- Duplicate resource detection.
- Incremental database writes.
- Efficient graph rendering.

The application should avoid loading every resource or every screenshot into memory simultaneously.

Large JavaScript bundles should be processed in controlled stages.

---

# 17. Testing Strategy

Mapper requires several categories of testing.

## 17.1 Functional testing

Test:

- Target creation.
- Scope management.
- Resource discovery.
- Route extraction.
- CSS analysis.
- JavaScript analysis.
- Technology detection.
- Structural mapping.
- Reconstruction.
- Reporting.

## 17.2 Rendering compatibility testing

Create controlled applications representing:

- Client-side rendering.
- Server-side rendering.
- Hybrid rendering.
- Static-generated pages.
- Authentication-protected pages.
- Dynamically loaded components.

Test Mapper against known ground-truth page structures.

## 17.3 Security testing

Test:

- SSRF prevention.
- Redirect restrictions.
- Domain scope enforcement.
- Browser isolation.
- Malformed HTML.
- Malicious JavaScript files.
- Oversized resources.
- Invalid content types.
- Database access isolation.
- Credential redaction.
- Cloud metadata blocking with local scope enabled.
- DNS answers that point to a private address.
- Redirects that point to a private address.
- Address forms that hide a blocked address, such as IPv4-mapped IPv6 and NAT64.

## 17.4 Cross-platform testing

Test Windows and Linux builds for:

- Database initialization.
- Browser availability.
- File permissions.
- Application startup.
- Portable data directories.
- Report export.
- Application shutdown.
- Recovery after interrupted scans.

## 17.5 Reconstruction accuracy testing

Compare reconstructed output with known original pages.

Measure:

- Route identification accuracy.
- Component identification accuracy.
- Resource association accuracy.
- Structural similarity.
- Visual similarity.
- False-positive rate.

A reconstruction must not be considered successful merely because it resembles a generic dashboard.

---

# 18. Original Development Roadmap (historical plan)

This is the original phase plan, not a statement that the listed features are still unimplemented. See Section 25.11 and the current v0.5.1 implementation notes for shipped behavior. Roadmap items should be moved here only after confirming they are not already present in the current code.

## Phase 1: Foundation

Establish the desktop application.

Deliverables:

- Electron and React setup.
- TypeScript configuration.
- Node.js application core.
- PGlite integration.
- Database schema.
- Application navigation.
- Windows and Linux build pipeline.

## Phase 2: Discovery Engine

Implement the basic reconnaissance capabilities.

Deliverables:

- Target management.
- Scope enforcement.
- Local and private scope enforcement (Section 25).
- HTTP resource discovery.
- HTML parsing.
- CSS parsing.
- JavaScript AST analysis.
- Route extraction.
- Discovery modes: direct, link crawl, JavaScript routes and deep.
- JavaScript route candidates fed into the crawl queue.
- Duplicate-state detection by canonical URL and by content hash.
- Technology detection.
- Resource inventory.

## Phase 3: Structural Mapper

Implement:

- Route hierarchy.
- Component identification.
- Resource relationships.
- Interactive application graphs.
- Evidence references.
- Confidence classifications.

## Phase 4: Dynamic Analysis

Implement:

- Playwright integration.
- Browser isolation.
- DOM inspection.
- Resource observation.
- Screenshot capture.
- Authorized authenticated sessions.

## Phase 5: Visual Mapper

Implement:

- CSS association.
- Component styling.
- Asset association.
- Layout reconstruction.
- Responsive previews.
- Reconstruction classifications.
- ARC scoring.

## Phase 6: Exposure Mapper

Implement:

- Source-map exposure detection.
- Public configuration analysis.
- Information disclosure classification.
- Finding management.
- Evidence redaction.

## Phase 7: Reporting and History

Implement:

- PDF reports.
- HTML reports.
- JSON exports.
- CSV exports.
- Historical snapshots.
- Assessment comparisons.

## Phase 8: Distribution and Hardening

Implement:

- Windows portable builds.
- Windows installers.
- Linux AppImage.
- Linux DEB/RPM.
- Browser provisioning.
- Database recovery.
- Security testing.
- Release packaging.

---

# 19. Original Minimum Viable Product (historical baseline)

The initial MVP should prioritize the features that prove Mapper's central concept.

### Essential MVP functionality

1. Desktop application for Windows and Linux.
2. Local embedded PostgreSQL database.
3. Target and authorization-scope management.
4. Unauthenticated reconnaissance.
5. HTML, CSS and JavaScript discovery.
6. JavaScript route extraction.
7. Resource inventory.
8. Basic technology fingerprinting.
9. Application structure visualization.
10. Basic component-to-resource correlation.
11. Basic visual reconstruction.
12. Evidence and confidence classifications.
13. Local reconnaissance history.
14. Local and private scope switch for authorized personal or local servers.

Authenticated reconnaissance, advanced reconstruction, exposure analysis and historical comparison can follow once the foundation is stable.

The first major success criterion should be demonstrating that Mapper can take an authorized target, identify accessible frontend resources, establish meaningful relationships and produce a useful application map.

---

# 20. Known Limitations

Mapper must explicitly account for the following limitations.

**Protected server-generated content:** If a server refuses to deliver protected HTML, Mapper cannot reliably recreate the original page from unavailable content.

**Incomplete frontend resources:** Some applications do not expose enough information to reconstruct individual pages.

**Minified JavaScript:** Minification and bundling can make component identification difficult.

**Dynamic interfaces:** Content may depend on runtime API responses or user-specific state.

**Conditional components:** Some interface elements may only appear under specific roles or conditions.

**Obfuscated code:** JavaScript obfuscation can limit meaningful analysis.

**Unused CSS:** Stylesheet rules do not prove that a particular component is used on a page.

**Framework variation:** Different frameworks and build systems may require specialized parsers.

**Visual accuracy:** An approximate reconstruction is not necessarily identical to the original application.

**Resource access:** A resource that exists on a server is not necessarily publicly accessible.

These limitations must be reflected in reports and reconstruction confidence.

---

# 21. Future Development Opportunities (reviewed against v0.5.1)

The list below is a planning inventory. Some foundations now exist in the UI; the remaining work is explicitly marked:

### A. Advanced component recognition

Improve identification of reusable components across multiple pages.

### B. Application dependency graph

The current Structure architecture map provides an evidence-indexed route, resource, endpoint, component, finding, technology, and source view. More complete, verified dependency edges and scalable graph layout remain future work.

### C. Multi-target comparison

Compare the publicly observable architecture of multiple authorized applications.

### D. Design system extraction

The Design tab already extracts layout regions and token candidates and exports CSS, Tailwind, and JSON. Better deduplication, provenance, and confidence remain future work.

### E. Advanced responsive reconstruction

Improve mobile and tablet layout approximations.

### F. Change detection

Manual session snapshots and comparisons exist. Scheduled monitoring and richer change classification remain future work.

### G. Advanced framework support

Add specialized support for additional frontend frameworks and build systems.

### H. Optional AI-assisted interpretation

Use an optional AI integration to explain complex resource relationships or summarize discovered architecture.

The deterministic discovery and reconstruction functionality must remain available without AI.

---

# 22. Project Success Criteria

Mapper will be evaluated against the following outcomes:

1. Can it reliably identify publicly accessible frontend resources?
2. Can it extract meaningful route and component references?
3. Can it distinguish observed pages from inferred pages?
4. Can it associate CSS and assets with component candidates?
5. Can it identify common frontend architectures?
6. Can it produce useful visual approximations?
7. Can it explain the evidence behind its reconstructions?
8. Can it operate without a separately installed database?
9. Can it run on Windows and Linux?
10. Can it process untrusted websites without compromising the local machine?

The project should prioritize accuracy, reproducibility, security and usefulness over the number of findings generated.

---

# 23. Final Product Definition

Mapper is a cross-platform web reconnaissance and application reconstruction platform that analyses publicly accessible frontend resources to discover, correlate and visualize the architecture of web applications.

It combines static resource analysis, controlled browser inspection, route discovery, component identification, technology fingerprinting and visual reconstruction to help security professionals understand the frontend structure of web applications.

Its defining characteristic is its ability to transform individual resources into an evidence-backed representation of an application.

The application operates as a standalone desktop utility, supporting Windows and Linux with an embedded PostgreSQL database.

It is designed for security researchers, penetration testers, web developers and authorized application auditors.

**Mapper does not bypass authentication. It maps what available evidence reveals, and clearly identifies what remains inaccessible or uncertain.**

---

# 24. Product Identity

**Name:** Mapper

**Category:** Cybersecurity / Web Reconnaissance / Application Intelligence

**Product description:** Evidence-driven web application reconstruction and reconnaissance tool.

**Core capabilities:**
- Discover.
- Analyse.
- Correlate.
- Map.
- Reconstruct.
- Report.

**Visual identity:** Grey, white and restrained blue.

**Logo:** A node. One filled circle in Mapper blue, joined by three short lines to three smaller nodes. The mark reads at 16 pixels, because the lines are thick and the shapes are simple. The asset is `assets/logo.svg`.

**Desktop framework:** Electron.

**Frontend:** React and TypeScript.

**Backend:** Node.js.

**Database:** PGlite (embedded PostgreSQL).

**Browser automation:** Playwright.

**Platforms:** Windows and Linux.

**Proposed tagline:**

*Mapper — See the structure behind the website.*

---

# 25. Local and Private Scope Mode

## 25.1 Purpose

Mapper can analyse a web application only if it can fetch the frontend resources. By default Mapper refuses to send a request to an address that is not on the public internet.

This rule protects the operator. A hostile web page could make Mapper fetch an internal address, such as a router page, a database console or a cloud metadata service. That attack is called SSRF (server-side request forgery).

Some authorized work needs internal addresses. Examples:

- A personal server.
- A home lab.
- A development container on the same machine.
- A staging host on the local network.

Mapper provides one explicit switch for this case: **Local and private scope**.

The switch belongs to one target. It is off by default. The operator turns it on and gives a reason. Mapper stores the switch state in the session and shows it in every report.

## 25.2 Rules

1. The switch is a property of one target. It does not change a global setting.
2. Only the operator can turn it on. Mapper never turns it on by itself and never copies it to a new target.
3. A redirect does not inherit the switch. Mapper checks every redirect hop against the target policy.
4. The switch changes one thing only: which addresses Mapper may contact. Request rate, maximum response size, timeouts, read-only rules and browser isolation stay the same.
5. Cloud metadata addresses stay blocked in all modes. No authorized assessment needs them.
6. The operator must give a reason. Mapper stores the reason with the target and repeats it in the session record.
7. The interface shows a warning for the whole session.
8. A blocked target gives a clear message and one way forward: turn on the switch only if the operator has authorization.

## 25.3 Address classification

| Class | Examples | Switch off | Switch on |
|---|---|---|---|
| Public | 8.8.8.8, 2606:4700::1111 | Allowed | Allowed |
| Private | 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 | Blocked | Allowed |
| Loopback | 127.0.0.0/8, ::1 | Blocked | Allowed |
| Link-local | 169.254.0.0/16, fe80::/10 | Blocked | Allowed |
| Carrier-grade NAT | 100.64.0.0/10 | Blocked | Allowed |
| Local hostname | localhost, *.localhost, *.local, *.internal, *.home.arpa, *.lan | Blocked | Allowed after the DNS check |
| Other hostname | example.com | Allowed after the DNS check | Allowed after the DNS check |
| Cloud metadata | 169.254.169.254, 169.254.170.2, fd00:ec2::254 | Blocked | Blocked |
| Documentation | 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32 | Blocked | Blocked |
| Reserved | 0.0.0.0/8, 192.0.0.0/24, 198.18.0.0/15, 192.88.99.0/24, 240.0.0.0/4, 100::/64, 2002::/16 | Blocked | Blocked |
| Multicast | 224.0.0.0/4, ff00::/8 | Blocked | Blocked |
| Unspecified | 0.0.0.0, :: | Blocked | Blocked |

Mapper unwraps these forms before it classifies the address, so they cannot hide a blocked address:

- IPv4-mapped IPv6, for example `::ffff:192.168.1.5`.
- NAT64, for example `64:ff9b::10.0.0.1`.
- IPv4 shorthand and integer forms, for example `2130706433`. The URL parser turns these into `127.0.0.1`.
- A trailing dot, for example `localhost.`.
- Text before the host, such as a user name and password.

## 25.4 Hostnames

A hostname is not an address. Mapper cannot decide from the text alone.

1. Mapper resolves the hostname before the first request.
2. Mapper checks every address in the answer.
3. If one address is blocked, Mapper stops the request and records the block.
4. Mapper resolves again for every redirect hop.
5. Mapper connects to the address it checked, not to a new answer for the same name. This stops DNS rebinding, where a name gives a public address first and a private address later.
6. If the name gives no address, Mapper blocks the request with the code `blocked-unresolvable-host`.

## 25.5 Operator interface

**Target form (New Reconnaissance)**

- A toggle: "Allow local and private addresses for this target only". The default is off.
- A live note under the target field: "Detected: loopback address" or "Detected: public address".
- When the operator turns the toggle on, a dialog shows three items:
  1. One sentence that names the risk.
  2. A required reason field. Mapper rejects fewer than 10 characters.
  3. A checkbox: "I have authorization to assess this host."
- When Mapper blocks a private target, the message is: "Mapper blocked this target because the address is private. Turn on local scope only if you are authorized to assess this host."

**During a session**

- A "Local scope" chip appears in the top navigation next to the target.
- The status bar shows the same chip.
- The Structure, Resources and Findings views keep the chip visible.

**Settings**

- Settings explains the switch. Settings has no global override, because the switch is per target.

## 25.6 Record

Mapper writes these values:

| Place | Values |
|---|---|
| Target | local_scope_enabled, local_scope_reason, local_scope_enabled_at |
| Session | local_scope_enabled, local_scope_reason, local_scope_record, scope_policy_version |
| Evidence | One record for each blocked request, with reason code, host and address |
| Report | Scope section, warning banner, JSON field and CSV column |

The session copies the target values when the scan starts. A later change to the target does not change an old session.

The scope record holds these fields:

- policyVersion
- input
- normalizedUrl
- host
- hostKind
- addressClass
- localScopeEnabled
- localScopeReason
- decision
- reason
- dnsValidationRequired
- warnings
- evaluatedAt

## 25.7 Report

The report adds these items to the "Assessment scope" section:

1. Local scope: enabled or not enabled.
2. Reason, as the operator wrote it.
3. Time the operator enabled the switch.
4. Address classes that Mapper contacted.
5. Blocked addresses, with the reason code for each block.
6. Policy version.

When the switch was on, the report shows this banner before the first finding:

> **Local scope was enabled for this assessment.** Mapper contacted private or loopback addresses. Results describe a host on a local or private network, not a host on the public internet.

JSON export adds a `scope` object with the same values. CSV export adds a `local_scope` column to the target row. The PDF and HTML exports show the banner at the top of the first page.

## 25.8 Policy version

Mapper stores `scopePolicyVersion` with every decision. The current version is `1.0`.

A new address range, a new rule or a new exception increases the version. Reports show the version, so a reader can see which rules applied.

## 25.9 Non-goals

The switch does not turn Mapper into a network scanner. The switch does not add:

- Port scanning.
- Service or operating system detection.
- SSH, SMB, FTP or RDP support.
- TLS grading.
- Write requests.
- Access to cloud metadata services.
- A project-wide or application-wide override.

## 25.10 Phase plan

| Phase | Deliverable | Exit test |
|---|---|---|
| 1 | Scope core: address classifier, target parser, policy evaluator, record | Unit tests pass. No network, no interface, no database. |
| 2 | Network enforcement: request guard, DNS check, redirect check, browser interception | A redirect or a DNS answer to a private address is blocked in a live test. |
| 3 | Persistence: database columns, migration, repositories, snapshot | A session keeps the switch state after a restart. |
| 4 | Interface: toggle, reason dialog, live classification, chips, warning | An operator can enable the switch and can see the warning. |
| 5 | Reporting: PDF, HTML, JSON, CSV, comparison view | A report shows the banner and the reason. |
| 6 | Hardening and test applications | The adversarial list in 25.4 all blocks. |
| 7 | Distribution and help text | Release notes and help page describe the switch. |

### Phase 1: Scope core

Deliverables:

- Address classifier for IPv4 and IPv6.
- Target parser that normalises the input, removes credentials and detects the host kind.
- Policy evaluator that returns allowed or blocked with a reason code.
- Scope record with a policy version and a timestamp.
- Unit tests for all address classes, all policy branches and the record fields.

Exit criteria:

1. Every address class in Section 25.3 returns the correct class.
2. Cloud metadata stays blocked with the switch on.
3. Private, loopback, link-local and carrier-grade NAT addresses are blocked with the switch off and allowed with the switch on.
4. A public hostname is allowed and marked as needing the DNS check.
5. A local hostname is allowed only with the switch on.
6. A record holds the policy version, the decision, the reason code and the time.

### Phase 2: Network enforcement

Deliverables:

- One request guard used by every HTTP request.
- DNS resolution before the connection, with a check of every answer.
- A connection to the checked address, so a second DNS answer cannot change the destination.
- A check of every redirect hop, with a maximum of five redirects.
- Playwright request interception for every subresource, including images, fonts and scripts.
- A per-session "trust self-signed certificate" option for local servers, recorded in the session.

Exit criteria:

1. A redirect from a public host to 127.0.0.1 is blocked and recorded.
2. A public hostname that answers with 192.168.1.10 is blocked.
3. With the switch on, the same cases work.
4. Playwright cannot load a blocked subresource.
5. A self-signed certificate works only when the operator enabled that option.

### Phase 3: Persistence

Deliverables:

- Migration that adds the target and session columns.
- Repository functions for read and write.
- A session start that copies the target values once.
- An export and import that keep the values.
- A snapshot that keeps the values.

Exit criteria:

1. The switch state survives a restart.
2. An old session keeps its values after the operator changes the target.
3. An export and import round trip keeps every value.

### Phase 4: Interface

Deliverables:

- Toggle, reason dialog and confirmation checkbox.
- Live address classification under the target field.
- Blocked-target message with a clear next step.
- Local scope chip in the top navigation and the status bar.
- Scan History column.
- Keyboard access, screen-reader labels and no meaning that depends on colour alone.

Exit criteria:

1. The switch is off for each new target.
2. Mapper refuses an empty reason.
3. The chip shows in every view of the session.
4. The blocked-target message names the address class.

### Phase 5: Reporting

Deliverables:

- Scope section in PDF and HTML exports.
- Warning banner in PDF and HTML exports.
- `scope` object in JSON export.
- `local_scope` column in CSV export.
- Scope comparison between two sessions of the same target.

Exit criteria:

1. A report of a local scan shows the switch, the reason and the banner.
2. A report of a public scan shows no banner.
3. A comparison shows a change of the switch state.

### Phase 6: Hardening and test applications

Deliverables:

- A local test application in a container on 127.0.0.1 and on a private address.
- A test DNS server that returns a private address for a public name.
- An adversarial suite for the forms in Section 25.4.
- A security review of the request guard.

Exit criteria:

1. Every hidden-address form blocks.
2. The rate limit and the size limit do not change when the switch is on.
3. No blocked request reaches the network.

### Phase 7: Distribution and help text

Deliverables:

- Help page for local assessments.
- Release note for the switch.
- First-run note that explains the default.

Exit criteria:

1. A new user can find the switch from the Help page.
2. The release note names the default and the risk.

## 25.11 Implementation status

Phase 1 is implemented in these files:

- `src/core/scope/address.ts`
- `src/core/scope/target.ts`
- `src/core/scope/policy.ts`
- `src/core/scope/index.ts`
- `test/scope.test.ts`

Phase 2 is implemented in these files:

- `src/core/net/guard.ts`
- `src/core/net/browserGuard.ts`
- `src/core/net/index.ts`
- `test/guard.test.ts`
- `test/browserGuard.test.ts`

Phase 2 covers the five enforced rules: the policy check, the DNS check of every answer, the connection to a checked address, the check of every redirect hop and the check of every browser subresource. It also provides the read-only `GET` client, a time limit, a response size limit and the per-session self-signed certificate option.

Phase 2 does not include Playwright itself. The browser guard takes a route context with the same shape as a Playwright `BrowserContext`, so it runs in the app and in a test without a browser download.

Phase 3 is implemented in these files:

- `src/core/db/migrations/0001_initial.sql`
- `src/core/db/migrations/0002_local_scope.sql`
- `src/core/db/migrate.ts`
- `src/core/db/scopeRepository.ts`
- `src/core/db/index.ts`
- `test/persistence.test.ts`

Phase 3 adds:

- Versioned migrations with one transaction for each migration.
- Target columns: switch, reason and the time the operator turned it on.
- Session columns: the copied switch values, the scope record, the policy version and the TLS verification flag.
- A database check that refuses a switch without a reason of 10 characters or more.
- A decision table for each allow and each block.
- Snapshots that keep the values as they were.
- A session-scope export and import with a format name and a version.

The tests start a real HTTP server on 127.0.0.1 and use an in-memory PGlite database, so they need no internet access. The tests run with `npm test`.

Phase 4 is implemented in these files:

- `index.html`
- `vite.config.ts`
- `electron/main.mjs`
- `src/ui/main.tsx`
- `src/ui/App.tsx`
- `src/ui/scopeForm.ts`
- `src/ui/session.ts`
- `src/ui/styles.css`
- `src/ui/components/TargetForm.tsx`
- `src/ui/components/ScopeDialog.tsx`
- `src/ui/components/ScopeChip.tsx`
- `src/ui/components/TopNav.tsx`
- `src/ui/components/StatusBar.tsx`
- `src/ui/views/SessionView.tsx`
- `src/ui/views/ScanHistory.tsx`
- `test/uiForm.test.ts`

Phase 4 adds:

- A target form with the switch off for each new target.
- A live note under the target field that names the address class.
- A dialog with the risk sentence, a required reason of 10 characters or more and the authorization checkbox.
- A blocked-target message that names the address class and gives the next step.
- A "Local scope" chip in the top navigation, in the status bar and in each session view.
- A Scan History column for the switch state, the reason and the policy version.
- Keyboard access: the dialog takes focus, Escape cancels and every control has a label. The chip and the table state the value in words, so colour is not the only signal.

Phase 4 keeps the session view in the renderer. Database persistence is wired through the renderer's PGlite layer in `src/ui/data.ts`; the following reporting phase also reads stored decisions and artifacts. The interface rules are in `src/ui/scopeForm.ts` and `src/ui/session.ts`.

The commands are `npm run dev` for the browser view, `npm run build` for the built files, `npm run typecheck` for the types and `npm run desktop` for Electron after the build.

The Electron package is installed, but its binary download failed in the build machine, so `npm run desktop` does not start here yet. Run `node node_modules/electron/install.js` where the download works, then run `npm run build` and `npm run desktop`. The browser view at 127.0.0.1:5173 shows the same interface.

Phase 5 is implemented in these files:

- `src/core/report/types.ts`
- `src/core/report/scope.ts`
- `src/core/report/html.ts`
- `src/core/report/json.ts`
- `src/core/report/csv.ts`
- `src/core/report/pdf.ts`
- `src/core/report/pdfReport.ts`
- `src/core/report/compare.ts`
- `src/core/report/index.ts`
- `src/ui/reportAdapter.ts`
- `src/ui/download.ts`
- `src/ui/views/Reports.tsx`
- `test/report.test.ts`

Phase 5 adds:

- An assessment scope section with the switch, the reason, the time, the contacted address classes, the blocked addresses with a reason code each, and the policy version.
- The warning banner at the top of the HTML and PDF report, before the first finding. A public report has no banner.
- A `scope` object in the JSON export.
- A `local_scope` column in the CSV export.
- A scope comparison of two sessions of the same target, with a row for each value and a message when the switch state changes.
- A Reports tab with a preview, six export formats, report profiles, and comparison views. Stored technology detections and reconstruction previews are not currently included in persisted report artifacts.

The PDF writer is part of Mapper, so the build needs no extra package. It uses the two standard Helvetica fonts and A4 pages. It writes ASCII text only, and it replaces a character that the standard fonts cannot show with a question mark.

The CSV writer puts a quote before a cell that starts with `=`, `+`, `-` or `@`, so a spreadsheet shows text and does not run a formula.

The decision rows in the report come from the session evidence. The interface records the scope values only, so a report from the interface states that no decision is recorded. The database wiring of the decisions arrives with the evidence phase.

Phase 6 is implemented in these files:

- `src/core/net/guard.ts` (request limit, one limiter per session)
- `test/fixtures/testApp.ts`
- `test/fixtures/dnsServer.ts`
- `test/adversarial.test.ts`
- `test/hardening.test.ts`

Phase 6 adds:

- A local test application with a known page, a big page and redirect routes. It binds to 127.0.0.1 by default and never to 0.0.0.0. A test can bind it to a private address when the machine allows it and the operator sets `MAPPER_TEST_PRIVATE=1`.
- A test DNS server on 127.0.0.1 that answers one A record for each name and NXDOMAIN for every other name, plus a resolver client that reads the answer.
- A request limit of 60 requests per minute for one session. All requests of one session share one limiter (`createRequestLimiter`). The limit is the same in both modes.
- An adversarial suite for every form in Section 25.4: IPv4 integer, hex and octal forms, a short form, a trailing dot, credentials, uppercase, whitespace, IPv6 loopback, link-local and unique local, IPv4-mapped IPv6, NAT64, carrier-grade NAT, cloud metadata in three forms, documentation, multicast, reserved and unspecified.
- A test that no blocked target opens a connection: the test app records no hit.

Exit criteria:

1. Every hidden-address form blocks. The suite covers 24 local forms and 10 forms that stay blocked in all modes.
2. The request limit and the size limit are equal with the switch on and with it off.
3. No blocked request reaches the network. The test app receives no request.

Docker is not installed on the build machine, so the test application runs as a Node process on the loopback address instead of in a container. The private-address bind is opt-in, because it opens a port on the local network.

Phase 7 is implemented in these files:

- `src/ui/helpContent.ts`
- `src/ui/views/Help.tsx`
- `src/ui/components/FirstRunNote.tsx`
- `src/ui/firstRun.ts`
- `docs/release-notes.md`
- `test/help.test.ts`

Phase 7 adds:

- A Help tab with the switch, the steps to find it, the risk, the chip and the report changes.
- A first-run note that explains the default one time. The operator can dismiss it or open the help page.
- A release note that names the default and the risk.

Exit criteria:

1. A new user can find the switch from the Help page. The first step names the New scan tab and the toggle label.
2. The release note names the default and the risk.

All seven phases of Section 25.10 are now implemented. The open items in Section 25.12 remain: a real browser test of the subresource guard and the interception of WebSocket and service worker traffic.

Follow-up work after Phase 7, completed in the same codebase:

- Scanning engine: `src/core/scan/scanPage.ts` (Node, uses the guard) and `src/ui/scanBrowser.ts` (browser, uses the scope policy and fetch). The New scan form now runs a scan and fills the Structure, Resources and Findings views.
- Database writes from the UI: `src/ui/db.ts` opens PGlite in the browser and runs the migrations. `src/ui/data.ts` saves the session, the target and every scope decision.
- Browser-level guard: `src/ui/guardedFetch.ts` wraps `fetch` and `WebSocket`. `public/guard-sw.js` is a service worker that blocks the always-blocked classes.
- Desktop shell: the Electron binary is installed and `npm run desktop` starts the app.
- Verified with a local test server on 127.0.0.1:8090 with local scope on: the scan returned status 200 and the page title. The service worker no longer blocks the app shell.

Implementation plan phases 0 to 10 are complete:

- Phase 0: shared HTML parser in `src/core/scan/parseHtml.ts`, package metadata at `0.2.0`.
- Phase 1: WebSocket and service-worker handling in `src/core/net/browserGuard.ts`, Playwright adapter in `src/core/net/playwrightAdapter.ts`.
- Phase 2: migration `0003_recon_artifacts.sql`, discovery crawler, CSS, JavaScript and manifest parsers, and the artifact repository.
- Phase 3: route hierarchy, component grouping, graph layout, accessible tree, 2D graph and 3D view.
- Phase 4: technology signatures and detection for React, Next.js, Vue and Angular.
- Phase 5: CSS association, layout model, sanitised reconstruction and ARC scoring.
- Phase 6: optional CSS-3D route view. The 2D tree stays the accessible fallback.
- Phase 7: exposure detection and redaction, saved findings and the Findings view.
- Phase 8: optional authorization header and cookie fields. Values stay in memory and never enter decisions or reports.
- Phase 9: reports read decisions and artifacts from the stored session. Snapshots compare routes and resources.
- Phase 10: electron-builder configuration, distribution scripts, Playwright provisioning note and database recovery warning.

The first real scan of a public target was `https://wikipedia.org/`. Mapper followed the redirect to `https://www.wikipedia.org/`, checked both hosts through the DNS rule with the switch off, and wrote an HTML and a JSON report. The report has no local scope banner, as Section 25.7 requires for a public session. The scan files are in `reports/`, which Git ignores.

## 25.12 Security review of the guard

Scope: the request guard (`src/core/net/guard.ts`) and the browser guard (`src/core/net/browserGuard.ts`). The review checks each way that a request can leave the scope policy.

| # | Threat | Control | State |
|---|---|---|---|
| 1 | Private address written as integer, hex, octal or short form | The URL parser normalises the text, then the classifier reads the address | Closed. Tested. |
| 2 | Address hidden in IPv6, IPv4-mapped IPv6 or NAT64 | Mapper unwraps the address before it classifies it | Closed. Tested. |
| 3 | Name with a trailing dot, uppercase letters or credentials | Parser removes the dot, lowercases the name and removes credentials | Closed. Tested. |
| 4 | Public name with a private DNS answer | Every address in the answer is checked. One private answer blocks the host | Closed. Tested with the test DNS server. |
| 5 | DNS rebinding: public answer first, private answer later | The connection uses the checked addresses only, through a pinned lookup | Closed. Tested. |
| 6 | Redirect to a private or metadata address | Every redirect hop goes through the policy again, with a limit of 5 hops | Closed. Tested. |
| 7 | Cloud metadata service | Blocked as an address literal, as a DNS answer, in IPv6 and in IPv4-mapped form, in all modes | Closed. Tested. |
| 8 | Large response or slow server | Size limit 5 MB and time limit 15 s, equal in both modes | Closed. Tested. |
| 9 | Many requests from one session | 60 requests per minute for one session, equal in both modes | Closed. Tested. |
| 10 | Self-signed certificate used to hide a target | The option needs the switch and is recorded in the session | Closed. Tested. |
| 11 | Proxy environment variable changes the destination | Mapper sets its own agent and does not read proxy variables | Closed. By code review. |
| 12 | Browser subresource bypasses the guard | The browser guard aborts a blocked route with `blockedbyclient` | Closed. Tested. |
| 13 | WebSocket or service worker connection | The browser guard closes a blocked WebSocket with code 1008 and aborts service-worker traffic | Closed. Tested. |
| 14 | DNS server gives a public answer for a private service | The policy allows the request; the name and the answer are recorded | Accepted risk. The operator must use the target list. |
| 15 | Compressed response expands after the size check | No decompression is done, so no decompression bomb is possible now | Accepted risk. Check again when a parser is added. |

Residual risks for the next phase:

1. Playwright is not installed on the build machine. The route handler is tested with a stand-in context. A real browser test is available with `MAPPER_PLAYWRIGHT=1` after Playwright is installed.
2. The system resolver is the only DNS source. Mapper checks every answer but does not use DNSSEC.
3. The test application runs without a container, because Docker is absent on the build machine.

---

# Additional Architectural Recommendations

There are three decisions I would preserve when implementation begins:

1. Keep reconstruction evidence-driven. Never let the visual engine fabricate an entire dashboard just because it recognizes a common dashboard design pattern.
2. Keep static and dynamic analysis independent. This makes Mapper more adaptable to different frameworks and rendering architectures.
3. Keep the database and artifact storage separate. PGlite should hold structured intelligence; large screenshots, bundles and resource snapshots should live in managed local storage.

One further consideration: I would make the first release deliberately good at analysing React, Next.js, Vue and Angular applications before expanding framework coverage. That provides a measurable development target without pretending that all web architectures can be reconstructed equally well.
