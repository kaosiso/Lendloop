// HMAC-SHA256 request signing shared by Convex and documented for n8n.
//
// signature = hex(HMAC_SHA256(secret, `${timestamp}.${body}`))
// Headers:   X-LendLoop-Timestamp: <unix seconds>
//            X-LendLoop-Signature: <hex signature>
//
// The timestamp is part of the signed string and must be within MAX_SKEW_SECONDS of "now",
// which blocks replaying an old, validly signed request.

export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sign(secret: string, body: string, timestamp: number) {
  return hmacHex(secret, `${timestamp}.${body}`);
}

// Constant-time comparison so response timing doesn't leak how much of a guess matched.
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verify(
  secret: string,
  body: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!secret) return { ok: false, reason: "server secret not configured" };
  if (!timestampHeader || !signatureHeader) return { ok: false, reason: "missing signature headers" };
  const ts = Number(timestampHeader);
  if (!Number.isInteger(ts)) return { ok: false, reason: "bad timestamp" };
  if (Math.abs(nowSeconds - ts) > MAX_SKEW_SECONDS) return { ok: false, reason: "timestamp outside allowed window" };
  const expected = await sign(secret, body, ts);
  return timingSafeEqual(expected, signatureHeader.toLowerCase())
    ? { ok: true }
    : { ok: false, reason: "signature mismatch" };
}
