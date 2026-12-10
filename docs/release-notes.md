# Mapper release notes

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
