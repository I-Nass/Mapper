import test from "node:test";
import assert from "node:assert/strict";

import { parseJs } from "../src/core/discovery/parseJs.ts";

test("parseJs finds routes, identifiers, framework hints and source maps", () => {
  const js = `
    import React from "react";
    const routes = ["/settings", "/users/profile"];
    function UserCard() { return null; }
    class AdminPanel {}
    //# sourceMappingURL=/static/app.js.map
  `;

  const result = parseJs(js);

  assert.ok(result.routeLikeStrings.includes("/settings"));
  assert.ok(result.routeLikeStrings.includes("/users/profile"));
  assert.ok(result.identifiers.includes("routes"));
  assert.ok(result.identifiers.includes("UserCard"));
  assert.ok(result.identifiers.includes("AdminPanel"));
  assert.ok(result.frameworkHints.includes("React"));
  assert.equal(result.sourceMappingUrl, "/static/app.js.map");
});
