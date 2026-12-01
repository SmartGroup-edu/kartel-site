/**
 * bus 184 B2 — the Mac relay's way in: https://kartel.org.uk/api/relay/v1/{items,decisions,heartbeat} (the relay's
 * `base` is https://kartel.org.uk/api). The same path every other site → Family OS call takes (Vercel → Cloudflare
 * tunnel + Access → app-01): this route adds the site's own signature (actor "relay:mac") and the Access service token,
 * and passes the body BYTE FOR BYTE with the relay's X-Relay-Ts / -Nonce / -Sig, which only Family OS can check — the
 * relay key is not on the site. No session, no cookie: the relay is a machine; its key is its credential.
 * Dormant (404) unless PULT_ENABLED=on and Family OS is configured. Small bodies only; never cached; nothing logged.
 */
import { familyEnv } from "@/app/lib/family-env";
import { osEnabled } from "@/app/lib/family-os";
import { signMediaRequest } from "@/app/lib/media-signature.mjs";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff" };
const json = (status: number, body: unknown) => Response.json(body, { status, headers });
const MAX_BODY = 8 * 1024;
const OPS = { items: "POST", decisions: "GET", heartbeat: "POST" } as const;

async function relay(req: Request, op: string, method: "GET" | "POST") {
  if (!familyEnv.pultOn() || !osEnabled()) return json(404, { error: "not_found" });
  if (OPS[op as keyof typeof OPS] !== method) return json(op in OPS ? 405 : 404, { error: op in OPS ? "method" : "not_found" });
  const ts = req.headers.get("x-relay-ts") ?? "", nonce = req.headers.get("x-relay-nonce") ?? "", sig = req.headers.get("x-relay-sig") ?? "";
  if (!/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) return json(401, { error: "unauthorized" });
  const raw = method === "POST" ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array(0);
  if (raw.length > MAX_BODY) return json(413, { error: "too_large" });
  const since = new URL(req.url).searchParams.get("since");
  const path = `/relay/v1/${op}${op === "decisions" && since && /^[0-9T:.+Z-]{10,40}$/.test(since) ? `?since=${encodeURIComponent(since)}` : ""}`;
  const h = await signMediaRequest({ secret: process.env.FAMILY_OS_SECRET!, method, path, actor: "relay:mac", body: raw });
  const id = process.env.FAMILY_OS_ACCESS_CLIENT_ID, secret = process.env.FAMILY_OS_ACCESS_CLIENT_SECRET;
  try {
    const r = await fetch(new URL(path, process.env.FAMILY_OS_URL), {
      method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000), body: method === "POST" ? raw : undefined,
      headers: { ...h, "x-relay-ts": ts, "x-relay-nonce": nonce, "x-relay-sig": sig, ...(method === "POST" ? { "content-type": "application/json" } : {}),
        ...(id && secret ? { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret } : {}) },
    });
    return json(r.status, await r.json().catch(() => ({})));
  } catch { return json(503, { error: "unavailable" }); }
}

export async function GET(req: Request, { params }: { params: Promise<{ op: string }> }) { return relay(req, (await params).op, "GET"); }
export async function POST(req: Request, { params }: { params: Promise<{ op: string }> }) { return relay(req, (await params).op, "POST"); }
