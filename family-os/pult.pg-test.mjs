// bus 184 «Пульт R0» + § A on real Postgres: the additive tables survive a re-apply; their CHECKs; r0_decisions is
// append-only (UPDATE, DELETE, TRUNCATE refused even for the owner); a decision is one statement (item + ledger) and the
// first one wins; nonces are single-use; the delivery log moves through its states as kfo_app, the escalation claim is
// taken once; kfo_app has no DELETE on the log, the items, the decisions, the heartbeats or the nonces.
// Needs a disposable Postgres (drops the public schema):  FAMILY_OS_TEST_DATABASE_URL=postgres://… npm run test:pg
// Synthetic people only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID, randomBytes } from "node:crypto";
import pg from "pg";
import { pgStore } from "./store.mjs";
import { appRolePool } from "./server.mjs";
import { notify, flushDigests, escalate } from "./notify.mjs";
import { itemHash, cleanItem, decisionsSince } from "./pult.mjs";

const URL_ = process.env.FAMILY_OS_TEST_DATABASE_URL ?? process.env.npm_config_pg_url;
if (!URL_) throw new Error("FAMILY_OS_TEST_DATABASE_URL is required (a disposable Postgres)");
const pool = new pg.Pool({ connectionString: URL_, max: 4 });
let store, sql, app, appStore;
const kek = randomBytes(32), P = {};
const item = (id, o = {}) => cleanItem({ id, topic: "r0.decision", priority: "urgent", title: "Выпуск ждёт одобрения", ask: "Выпустить?", ...o }).item;
const sent = [];
const ctx = (s) => ({ store: s, kek, push: {}, deliver: async (pid, m) => { sent.push({ pid, m }); return { devices: 1, ok: 1 }; }, quiet: async () => false });

before(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  sql = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  await pool.query(sql);
  store = pgStore(pool);
  P.r0 = await store.createPerson({ email: "r0@example.test", name_en: "QA r0", name_ru: "QA r0", kind: "adult" }, "r0@example.test");
  const it = item("seed.before-reapply");
  await store.r0Upsert({ ...it, if_later: "", payload_hash: itemHash(it) }, new Date());
  await pool.query(sql); // runs on every start and runner tick
  app = await appRolePool(pg, pool, URL_, randomBytes(24).toString("hex"));
  appStore = pgStore(app);
});
after(async () => { await app?.end(); await pool.end(); });

test("re-apply keeps rows; CHECKs on items, decisions, deliveries, heartbeats, nonces, prefs", async () => {
  assert.ok(await store.r0Item("seed.before-reapply"));
  const bad = (q, a) => assert.rejects(pool.query(q, a), /check|violates/i, q);
  await bad("INSERT INTO r0_items (id, topic, priority, title, ask, payload_hash) VALUES ('../x', 'r0.decision', 'urgent', 't', 'a', $1)", ["a".repeat(64)]);
  await bad("INSERT INTO r0_items (id, topic, priority, title, ask, payload_hash) VALUES ('x', 'r0.whatever', 'urgent', 't', 'a', $1)", ["a".repeat(64)]);
  await bad("INSERT INTO r0_items (id, topic, priority, title, ask, payload_hash) VALUES ('x', 'r0.decision', 'urgent', $2, 'a', $1)", ["a".repeat(64), "t".repeat(61)]);
  await bad("INSERT INTO r0_decisions (item_id, decision, step_up, passkey_id) VALUES ('seed.before-reapply', 'approve', false, NULL)");
  await bad("INSERT INTO r0_decisions (item_id, decision, step_up, passkey_id) VALUES ('seed.before-reapply', 'later', true, $1)", [randomUUID()]);
  await bad("INSERT INTO r0_decisions (item_id, decision, step_up, passkey_id) VALUES ('seed.before-reapply', 'approve', true, NULL)");
  await bad("INSERT INTO push_delivery (id, topic, priority, route, status) VALUES ($1, 'Family.Wake', 'urgent', 'now', 'sent')", [randomUUID()]);
  await bad("INSERT INTO push_delivery (id, topic, priority, route, status, msg_ct) VALUES ($1, 'family.wake', 'urgent', 'now', 'held', 'x')", [randomUUID()]);
  await bad("INSERT INTO relay_nonce (nonce) VALUES ('not-hex')");
  await bad("INSERT INTO relay_heartbeat (relay_version, pending_items, rejected_files, card_present) VALUES ('b1', -1, 0, false)");
  await bad("INSERT INTO notify_pref (person_id, grp, mode) VALUES ($1, 'family', 'loud')", [P.r0]);
});

test("as kfo_app: ingest, decide once (one statement), decisions since; r0_decisions append-only even for the owner", async () => {
  const t0 = new Date("2026-12-03T11:00:00.123Z"), it = item("deploy.pg-1");
  await appStore.r0Upsert({ ...it, if_later: "", payload_hash: itemHash(it) }, t0);
  assert.equal((await appStore.r0Item("deploy.pg-1")).status, "open");
  const pk = randomUUID();
  const at = await appStore.r0Decide("deploy.pg-1", "approve", { stepUp: true, passkeyId: pk }, t0);
  assert.equal(new Date(at).toISOString(), t0.toISOString());
  assert.equal(await appStore.r0Decide("deploy.pg-1", "reject", { stepUp: true, passkeyId: pk }, t0), null, "the first decision wins");
  assert.equal((await appStore.r0Item("deploy.pg-1")).status, "approved");
  // a resend does not re-open
  await appStore.r0Upsert({ ...it, title: "Изменено", if_later: "", payload_hash: "b".repeat(64) }, t0);
  assert.equal((await appStore.r0Item("deploy.pg-1")).status, "approved");
  const r = await decisionsSince(appStore, "2026-12-03T11:00:00.123Z");
  assert.deepEqual(r.body.decisions, [{ id: "deploy.pg-1", decision: "approve", decidedAt: "2026-12-03T11:00:00.123Z", stepUp: true }]);
  for (const q of ["UPDATE r0_decisions SET decision = 'reject'", "DELETE FROM r0_decisions", "TRUNCATE r0_decisions CASCADE"])
    await assert.rejects(pool.query(q), /append-only/, `owner: ${q}`);
  // «Позже» twice, then approve: three rows, all kept
  const it2 = item("deploy.pg-2"); await appStore.r0Upsert({ ...it2, if_later: "", payload_hash: itemHash(it2) }, t0);
  assert.ok(await appStore.r0Decide("deploy.pg-2", "later", { stepUp: false, passkeyId: null }, new Date("2026-12-03T11:01:00Z")));
  assert.ok(await appStore.r0Decide("deploy.pg-2", "later", { stepUp: false, passkeyId: null }, new Date("2026-12-03T11:02:00Z")));
  assert.ok(await appStore.r0Decide("deploy.pg-2", "approve", { stepUp: true, passkeyId: pk }, new Date("2026-12-03T11:03:00Z")));
  assert.deepEqual((await appStore.r0DecisionsSince(new Date("2026-12-03T11:01:00Z"), 10)).map((d) => d.decision), ["later", "later", "approve"]);
});

test("as kfo_app: nonces single-use; heartbeats and card ingest; step-up challenge single-use and bound", async () => {
  const n = randomBytes(16).toString("hex");
  assert.equal(await appStore.relayNonce(n), true); assert.equal(await appStore.relayNonce(n), false);
  const now = new Date("2026-12-03T09:30:00Z");
  await appStore.addHeartbeat({ relay_version: "b1-0.1", pending_items: 0, rejected_files: 0, card_present: true, card_mtime: new Date("2026-12-03T07:40:00Z"), card_verdict: "VERIFIED" }, now);
  assert.equal((await appStore.lastHeartbeat()).card_verdict, "VERIFIED");
  assert.equal(await appStore.cardSince(new Date("2026-12-03T00:00:00Z")), true); assert.equal(await appStore.cardSince(new Date("2026-12-04T00:00:00Z")), false);
  const id = randomUUID(), exp = new Date(now.getTime() + 300_000);
  await appStore.stepUpAdd({ id, email: "r0@example.test", item_id: "deploy.pg-2", decision: "approve", challenge: "c", expires_at: exp });
  assert.equal(await appStore.stepUpTake(id, "r0@example.test", "deploy.pg-2", "reject", now), null, "bound to the decision");
  assert.equal(await appStore.stepUpTake(id, "other@example.test", "deploy.pg-2", "approve", now), null, "bound to the person");
  assert.equal((await appStore.stepUpTake(id, "r0@example.test", "deploy.pg-2", "approve", now)).challenge, "c");
  assert.equal(await appStore.stepUpTake(id, "r0@example.test", "deploy.pg-2", "approve", now), null, "single-use");
});

test("as kfo_app: the delivery log — digest claimed once, text wiped; escalation claimed once; opened by beacon", async () => {
  const s = appStore;
  const q = await notify(ctx(s), { personId: P.r0, topic: "r0.decision", priority: "digest", title: "Акт ждёт", url: "/ru/family/os/pult" }, { now: new Date("2026-12-03T12:10:00Z") });
  assert.equal(q.status, "queued");
  const row = (await pool.query("SELECT * FROM push_delivery WHERE id = $1", [q.id])).rows[0];
  assert.ok(row.msg_ct); assert.equal(row.msg_ct.includes("Акт ждёт"), false, "sealed");
  const [a, b] = await Promise.all([flushDigests(ctx(s), new Date("2026-12-03T13:01:00Z")), flushDigests(ctx(s), new Date("2026-12-03T13:01:00Z"))]);
  assert.equal(a.rows + b.rows, 1, "two ticks at once: one flush");
  const done = (await pool.query("SELECT status, msg_ct, wrapped_key, flush_id FROM push_delivery WHERE id = $1", [q.id])).rows[0];
  assert.deepEqual([done.status, done.msg_ct, done.wrapped_key], ["sent", null, null]);
  assert.equal(await s.markOpened(P.r0, done.flush_id, new Date()), 1, "the digest's beacon");
  // escalation
  const it = item("deploy.pg-esc"); await s.r0Upsert({ ...it, if_later: "", payload_hash: itemHash(it) }, new Date("2026-12-03T09:00:00Z"));
  const u = await notify(ctx(s), { personId: P.r0, topic: "r0.decision", priority: "urgent", title: "Нужно ваше решение", url: "/ru/family/os/pult", itemId: "deploy.pg-esc" }, { now: new Date("2026-12-03T09:00:00Z") });
  assert.equal(u.status, "sent");
  const letters = [];
  const run = (t) => escalate(ctx(s), new Date(t), async (l) => { letters.push(l); return true; }, { r0Email: "r0@example.test", itemOf: (id) => s.r0Item(id) });
  const [x, y] = await Promise.all([run("2026-12-03T11:05:00Z"), run("2026-12-03T11:05:00Z")]);
  assert.equal(x.letters + y.letters, 1); assert.equal(letters.length, 1);
  assert.equal((await run("2026-12-03T12:00:00Z")).letters, 0);
});

test("kfo_app: no DELETE on the log, items, decisions, heartbeats, nonces; no UPDATE of a decision or of an item's id", async () => {
  const code = (p) => p.then(() => "allowed", (e) => e.code);
  for (const t of ["push_delivery", "r0_items", "r0_decisions", "relay_heartbeat", "relay_nonce", "notify_pref"]) assert.equal(await code(app.query(`DELETE FROM ${t}`)), "42501", `DELETE ${t}`);
  assert.equal(await code(app.query("UPDATE r0_decisions SET step_up = true")), "42501");
  assert.equal(await code(app.query("UPDATE r0_items SET id = 'x'")), "42501");
  assert.equal(await code(app.query("UPDATE relay_heartbeat SET pending_items = 0")), "42501");
  assert.equal(await code(app.query("UPDATE push_delivery SET topic = 'family.wake'")), "42501");
  assert.equal(await code(app.query("DELETE FROM pult_stepup WHERE false")), "allowed", "challenges are single-use");
});
