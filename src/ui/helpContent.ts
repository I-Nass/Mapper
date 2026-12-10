/**
 * Help text (Section 25.10, Phase 7).
 *
 * The help page and the tests read the same text, so the page cannot drift
 * away from the switch.
 */

import { AUTHORIZATION_LABEL, MIN_REASON_LENGTH, TOGGLE_LABEL } from "./scopeForm.ts";

export interface HelpSection {
  title: string;
  paragraphs: string[];
  steps?: string[];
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

export const HELP_TAB_LABEL = "Local scope help";
