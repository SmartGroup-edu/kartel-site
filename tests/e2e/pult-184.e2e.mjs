// E2E (bus 184 «Пульт R0»): the real Family OS app (memory store, synthetic people, a recording push service, a software
// authenticator for Face ID) in this process on the port of FAMILY_OS_URL (CI :18795), against `next start` with PULT_ENABLED=on. Covers the relay's way
// in through the site (HMAC, replay across endpoints, the decisions it pulls), the Пульт pages for R0 and nobody else, the
// step-up decision through the site's own route (challenge bound to the browser, verified by the service), «Позже», the
// settings groups and the open beacon. NOT part of `npm test`; CI `e2e` job (its own `next start` on :3998).
//   PULT_ENABLED=on FAMILY_SITE_ORIGIN=http://localhost:3998 npx next start -p 3998 &  E2E_BASE=http://localhost:3998 node tests/e2e/pult-184.e2e.mjs
import { createServer } from "node:http";
import { randomBytes, generateKeyPairSync, createECDH } from "node:crypto";
import { SignJWT } from "jose";
import { createApp } from "../../family-os/server.mjs";
import { memoryStore } from "../../family-os/store.mjs";
import { vapidFrom, b64u } from "../../family-os/webpush.mjs";
import { relaySign } from "../../family-os/pult.mjs";
import { softAuthenticator } from "../../family-os/test-authenticator.mjs";
import { signMediaRequest } from "../../app/lib/media-signature.mjs";
import { familySessionCookie } from "../../app/lib/family-cookie.mjs";

const B = process.env.E2E_BASE ?? "http://localhost:3998";
const SESSION = familySessionCookie({ NODE_ENV: "production" });
const OS_SECRET = process.env.FAMILY_OS_SECRET, KEY = new TextEncoder().encode(process.env.FAMILY_SESSION_SECRET);
const OS_PORT = Number(new URL(process.env.FAMILY_OS_URL ?? "http://127.0.0.1:18795").port || 18795); // the site's FAMILY_OS_URL
const RELAY_KEY = "e2e-relay-key-synthetic-0123456789abcdef0123"; // test-only value, never a real key
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { if (ok) pass++; else fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };

// ── Family OS in process: Пульт on, R0 = the family owner admin@example.com, push through a recording service ──
const pushed = [];
const push = { vapid: vapidFrom(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" })), subject: "https://kartel.org.uk",
  fetchImpl: async (url) => { pushed.push(url); return { status: 201 }; } };
const rp = new URL(B).hostname;
const app = createApp({ store: memoryStore(), secret: OS_SECRET, masterKey: randomBytes(32), push, pult: { r0Email: "admin@example.com" }, relayKey: RELAY_KEY,
  passkeys: { rpID: rp, origins: [B], rpName: "KARTEL" } });
const os = createServer(app).listen(OS_PORT, "127.0.0.1");
await new Promise((r) => os.once("listening", r));
const osCall = async (method, path, actor, body) => {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const h = await signMediaRequest({ secret: OS_SECRET, method, path, actor, body: raw });
  const r = await fetch(`http://127.0.0.1:${OS_PORT}${path}`, { method, headers: { ...h, ...(raw ? { "content-type": "application/json" } : {}) }, body: raw || undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const ADMIN = "admin@example.com", MEMBER = "member@example.com", owner = `admin:${ADMIN}`;
const r0Id = (await osCall("POST", "/people", owner, { email: ADMIN, name_en: "QA owner", name_ru: "QA глава", kind: "adult" })).json.id;
await osCall("POST", "/people", owner, { email: MEMBER, name_en: "QA member", name_ru: "QA взрослый", kind: "adult" });
const e = createECDH("prime256v1"); e.generateKeys();
const sub = { endpoint: `https://fcm.googleapis.com/fcm/send/${b64u(randomBytes(24))}`, keys: { p256dh: b64u(e.getPublicKey()), auth: b64u(randomBytes(16)) } };
check("setup: R0's phone subscribed", (await osCall("POST", "/push/subscribe", owner, { subscription: sub, key: push.vapid.publicKey, ua: "Mozilla/5.0 (iPhone)" })).status === 201);
// R0's Face ID (registered at the service directly: the site's own registration needs a fresh email-link session)
const face = softAuthenticator({ origin: B, rpID: rp });
const ro = await osCall("POST", "/passkeys/register/options", owner, {});
check("setup: R0's passkey registered", (await osCall("POST", "/passkeys/register/verify", owner, { challenge_id: ro.json.challenge_id, response: face.register(ro.json.options), ua: "Mozilla/5.0 (iPhone)" })).status === 201);

const nowS = () => Math.floor(Date.now() / 1000);
const session = (email) => new SignJWT({ email, typ: "session", amr: "link" }).setProtectedHeader({ alg: "HS256" }).setSubject(email).setIssuedAt(nowS() - 5).setExpirationTime(nowS() + 3600).sign(KEY);
const admin = await session(ADMIN), member = await session(MEMBER);

// ── the relay's way in: https://<site>/api/relay/v1/* ──
const nonce = () => randomBytes(16).toString("hex");
async function relay(method, op, obj, { key = RELAY_KEY, n = nonce(), query = "", headers } = {}) {
  const raw = obj === undefined ? "" : JSON.stringify(obj), ts = String(nowS());
  const h = headers ?? { "x-relay-ts": ts, "x-relay-nonce": n, "x-relay-sig": relaySign(key, ts, n, Buffer.from(raw)) };
  const r = await fetch(`${B}/api/relay/v1/${op}${query}`, { method, headers: { ...h, ...(raw ? { "content-type": "application/json; charset=utf-8" } : {}) }, body: raw || undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const item = (id, o = {}) => ({ id, ask: "Выпустить исправление входа в RusJAz?", ifLater: "Напомню в 19:00", priority: "urgent", risk: "Низкий, откат одной кнопкой", title: "RusJAz: выпустить исправление входа", topic: "r0.decision", ...o });
const n1 = nonce();
const first = await relay("POST", "items", item("rusjaz.fix-e2e"), { n: n1 });
check("relay → site → service: item accepted (201) and pushed to R0's phone", first.status === 201 && pushed.length === 1, `${first.status} · ${pushed.length} pushes`);
check("relay: the same nonce again is refused (401)", (await relay("POST", "items", item("rusjaz.fix-e2e"), { n: n1 })).status === 401);
check("relay: the same nonce on another endpoint is refused (401)", (await relay("POST", "heartbeat", { relayVersion: "b1-0.1", sentAt: "2026-12-01T10:00:00Z", pendingItems: 0, rejectedFiles: 0, card: { present: false } }, { n: n1 })).status === 401);
check("relay: a wrong key is refused (401)", (await relay("POST", "items", item("x.1"), { key: "wrong-key-0123456789abcdef0123456789abcdef" })).status === 401);
check("relay: no signature → 401 at the site", (await relay("POST", "items", item("x.1"), { headers: {} })).status === 401);
check("relay: unknown endpoint 404, wrong method 405", (await relay("GET", "other")).status === 404 && (await relay("GET", "items")).status === 405);
check("relay: a resend is a no-op (200 duplicate, no second push)", (await relay("POST", "items", item("rusjaz.fix-e2e"))).json?.duplicate === true && pushed.length === 1);
check("relay: heartbeat (200)", (await relay("POST", "heartbeat", { relayVersion: "b1-0.1", sentAt: "2026-12-01T10:00:00Z", pendingItems: 0, rejectedFiles: 0, card: { present: true, mtime: new Date().toISOString().slice(0, 19) + "Z", verdict: "VERIFIED" } })).status === 200);
check("relay: a digest item (201, not pushed now)", (await relay("POST", "items", item("act.council-e2e", { priority: "digest", title: "Акт: удалить ссылку для совета" }))).status === 201 && pushed.length === 1);
const d0 = await relay("GET", "decisions", undefined, { query: "?since=1970-01-01T00%3A00%3A00Z" });
check("relay: decisions, none yet", d0.status === 200 && Array.isArray(d0.json?.decisions) && d0.json.decisions.length === 0);

// ── pages ──
const get = async (tok, path) => { const r = await fetch(B + path, { redirect: "manual", headers: { cookie: `${SESSION}=${tok}` } }); return { status: r.status, html: await r.text() }; };
const p = await get(admin, "/ru/family/os/pult");
check("R0: /ru/family/os/pult 200 with the three sections and both items", p.status === 200 && ["Нужно ваше решение", "Состояние системы", "Сегодня", 'data-pult-item="rusjaz.fix-e2e"', 'data-pult-item="act.council-e2e"', 'data-pult-tile="pilot"'].every((x) => p.html.includes(x)), String(p.status));
check("R0: the crest is the mark (header and shell), no letter K tile", p.html.includes("/crest-mark-64.png") && !/>K<\/span>/.test(p.html));
check("R0: «Пульт» in the menu", /href="\/ru\/family\/os\/pult"/.test(p.html));
check("R0: the tiles say what is known — check VERIFIED, pilot «нет данных»", /data-pult-tile="check" data-state="ok"/.test(p.html) && /data-pult-tile="pilot" data-state="unknown"/.test(p.html));
const m = await get(member, "/ru/family/os/pult");
check("member: /ru/family/os/pult is the family 404", m.status === 404);
const mt = await get(member, "/ru/family/os");
check("member: no «Пульт» in the menu", mt.status === 200 && !/href="\/ru\/family\/os\/pult"/.test(mt.html));
check("member: an item page is 404 too", (await get(member, "/ru/family/os/pult/r/rusjaz.fix-e2e")).status === 404);
const ip = await get(admin, "/ru/family/os/pult/r/rusjaz.fix-e2e");
check("R0: the decision page 200 — question, Что/Риск/Если позже, three buttons", ip.status === 200 && ["Выпустить исправление входа в RusJAz?", "Если позже", 'data-pult-act="approve"', 'data-pult-act="reject"', 'data-pult-act="later"'].every((x) => ip.html.includes(x)));
// An unknown id passes the edge (it cannot know the items); the page's notFound() in a streamed render answers 200 with
// the family not-found body (the known Next behaviour, see proxy.ts) — R0 only, noindex. No decision card either way.
const unknown = await get(admin, "/ru/family/os/pult/r/nope.e2e");
check("R0: an unknown item shows the not-found page, no decision card", [200, 404].includes(unknown.status) && !unknown.html.includes("data-pult-decision") && /noindex/.test(unknown.html), String(unknown.status));
check("R0: the EN page", (await get(admin, "/en/family/os/pult")).html.includes("Your decision is needed"));

// ── the decision, through the site ──
const api = (tok, path, body, { origin = B, cookie = "" } = {}) => fetch(B + path, { method: "POST", redirect: "manual", headers: { cookie: `${SESSION}=${tok}${cookie}`, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
const base = "/api/family-os/pult/items/rusjaz.fix-e2e";
check("member: step-up 403", (await api(member, `${base}/stepup`, { decision: "approve" })).status === 403);
check("R0: another Origin 403", (await api(admin, `${base}/stepup`, { decision: "approve" }, { origin: "https://evil.example" })).status === 403);
const noUp = await api(admin, `${base}/decide`, { decision: "approve", response: { id: "x" } });
check("R0: decide without a step-up → 401 step_up_required", noUp.status === 401 && (await noUp.json()).error === "step_up_required");
const su = await api(admin, `${base}/stepup`, { decision: "approve" });
const suJson = await su.json(), setCookie = su.headers.get("set-cookie") ?? "";
check("R0: step-up options for R0's own key only; the challenge id stays in an HttpOnly cookie", su.status === 200 && suJson.options?.allowCredentials?.length === 1 && !("challenge_id" in suJson) && /__Host-kartel_pk=[0-9a-f-]{36}.*HttpOnly/i.test(setCookie), setCookie.split(";")[0]);
const pk = `; ${setCookie.split(";")[0]}`;
const forged = await api(admin, `${base}/decide`, { decision: "approve", response: face.assert(suJson.options, { forgeSignature: true }) }, { cookie: pk });
check("R0: a forged assertion → 401, nothing written", forged.status === 401);
const su2 = await api(admin, `${base}/stepup`, { decision: "approve" }), o2 = await su2.json(), pk2 = `; ${(su2.headers.get("set-cookie") ?? "").split(";")[0]}`;
const ok = await api(admin, `${base}/decide`, { decision: "approve", response: face.assert(o2.options) }, { cookie: pk2 });
check("R0: Face ID → approved (200)", ok.status === 200 && (await ok.json()).decision === "approve");
const d1 = await relay("GET", "decisions", undefined, { query: "?since=1970-01-01T00%3A00%3A00Z" });
check("relay pulls it with stepUp: true", d1.json?.decisions?.length === 1 && d1.json.decisions[0].id === "rusjaz.fix-e2e" && d1.json.decisions[0].decision === "approve" && d1.json.decisions[0].stepUp === true, JSON.stringify(d1.json));
check("R0: a second decision on the same item → 409", (await api(admin, `${base}/stepup`, { decision: "reject" })).status === 409);
const later = await api(admin, "/api/family-os/pult/items/act.council-e2e/later", {});
check("R0: «Позже» without a step-up (200)", later.status === 200);
const d2 = await relay("GET", "decisions", undefined, { query: "?since=1970-01-01T00%3A00%3A00Z" });
check("relay pulls «Позже» with stepUp: false", d2.json?.decisions?.some((d) => d.id === "act.council-e2e" && d.decision === "later" && d.stepUp === false));
const decided = await get(admin, "/ru/family/os/pult/r/rusjaz.fix-e2e");
check("R0: the decided item shows «Одобрено … подтверждено Face ID», no buttons", decided.html.includes("подтверждено Face ID") && !decided.html.includes('data-pult-act="approve"'));

// ── settings and the beacon ──
const prefs = async (tok) => (await (await fetch(`${B}/api/family-os/notify/prefs`, { headers: { cookie: `${SESSION}=${tok}` } })).json()).groups?.map((g) => g.group).join(",");
check("settings: R0 sees four groups, a member only «Семья»", (await prefs(admin)) === "decisions,alerts,reports,family" && (await prefs(member)) === "family");
const put = await fetch(`${B}/api/family-os/notify/prefs`, { method: "PUT", headers: { cookie: `${SESSION}=${member}`, origin: B, "content-type": "application/json" }, body: JSON.stringify({ group: "decisions", mode: "off" }) });
check("settings: a member cannot set a Пульт group (403)", put.status === 403);
const op = await api(member, "/api/family-os/push/opened", { id: "3b9a7f1c-1d2e-4f00-8a00-123456789abc" });
check("beacon: push/opened answers (own messages only; none here)", op.status === 200 && (await op.json()).opened === 0);
check("R0 has a person row (pushes reach the phone)", Boolean(r0Id));

os.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
