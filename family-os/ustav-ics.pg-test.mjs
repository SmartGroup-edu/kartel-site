// bus 183 U4 on real Postgres, served AS kfo_app: the personal feed carries the seeded schedule (end times, pillars, the
// first occurrence as DTSTART), a paused day as EXDATE, today's approved task and tomorrow's only once the plan is approved;
// never a cancelled task or another member's. Dates come back from Postgres as YYYY-MM-DD (to_char), as the feed needs.
// Needs a disposable Postgres (drops the public schema):  FAMILY_OS_TEST_DATABASE_URL=postgres://… npm run test:pg
// Synthetic people only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import pg from "pg";
import { pgStore } from "./store.mjs";
import { createApp, appRolePool } from "./server.mjs";
import { defaultSchedule } from "./ustav.mjs";
import { newDataKey, seal } from "./crypto.mjs";
import { signMediaRequest } from "../app/lib/media-signature.mjs";

const URL_ = process.env.FAMILY_OS_TEST_DATABASE_URL ?? process.env.npm_config_pg_url;
if (!URL_) throw new Error("FAMILY_OS_TEST_DATABASE_URL is required (a disposable Postgres)");
const pool = new pg.Pool({ connectionString: URL_, max: 4 });
const SECRET = "os-ustav-ics-pg-secret-at-least-32-chars!!", A = "parent@example.test", kek = randomBytes(32), P = {}, TOK = {};
const TODAY = "2026-12-01", TOMORROW = "2026-12-02";
let store, app, server, base;

const task = async (id, date, person, title, extra = {}) => {
  const { dek, wrapped } = newDataKey(kek, "task", id);
  try { await store.insertTask({ id, plan_date: date, kind: "oneoff", origin: "adhoc", assignee_id: person, wrapped_key: wrapped, title_ct: seal(dek, Buffer.from(title), `task:${id}`), state: "approved", approved_by: A, ...extra }, A); } finally { dek.fill(0); }
};
async function feed(k) {
  const path = `/ics/${TOK[k]}`, h = await signMediaRequest({ secret: SECRET, method: "GET", path, actor: "system:ics", body: "" });
  const r = await fetch(base + path, { headers: h });
  assert.equal(r.status, 200);
  return (await r.text()).replace(/\r\n /g, "");
}
const block = (text, summary) => text.split("BEGIN:VEVENT").find((b) => b.includes(`\r\nSUMMARY:${summary.replace(/,/g, "\\,")}\r\n`)) ?? null;

before(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await pool.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  store = pgStore(pool);
  P.f = await store.createPerson({ email: A, name_en: "QA f", name_ru: "QA f", kind: "adult" }, A);
  P.c = await store.createPerson({ email: "child@example.test", name_en: "QA c", name_ru: "QA c", kind: "child" }, A);
  P.c2 = await store.createPerson({ email: "child2@example.test", name_en: "QA c2", name_ru: "QA c2", kind: "child" }, A);
  for (const d of defaultSchedule("child", 10)) await store.seedRoutine({ id: randomUUID(), person_id: P.c, dtstart: TODAY, ...d }, A);
  await store.createPause({ id: randomUUID(), person_id: P.c, from_date: "2026-12-05", to_date: "2026-12-05" }, A);
  await task(randomUUID(), TODAY, P.c, "Убрать комнату", { pillar: "regime", when_slot: "after_school" });
  await task(randomUUID(), TODAY, P.c, "Отменённое", { state: "cancelled" });
  await task(randomUUID(), TODAY, P.c2, "Прописи", { pillar: "knowledge" });
  await task(randomUUID(), TOMORROW, P.c, "Домашнее задание", { pillar: "knowledge", due_time: "17:00", estimate_min: 45 });
  for (const k of ["c", "c2"]) { TOK[k] = randomBytes(32).toString("base64url"); await store.setIcs(P[k], createHash("sha256").update(TOK[k]).digest("hex"), A); }
  app = await appRolePool(pg, pool, URL_, randomBytes(24).toString("hex"));
  server = createServer(createApp({ store: pgStore(app), secret: SECRET, masterKey: kek, clock: () => new Date(`${TODAY}T10:00:00Z`) })).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server?.close(); await app?.end(); await pool.end(); });

test("as kfo_app: schedule with end times and pillars, first occurrence, paused day; own approved tasks; tomorrow after approval", async () => {
  let text = await feed("c");
  assert.match(block(text, "Школа"), /DTSTART;TZID=Europe\/London:20261201T083000\r\nDTEND;TZID=Europe\/London:20261201T150000\r\n[\s\S]*CATEGORIES:Знание/);
  assert.match(block(text, "Дэвид Ллойд, Актон — тренировка и бассейн"), /DTSTART;TZID=Europe\/London:20261202T173000\r\nDTEND;TZID=Europe\/London:20261202T190000\r\n[\s\S]*DESCRIPTION:Устав дня · Сила · тренировка/);
  assert.match(block(text, "Подъём"), /EXDATE;TZID=Europe\/London:20261205T060000\r\n/);
  assert.match(block(text, "Убрать комнату"), /DTSTART;VALUE=DATE:20261201\r\n[\s\S]*DESCRIPTION:План дня утверждён · Режим · после школы/);
  assert.equal(block(text, "Отменённое"), null); assert.equal(block(text, "Прописи"), null);
  assert.equal(block(text, "Домашнее задание"), null, "tomorrow: not approved yet");
  assert.equal(await store.approvePlan(TOMORROW, A, false), true);
  text = await feed("c");
  assert.match(block(text, "Домашнее задание"), /DTSTART;TZID=Europe\/London:20261202T170000\r\nDURATION:PT45M\r\n/);
  assert.ok(block(await feed("c2"), "Прописи"));
});
