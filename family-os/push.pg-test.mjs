// bus 183 U3 on real Postgres: the additive push tables survive a re-apply; their CHECKs; a re-subscription of the same
// browser keeps its row and moves it; the runner's ledger claims once and releases on retry; «план утверждён» is claimed
// once through notified_at; kfo_app may insert/update subscriptions but never delete them and has no access to the ledger.
// Needs a disposable Postgres (drops the public schema):  FAMILY_OS_TEST_DATABASE_URL=postgres://… npm run test:pg
// Synthetic people only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID, randomBytes, createECDH } from "node:crypto";
import pg from "pg";
import { pgStore } from "./store.mjs";
import { appRolePool } from "./server.mjs";
import { subscribe, openSub } from "./push.mjs";
import { cleanSubscription, endpointHash, b64u } from "./webpush.mjs";

const URL_ = process.env.FAMILY_OS_TEST_DATABASE_URL ?? process.env.npm_config_pg_url;
if (!URL_) throw new Error("FAMILY_OS_TEST_DATABASE_URL is required (a disposable Postgres)");
const pool = new pg.Pool({ connectionString: URL_, max: 4 });
let store, sql, app, appStore;
const A = "parent@example.test", D = "2026-12-02", kek = randomBytes(32), P = {};
const browser = () => { const e = createECDH("prime256v1"); e.generateKeys(); return cleanSubscription({ endpoint: `https://fcm.googleapis.com/fcm/send/${b64u(randomBytes(24))}`, keys: { p256dh: b64u(e.getPublicKey()), auth: b64u(randomBytes(16)) } }); };

before(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  sql = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  await pool.query(sql);
  store = pgStore(pool);
  P.f = await store.createPerson({ email: A, name_en: "QA f", name_ru: "QA f", kind: "adult" }, A);
  P.c = await store.createPerson({ email: "child@example.test", name_en: "QA c", name_ru: "QA c", kind: "child" }, A);
  await subscribe(store, kek, P.c, browser(), "ios"); // a row from before the re-apply
  await pool.query(sql); // runs on every start and runner tick
  app = await appRolePool(pg, pool, URL_, randomBytes(24).toString("hex"));
  appStore = pgStore(app);
});
after(async () => { await app?.end(); await pool.end(); });

test("re-apply keeps rows; CHECKs on endpoint_hash, device, reason, ledger key and outcome", async () => {
  assert.equal((await store.listPushSubs(P.c)).length, 1);
  const id = randomUUID();
  await assert.rejects(pool.query("INSERT INTO push_subscription (id, person_id, endpoint_hash, wrapped_key, sub_ct, device) VALUES ($1, $2, 'https://x', 'w', 'c', 'ios')", [id, P.c]), /check/i);
  await assert.rejects(pool.query("INSERT INTO push_subscription (id, person_id, endpoint_hash, wrapped_key, sub_ct, device) VALUES ($1, $2, $3, 'w', 'c', 'toaster')", [id, P.c, "a".repeat(64)]), /check/i);
  await assert.rejects(pool.query("UPDATE push_subscription SET revoked_reason = 'whim'"), /check/i);
  await assert.rejects(pool.query("INSERT INTO push_sent (person_id, key, family_date, outcome) VALUES ($1, 'wake:Подъём', $2, 'sent')", [P.c, D]), /check/i, "a key carries no text");
  await assert.rejects(pool.query("INSERT INTO push_sent (person_id, key, family_date, outcome) VALUES ($1, $2, $3, 'maybe')", [P.c, `wake:${D}`, D]), /check/i);
  assert.equal(await store.claimPush(P.c, `soon:${randomUUID()}:${D}`, D), true, "a soon key fits the CHECK");
});

test("as kfo_app: subscribe, move a shared browser, deliver state, own revoke, plan claim; sealed at rest", async () => {
  const shared = browser();
  const a = await subscribe(appStore, kek, P.f, shared, "android");
  const row = (await pool.query("SELECT * FROM push_subscription WHERE id = $1", [a.id])).rows[0];
  assert.equal(row.endpoint_hash, endpointHash(shared.endpoint));
  assert.equal(JSON.stringify(row).includes("/fcm/send/"), false, "endpoint sealed"); assert.equal(JSON.stringify(row).includes(shared.auth), false);
  assert.deepEqual(openSub(kek, row), shared);
  const b = await subscribe(appStore, kek, P.c, shared, "android");
  assert.equal(b.id, a.id); assert.equal(b.moved, true);
  assert.equal((await appStore.listPushSubs(P.f)).length, 0); assert.equal((await appStore.listPushSubs(P.c)).length, 2);
  assert.equal(await appStore.pushFail(a.id), 1); await appStore.pushOk(a.id);
  assert.equal((await pool.query("SELECT fail_count, last_ok_at IS NOT NULL AS ok FROM push_subscription WHERE id = $1", [a.id])).rows[0].ok, true);
  assert.equal(await appStore.revokeOwnPushSub(P.f, { hash: endpointHash(shared.endpoint) }), 0, "not theirs");
  assert.equal(await appStore.revokeOwnPushSub(P.c, { hash: endpointHash(shared.endpoint) }), 1);
  assert.deepEqual((await appStore.pushSubscribers()).sort(), [P.c]);
  await pool.query("INSERT INTO plan_publication (plan_date, person_id, approved_by) VALUES ($1, $2, $3)", [D, P.c, A]);
  assert.equal((await appStore.pendingPublications(D, D)).length, 1);
  assert.equal(await appStore.claimPlanNotice(D, P.c), true); assert.equal(await appStore.claimPlanNotice(D, P.c), false, "once");
  await appStore.releasePlanNotice(D, P.c); assert.equal(await appStore.claimPlanNotice(D, P.c), true, "released on retry");
});

test("kfo_app: no DELETE on subscriptions, nothing on the ledger, no UPDATE of endpoint_hash", async () => {
  const code = (p) => p.then(() => "allowed", (e) => e.code);
  assert.equal(await code(app.query("DELETE FROM push_subscription WHERE false")), "42501");
  assert.equal(await code(app.query("SELECT 1 FROM push_sent")), "42501");
  assert.equal(await code(app.query("INSERT INTO push_sent (person_id, key, family_date, outcome) VALUES ($1, $2, $3, 'sent')", [P.c, `wake:${D}`, D])), "42501");
  assert.equal(await code(app.query("UPDATE push_subscription SET endpoint_hash = endpoint_hash WHERE false")), "42501");
});

test("the runner's ledger (owner): claim once, release on retry, keep a failure", async () => {
  const k = `wake:${D}`;
  assert.equal(await store.claimPush(P.f, k, D), true); assert.equal(await store.claimPush(P.f, k, D), false);
  await store.settlePush(P.f, k, "retry"); assert.equal(await store.claimPush(P.f, k, D), true);
  await store.settlePush(P.f, k, "failed");
  assert.equal((await pool.query("SELECT outcome FROM push_sent WHERE person_id = $1 AND key = $2", [P.f, k])).rows[0].outcome, "failed");
  assert.ok((await store.pushLedger(D)).includes(`${P.f}|${k}`));
});

test("the runner's pushTick on Postgres: the wake message once, then 15 minutes before the next item", async () => {
  const { pushTick } = await import("./push.mjs");
  const { vapidFrom } = await import("./webpush.mjs");
  const { generateKeyPairSync } = await import("node:crypto");
  const { defaultSchedule } = await import("./ustav.mjs");
  for (const d of defaultSchedule("child", 10)) await store.seedRoutine({ id: randomUUID(), person_id: P.c, dtstart: "2026-11-30", ...d }, A);
  await subscribe(store, kek, P.c, browser(), "ios");
  const before = (await pool.query("SELECT count(*)::int AS n FROM push_sent WHERE person_id = $1", [P.c])).rows[0].n;
  const calls = [], push = { vapid: vapidFrom(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" })), subject: "https://kartel.org.uk",
    fetchImpl: async (url) => { calls.push(url); return { status: 201 }; } };
  const t = await pushTick(new Date(`${D}T06:00:00Z`), store, kek, push);
  assert.equal(t.due, 1); assert.equal(t.ok, 1);
  assert.equal((await pushTick(new Date(`${D}T06:04:00Z`), store, kek, push)).due, 0, "once");
  assert.equal((await pushTick(new Date(`${D}T07:15:00Z`), store, kek, push)).ok, 1, "Собраться в школу 07:30");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM push_sent WHERE person_id = $1", [P.c])).rows[0].n, before + 2, "one wake, one soon");
  assert.equal((await pushTick(new Date(`${D}T22:30:00Z`), store, kek, push)).due, 0, "quiet");
});
