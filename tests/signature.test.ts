// Run: node --test tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SKEW_SECONDS, sign, verify } from "../convex/lib/signature.ts";

const secret = "test-secret";
const body = JSON.stringify({ loanId: "abc", date: "2026-11-28", status: "sent" });
const now = 1_800_000_000;

test("accepts a fresh, correctly signed request", async () => {
  const sig = await sign(secret, body, now);
  assert.deepEqual(await verify(secret, body, String(now), sig, now), { ok: true });
});

test("rejects a tampered body", async () => {
  const sig = await sign(secret, body, now);
  const r = await verify(secret, body.replace("sent", "failed"), String(now), sig, now);
  assert.equal(r.ok, false);
});

test("rejects the wrong secret", async () => {
  const sig = await sign("other-secret", body, now);
  assert.equal((await verify(secret, body, String(now), sig, now)).ok, false);
});

test("rejects replays outside the time window", async () => {
  const old = now - MAX_SKEW_SECONDS - 1;
  const sig = await sign(secret, body, old);
  assert.equal((await verify(secret, body, String(old), sig, now)).ok, false);
});

test("rejects missing headers and an unset server secret", async () => {
  assert.equal((await verify(secret, body, null, null, now)).ok, false);
  const sig = await sign(secret, body, now);
  assert.equal((await verify("", body, String(now), sig, now)).ok, false);
});

test("matches a known HMAC-SHA256 vector (same as n8n's crypto module)", async () => {
  const { createHmac } = await import("node:crypto");
  const expected = createHmac("sha256", secret).update(`${now}.${body}`).digest("hex");
  assert.equal(await sign(secret, body, now), expected);
});
