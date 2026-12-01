// bus 184 «Пульт R0» + the shared notification layer (§ A). Synthetic people (@example.test) only; a fake push service
// stands in for FCM/Apple (every message is decrypted with the browser's own key); a software authenticator for Face ID.
// Spec § B acceptance: routing (urgent, digest, info) · quiet hours · HMAC replay rejected · a non-R0 role gets 403 on every
// /pult and /relay route · a decision without step-up is rejected · the escalation fires exactly once.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes, createECDH, createDecipheriv, hkdfSync, generateKeyPairSync, createHmac, createHash } from "node:crypto";
import { createApp, routeClass } from "./server.mjs";
import { memoryStore } from "./store.mjs";
import { vapidFrom, b64u, unb64u } from "./webpush.mjs";
import { notifyCtx, pushTick } from "./push.mjs";
import { notify, routeFor, flushDigests, releaseHeld, morningLetters, escalate, digestMessage, cleanNotice, prefsView, BREAKS_QUIET, ESCALATE_AFTER_MS, PATH_RE } from "./notify.mjs";
import { relaySign, verifyRelay, cleanItem, itemHash, silentDue, silentTick, tiles, localMidnight, pultConfig, loadRelayKey, itemNotice } from "./pult.mjs";
import { parseMasterKey } from "./crypto.mjs";
import { softAuthenticator } from "./test-authenticator.mjs";
import { signMediaRequest } from "../app/lib/media-signature.mjs";

const SECRET = "os-pult-secret-at-least-32-characters!!";
const RELAY_KEY = "relay-test-key-0123456789abcdef0123456789abcdef"; // test-only value
const ORIGIN = "https://kartel.org.uk", RP = "kartel.org.uk", PK = { rpID: RP, origins: [ORIGIN], rpName: "KARTEL" };
const E = { r0: "r0@example.test", mum: "mum@example.test", kid: "kid@example.test", other: "owner2@example.test" };
const R0 = `admin:${E.r0}`, OTHER_ADMIN = `admin:${E.other}`, MUM = `member:${E.mum}`, KID = `member:${E.kid}`, RELAY = "relay:mac";
const VAPID = vapidFrom(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }));
// 2026-12-01 is GMT: local time = UTC
let clockAt = new Date("2026-12-01T12:00:00Z");
const clock = () => clockAt;
const at = (iso) => { clockAt = new Date(iso); return clockAt; };

// ---------- a browser and a fake push service (as in push.test.mjs)
function browser() {
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  return { ecdh, sub: { endpoint: `https://fcm.googleapis.com/fcm/send/${b64u(randomBytes(24))}`, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(randomBytes(16)) } } };
}
function decrypt(body, b) {
  const salt = body.subarray(0, 16), idlen = body[20], as = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const ikm = Buffer.from(hkdfSync("sha256", b.ecdh.computeSecret(as), unb64u(b.sub.keys.auth), Buffer.concat([Buffer.from("WebPush: info\0"), b.ecdh.getPublicKey(), as]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(pt.subarray(0, pt.length - 1).toString("utf8"));
}
const calls = [];
const fetchImpl = async (url, init) => { calls.push({ url, ...init }); return { status: 201 }; };
const inbox = (b) => calls.filter((c) => c.url === b.sub.endpoint).map((c) => decrypt(c.body, b));

// ---------- the service
let server, base, store, kek;
const masterKey = randomBytes(32);
const push = { vapid: VAPID, subject: "https://kartel.org.uk", fetchImpl };
async function call(method, path, { body, actor = R0, headers = {}, raw } = {}) {
  const text = raw ?? (body === undefined ? "" : JSON.stringify(body));
  const h = await signMediaRequest({ secret: SECRET, method, path, actor, body: text });
  const r = await fetch(base + path, { method, headers: { ...h, ...headers, ...(text ? { "content-type": "application/json" } : {}) }, body: method === "GET" ? undefined : text });
  const t = await r.text(); let json = null; try { json = JSON.parse(t); } catch { /* none */ }
  return { status: r.status, json };
}
/** A relay request: the Mac relay's own signature (relay.py sign()), forwarded by the site as "relay:mac". */
const nonce = () => randomBytes(16).toString("hex");
async function relay(method, op, obj, { key = RELAY_KEY, ts = Math.floor(clockAt.getTime() / 1000), n = nonce(), query = "", actor = RELAY, sig } = {}) {
  const raw = obj === undefined ? "" : JSON.stringify(obj);
  const headers = { "x-relay-ts": String(ts), "x-relay-nonce": n, "x-relay-sig": sig ?? relaySign(key, String(ts), n, Buffer.from(raw)) };
  return call(method, `/relay/v1/${op}${query}`, { actor, headers, raw });
}
const P = {};
const r0Browser = browser(), mumBrowser = browser();
const item = (id, o = {}) => ({ id, topic: "r0.decision", priority: "urgent", title: "RusJAz: выпустить исправление входа", ask: "Выпустить исправление входа в RusJAz?", risk: "Низкий, откат одной кнопкой", ifLater: "Напомню в 19:00", ...o });

before(async () => {
  store = memoryStore({ clock });
  kek = parseMasterKey(masterKey);
  server = createServer(createApp({ store, secret: SECRET, masterKey, clock, passkeys: PK, push, pult: { r0Email: E.r0 }, relayKey: RELAY_KEY })).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, kind] of [["r0", "adult"], ["mum", "adult"], ["kid", "child"]]) P[k] = (await call("POST", "/people", { body: { email: E[k], name_en: `QA ${k}`, name_ru: `QA ${k}`, kind } })).json.id;
  await call("POST", "/grants", { body: { guardian_id: P.mum, child_id: P.kid, relation: "parent", scopes: ["routines"] } });
  for (const [who, b] of [[R0, r0Browser], [MUM, mumBrowser]]) {
    const r = await call("POST", "/push/subscribe", { actor: who, body: { subscription: b.sub, key: VAPID.publicKey, ua: "Mozilla/5.0 (iPhone)" } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  }
});
after(() => server.close());

// ======================= § A routing =======================
test("routing: urgent → now, digest → digest, info → the morning letter; «Сразу / Сводка / Нет» overrides; only outage/silent break quiet hours", () => {
  assert.equal(routeFor("urgent", null), "now"); assert.equal(routeFor("digest", null), "digest"); assert.equal(routeFor("info", null), "email");
  assert.equal(routeFor("urgent", "digest"), "digest"); assert.equal(routeFor("info", "now"), "now"); assert.equal(routeFor("urgent", "off"), "off");
  assert.deepEqual([...BREAKS_QUIET].sort(), ["system.outage", "system.silent"]);
  assert.equal(cleanNotice({ topic: "family.wake", priority: "urgent", title: "x", url: "https://evil.example/" }).error, "bad_url");
  assert.equal(cleanNotice({ topic: "weird.thing", priority: "urgent", title: "x", url: "/ru/family/os" }).error, "bad_topic");
  const c = cleanNotice({ topic: "r0.decision", priority: "urgent", title: "x".repeat(200), body: "y".repeat(200), url: "/ru/family/os/pult/r/rusjaz.fix-1" });
  assert.equal(c.n.title.length, 80); assert.equal(c.n.body.length, 80, "payload rule: ≤ 80 characters");
  for (const bad of ["/ru/family/../admin", "/ru/family/os/pult/r/..", "/ru/familyx", "//evil.example/ru/family"]) assert.equal(PATH_RE.test(bad), false, bad);
  const d = digestMessage([{ title: "A", url: "/ru/family/os" }, { title: "B", url: "/ru/family/os/pult" }], { slot: "13:00", date: "2026-12-01", lang: "ru", flushId: "f" });
  assert.deepEqual([d.title, d.body, d.url], ["Сводка 13:00", "2 события: A, B", "/ru/family/os/pult"]);
  assert.deepEqual(prefsView({ family: "digest" }, { r0: false }).map((g) => [g.group, g.mode]), [["family", "digest"]]);
  assert.deepEqual(prefsView({}, { r0: true }).map((g) => [g.group, g.mode]), [["decisions", "now"], ["alerts", "now"], ["reports", "digest"], ["family", "now"]]);
});

/** A ctx on the same store, delivering through the fake push service. */
const ctx = () => notifyCtx(store, kek, push);
const n0 = (o) => ({ personId: P.mum, topic: "family.plan", priority: "urgent", title: "План на завтра утверждён", body: "Мама утвердила план.", url: "/ru/family/os", ...o });

test("§ A: urgent goes at once and is logged {id, topic, priority, sentAt}; the message carries the delivery id for the open beacon", async () => {
  at("2026-12-01T12:00:00Z"); calls.length = 0;
  const r = await notify(ctx(), n0(), { now: clockAt });
  assert.equal(r.status, "sent");
  const got = inbox(mumBrowser).at(-1);
  assert.equal(got.title, "План на завтра утверждён"); assert.equal(got.id, r.id);
  const row = store._raw.deliveries.get(r.id);
  assert.deepEqual([row.topic, row.priority, row.route, row.status, Boolean(row.sent_at), row.msg_ct], ["family.plan", "urgent", "now", "sent", true, null]);
  // the beacon: only the person's own message
  assert.equal((await call("POST", "/push/opened", { actor: R0, body: { id: r.id } })).json.opened, 0, "another person's delivery is not theirs");
  assert.equal((await call("POST", "/push/opened", { actor: MUM, body: { id: r.id } })).json.opened, 1);
  assert.ok(store._raw.deliveries.get(r.id).opened_at);
  assert.equal((await call("POST", "/push/opened", { actor: MUM, body: { id: "nope" } })).status, 400);
});

test("§ A: digest is queued (sealed) and flushed at 13:00 as ONE notification; nothing twice; quiet hours hold urgent until the wake time", async () => {
  at("2026-12-01T12:10:00Z"); calls.length = 0;
  const a = await notify(ctx(), n0({ topic: "family.unticked", priority: "digest", title: "Не отмечено: 2" }), { now: clockAt });
  const b = await notify(ctx(), n0({ topic: "family.soon", priority: "digest", title: "Через 15 минут — бассейн" }), { now: clockAt });
  assert.equal(a.status, "queued"); assert.equal(b.status, "queued"); assert.ok(store._raw.deliveries.get(a.id).msg_ct, "sealed while it waits");
  assert.doesNotMatch(store._raw.deliveries.get(a.id).msg_ct, /Не отмечено/, "not in the clear");
  assert.equal(inbox(mumBrowser).length, 0);
  at("2026-12-01T12:55:00Z"); assert.equal((await flushDigests(ctx(), clockAt)).rows, 0, "not before the slot");
  at("2026-12-01T13:02:00Z"); const late = await notify(ctx(), n0({ topic: "family.soon", priority: "digest", title: "после слота" }), { now: clockAt });
  at("2026-12-01T13:03:00Z"); const f = await flushDigests(ctx(), clockAt);
  assert.deepEqual(f, { people: 1, rows: 2 });
  const got = inbox(mumBrowser);
  assert.equal(got.length, 1, "one notification per flush"); assert.equal(got[0].title, "Сводка 13:00"); assert.match(got[0].body, /^2 события: /);
  assert.equal(store._raw.deliveries.get(a.id).flush_id, got[0].id, "the beacon id of a digest is its flush id");
  at("2026-12-01T13:08:00Z"); assert.equal((await flushDigests(ctx(), clockAt)).rows, 0, "a second tick in the same slot sends nothing");
  assert.equal(store._raw.deliveries.get(late.id).status, "queued", "arrived after 13:00 → waits for 19:00");
  // the digest beacon marks every row of the flush
  assert.equal((await call("POST", "/push/opened", { actor: MUM, body: { id: got[0].id } })).json.opened, 2);
  // quiet hours: 23:10 → held; 06:00 is still quiet (no wake item → 07:00); released at 07:00
  at("2026-12-01T23:10:00Z"); calls.length = 0;
  const h = await notify(ctx(), n0({ title: "ночью" }), { now: clockAt });
  assert.equal(h.status, "held"); assert.equal(inbox(mumBrowser).length, 0);
  at("2026-12-02T06:00:00Z"); assert.equal((await releaseHeld(ctx(), clockAt)).rows, 0);
  at("2026-12-02T07:00:00Z"); assert.equal((await releaseHeld(ctx(), clockAt)).rows, 1);
  assert.equal(inbox(mumBrowser).at(-1).title, "ночью");
  assert.equal(store._raw.deliveries.get(h.id).msg_ct, null, "wiped once sent");
});

test("§ A: «Нет» drops, «Сводка» queues an urgent family trigger; the U3 runner tick goes through the same function", async () => {
  at("2026-12-02T10:00:00Z"); calls.length = 0;
  assert.equal((await call("PUT", "/notify/prefs", { actor: MUM, body: { group: "family", mode: "off" } })).status, 200);
  const off = await notify(ctx(), n0(), { now: clockAt });
  assert.equal(off.status, "off"); assert.equal(inbox(mumBrowser).length, 0);
  await call("PUT", "/notify/prefs", { actor: MUM, body: { group: "family", mode: "digest" } });
  assert.equal((await notify(ctx(), n0(), { now: clockAt })).status, "queued");
  // the own test message ignores preferences and quiet hours
  const t = await call("POST", "/push/test", { actor: MUM });
  assert.equal(t.json.ok, 1);
  await call("PUT", "/notify/prefs", { actor: MUM, body: { group: "family", mode: "now" } });
  // pushTick (bus 183 U3) logs through notify: its deliveries are family.* urgent rows
  const before = store._raw.deliveries.size;
  await pushTick(clockAt, store, kek, push);
  for (const d of [...store._raw.deliveries.values()].slice(before)) { assert.match(d.topic, /^family\./); assert.equal(d.priority, "urgent"); }
});

test("§ A: info goes only into the 07:40 letter (one per person); a failed letter is retried, never doubled", async () => {
  at("2026-12-02T23:30:00Z");
  const i = await notify(ctx(), n0({ topic: "r0.info", priority: "info", personId: P.r0, title: "Отчёт агента: фаза 2 закрыта", url: "/ru/family/os/pult" }), { now: clockAt });
  assert.equal(i.status, "email");
  const letters = [], whoOf = async (pid) => ({ email: pid === P.r0 ? E.r0 : null, lang: "ru" });
  let fail = true;
  const mail = async (l) => { if (fail) { fail = false; return false; } letters.push(l); return true; };
  at("2026-12-03T07:30:00Z"); assert.equal((await morningLetters(ctx(), clockAt, mail, whoOf)).letters, 0, "not before 07:40");
  at("2026-12-03T07:40:00Z"); assert.equal((await morningLetters(ctx(), clockAt, mail, whoOf)).letters, 0, "first try fails");
  assert.equal(store._raw.deliveries.get(i.id).status, "email", "put back");
  at("2026-12-03T07:45:00Z"); assert.equal((await morningLetters(ctx(), clockAt, mail, whoOf)).letters, 1);
  at("2026-12-03T07:46:00Z"); assert.equal((await morningLetters(ctx(), clockAt, mail, whoOf)).letters, 0);
  assert.equal(letters.length, 1); assert.deepEqual(letters[0].items, [{ title: "Отчёт агента: фаза 2 закрыта" }]); assert.equal(letters[0].to, E.r0);
});

// ======================= B2 relay =======================
test("relay: HMAC verified (relay.py formula), 5-minute window, a nonce is accepted once ACROSS all three endpoints", async () => {
  at("2026-12-03T10:00:00Z"); calls.length = 0;
  // the formula, independently: hex(HMAC-SHA256(secret, ts \n nonce \n hex(sha256(body))))
  const body = Buffer.from('{"a":1}'), want = createHmac("sha256", RELAY_KEY).update(`1700000000\n${"a".repeat(32)}\n${createHash("sha256").update(body).digest("hex")}`).digest("hex");
  assert.equal(relaySign(RELAY_KEY, "1700000000", "a".repeat(32), body), want);
  const n = nonce();
  assert.equal((await relay("POST", "items", item("rusjaz.fix-1"), { n })).status, 201);
  assert.equal(inbox(r0Browser).at(-1).title, "Нужно ваше решение");
  assert.equal(inbox(r0Browser).at(-1).body, "RusJAz: выпустить исправление входа");
  assert.equal(inbox(r0Browser).at(-1).url, "/ru/family/os/pult/r/rusjaz.fix-1");
  assert.equal((await relay("POST", "items", item("rusjaz.fix-1"), { n })).status, 401, "replay on the same endpoint");
  assert.equal((await relay("POST", "heartbeat", { relayVersion: "b1-0.1", sentAt: "2026-12-03T10:00:00Z", pendingItems: 0, rejectedFiles: 0, card: { present: false } }, { n })).status, 401, "replay on another endpoint");
  assert.equal((await relay("GET", "decisions", undefined, { n })).status, 401, "replay on a GET");
  assert.equal((await relay("POST", "items", item("x1"), { ts: Math.floor(clockAt.getTime() / 1000) - 301 })).status, 401, "older than 5 minutes");
  assert.equal((await relay("POST", "items", item("x1"), { ts: Math.floor(clockAt.getTime() / 1000) + 301 })).status, 401, "from the future");
  assert.equal((await relay("POST", "items", item("x1"), { key: "another-key-0123456789abcdef0123456789" })).status, 401, "wrong key");
  assert.equal((await relay("POST", "items", item("x1"), { sig: "z".repeat(64) })).status, 401);
  // a forged request does not burn a nonce
  const m = nonce();
  assert.equal((await relay("POST", "items", item("x2"), { n: m, key: "another-key-0123456789abcdef0123456789" })).status, 401);
  assert.equal((await relay("POST", "items", item("x2"), { n: m })).status, 201);
  // pure helper agrees
  const v = await verifyRelay({ headers: { "x-relay-ts": "100", "x-relay-nonce": "b".repeat(32), "x-relay-sig": relaySign(RELAY_KEY, "100", "b".repeat(32), Buffer.alloc(0)) }, raw: Buffer.alloc(0), secret: RELAY_KEY, now: new Date(100_000), takeNonce: async () => true });
  assert.equal(v.ok, true);
});

test("relay: items are validated (allow-list, caps, PII, topics), idempotent by (id, hash); a change re-announces an open item only", async () => {
  at("2026-12-03T10:05:00Z"); calls.length = 0;
  for (const [bad, err] of [[{ ...item("a1"), options: ["approve"] }, "unknown_field"], [item("a1", { title: "x".repeat(61) }), "bad_title"], [item("a1", { ask: "" }), "bad_ask"],
    [item("a1", { ask: "Позвонить +44 7700 900123" }), "pii"], [item("a1", { risk: "write to someone@example.test" }), "pii"], [item("a1", { topic: "system.silent" }), "bad_topic"],
    [item("system.x", { topic: "r0.decision" }), "bad_id"], [item("../a"), "bad_id"], [item("a1", { priority: "now" }), "bad_priority"]]) {
    const r = await relay("POST", "items", bad); assert.equal(r.status, 422, err); assert.equal(r.json.error, err);
  }
  assert.equal(cleanItem(item("a1")).item.risk, "Низкий, откат одной кнопкой");
  assert.equal(itemHash(cleanItem(item("a1")).item), itemHash(cleanItem({ ...item("a1") }).item));
  const dup = await relay("POST", "items", item("rusjaz.fix-1"));
  assert.deepEqual([dup.status, dup.json.duplicate], [200, true]); assert.equal(inbox(r0Browser).length, 0, "a resend after a lost relay state is a no-op");
  const ch = await relay("POST", "items", item("rusjaz.fix-1", { ask: "Выпустить исправление входа в RusJAz сегодня?" }));
  assert.deepEqual([ch.status, ch.json.updated], [200, true]); assert.equal(inbox(r0Browser).length, 1);
  assert.equal(inbox(r0Browser)[0].tag, "pult-rusjaz.fix-1", "the screen replaces the older one");
  const info = await relay("POST", "items", { id: "cowork.report-7", topic: "r0.info", priority: "info", title: "Отчёт агента готов", ask: "Отчёт лежит в папке" });
  assert.equal(info.status, 201); assert.equal(inbox(r0Browser).length, 1, "info → the morning letter, not the screen");
});

test("a non-R0 role gets 403 on every /pult and /relay route (member, child, another owner, guest; relay actor off its routes)", async () => {
  const pultRoutes = [["GET", "/pult"], ["GET", "/pult/items/rusjaz.fix-1"], ["POST", "/pult/items/rusjaz.fix-1/stepup"], ["POST", "/pult/items/rusjaz.fix-1/decide"], ["POST", "/pult/items/rusjaz.fix-1/later"]];
  const relayRoutes = [["POST", "/relay/v1/items"], ["GET", "/relay/v1/decisions"], ["POST", "/relay/v1/heartbeat"]];
  for (const actor of [MUM, KID, OTHER_ADMIN]) for (const [m, p] of [...pultRoutes, ...relayRoutes]) {
    const r = await call(m, p, { actor, body: m === "POST" ? { decision: "approve" } : undefined });
    assert.equal(r.status, 403, `${actor} ${m} ${p}`);
  }
  // R0 through the member door is not R0 either (the site signs the owner as admin:)
  assert.equal((await call("GET", "/pult", { actor: `member:${E.r0}` })).status, 403);
  // the relay's actor reaches nothing else
  for (const [m, p] of [["GET", "/pult"], ["GET", "/me"], ["GET", "/people"], ["POST", "/relay/v1/other"]]) assert.equal((await call(m, p, { actor: RELAY, body: m === "POST" ? {} : undefined })).status, 403, `relay ${m} ${p}`);
  assert.equal((await call("GET", "/pult")).status, 200, "R0 itself");
  // owner-only groups in «Что присылать»
  assert.equal((await call("PUT", "/notify/prefs", { actor: MUM, body: { group: "decisions", mode: "off" } })).status, 403);
  assert.deepEqual((await call("GET", "/notify/prefs", { actor: MUM })).json.groups.map((g) => g.group), ["family"]);
  assert.deepEqual((await call("GET", "/notify/prefs", { actor: R0 })).json.groups.map((g) => g.group), ["decisions", "alerts", "reports", "family"]);
  assert.equal(routeClass("/pult/items/rusjaz.fix-1/decide"), "/pult/items/:id/decide");
  assert.equal(routeClass("/relay/v1/items"), "/relay/v1/items");
});

test("Пульт off (no PULT_ENABLED / R0) → 404 on /pult, 503 on /relay; no relay key → 503 relay_off (fail-closed)", async () => {
  assert.equal(pultConfig({}), null); assert.equal(pultConfig({ PULT_ENABLED: "1" }), null); assert.equal(pultConfig({ PULT_ENABLED: "on", PULT_R0_EMAIL: E.r0 }), null);
  assert.deepEqual(pultConfig({ PULT_ENABLED: "1", PULT_R0_EMAIL: " R0@Example.test " }), { r0Email: E.r0 });
  assert.equal(await loadRelayKey(async () => "short", "/x"), null); assert.equal(await loadRelayKey(async () => { throw new Error("ENOENT"); }, "/x"), null);
  assert.equal(await loadRelayKey(async () => `${RELAY_KEY}\n`, "/x"), RELAY_KEY);
  for (const [pult, relayKey, pultStatus, relayStatus] of [[null, RELAY_KEY, 404, 503], [{ r0Email: E.r0 }, null, 200, 503]]) {
    const s = createServer(createApp({ store: memoryStore(), secret: SECRET, masterKey: randomBytes(32), passkeys: PK, pult, relayKey })).listen(0);
    await new Promise((r) => s.once("listening", r));
    const b = `http://127.0.0.1:${s.address().port}`;
    const go = async (m, p, actor, headers = {}) => { const h = await signMediaRequest({ secret: SECRET, method: m, path: p, actor, body: "" }); return (await fetch(b + p, { method: m, headers: { ...h, ...headers } })).status; };
    assert.equal(await go("GET", "/pult", R0), pultStatus);
    const n = nonce(), ts = String(Math.floor(Date.now() / 1000));
    assert.equal(await go("GET", "/relay/v1/decisions", RELAY, { "x-relay-ts": ts, "x-relay-nonce": n, "x-relay-sig": relaySign(RELAY_KEY, ts, n, Buffer.alloc(0)) }), relayStatus);
    s.close();
  }
});

// ======================= B3 decisions with step-up =======================
async function enrol(actor) {
  const a = softAuthenticator({ origin: ORIGIN, rpID: RP });
  const o = await call("POST", "/passkeys/register/options", { actor, body: {} });
  const v = await call("POST", "/passkeys/register/verify", { actor, body: { challenge_id: o.json.challenge_id, response: a.register(o.json.options), ua: "Mozilla/5.0 (iPhone)" } });
  assert.equal(v.status, 201, JSON.stringify(v.json));
  return a;
}

test("a decision without a valid step-up is rejected; with Face ID it is recorded once, stepUp: true, and reaches the relay", async () => {
  at("2026-12-03T11:00:00Z");
  const id = "rusjaz.fix-1";
  // no passkey yet → step-up cannot even start
  assert.equal((await call("POST", `/pult/items/${id}/stepup`, { body: { decision: "approve" } })).json.error, "no_passkey");
  const face = await enrol(R0), mumKey = await enrol(MUM);
  // no challenge
  for (const body of [{ decision: "approve" }, { decision: "approve", challenge_id: "00000000-0000-4000-8000-000000000000", response: {} }]) {
    const r = await call("POST", `/pult/items/${id}/decide`, { body }); assert.equal(r.status, 401); assert.equal(r.json.error, "step_up_required");
  }
  const opts = async (decision) => (await call("POST", `/pult/items/${id}/stepup`, { body: { decision } })).json;
  // the options are limited to R0's own keys, user verification required
  const o1 = await opts("approve");
  assert.equal(o1.options.userVerification, "required"); assert.deepEqual(o1.options.allowCredentials.map((c) => c.id), [b64u(face.credId)]);
  // a forged signature
  assert.equal((await call("POST", `/pult/items/${id}/decide`, { body: { decision: "approve", challenge_id: o1.challenge_id, response: face.assert(o1.options, { forgeSignature: true }) } })).json.error, "step_up_failed");
  // the challenge is single-use (consumed above)
  assert.equal((await call("POST", `/pult/items/${id}/decide`, { body: { decision: "approve", challenge_id: o1.challenge_id, response: face.assert(o1.options) } })).json.error, "step_up_required");
  // a challenge for «approve» cannot carry «reject»
  const o2 = await opts("approve");
  assert.equal((await call("POST", `/pult/items/${id}/decide`, { body: { decision: "reject", challenge_id: o2.challenge_id, response: face.assert(o2.options) } })).json.error, "step_up_required");
  // someone else's key (mum signs R0's challenge)
  const o3 = await opts("approve");
  assert.equal((await call("POST", `/pult/items/${id}/decide`, { body: { decision: "approve", challenge_id: o3.challenge_id, response: mumKey.assert(o3.options) } })).json.error, "step_up_failed");
  // a challenge older than 5 minutes
  const o4 = await opts("approve"); at("2026-12-03T11:06:00Z");
  assert.equal((await call("POST", `/pult/items/${id}/decide`, { body: { decision: "approve", challenge_id: o4.challenge_id, response: face.assert(o4.options) } })).json.error, "step_up_required");
  // nothing was written
  assert.deepEqual((await relay("GET", "decisions")).json.decisions, []);
  // the real thing
  const o5 = await opts("approve");
  const ok = await call("POST", `/pult/items/${id}/decide`, { body: { decision: "approve", challenge_id: o5.challenge_id, response: face.assert(o5.options) } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const o6 = await opts("reject");
  assert.equal(o6.error, "decided", "decided items accept no further step-up");
  const ds = (await relay("GET", "decisions", undefined, { query: "?since=1970-01-01T00:00:00Z" })).json.decisions;
  assert.deepEqual(ds, [{ id, decision: "approve", decidedAt: "2026-12-03T11:06:00.000Z", stepUp: true }]);
  // since is inclusive; a later cursor is empty
  assert.equal((await relay("GET", "decisions", undefined, { query: "?since=2026-12-03T11:06:00.000Z" })).json.decisions.length, 1);
  assert.equal((await relay("GET", "decisions", undefined, { query: "?since=2026-12-03T11:06:01Z" })).json.decisions.length, 0);
  assert.equal((await relay("GET", "decisions", undefined, { query: "?since=yesterday" })).status, 400);
  // append-only in memory too
  assert.throws(() => { store._raw.r0decisions[0].decision = "reject"; }, TypeError);
  // a resend of the decided item does not re-open or re-announce it
  calls.length = 0;
  assert.equal((await relay("POST", "items", item(id, { title: "изменённый заголовок" }))).status, 200);
  assert.equal((await call("GET", `/pult/items/${id}`)).json.item.status, "approved"); assert.equal(inbox(r0Browser).length, 0);
});

test("«Позже» needs no step-up, is recorded with stepUp: false and goes into the next digest", async () => {
  at("2026-12-03T11:30:00Z"); calls.length = 0;
  assert.equal((await relay("POST", "items", item("act.council-link", { priority: "digest", title: "Акт: удалить ссылку для совета" }))).status, 201);
  assert.equal(inbox(r0Browser).length, 0, "digest priority → queued");
  const l = await call("POST", "/pult/items/act.council-link/later");
  assert.equal(l.status, 200);
  assert.equal((await call("GET", "/pult")).json.items.find((x) => x.id === "act.council-link").status, "later", "still waits for R0");
  at("2026-12-03T13:01:00Z");
  await flushDigests(ctx(), clockAt);
  const got = inbox(r0Browser); assert.equal(got.length, 1); assert.equal(got[0].url, "/ru/family/os/pult");
  const ds = (await relay("GET", "decisions", undefined, { query: "?since=2026-12-03T11:30:00Z" })).json.decisions;
  assert.deepEqual(ds.map((d) => [d.id, d.decision, d.stepUp]), [["act.council-link", "later", false]]);
});

// ======================= B2 escalation and «Система молчит» =======================
test("escalation: an urgent Пульт item unopened for 2 h gets exactly ONE letter (a failed letter is retried, never doubled; opened → none)", async () => {
  at("2026-12-04T09:00:00Z"); calls.length = 0;
  assert.equal((await relay("POST", "items", item("deploy.esc-1", { title: "Выпуск ждёт одобрения" }))).status, 201);
  assert.equal((await relay("POST", "items", item("deploy.esc-2", { title: "Второй выпуск" }))).status, 201);
  await call("GET", "/pult/items/deploy.esc-2"); // R0 opened this one
  await call("GET", "/pult/items/x2"); // and the one left open by the HMAC test (else it is escalated too — rightly)
  const letters = []; let down = true;
  const mail = async (l) => { if (down) return false; letters.push(l); return true; };
  const run = () => escalate(ctx(), clockAt, mail, { r0Email: E.r0, itemOf: (id) => store.r0Item(id) });
  at("2026-12-04T10:59:00Z"); assert.equal((await run()).letters, 0, "not before 2 h");
  at("2026-12-04T11:01:00Z"); assert.equal((await run()).letters, 0, "mail down");
  down = false;
  at("2026-12-04T11:06:00Z"); assert.deepEqual(await run(), { letters: 1, rows: 1 });
  for (const t of ["2026-12-04T11:11:00Z", "2026-12-04T13:00:00Z", "2026-12-05T09:00:00Z"]) { at(t); assert.equal((await run()).letters, 0, t); }
  assert.equal(letters.length, 1); assert.deepEqual(letters[0].items, [{ title: "Выпуск ждёт одобрения" }]);
  assert.equal(letters[0].to, E.r0); assert.equal(letters[0].kind, "urgent");
  // a family urgent message is never escalated by letter
  at("2026-12-05T10:00:00Z"); await notify(ctx(), n0(), { now: clockAt });
  at("2026-12-05T13:00:00Z"); assert.equal((await run()).letters, 0);
  assert.equal(ESCALATE_AFTER_MS, 7_200_000);
});

test("«Система молчит»: no heartbeat for 24 h, or no 07:40 card by 09:00 → system.silent (urgent, through quiet hours), once a day; a heartbeat resolves it", async () => {
  assert.deepEqual(silentDue(new Date("2026-12-06T08:59:00Z"), { lastHeartbeat: new Date("2026-12-06T08:58:00Z"), cardToday: false }), []);
  assert.deepEqual(silentDue(new Date("2026-12-06T09:00:00Z"), { lastHeartbeat: new Date("2026-12-06T08:58:00Z"), cardToday: false }).map((x) => x.reason), ["card"]);
  assert.deepEqual(silentDue(new Date("2026-12-06T10:00:00Z"), { lastHeartbeat: new Date("2026-12-05T09:59:00Z"), cardToday: true }).map((x) => x.reason), ["hb"]);
  assert.deepEqual(silentDue(new Date("2026-12-06T10:00:00Z"), { lastHeartbeat: null, cardToday: true }).map((x) => x.reason), ["hb"]);
  assert.equal(localMidnight("2026-07-01").toISOString(), "2026-06-30T23:00:00.000Z", "BST");
  // through the routes: R0 at 02:00 (quiet) still gets it
  at("2026-12-07T02:00:00Z"); calls.length = 0;
  const announce = (it) => notify(ctx(), itemNotice(it, P.r0, "ru"), { now: clockAt });
  assert.deepEqual(await silentTick({ store, announce }, clockAt), ["hb"]);
  assert.equal(inbox(r0Browser).at(-1).title, "Система молчит", "breaks quiet hours");
  assert.deepEqual(await silentTick({ store, announce }, clockAt), [], "once a day");
  // the relay comes back: the heartbeat ends it; today's card ends the card one
  at("2026-12-07T09:30:00Z");
  assert.deepEqual(await silentTick({ store, announce }, clockAt), ["card"]);
  const hb = await relay("POST", "heartbeat", { relayVersion: "b1-0.1", sentAt: "2026-12-07T09:30:00Z", pendingItems: 0, rejectedFiles: 1, card: { present: true, mtime: "2026-12-07T07:40:12Z", verdict: "PARTIAL" } });
  assert.equal(hb.status, 200);
  const pult = (await call("GET", "/pult")).json;
  assert.equal(pult.items.some((x) => x.topic === "system.silent"), false, "resolved");
  assert.deepEqual([pult.tiles.check.state, pult.tiles.check.verdict, pult.tiles.agents.state, pult.tiles.pilot.state], ["warn", "PARTIAL", "ok", "unknown"]);
  assert.equal((await relay("POST", "heartbeat", { relayVersion: "b1", pendingItems: -1, rejectedFiles: 0 })).status, 422);
  // tiles say only what is known
  const t = tiles(new Date("2026-12-07T12:00:00Z"), { lastHeartbeat: null });
  assert.deepEqual([t.check.state, t.agents.state, t.pilot.state], ["unknown", "unknown", "unknown"]);
});

test("Пульт page data: waiting items urgent first; «Сегодня» lists today's items and decisions; nothing from another day", async () => {
  at("2026-12-07T12:00:00Z");
  const v = (await call("GET", "/pult")).json;
  assert.equal(v.date, "2026-12-07");
  for (const x of v.items) assert.ok(["open", "later"].includes(x.status));
  const rank = { urgent: 0, digest: 1, info: 2 };
  assert.deepEqual(v.items.map((x) => rank[x.priority]), [...v.items.map((x) => rank[x.priority])].sort());
  for (const e of v.today) assert.ok(e.at >= "2026-12-07");
  const one = (await call("GET", "/pult/items/act.council-link")).json;
  assert.equal(one.item.ifLater, "Напомню в 19:00"); assert.equal(one.step_up.available, true); assert.equal(one.step_up.keys, 1);
  assert.equal((await call("GET", "/pult/items/nope.missing")).status, 404);
  assert.equal((await call("GET", "/pult/items/..%2Fx")).status, 400);
});

test("relay: a flood of forged requests does not lock the real relay out (no shared failure budget)", async () => {
  at("2026-12-08T10:00:00Z");
  for (let i = 0; i < 80; i++) assert.equal((await relay("GET", "decisions", undefined, { key: "forged-key-0123456789abcdef0123456789abcd" })).status, 401);
  assert.equal((await relay("GET", "decisions")).status, 200, "the real relay still gets in");
});
