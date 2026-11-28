// End-to-end check of the endpoints n8n calls. Needs a running backend with demo data:
//   npx convex dev            (in another terminal)
//   npx convex run seed:demo
//   CONVEX_SITE_URL=... WEBHOOK_SECRET_INBOUND=... node --test tests/http-endpoints.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { sign } from "../convex/lib/signature.ts";

const SITE = process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211";
const SECRET = process.env.WEBHOOK_SECRET_INBOUND ?? "local-test-inbound-secret";

async function signedFetch(path: string, method: "GET" | "POST", body = "", ts = Math.floor(Date.now() / 1000), secret = SECRET) {
  return fetch(SITE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-LendLoop-Timestamp": String(ts),
      "X-LendLoop-Signature": await sign(secret, body, ts),
    },
    body: method === "POST" ? body : undefined,
  });
}

test("unsigned and wrongly signed requests are rejected", async () => {
  assert.equal((await fetch(SITE + "/n8n/overdue-loans")).status, 401);
  assert.equal((await signedFetch("/n8n/overdue-loans", "GET", "", undefined, "wrong-secret")).status, 401);
  const stale = Math.floor(Date.now() / 1000) - 3600;
  assert.equal((await signedFetch("/n8n/overdue-loans", "GET", "", stale)).status, 401);
});

test("overdue endpoint returns minimal data, and reminder write-back is idempotent", async () => {
  const res = await signedFetch("/n8n/overdue-loans", "GET");
  assert.equal(res.status, 200);
  const { date, loans } = await res.json();
  assert.ok(loans.length >= 1, "seeded overdue loan should be listed");
  const loan = loans[0];
  // Data minimization: only what a reminder needs.
  assert.deepEqual(Object.keys(loan).sort(), ["borrower", "dueDate", "loanId", "toolName"]);
  assert.deepEqual(Object.keys(loan.borrower).sort(), ["email", "firstName"]);

  const body = JSON.stringify({ loanId: loan.loanId, date, status: "sent" });
  const first = await (await signedFetch("/n8n/reminder-status", "POST", body)).json();
  const second = await (await signedFetch("/n8n/reminder-status", "POST", body)).json();
  assert.deepEqual(first, { ok: true, duplicate: false });
  assert.deepEqual(second, { ok: true, duplicate: true });

  // Already reminded today, so a re-run of the daily workflow skips it.
  const again = await (await signedFetch("/n8n/overdue-loans", "GET")).json();
  assert.ok(!again.loans.some((l: { loanId: string }) => l.loanId === loan.loanId));
});

test("write-back validates its input", async () => {
  const bad = JSON.stringify({ loanId: "nope", date: "2026-02-30", status: "sent" });
  assert.equal((await signedFetch("/n8n/reminder-status", "POST", bad)).status, 400);
  const unknown = JSON.stringify({ loanId: "not-a-real-id", date: "2026-11-28", status: "sent" });
  assert.equal((await signedFetch("/n8n/reminder-status", "POST", unknown)).status, 404);
});
