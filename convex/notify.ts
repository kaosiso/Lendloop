"use node";
// Runs in the Node runtime only for fetch-with-timeout ergonomics; signing uses Web Crypto.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/signature";

const MAX_ATTEMPTS = 5;

// Sends a loan status change to the n8n "request notification" webhook.
// Retries with exponential backoff (15s, 30s, 60s, 120s); every attempt is recorded on the loan,
// so failures are visible in the app instead of disappearing.
export const sendLoanEvent = internalAction({
  args: { loanId: v.id("loans"), idempotencyKey: v.string(), attempt: v.number() },
  handler: async (ctx, { loanId, idempotencyKey, attempt }) => {
    const existing = await ctx.runQuery(internal.automation.getEvent, { idempotencyKey });
    if (existing?.status === "sent") return; // already delivered; a duplicate schedule is a no-op

    const record = (status: "sent" | "failed" | "retrying", detail?: string) =>
      ctx.runMutation(internal.automation.recordEvent, {
        loanId,
        kind: "request_notification",
        idempotencyKey,
        status,
        attempts: attempt,
        detail,
      });

    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.WEBHOOK_SECRET_OUTBOUND;
    if (!url || !secret) {
      await record("failed", "N8N_REQUEST_WEBHOOK_URL or WEBHOOK_SECRET_OUTBOUND is not set");
      return;
    }

    const payload = await ctx.runQuery(internal.automation.loanEventPayload, { loanId });
    if (!payload) return;
    const body = JSON.stringify({ event: "loan.status_changed", idempotencyKey, ...payload });
    const timestamp = Math.floor(Date.now() / 1000);

    let error: string | null = null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TIMESTAMP_HEADER]: String(timestamp),
          [SIGNATURE_HEADER]: await sign(secret, body, timestamp),
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) error = `n8n responded ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    if (!error) {
      await record("sent");
      return;
    }
    if (attempt < MAX_ATTEMPTS) {
      await record("retrying", error);
      await ctx.scheduler.runAfter(15_000 * 2 ** (attempt - 1), internal.notify.sendLoanEvent, {
        loanId,
        idempotencyKey,
        attempt: attempt + 1,
      });
    } else {
      await record("failed", `${error} (gave up after ${MAX_ATTEMPTS} attempts)`);
    }
  },
});
