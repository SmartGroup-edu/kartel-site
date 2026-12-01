/**
 * bus 184 B3 «Пульт R0» — the decision buttons. POST only, R0 only, the site's own Origin, JSON:
 *   items/:id/stepup { decision }            → the service's passkey options for THIS item and decision; the challenge id
 *                                              is bound to this browser (the passkey cookie, C2) and never shown to the page;
 *   items/:id/decide { decision, response }  → the bound challenge is taken (single use) and sent with the assertion; the
 *                                              service verifies the signature and only then appends the decision;
 *   items/:id/later                          → «Позже»: no step-up.
 * The site lets a Family owner through (the Пульт menu item is theirs only); the service decides who R0 is
 * (PULT_R0_EMAIL) and answers 403 to anyone else. Dormant unless PULT_ENABLED=on.
 */
import { familyGateDecision, isFamilyAdmin } from "@/app/lib/family-gate";
import { familyEnv } from "@/app/lib/family-env";
import { osCall, osEnabled, osActor, withSat } from "@/app/lib/family-os";
import { destroySession } from "@/app/lib/family-auth";
import { bindChallenge, takeChallenge } from "@/app/lib/family-passkeys";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff" };
const json = (status: number, body: unknown) => Response.json(body, { status, headers });
const ITEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export async function POST(req: Request, { params }: { params: Promise<{ op: string[] }> }) {
  if (!familyEnv.gateOn() || !osEnabled() || !familyEnv.pultOn()) return json(404, { error: "not_found" });
  const { decision, session } = await familyGateDecision();
  if (decision !== "allow" || !session) return json(401, { error: "unauthorized" });
  if (!isFamilyAdmin(session.cpifSubjectId)) return json(403, { error: "forbidden" });
  if (req.headers.get("origin") !== familyEnv.siteOrigin()) return json(403, { error: "bad_origin" });
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return json(415, { error: "json_only" });
  const op = (await params).op;
  if (op.length !== 3 || op[0] !== "items" || !ITEM.test(op[1]) || !["stepup", "decide", "later"].includes(op[2])) return json(404, { error: "not_found" });
  const text = await req.text();
  if (text.length > 16 * 1024) return json(413, { error: "too_large" });
  let b: Record<string, unknown> = {};
  try { b = text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { return json(400, { error: "bad_json" }); }
  const choice = b.decision === "approve" || b.decision === "reject" ? b.decision : null;
  let body: Record<string, unknown> = {};
  if (op[2] === "stepup") { if (!choice) return json(400, { error: "bad_decision" }); body = { decision: choice }; }
  if (op[2] === "decide") {
    if (!choice || !b.response || typeof b.response !== "object") return json(400, { error: "bad_request" });
    // the bound challenge, taken here once; a missing cookie still goes on (the service then refuses: step_up_required)
    body = { decision: choice, challenge_id: await takeChallenge(), response: b.response };
  }
  const path = withSat(`/pult/items/${op[1]}/${op[2]}`, session);
  let r: Response;
  try { r = await osCall("POST", path, osActor(session), body); } catch { return json(503, { error: "unavailable" }); }
  const out = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (r.status === 401 && out.error === "session_ended") { await destroySession(); return json(401, { error: "session_ended" }); }
  if (op[2] === "stepup" && r.ok) { await bindChallenge(out.challenge_id); return json(200, { options: out.options }); }
  return json(r.status, out);
}
