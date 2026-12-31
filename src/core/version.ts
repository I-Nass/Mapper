/**
 * Single source of truth for the application version.
 *
 * Vite injects `__APP_VERSION__` from package.json at build time; Node tests
 * and CLI scripts fall back to the fallback string below.
 */

declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ === "string" && __APP_VERSION__.length > 0 ? __APP_VERSION__ : "0.6.0";

export const APP_TAG: string = `v${APP_VERSION}`;
