import test from "node:test";
import assert from "node:assert/strict";
import { resolveMode, canTradeLive } from "../lib/mode";

test("trading is paper unless the environment says otherwise", () => {
  assert.equal(resolveMode(undefined), "paper");
  assert.equal(resolveMode(""), "paper");
  assert.equal(resolveMode("LIVE"), "live");
  assert.equal(resolveMode("live "), "live");
  assert.equal(resolveMode("true"), "paper");
  assert.equal(resolveMode("production"), "paper");
});

test("live mode without a keypair cannot sign anything", () => {
  assert.equal(canTradeLive("live", undefined), false);
  assert.equal(canTradeLive("live", "   "), false);
  assert.equal(canTradeLive("paper", "secret"), false);
  assert.equal(canTradeLive("live", "secret"), true);
});
