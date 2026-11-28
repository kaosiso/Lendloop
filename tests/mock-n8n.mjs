// A stand-in for the n8n "Request notification" webhook, for testing without Docker.
// Verifies signatures exactly like the n8n Code node does.
//   LENDLOOP_OUTBOUND_SECRET=... node tests/mock-n8n.mjs [port] [--fail]
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 5679);
const alwaysFail = process.argv.includes("--fail");
const secret = process.env.LENDLOOP_OUTBOUND_SECRET ?? "local-test-outbound-secret";

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const ts = Number(req.headers["x-lendloop-timestamp"]);
    const sig = String(req.headers["x-lendloop-signature"] ?? "");
    const expected = createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
    const fresh = Math.abs(Date.now() / 1000 - ts) <= 300;
    const valid = fresh && sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    console.log(JSON.stringify({ valid, fresh, body: raw ? JSON.parse(raw) : null }));
    if (!valid) return res.writeHead(401).end('{"ok":false}');
    if (alwaysFail) return res.writeHead(500).end('{"ok":false,"error":"simulated outage"}');
    res.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}');
  });
}).listen(port, () => console.log(`mock n8n listening on ${port}`));
