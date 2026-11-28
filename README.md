# LendLoop

**Borrow what you need. Lend what you don't.**

A neighborhood tool-lending board: neighbors list tools, request to borrow them for a date range, approve or decline requests, and get automated notifications and overdue reminders through n8n.

**Stack:** Next.js 16 (App Router) · Clerk (auth) · Convex (data + backend logic) · n8n (automation) · TypeScript

---

## Architecture

```
Browser (Next.js + Clerk) ──queries/mutations──▶ Convex
                                                  │  every loan status change schedules an action
                                                  ▼
                                    notify.sendLoanEvent ──HMAC-signed POST──▶ n8n "Request notification"
                                                                                   verify signature → build message → notify

n8n "Overdue reminders" (daily) ──signed GET──▶ Convex /n8n/overdue-loans
                                 send reminder per loan
                                 ──signed POST──▶ Convex /n8n/reminder-status   (idempotent write-back)

Any n8n failure ──▶ n8n "Error handler" workflow
```

| Folder | What's there |
|---|---|
| `convex/schema.ts` | `users`, `tools`, `loans`, `automationEvents` |
| `convex/lib/auth.ts` | `requireUser` / `requireAdmin`: every permission check lives server-side |
| `convex/tools.ts`, `convex/loans.ts`, `convex/users.ts` | App logic |
| `convex/notify.ts` | Signed webhook to n8n, with retries and exponential backoff |
| `convex/http.ts`, `convex/automation.ts` | Endpoints n8n calls, and the idempotent write-back |
| `convex/lib/signature.ts` | HMAC-SHA256 signing and verification |
| `src/app/` | Public page (`/`), dashboard (`/app`), admin (`/admin`) |
| `n8n/workflows/` | Exported workflow JSON (no secrets inside) |
| `tests/` | Signature unit tests, endpoint end-to-end tests, mock n8n receiver |

### Roles

| | user | admin |
|---|---|---|
| Create / edit / delete **own** listings | ✅ | ✅ |
| Request, cancel own requests | ✅ | ✅ |
| Approve / decline / mark returned, on **own** tools only | ✅ | ✅ |
| Remove **any** listing | | ✅ |
| View **all** loans | | ✅ |
| Mark a lender as "Trusted Lender" | | ✅ |

Rules are enforced inside Convex functions (`requireUser`, `requireAdmin`, and owner/borrower checks on every mutation). The UI hides actions a user can't take, but calling a mutation directly from the browser console still gets rejected. Admins are listed in the `ADMIN_EMAILS` Convex environment variable and applied on sign-in, so the client can never grant itself a role.

---

## Local setup

**Prerequisites:** Node 20+, a free [Clerk](https://clerk.com) account, a free [Convex](https://convex.dev) account, Docker (for n8n).

### 1. App and Convex

```bash
npm install
npx convex dev --configure new --dev-deployment local   # Convex runs on your machine, next to n8n
```

Running Convex locally lets it call n8n at `localhost:5678` directly, so the whole system runs on one machine with no tunnel. `npx convex dev` writes `NEXT_PUBLIC_CONVEX_URL` (port 3212) and the HTTP actions URL (port 3213) to `.env.local`. Keep it running in its own terminal.

### 2. Clerk

1. Create a Clerk application and enable the **Convex** integration (or create a JWT template named `convex`).
2. Add to `.env.local`: `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`.
3. Set Convex variables:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com
```

### 3. Secrets for the n8n integration

Two different secrets, one per direction, so a leak in one direction doesn't compromise the other:

```bash
npx convex env set WEBHOOK_SECRET_OUTBOUND "$(openssl rand -hex 32)"   # Convex -> n8n
npx convex env set WEBHOOK_SECRET_INBOUND  "$(openssl rand -hex 32)"   # n8n -> Convex
npx convex env set N8N_REQUEST_WEBHOOK_URL http://localhost:5678/webhook/lendloop-request
```

### 4. n8n

```bash
cp .env.n8n.example .env.n8n     # paste the same two secrets and your Convex site URL
docker compose up -d
docker compose exec n8n n8n import:workflow --separate --input=/workflows
```

Activate the two main workflows (or toggle them on at http://localhost:5678):

```bash
docker compose exec n8n n8n update:workflow --id=LLrequestNotify1 --active=true
docker compose exec n8n n8n update:workflow --id=LLoverdueRemind1 --active=true
docker compose restart n8n
```

Both use **LendLoop – Error handler** as their error workflow. To run the reminder job now instead of waiting for 08:00, use **Run now (manual)** in the n8n editor, or:

```bash
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id LLoverdueRemind1
```

For a local Convex backend, set `LENDLOOP_CONVEX_SITE_URL=http://host.docker.internal:3213` in `.env.n8n`.

> A Convex **cloud** deployment can't reach `localhost`. Either run Convex locally (`npx convex dev --local`) or expose n8n with a tunnel (or n8n Cloud) and use that URL for `N8N_REQUEST_WEBHOOK_URL`.

### 5. Run

```bash
npm run dev               # http://localhost:3000
npx convex run seed:demo  # optional: demo users, tools and one overdue loan
```

### Testing both roles

Admins come from the `ADMIN_EMAILS` Convex variable, so you choose who is admin on your own deployment:

1. `npx convex env set ADMIN_EMAILS you@example.com`, then sign in with that email. You'll see an **Admin** link.
2. In an incognito window, sign up as a second user. In a Clerk **development** instance, any email containing `+clerk_test` (e.g. `you+clerk_test@example.com`) accepts the verification code `424242`, so no real inbox is needed.
3. As the second user, request to borrow one of your tools. As the admin, approve it, mark it returned, and check the Admin page (all loans, remove listing, Trusted Lender).
4. To confirm roles are enforced server-side: as the second user, open `/admin`. The page refuses, and calling an admin mutation from the browser console returns "Admins only".

Role changes apply on the next sign-in.

### Tests

```bash
npm test                                        # HMAC signing and verification
npm run test:e2e                                # n8n endpoints against a running backend with seed:demo data
LENDLOOP_OUTBOUND_SECRET=... node tests/mock-n8n.mjs 5679    # stand-in for n8n's webhook
```

---

## Environment variables

| Where | Name | Purpose |
|---|---|---|
| `.env.local` | `NEXT_PUBLIC_CONVEX_URL` | Convex client URL (written by `npx convex dev`) |
| `.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk |
| Convex | `CLERK_JWT_ISSUER_DOMAIN` | Lets Convex verify Clerk tokens |
| Convex | `ADMIN_EMAILS` | Comma-separated admin emails |
| Convex | `WEBHOOK_SECRET_OUTBOUND` | Signs Convex → n8n webhooks |
| Convex | `WEBHOOK_SECRET_INBOUND` | Verifies n8n → Convex requests |
| Convex | `N8N_REQUEST_WEBHOOK_URL` | n8n "Request notification" webhook URL |
| `.env.n8n` | `LENDLOOP_OUTBOUND_SECRET` | Same value as `WEBHOOK_SECRET_OUTBOUND` |
| `.env.n8n` | `LENDLOOP_INBOUND_SECRET` | Same value as `WEBHOOK_SECRET_INBOUND` |
| `.env.n8n` | `LENDLOOP_CONVEX_SITE_URL` | Convex HTTP actions URL (`*.convex.site`) |

No secret appears in code or in the exported workflow JSON. The workflows read them from environment variables at runtime.

---

## Security and data-minimization decisions

**Authorization on the server.** Every query and mutation calls `requireUser` or `requireAdmin`, then checks ownership (only the owner approves, declines or marks returned; only the borrower cancels). Roles live in the database and are set from a server-side env var.

**Signed webhooks in both directions.** `signature = hex(HMAC-SHA256(secret, "<timestamp>.<raw body>"))`, sent in `X-LendLoop-Timestamp` and `X-LendLoop-Signature`.
- The timestamp is part of the signed string, and requests older than 5 minutes are rejected, which blocks replay attacks.
- Comparison is constant-time.
- n8n verifies the **raw** body, not a re-serialized one.
- Each direction has its own secret.

**Idempotency.** Every automation event has a deterministic key: `request_notification:<loanId>:<status>` or `overdue_reminder:<loanId>:<date>`. Convex upserts by that key, so a retry updates the same record. An already-delivered notification is skipped, and a reminder write-back for the same loan and day returns `duplicate: true` without creating a second row. The overdue endpoint also leaves out loans already reminded today, so re-running the daily workflow doesn't double-send.

**Failures are visible.**
- Convex retries webhook delivery up to 5 times with exponential backoff (15s → 2 min), recording `retrying` or `failed` with the reason on the loan.
- n8n HTTP nodes retry 3 times.
- A reminder that can't be sent is written back as `failed`, so it shows in the app.
- Any workflow error goes to the Error handler workflow.
- The last automation result shows on each loan ("Reminder sent 2 days ago").

**Data minimization.**
- The public page shows only tool name and category: no owners, descriptions or availability.
- Webhook payloads carry only what a message needs: recipient email and first name, tool name, dates and status. No user IDs, roles or other members' emails.
- The overdue endpoint returns `loanId`, `dueDate`, `toolName` and borrower email and first name. This is asserted in `tests/http-endpoints.test.ts`.
- n8n's verify step drops everything else before building the message.

**Input validation.** Lengths, categories, conditions and dates are validated in Convex. Loans can't start in the past, can't exceed 30 days, and can't overlap an approved loan; approval re-checks overlap. Deleting a listing is a soft delete that cancels its pending requests.

---

## What I'd change for production

- **Real notification channels:** replace the mock Code nodes with an email provider (SES, Postmark) or Slack, using n8n credentials. Add unsubscribe preferences per user.
- **Hosting:** Convex cloud (production deployment) plus Vercel for Next.js. n8n self-hosted on AWS (ECS Fargate with Postgres on RDS instead of SQLite, in queue mode with workers), behind HTTPS.
- **Secrets:** AWS Secrets Manager (or Doppler) with rotation. Support two active HMAC secrets during rotation.
- **Stronger replay protection:** store recent signature nonces for the 5-minute window, so even a fresh request can't be replayed twice.
- **Observability:** Sentry for the Next.js app and Convex, Datadog or CloudWatch for n8n. Alert from the Error handler workflow to an on-call channel. A dashboard for automation failure rates.
- **Audit log:** an append-only table of admin actions (removals, Trusted Lender changes).
- **Rate limiting** on borrow requests and the public endpoints. CAPTCHA on sign-up if spam appears.
- **Tests:** Convex function tests with `convex-test` for every permission rule, Playwright tests for the main flows, and CI on every pull request.
- **Time zones:** due dates are UTC dates today. Store each user's time zone and send reminders in local morning hours.
