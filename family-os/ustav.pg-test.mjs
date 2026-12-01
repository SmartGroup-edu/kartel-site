// bus 183 U1 on real Postgres: the additive schema survives a re-apply on a populated database; pillar CHECKs on routine,
// task_template and task; one seeded default per (person, seed_key) — archived ones included; an edit clears the mark;
// the plan build stamp upserts; a publication is written once per (day, person); kfo_app may not delete either table.
// Needs a disposable Postgres (drops the public schema):  FAMILY_OS_TEST_DATABASE_URL=postgres://… npm run test:pg
// Synthetic people only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { pgStore } from "./store.mjs";
import { defaultSchedule } from "./ustav.mjs";
import { boardTick } from "./board-jobs.mjs";
import { newDataKey, seal } from "./crypto.mjs";
import { randomBytes } from "node:crypto";

const URL_ = process.env.FAMILY_OS_TEST_DATABASE_URL ?? process.env.npm_config_pg_url;
if (!URL_) throw new Error("FAMILY_OS_TEST_DATABASE_URL is required (a disposable Postgres)");
const pool = new pg.Pool({ connectionString: URL_, max: 4 });
let store, sql;
const A = "parent@example.test", D = "2026-12-02";
const P = { c: randomUUID() };
before(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  sql = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  await pool.query(sql);
  store = pgStore(pool);
  P.f = await store.createPerson({ email: "parent@example.test", name_en: "QA f", name_ru: "QA f", kind: "adult" }, A);
  await pool.query("INSERT INTO person (id, email, name_en, name_ru, kind, created_by) VALUES ($1, 'child@example.test', 'QA c', 'QA c', 'child', $2)", [P.c, A]);
  // An existing routine from before U1 — the re-apply must keep it as it was (pillar NULL).
  await pool.query("INSERT INTO routine (id, person_id, kind, title, rrule, dtstart, at_time, created_by) VALUES ($1, $2, 'routine', 'Старое', 'FREQ=DAILY', '2026-11-01', '07:00', $3)", [randomUUID(), P.c, A]);
  await pool.query(sql); // runs on every start and runner tick
});
after(() => pool.end());

test("re-apply on a populated database: old rows keep NULL pillars; parent_title and pillars are checked by the database", async () => {
  const old = (await pool.query("SELECT pillar, until_time, seed_key, seed_default FROM routine WHERE title = 'Старое'")).rows[0];
  assert.deepEqual(old, { pillar: null, until_time: null, seed_key: null, seed_default: null });
  await assert.rejects(pool.query("UPDATE person SET parent_title = 'uncle' WHERE id = $1", [P.f]), /check/i);
  assert.equal(await store.setParentTitle(P.f, "father", A), true);
  assert.equal((await store.listPeople()).find((p) => p.id === P.f).parent_title, "father");
  await assert.rejects(pool.query("UPDATE routine SET pillar = 'joy'"), /check/i, "routine");
  await assert.rejects(pool.query("INSERT INTO task_template (id, wrapped_key, title_ct, mask, dtstart, assignee_id, created_by, pillar) VALUES ($1, 'k', 'c', '1111111', '2026-12-01', $2, $3, 'joy')", [randomUUID(), P.c, A]), /check/i, "task_template");
  await assert.rejects(pool.query("INSERT INTO task (id, plan_date, kind, origin, assignee_id, wrapped_key, title_ct, created_by, pillar) VALUES ($1, '2026-12-01', 'oneoff', 'adhoc', $2, 'k', 'c', $3, 'joy')", [randomUUID(), P.c, A]), /check/i, "task");
  await assert.rejects(pool.query("UPDATE routine SET until_time = '25:00'"), /check/i);
});

test("seed: once per (person, seed_key) — a second seed and a seed after archiving both do nothing; an edit clears the mark", async () => {
  const seed = async () => { let n = 0; for (const d of defaultSchedule("child", 10)) if (await store.seedRoutine({ id: randomUUID(), person_id: P.c, dtstart: D, ...d }, A)) n++; return n; };
  const total = defaultSchedule("child", 10).length;
  assert.equal(await seed(), total);
  assert.equal(await seed(), 0);
  const rows = await store.listRoutines(P.c);
  const school = rows.find((r) => r.seed_key === "school");
  assert.deepEqual([school.pillar, school.at_time, school.until_time, school.seed_default], ["knowledge", "08:30", "15:00", "r0"]);
  assert.equal(await store.updateRoutine(school.id, { at_time: "08:40" }, A), true);
  assert.equal((await store.getRoutine(school.id)).seed_default, null, "edited → the family's own");
  const maths = rows.find((r) => r.seed_key === "maths");
  assert.equal(await store.updateRoutine(maths.id, { archived: true }, A), true);
  assert.equal((await store.getRoutine(maths.id)).seed_default, "example", "archiving keeps the mark");
  assert.equal(await seed(), 0, "archived defaults do not come back");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit WHERE action = 'routine.seed'")).rows[0].n, total);
});

test("plan stamp upserts; a publication is once per (day, person); tasks and templates carry a pillar", async () => {
  await store.markPlanBuilt(D, "system:runner", 2);
  await store.markPlanBuilt(D, A, 0);
  assert.deepEqual(await store.planBuilt(D).then((b) => [b.built_by, b.created]), [A, 0]);
  assert.equal(await store.publishPlan(D, [P.f, P.c], A), 2);
  assert.equal(await store.publishPlan(D, [P.f, P.c], "auto"), 0, "never re-published");
  assert.equal((await store.publication(D, P.c)).approved_by, A);
  const tid = randomUUID(), kid = randomUUID();
  await store.insertTemplate({ id: tid, wrapped_key: "k", title_ct: "c", mask: "1111100", dtstart: D, assignee_id: P.c, pillar: "knowledge", active: false }, A);
  assert.equal((await store.getTemplate(tid)).pillar, "knowledge");
  assert.equal(await store.updateTemplate(tid, { pillar: "virtue" }, A), true);
  assert.equal((await store.getTemplate(tid)).pillar, "virtue");
  assert.equal(await store.insertTask({ id: kid, plan_date: "2026-12-01", kind: "oneoff", origin: "adhoc", assignee_id: P.c, wrapped_key: "k", title_ct: "c", state: "approved", approved_by: A, pillar: "knowledge" }, A), true);
  assert.deepEqual((await store.openKnowledgeBefore(D)).map((t) => [t.id, t.pillar]), [[kid, "knowledge"]]);
  assert.deepEqual(await store.openKnowledgeBefore("2026-12-01"), [], "only days before");
});

test("runner: 20:30 builds tomorrow and stamps it; 07:00 auto-approves the template set and publishes the day once", async () => {
  const kek = randomBytes(32), id = randomUUID(), { dek, wrapped } = newDataKey(kek, "template", id);
  await store.insertTemplate({ id, wrapped_key: wrapped, title_ct: seal(dek, Buffer.from("Домашнее задание"), `template:${id}`), mask: "1111111", dtstart: "2026-12-01", assignee_id: P.c, pillar: "knowledge", active: true }, A);
  const built = await boardTick(new Date("2026-12-03T20:31:00Z"), store, kek); // London = UTC in December
  assert.equal(built.plan.date, "2026-12-04"); assert.equal(built.plan.created, 1);
  assert.equal((await store.planBuilt("2026-12-04")).built_by, "system:runner");
  assert.equal((await store.boardTasks("2026-12-04", "2026-12-04")).find((t) => t.template_id === id).pillar, "knowledge", "the template's pillar is on the task");
  const auto = await boardTick(new Date("2026-12-04T07:01:00Z"), store, kek);
  assert.deepEqual([auto.auto.approved, auto.auto.published], [1, 2]);
  assert.equal((await store.publication("2026-12-04", P.c)).approved_by, "auto");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM event WHERE type = 'plan.published' AND ref = '2026-12-04'")).rows[0].n, 2);
});

test("privileges: kfo_app upserts the stamp, inserts publications and sets only notified_at; deletes neither", async () => {
  await pool.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kfo_app') THEN CREATE ROLE kfo_app; END IF; END $$");
  await pool.query(await readFile(new URL("./roles.sql", import.meta.url), "utf8"));
  const has = async (t, p) => (await pool.query("SELECT has_table_privilege('kfo_app', $1, $2) AS ok", [t, p])).rows[0].ok;
  const col = async (t, c) => (await pool.query("SELECT has_column_privilege('kfo_app', $1, $2, 'UPDATE') AS ok", [t, c])).rows[0].ok;
  for (const t of ["ustav_plan", "plan_publication"]) { assert.equal(await has(t, "INSERT"), true, t); assert.equal(await has(t, "SELECT"), true, t); assert.equal(await has(t, "DELETE"), false, t); }
  assert.equal(await col("plan_publication", "notified_at"), true);
  for (const c of ["approved_by", "person_id", "plan_date", "at"]) assert.equal(await col("plan_publication", c), false, c);
  for (const c of ["built_at", "built_by", "created"]) assert.equal(await col("ustav_plan", c), true, c);
  for (const [t, c] of [["routine", "pillar"], ["routine", "until_time"], ["routine", "seed_default"], ["task", "pillar"], ["task_template", "pillar"], ["person", "parent_title"]])
    assert.equal(await col(t, c), true, `${t}.${c} by the table grant`);
});
