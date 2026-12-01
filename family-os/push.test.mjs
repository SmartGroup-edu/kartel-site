// bus 183 U3 screen notifications — Web Push crypto (RFC 8291 / 8292), the triggers, quiet hours, the routes, privacy.
// A fake push service stands in for FCM/Apple; every message it receives is decrypted here with the browser's key.
// Synthetic people only; no real names anywhere.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes, randomUUID, createECDH, createDecipheriv, hkdfSync, generateKeyPairSync, createPublicKey, verify as ecVerify } from "node:crypto";
import { createApp, routeClass } from "./server.mjs";
import { memoryStore } from "./store.mjs";
import { encrypt, vapidFrom, vapidHeader, endpointOk, cleanSubscription, sendPush, b64u, unb64u, MAX_PAYLOAD } from "./webpush.mjs";
import { planPushes, quietFor, wakeOf, msg, approverRole, pushTick, deliver, subscribe, FAIL_LIMIT, MAX_DEVICES, loadPush } from "./push.mjs";
import { defaultSchedule } from "./ustav.mjs";
import { signMediaRequest } from "../app/lib/media-signature.mjs";

// ---------- helpers
const PEM = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
const VAPID = vapidFrom(PEM);
const KEY_RE = /^[a-z]{1,12}:[0-9a-f:-]{10,60}$/; // push_sent.key CHECK in schema.sql

/** A browser: its own P-256 key and auth secret; `sub` is what PushManager.subscribe() hands the page. */
function browser(host = "fcm.googleapis.com") {
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, sub: { endpoint: `https://${host}/fcm/send/${b64u(randomBytes(24))}`, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } } };
}
/** RFC 8291 decryption, as the browser does it. */
function decrypt(body, b) {
  const salt = body.subarray(0, 16), idlen = body[20], as = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const ua = b.ecdh.getPublicKey(), auth = unb64u(b.sub.keys.auth);
  const ikm = Buffer.from(hkdfSync("sha256", b.ecdh.computeSecret(as), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ua, as]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(pt[pt.length - 1], 2, "last-record delimiter");
  return pt.subarray(0, pt.length - 1);
}
/** A fake push service: records each POST; answers 201 unless told otherwise per endpoint. */
function pushService() {
  const calls = [], answer = new Map();
  const fetchImpl = async (url, init) => { calls.push({ url, ...init }); const a = answer.get(url) ?? 201; if (a === "throw") throw new Error("network"); return { status: a }; };
  return { calls, answer, fetchImpl, inbox: (b) => calls.filter((c) => c.url === b.sub.endpoint).map((c) => JSON.parse(decrypt(c.body, b).toString("utf8"))) };
}

// ---------- crypto
test("RFC 8291 Appendix A: the aes128gcm body matches the published vector byte for byte", () => {
  const out = encrypt(Buffer.from("When I grow up, I want to be a watermelon"),
    { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
    { asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", salt: "DGv6ra1nlYgDCS1FRnbzlw" });
  assert.equal(b64u(out), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("encryption round trip with a fresh browser key; a new server key and salt every time", () => {
  const b = browser(), sub = cleanSubscription(b.sub);
  const a = encrypt(Buffer.from("Подъём"), sub), c = encrypt(Buffer.from("Подъём"), sub);
  assert.equal(decrypt(a, b).toString("utf8"), "Подъём");
  assert.notDeepEqual(a.subarray(0, 16), c.subarray(0, 16), "salt"); assert.notDeepEqual(a.subarray(21, 86), c.subarray(21, 86), "server key");
});

test("VAPID (RFC 8292): an ES256 JWT for the endpoint's origin, ≤ 24 h, signed by the key whose public half is k=", () => {
  const now = Date.UTC(2026, 11, 1, 10), h = vapidHeader(VAPID, "https://fcm.googleapis.com/fcm/send/abc", "https://kartel.org.uk", now);
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.equal(k, VAPID.publicKey); assert.equal(unb64u(k).length, 65);
  const [hd, pl, sig] = jwt.split(".");
  assert.deepEqual(JSON.parse(unb64u(hd)), { typ: "JWT", alg: "ES256" });
  const p = JSON.parse(unb64u(pl));
  assert.equal(p.aud, "https://fcm.googleapis.com"); assert.equal(p.sub, "https://kartel.org.uk");
  assert.ok(p.exp > now / 1000 && p.exp <= now / 1000 + 24 * 3600);
  const pub = createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64u(unb64u(k).subarray(1, 33)), y: b64u(unb64u(k).subarray(33)) }, format: "jwk" });
  assert.ok(ecVerify("sha256", Buffer.from(`${hd}.${pl}`), { key: pub, dsaEncoding: "ieee-p1363" }, unb64u(sig)));
  assert.match(VAPID.fingerprint, /^[0-9a-f]{12}$/);
  assert.throws(() => vapidFrom(generateKeyPairSync("ec", { namedCurve: "secp384r1" }).privateKey.export({ type: "pkcs8", format: "pem" })), /P-256/);
});

test("endpoints: only the browsers' push services over https — no other host, port, credentials or address (SSRF guard)", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/QX", "https://api.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-db5p.notify.windows.com/w/?token=x"])
    assert.equal(endpointOk(ok), true, ok);
  for (const bad of ["http://fcm.googleapis.com/fcm/send/x", "https://fcm.googleapis.com:8443/x", "https://u:p@fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x",
    "https://127.0.0.1/x", "https://localhost/x", "https://os.internal/x", "https://evilpush.apple.com.test/x", "file:///etc/passwd", "", null, `https://fcm.googleapis.com/${"a".repeat(1100)}`])
    assert.equal(endpointOk(bad), false, String(bad));
  const b = browser();
  assert.deepEqual(Object.keys(cleanSubscription(b.sub)), ["endpoint", "p256dh", "auth"]);
  assert.equal(cleanSubscription({ ...b.sub, keys: { ...b.sub.keys, auth: b64u(randomBytes(8)) } }), null, "auth must be 16 bytes");
  const notOnCurve = Buffer.alloc(65, 7); notOnCurve[0] = 4;
  assert.equal(cleanSubscription({ ...b.sub, keys: { ...b.sub.keys, p256dh: b64u(notOnCurve) } }), null, "not a P-256 point");
  assert.equal(cleanSubscription({ ...b.sub, endpoint: "https://evil.test/x" }), null);
});

test("sendPush: status mapping, headers, size cap; never follows a redirect", async () => {
  const b = browser(), sub = cleanSubscription(b.sub), seen = [];
  for (const [status, want] of [[201, "ok"], [410, "gone"], [404, "gone"], [429, "retry"], [503, "retry"], [403, "error"], [400, "error"], ["throw", "retry"]]) {
    const r = await sendPush(sub, { title: "t" }, { vapid: VAPID, subject: "https://kartel.org.uk", ttl: 900, fetchImpl: async (u, init) => { seen.push(init); if (status === "throw") throw new Error("x"); return { status }; } });
    assert.equal(r, want, String(status));
  }
  const h = seen[0].headers;
  assert.equal(h["content-encoding"], "aes128gcm"); assert.equal(h.ttl, "900"); assert.match(h.authorization, /^vapid t=/); assert.equal(seen[0].redirect, "error");
  assert.equal(JSON.parse(decrypt(seen[0].body, b)).title, "t");
  assert.equal(await sendPush(sub, { body: "x".repeat(MAX_PAYLOAD) }, { vapid: VAPID, subject: "s", fetchImpl: () => assert.fail("must not send") }), "error");
});

test("loadPush: a missing or wrong key file means push is off (fail-closed)", async () => {
  assert.equal(await loadPush(async () => { throw new Error("ENOENT"); }, "/nope"), null);
  assert.equal(await loadPush(async () => Buffer.from("not a key"), "/x"), null);
  assert.equal((await loadPush(async () => Buffer.from(PEM), "/x")).vapid.publicKey, VAPID.publicKey);
});

// ---------- triggers (pure)
const TODAY = "2026-12-01", TOMORROW = "2026-12-02"; // Tuesday; London = UTC in December
const at = (hhmm, d = TODAY) => new Date(`${d}T${hhmm}:00Z`);
const seeded = (pid, role, age = null) => defaultSchedule(role, age).map((x) => ({ ...x, id: randomUUID(), person_id: pid, dtstart: "2026-11-30" }));
const PP = { mum: randomUUID(), dad: randomUUID(), kid: randomUUID(), aunt: randomUUID() };
const people = [{ id: PP.mum, email: "mum@example.test", kind: "adult", parent_title: "mother" }, { id: PP.dad, email: "dad@example.test", kind: "adult", parent_title: "father" },
  { id: PP.kid, email: "kid@example.test", kind: "child" }, { id: PP.aunt, email: "aunt@example.test", kind: "adult" }];
const R = { [PP.mum]: seeded(PP.mum, "mother"), [PP.dad]: seeded(PP.dad, "father"), [PP.kid]: seeded(PP.kid, "child", 10), [PP.aunt]: [] };
const ctx = (o = {}) => ({ people, isParent: (p) => p.id === PP.mum || p.id === PP.dad, subscribers: new Set(Object.values(PP)), lang: () => "ru", routinesOf: (pid) => R[pid],
  checks: [], tasks: [], pauses: [], ledger: new Set(), tomorrowApproved: false, publications: [], ...o });
const of = (plan, pid) => plan.filter((x) => x.person_id === pid);

test("quiet hours: 22:00 until the person's own wake time (07:00 without a wake item)", () => {
  const wakeKid = wakeOf(R[PP.kid], TODAY), wakeDad = wakeOf(R[PP.dad], TODAY);
  assert.equal(wakeKid.at_time, "06:00"); assert.equal(wakeDad.at_time, "05:00");
  assert.equal(quietFor("05:59", wakeKid), true); assert.equal(quietFor("06:00", wakeKid), false);
  assert.equal(quietFor("05:00", wakeDad), false, "father up at 05:00");
  assert.equal(quietFor("21:59", wakeKid), false); assert.equal(quietFor("22:00", wakeKid), true); assert.equal(quietFor("23:30", wakeKid), true);
  assert.equal(quietFor("06:30", null), true, "no wake item → quiet until 07:00"); assert.equal(quietFor("07:00", null), false);
  for (const t of ["22:00", "23:10", "02:00", "05:55"]) assert.equal(planPushes(at(t), ctx()).filter((x) => x.person_id === PP.kid).length, 0, t);
});

test("wake: at the person's wake time, with the count and the first item; no «через 15 минут» inside the wake window", () => {
  const kid = of(planPushes(at("06:00"), ctx()), PP.kid);
  assert.deepEqual(kid.map((x) => x.message.kind), ["wake"]);
  assert.equal(kid[0].message.title, "Доброе утро! Подъём");
  assert.match(kid[0].message.body, /^Сегодня \d+ (дело|дела|дел)\. Первое — Умыться и заправить кровать\.$/);
  assert.equal(kid[0].key, `wake:${TODAY}`);
  assert.deepEqual(of(planPushes(at("05:00"), ctx()), PP.dad).map((x) => x.message.kind), ["wake"], "father at 05:00");
  assert.equal(of(planPushes(at("05:30"), ctx()), PP.dad).some((x) => x.message.kind === "wake"), false, "only once, at his time");
  assert.equal(of(planPushes(at("06:00"), ctx({ ledger: new Set([`${PP.kid}|wake:${TODAY}`]) })), PP.kid).length, 0, "the ledger holds it");
});

test("soon: 15 minutes before each timed item not done yet; title, time and pillar", () => {
  const p = of(planPushes(at("07:15"), ctx()), PP.kid);
  assert.equal(p.length, 1); assert.equal(p[0].message.title, "Через 15 минут — Собраться в школу"); assert.equal(p[0].message.body, "07:30 · Режим");
  const gym = of(planPushes(at("17:20", "2026-12-02"), ctx()), PP.kid).find((x) => /Дэвид Ллойд/.test(x.message.title));
  assert.equal(gym.message.body, "17:30–19:00 · Сила", "Wednesday training with its end");
  assert.equal(of(planPushes(at("17:20"), ctx()), PP.kid).some((x) => /Дэвид Ллойд/.test(x.message.title)), false, "no training on Tuesday");
  const school = R[PP.kid].find((r) => r.seed_key === "ready");
  assert.equal(of(planPushes(at("07:15"), ctx({ checks: [{ routine_id: school.id, on_date: TODAY, done: true }] })), PP.kid).length, 0, "done already → nothing");
  assert.match(of(planPushes(at("21:45"), ctx()), PP.kid)[0].message.title, /Отбой/);
  for (const t of ["06:00", "07:15", "15:15", "18:45", "20:30", "21:00", "21:45"]) for (const x of planPushes(at(t), ctx())) assert.match(x.key, KEY_RE, x.key);
});

test("their own tasks count; a paused day and a person without devices get nothing", () => {
  const tasks = [{ id: randomUUID(), plan_date: TODAY, state: "approved", assignee_id: PP.kid, co_ids: [], title: "QA kid homework", pillar: "knowledge", due_time: "16:30" }];
  assert.equal(of(planPushes(at("16:15"), ctx({ tasks })), PP.kid)[0].message.title, "Через 15 минут — QA kid homework");
  assert.equal(of(planPushes(at("16:15"), ctx({ tasks: [{ ...tasks[0], state: "proposed" }] })), PP.kid).length, 0, "a proposed task is not on the day yet");
  assert.equal(of(planPushes(at("06:00"), ctx({ pauses: [{ person_id: PP.kid, from_date: TODAY, to_date: TODAY }] })), PP.kid).length, 0, "«День без ритма»");
  assert.equal(of(planPushes(at("06:00"), ctx({ subscribers: new Set([PP.mum]) })), PP.kid).length, 0);
});

test("21:00 «не отмечено»: own open items due by 21:00 or untimed; nothing when all are ticked", () => {
  const checks = R[PP.kid].filter((r) => r.at_time && r.at_time < "12:00").map((r) => ({ routine_id: r.id, on_date: TODAY, done: true }));
  const u = of(planPushes(at("21:00"), ctx({ checks })), PP.kid).find((x) => x.message.kind === "unticked");
  assert.match(u.message.title, /^Не отмечено: \d+$/);
  assert.match(u.message.body, /Математика/); assert.doesNotMatch(u.message.body, /Отбой|Вечерний вопрос|Подъём/);
  const all = R[PP.kid].map((r) => ({ routine_id: r.id, on_date: TODAY, done: true }));
  assert.equal(of(planPushes(at("21:00"), ctx({ checks: all })), PP.kid).some((x) => x.message.kind === "unticked"), false);
});

test("20:30: parents only, while tomorrow waits for approval", () => {
  const p = planPushes(at("20:30"), ctx()).filter((x) => x.message.kind === "approve");
  assert.deepEqual(p.map((x) => x.person_id).sort(), [PP.mum, PP.dad].sort());
  assert.equal(p[0].message.url, "/ru/family/os/ustav"); assert.equal(p[0].key, `approve:${TOMORROW}`);
  assert.equal(planPushes(at("20:30"), ctx({ tomorrowApproved: true })).some((x) => x.message.kind === "approve"), false);
});

test("«План на завтра утверждён»: to everyone but the approving parent, by role only, with lights out; deferred in quiet hours", () => {
  const pub = (pid, by = "mum@example.test", t = at("20:40")) => ({ plan_date: TOMORROW, person_id: pid, approved_by: by, at: t });
  const p = planPushes(at("20:41"), ctx({ publications: Object.values(PP).map((x) => pub(x)) })).filter((x) => x.message.kind === "plan");
  assert.equal(p.some((x) => x.person_id === PP.mum), false, "the approver knows");
  const kid = p.find((x) => x.person_id === PP.kid).message;
  assert.equal(kid.title, "План на завтра утверждён"); assert.equal(kid.body, "Мама утвердила план. Отбой в 22:00.");
  assert.equal(p.find((x) => x.person_id === PP.aunt).message.body, "Мама утвердила план.", "no lights-out item → none named");
  assert.equal(planPushes(at("22:30"), ctx({ publications: [pub(PP.kid, "mum@example.test", at("22:20"))] })).length, 0, "after 22:00 it waits");
  assert.equal(planPushes(at("06:00", TOMORROW), ctx({ publications: [{ ...pub(PP.kid, "mum@example.test", at("22:20")) }] })).find((x) => x.message.kind === "plan").message.title, "План на сегодня утверждён");
  assert.equal(planPushes(at("10:00", TOMORROW), ctx({ publications: [pub(PP.kid, "mum@example.test", at("20:40"))] })).some((x) => x.message.kind === "plan"), false, "older than 12 h");
  assert.equal(approverRole("auto", people), "auto"); assert.equal(approverRole("dad@example.test", people), "father"); assert.equal(approverRole("aunt@example.test", people), "parent");
  assert.equal(msg.plan({ date: TODAY, today: TODAY, by: "auto", lights: null }, "en").body, "The plan was approved automatically.");
});

test("privacy: a message carries only its recipient's own items — never another member's titles or a name", () => {
  const tasks = [{ id: randomUUID(), plan_date: TODAY, state: "approved", assignee_id: PP.mum, co_ids: [], title: "SECRET-mum-task", due_time: "16:30" },
    { id: randomUUID(), plan_date: TODAY, state: "approved", assignee_id: PP.kid, co_ids: [], title: "kid-own-task", due_time: "16:30" }];
  const all = ["06:00", "16:15", "20:30", "21:00"].flatMap((t) => planPushes(at(t), ctx({ tasks, publications: [{ plan_date: TOMORROW, person_id: PP.kid, approved_by: "mum@example.test", at: at("20:59") }] })));
  for (const x of all.filter((y) => y.person_id !== PP.mum)) assert.doesNotMatch(JSON.stringify(x.message), /SECRET-mum-task|mum@|QA /, x.key);
  assert.ok(all.some((x) => x.person_id === PP.kid && /kid-own-task/.test(JSON.stringify(x.message))));
  assert.equal(JSON.stringify(msg.remind([{ title: "x" }], "ru", "mother")).includes("@"), false);
});

// ---------- the routes, on the in-memory store with a fake push service
const SECRET = "os-push-183-secret-at-least-32-chars!!!";
const E = { f: "parent-a@example.test", m: "parent-b@example.test", c: "child-a@example.test", e: "adult@example.test" };
let server, base, store, svc, nowIso = `${TODAY}T10:00:00Z`, offServer, offBase;
const P = {}, B = {};
const as = (k) => `member:${E[k]}`;
async function call(method, path, { body, actor = "admin:owner@example.test", url = base } = {}) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const h = await signMediaRequest({ secret: SECRET, method, path, actor, body: raw });
  const r = await fetch(url + path, { method, headers: { ...h, ...(raw ? { "content-type": "application/json" } : {}) }, body: method === "GET" ? undefined : raw });
  const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch { /* none */ }
  return { status: r.status, json };
}
const sub = (k, b = B[k], extra = {}) => call("POST", "/push/subscribe", { actor: as(k), body: { subscription: b.sub, key: VAPID.publicKey, ua: "Mozilla/5.0 (Linux; Android 14)", ...extra } });
const until = async (fn) => { for (let i = 0; i < 50; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } };

before(async () => {
  store = memoryStore(); svc = pushService();
  const push = { vapid: VAPID, subject: "https://kartel.org.uk", fetchImpl: svc.fetchImpl };
  server = createServer(createApp({ store, secret: SECRET, masterKey: randomBytes(32), clock: () => new Date(nowIso), passkeys: null, push })).listen(0);
  offServer = createServer(createApp({ store, secret: SECRET, masterKey: randomBytes(32), clock: () => new Date(nowIso), passkeys: null, push: null })).listen(0);
  await Promise.all([server, offServer].map((s) => new Promise((r) => s.once("listening", r))));
  base = `http://127.0.0.1:${server.address().port}`; offBase = `http://127.0.0.1:${offServer.address().port}`;
  for (const [k, kind] of [["f", "adult"], ["m", "adult"], ["c", "child"], ["e", "adult"]])
    P[k] = (await call("POST", "/people", { body: { email: E[k], name_en: `QA ${k}`, name_ru: `QA ${k}`, kind } })).json.id;
  for (const g of ["f", "m"]) await call("POST", "/grants", { body: { guardian_id: P[g], child_id: P.c, relation: "parent", scopes: ["routines", "health", "education", "documents"] } });
  await call("PATCH", `/people/${P.c}`, { body: { birth_date: "2016-03-10" } });
  await call("PATCH", `/people/${P.m}`, { body: { parent_title: "mother" } });
  await call("PATCH", `/people/${P.f}`, { body: { parent_title: "father" } });
  assert.equal((await call("POST", "/ustav/seed", { actor: as("m"), body: { person_ids: [P.c, P.m] } })).status, 200);
  for (const k of ["f", "m", "c", "e"]) B[k] = browser();
});
after(() => { server.close(); offServer.close(); });

test("route classes carry no ids", () => {
  for (const p of ["/push/status", "/push/subscribe", "/push/unsubscribe", "/push/test", "/ustav/remind"]) assert.equal(routeClass(p), p);
});

test("subscribe: members only, this host's key only, push-service endpoints only; sealed at rest; the device as a label", async () => {
  assert.equal((await call("POST", "/push/subscribe", { body: { subscription: B.f.sub, key: VAPID.publicKey } })).status, 403, "an owner without a person row");
  assert.equal((await call("GET", "/push/status")).status, 403);
  assert.equal((await sub("f", B.f, { key: b64u(randomBytes(65)) })).json.error, "key_mismatch");
  assert.equal((await sub("f", { sub: { ...B.f.sub, endpoint: "https://127.0.0.1/x" } })).json.error, "bad_subscription");
  assert.equal((await sub("f", { sub: { ...B.f.sub, endpoint: "http://fcm.googleapis.com/x" } })).status, 400);
  for (const k of ["f", "m", "c", "e"]) assert.equal((await sub(k)).status, 201, k);
  const st = (await call("GET", "/push/status", { actor: as("c") })).json;
  assert.equal(st.enabled, true); assert.equal(st.fingerprint, VAPID.fingerprint); assert.equal(st.devices.length, 1); assert.equal(st.devices[0].device, "android");
  assert.deepEqual(st.quiet, { from: "22:00", to: "06:00" }, "the child's wake time");
  assert.equal(JSON.stringify(st).includes("fcm.googleapis.com"), false, "the endpoint is never served back");
  for (const row of store._raw.psubs.values()) { assert.equal(JSON.stringify(row).includes("/fcm/send/"), false, "endpoint sealed"); assert.equal(JSON.stringify(row).includes(B.c.sub.keys.auth), false); }
  assert.equal((await call("POST", "/push/subscribe", { url: offBase, actor: as("f"), body: { subscription: B.f.sub, key: VAPID.publicKey } })).json.error, "push_off");
  assert.equal((await call("GET", "/push/status", { url: offBase, actor: as("f") })).json.enabled, false);
});

test("the same browser re-subscribed by another member moves to them; a cap of devices per person; unsubscribe is own only", async () => {
  const shared = browser();
  assert.equal((await sub("e", shared)).status, 201);
  assert.equal((await sub("f", shared)).status, 201);
  const owner = [...store._raw.psubs.values()].filter((r) => !r.revoked_at && r.person_id === P.e).length;
  assert.equal(owner, 1, "the shared browser left the first member");
  assert.equal((await call("POST", "/push/unsubscribe", { actor: as("e"), body: { endpoint: shared.sub.endpoint } })).json.revoked, 0, "not theirs any more");
  assert.equal((await call("POST", "/push/unsubscribe", { actor: as("f"), body: { endpoint: shared.sub.endpoint } })).json.revoked, 1);
  assert.equal((await call("POST", "/push/unsubscribe", { actor: as("f"), body: {} })).status, 400);
  const extra = [];
  for (let i = (await store.listPushSubs(P.e)).length; i < MAX_DEVICES; i++) { const b = browser(); extra.push(b); assert.equal((await sub("e", b)).status, 201); }
  assert.equal((await sub("e", browser())).json.error, "too_many_devices");
  for (const b of extra) await call("POST", "/push/unsubscribe", { actor: as("e"), body: { endpoint: b.sub.endpoint } });
});

test("guests and non-members: no push routes", async () => {
  const g = (await call("POST", "/guests", { body: { email: "guest-183@example.test", label: "QA", sections: ["calendar"], until: "2027-01-31" } })).json.id;
  for (const [m, p] of [["GET", "/push/status"], ["POST", "/push/subscribe"], ["POST", "/push/test"], ["POST", "/ustav/remind"]])
    assert.equal((await call(m, p, { actor: `guest:${g}`, body: m === "POST" ? {} : undefined })).status, 403, `${m} ${p}`);
});

test("test message: own devices only, decrypts on the browser, rate-limited", async () => {
  svc.calls.length = 0;
  const r = await call("POST", "/push/test", { actor: as("c") });
  assert.deepEqual(r.json, { devices: 1, ok: 1 });
  assert.deepEqual(svc.inbox(B.c).map((m) => m.title), ["Уведомления включены"]);
  assert.equal(svc.calls.length, 1, "nobody else's device");
  for (let i = 0; i < 4; i++) await call("POST", "/push/test", { actor: as("c") });
  assert.equal((await call("POST", "/push/test", { actor: as("c") })).status, 429);
});

test("«Напомнить»: parents only; each person's own overdue items; quiet hours; once per 15 minutes per person; logged", async () => {
  nowIso = `${TODAY}T10:00:00Z`; svc.calls.length = 0;
  assert.equal((await call("POST", "/ustav/remind", { actor: as("c"), body: {} })).status, 403);
  assert.equal((await call("POST", "/ustav/remind", { actor: as("e"), body: {} })).status, 403, "an adult who is not a parent");
  assert.equal((await call("POST", "/ustav/remind", { actor: as("m"), body: { person_ids: ["not-a-uuid"] } })).status, 400);
  const before = store._raw.log.length;
  const r = await call("POST", "/ustav/remind", { actor: as("m"), body: { person_ids: [P.c] } });
  assert.equal(r.json.reached, 1);
  const m = svc.inbox(B.c).at(-1);
  assert.equal(m.title, "Мама напоминает"); assert.match(m.body, /^Не отмечено: /); assert.match(m.body, /Подъём|Зарядка|Умыться/);
  assert.equal(svc.calls.filter((c) => c.url !== B.c.sub.endpoint).length, 0, "only the child's device");
  assert.ok(store._raw.log.slice(before).some((l) => l.entity === "ustav:remind" && l.subject === P.c && l.action === "write"));
  assert.equal((await call("POST", "/ustav/remind", { actor: as("m"), body: { person_ids: [P.c] } })).json.limited, 1);
  const self = svc.calls.length;
  assert.deepEqual((await call("POST", "/ustav/remind", { actor: as("m"), body: { person_ids: [P.m] } })).json, { reached: 0, no_device: 0, quiet: 0, nothing: 0, limited: 0 }, "never to oneself");
  assert.equal(svc.calls.length, self);
  nowIso = `${TODAY}T22:30:00Z`;
  assert.equal((await call("POST", "/ustav/remind", { actor: as("f"), body: { person_ids: [P.m] } })).json.quiet, 1, "22:30 is quiet");
  nowIso = `${TODAY}T10:00:00Z`;
  assert.equal((await call("POST", "/ustav/remind", { actor: as("f"), body: { person_ids: [P.e] } })).json.nothing, 1, "no schedule → nothing overdue");
});

test("approval: «План на завтра утверждён» reaches every other member at once, by role; the second approval sends nothing", async () => {
  nowIso = `${TODAY}T20:40:00Z`; svc.calls.length = 0;
  assert.equal((await call("POST", `/ustav/plan/${TOMORROW}/approve`, { actor: as("m") })).status, 200);
  await until(() => svc.inbox(B.c).length > 0 && svc.inbox(B.f).length > 0 && svc.inbox(B.e).length > 0);
  const kid = svc.inbox(B.c);
  assert.equal(kid.length, 1); assert.equal(kid[0].title, "План на завтра утверждён"); assert.equal(kid[0].body, "Мама утвердила план. Отбой в 22:00.");
  assert.equal(svc.inbox(B.f)[0].body, "Мама утвердила план.", "father has no seeded schedule here → no lights-out line");
  assert.equal(svc.inbox(B.m).length, 0, "the approving mother");
  assert.ok((await store.publication(TOMORROW, P.c)).notified_at);
  const n = svc.calls.length;
  assert.equal((await call("POST", `/ustav/plan/${TOMORROW}/approve`, { actor: as("f") })).status, 409);
  assert.equal((await pushTick(new Date(nowIso), store, randomBytes(32), { vapid: VAPID, subject: "s", fetchImpl: svc.fetchImpl }, { only: "plan" })).due, 0, "claimed once");
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(svc.calls.length, n);
});

test("delivery: a gone browser is revoked; repeated errors drop it; a retry is released for the next tick", async () => {
  const s = memoryStore(), kek = randomBytes(32), sv = pushService(), push = { vapid: VAPID, subject: "s", fetchImpl: sv.fetchImpl };
  const pid = randomUUID(), gone = browser(), bad = browser(), ok = browser();
  for (const b of [gone, bad, ok]) await subscribe(s, kek, pid, cleanSubscription(b.sub), "other");
  sv.answer.set(gone.sub.endpoint, 410); sv.answer.set(bad.sub.endpoint, 403);
  const r = await deliver(s, kek, push, pid, msg.test("ru"));
  assert.deepEqual(r, { devices: 3, ok: 1, gone: 1, retry: 0, error: 1 });
  assert.equal((await s.listPushSubs(pid)).length, 2);
  for (let i = 1; i < FAIL_LIMIT; i++) await deliver(s, kek, push, pid, msg.test("ru"));
  assert.equal((await s.listPushSubs(pid)).length, 1, `dropped after ${FAIL_LIMIT} errors`);
  assert.equal(await s.claimPush(pid, `wake:${TODAY}`, TODAY), true);
  await s.settlePush(pid, `wake:${TODAY}`, "retry");
  assert.equal(await s.claimPush(pid, `wake:${TODAY}`, TODAY), true, "released");
  assert.equal(await s.claimPush(pid, `wake:${TODAY}`, TODAY), false);
  assert.deepEqual(await pushTick(new Date(), s, kek, null), { due: 0, ok: 0, none: 0, retry: 0, failed: 0, off: true });
});

test("the runner's tick: wake and soon on the real store, once each, decrypted on the child's phone", async () => {
  svc.calls.length = 0;
  const push = { vapid: VAPID, subject: "https://kartel.org.uk", fetchImpl: svc.fetchImpl };
  // the API's kek is private to createApp; a store-level tick needs the same kek to open subscriptions → subscribe again here
  const kek = randomBytes(32), kid = browser();
  await subscribe(store, kek, P.c, cleanSubscription(kid.sub), "ios");
  const t1 = await pushTick(new Date(`${TOMORROW}T06:00:00Z`), store, kek, push);
  assert.ok(t1.ok >= 1);
  assert.deepEqual(svc.inbox(kid).map((m) => m.title), ["Доброе утро! Подъём"]);
  assert.equal((await pushTick(new Date(`${TOMORROW}T06:03:00Z`), store, kek, push)).due, 0, "the ledger: once");
  await pushTick(new Date(`${TOMORROW}T07:15:00Z`), store, kek, push);
  assert.equal(svc.inbox(kid).at(-1).title, "Через 15 минут — Собраться в школу");
});
