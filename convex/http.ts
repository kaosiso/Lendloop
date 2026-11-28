import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { isValidDate, todayUtc } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/signature";

// Endpoints called by n8n. Every request must carry a fresh HMAC signature made with
// WEBHOOK_SECRET_INBOUND (a different secret from the one Convex uses to call n8n).

const http = httpRouter();

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

async function checkSignature(req: Request, body: string) {
  return verify(
    process.env.WEBHOOK_SECRET_INBOUND ?? "",
    body,
    req.headers.get(TIMESTAMP_HEADER),
    req.headers.get(SIGNATURE_HEADER),
  );
}

http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    const check = await checkSignature(req, "");
    if (!check.ok) return json(401, { error: check.reason });
    const today = todayUtc();
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json(200, { date: today, loans });
  }),
});

http.route({
  path: "/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const body = await req.text();
    const check = await checkSignature(req, body);
    if (!check.ok) return json(401, { error: check.reason });

    let data: { loanId?: unknown; date?: unknown; status?: unknown; detail?: unknown };
    try {
      data = JSON.parse(body);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    const { loanId, date, status, detail } = data;
    if (typeof loanId !== "string" || typeof date !== "string" || !isValidDate(date)) {
      return json(400, { error: "loanId and date (YYYY-MM-DD) are required" });
    }
    if (status !== "sent" && status !== "failed") return json(400, { error: "status must be sent or failed" });

    const result = await ctx.runMutation(internal.automation.recordReminder, {
      loanId,
      date,
      status,
      detail: typeof detail === "string" ? detail.slice(0, 300) : undefined,
    });
    return result.ok ? json(200, result) : json(404, result);
  }),
});

export default http;
