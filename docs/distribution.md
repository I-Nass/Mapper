# Mapper distribution

## Build

1. Install the build dependency: `npm install`.
2. Build the renderer: `npm run build`.
3. Windows: `npm run dist:win`. The output goes to `release/`.
4. Linux: `npm run dist:linux`. The output goes to `release/`.

The Windows build makes a portable file and an NSIS installer. The Linux build
makes an AppImage, a DEB package and an RPM package.

## Playwright

The desktop app can run without Playwright. Browser rendering needs the package
and its browser binary.

1. Install the package in the build environment.
2. Run `npm run playwright:install` to install the browser.
3. Set `MAPPER_PLAYWRIGHT=1` to run the real browser guard test.

If the machine is offline, skip these steps. Mapper then reports that Playwright
is not installed.

## Database recovery

`openDatabaseWithRecovery` tries the normal open first. When the data folder
cannot be opened, it returns a warning and no database. Keep the old folder for
salvage. Do not delete it. Start a new folder only after the operator agrees.

## Security

Before a release, run `npm test` and `npx tsc --noEmit`. Check the threat table in
section 25.12 of `MAPPER_SPECIFICATION.md`. No row may stay Open.
