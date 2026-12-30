import test from "node:test";
import assert from "node:assert/strict";
import {
  createIdempotencyStore,
  filterTraces,
  hasPrototypePollutionKey
} from "../src/engine.mjs";
import handler from "../api/index.mjs";

function createMockRes() {
  const headers = {};
  let body = "";
  return {
    statusCode: 200,
    headers,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(chunk = "") { body += chunk; },
    get json() { return JSON.parse(body); }
  };
}

test("filterTraces returns all runs by default and filters DOM_DRIFT accurately", () => {
  const all = filterTraces("ALL");
  assert.equal(all.items.length, 4);
  assert.equal(all.metrics.pmIntegrations, 6);

  const drift = filterTraces("DOM_DRIFT");
  assert.equal(drift.items.length, 2);
  assert.ok(drift.items.every((t) => t.category === "DOM_DRIFT"));
});

test("idempotency store acquires lock on first dispatch and blocks duplicate retry with 409", () => {
  const store = createIdempotencyStore();
  const key = "idem_appfolio_mv88412_duke_elec_20261001";

  const first = store.dispatch(key);
  assert.equal(first.status, 202);
  assert.equal(first.state, "LOCKED");

  const retry = store.dispatch(key);
  assert.equal(retry.status, 409);
  assert.equal(retry.state, "BLOCKED_DUPLICATE");
  assert.equal(retry.blockedRetries, 1);

  const reset = store.reset(key);
  assert.equal(reset.state, "IDLE");
});

test("idempotency store rejects malformed keys", () => {
  const store = createIdempotencyStore();
  assert.throws(() => store.dispatch("bad key!"), /Invalid idempotency key/);
});

test("hasPrototypePollutionKey blocks __proto__ and constructor payloads", () => {
  const malicious = JSON.parse('{"key":"idem_valid_12345","__proto__":{"admin":true}}');
  assert.equal(hasPrototypePollutionKey(malicious), true);
  assert.equal(hasPrototypePollutionKey({ key: "idem_valid_12345" }), false);
});

test("API handler enforces security headers and rejects prototype pollution on POST", async () => {
  const res = createMockRes();
  const malicious = JSON.parse('{"key":"idem_valid_12345","__proto__":{"admin":true}}');
  await handler(
    { method: "POST", url: "/api/idempotency/dispatch", headers: {}, body: malicious, socket: { remoteAddress: "127.0.0.1" } },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.headers["x-frame-options"], "DENY");
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.ok(res.headers["strict-transport-security"]);
});
