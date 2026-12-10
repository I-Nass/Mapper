/**
 * Phase 7 help and first-run tests (Section 25.10).
 *
 * The help page must lead a new user to the switch. The first-run note must
 * show once. The release note must name the default and the risk.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import {
  FIRST_RUN_NOTE,
  HELP_INTRO,
  HELP_SECTIONS,
  RELEASE_NOTE_SUMMARY,
} from "../src/ui/helpContent.ts";
import { markFirstRunSeen, shouldShowFirstRunNote } from "../src/ui/firstRun.ts";
import { AUTHORIZATION_LABEL, MIN_REASON_LENGTH, TOGGLE_LABEL } from "../src/ui/scopeForm.ts";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

test("the help page leads to the switch", () => {
  const allText = [
    HELP_INTRO,
    ...HELP_SECTIONS.flatMap((section) => [section.title, ...section.paragraphs, ...(section.steps ?? [])]),
  ].join("\n");

  assert.ok(allText.includes(TOGGLE_LABEL));
  assert.ok(allText.includes(AUTHORIZATION_LABEL));
  assert.ok(allText.includes(String(MIN_REASON_LENGTH)));
  assert.ok(allText.includes("New scan"));

  const findSwitch = HELP_SECTIONS.find((section) => section.title === "How to find the switch");
  assert.ok(findSwitch !== undefined);
  assert.ok((findSwitch?.steps ?? []).some((step) => step.includes("New scan")));
  assert.ok((findSwitch?.steps ?? []).some((step) => step.includes(TOGGLE_LABEL)));
});

test("the help page says the default is off and applies to one target", () => {
  const whatItDoes = HELP_SECTIONS.find((section) => section.title === "What the switch does");
  const text = (whatItDoes?.paragraphs ?? []).join(" ");

  assert.match(text, /off for each new target/);
  assert.match(text, /one target only/);
  assert.match(text, /no global override/);
  assert.match(text, /stay blocked in every mode/);
});

test("the first-run note explains the default", () => {
  assert.match(FIRST_RUN_NOTE, /by default/);
  assert.match(FIRST_RUN_NOTE, /local network/);
  assert.match(FIRST_RUN_NOTE, /written authorization/);
});

test("the first-run note shows one time", () => {
  const storage = memoryStorage();

  assert.equal(shouldShowFirstRunNote(storage), true);
  markFirstRunSeen(storage);
  assert.equal(shouldShowFirstRunNote(storage), false);
  assert.equal(shouldShowFirstRunNote(memoryStorage({ "mapper.firstRunSeen": "1" })), false);
  assert.equal(shouldShowFirstRunNote(null), true, "no storage means the note is safe to show");
});

test("the release note names the default and the risk", async () => {
  const notes = await readFile(new URL("../docs/release-notes.md", import.meta.url), "utf8");

  assert.match(notes, /0177|0\.1\.0/);
  assert.match(notes, /off for each new target/);
  assert.match(notes, /default/i);
  assert.match(notes, /risk/i);
  assert.match(notes, /written authorization/);
  assert.match(notes, /Cloud metadata/);
  assert.match(notes, /banner/);

  assert.ok(RELEASE_NOTE_SUMMARY.some((item) => item.includes("off by default")));
});
