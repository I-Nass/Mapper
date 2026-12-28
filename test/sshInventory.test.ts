import test from "node:test";
import assert from "node:assert/strict";
import { validateSshInventoryRequest } from "../src/core/server/sshInventory.ts";

test("SSH inventory requires explicit authorization and a valid single host", () => {
  assert.throws(() => validateSshInventoryRequest({ host: "server.example.test", username: "mapper", authorized: false }), /authorized/);
  assert.throws(() => validateSshInventoryRequest({ host: "https://server.example.test/path", username: "mapper", authorized: true }), /hostname or IP/);
  assert.throws(() => validateSshInventoryRequest({ host: "server.example.test; id", username: "mapper", authorized: true }), /hostname or IP/);
  assert.throws(() => validateSshInventoryRequest({ host: "server.example.test", username: "bad user", authorized: true }), /username/);
  assert.deepEqual(validateSshInventoryRequest({ host: "server.example.test", port: 2222, username: "mapper", authorized: true }), {
    host: "server.example.test", port: 2222, username: "mapper", privateKeyPath: undefined, authorized: true,
  });
});
