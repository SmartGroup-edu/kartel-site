// bus 183 U1 «Устав дня» — pillars, the weekly schedule, seeded defaults, the day, the plan for tomorrow, publication.
// Synthetic people only; no real names anywhere.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createApp, routeClass } from "./server.mjs";
import { memoryStore } from "./store.mjs";
import { PILLARS, PILLAR_META, cleanPillar, untilOk, roleOf, ageOn, readingMinutes, defaultSchedule, maskOf, dayType, scheduleOn, pillarProgress, overdue } from "./ustav.mjs";
import { signMediaRequest } from "../app/lib/media-signature.mjs";

const SECRET = "os-ustav-183-secret-at-least-32-chars!!";
const TODAY = "2026-12-01", TOMORROW = "2026-12-02"; // Tuesday, Wednesday (GMT: London = UTC)
let server, base, store, nowIso = `${TODAY}T10:00:00Z`;
const ADMIN = "admin:owner@example.test", as = (k) => `member:${E[k]}`;
const E = { f: "parent-a@example.test", m: "parent-b@example.test", c: "child-a@example.test", c2: "child-b@example.test", e: "adult@example.test" };
const P = {};
async function call(method, path, { body, actor = ADMIN } = {}) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const h = await signMediaRequest({ secret: SECRET, method, path, actor, body: raw });
  const r = await fetch(base + path, { method, headers: { ...h, ...(raw ? { "content-type": "application/json" } : {}) }, body: method === "GET" ? undefined : raw });
  const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch { /* none */ }
  return { status: r.status, json, txt };
}
const sched = async (k, who = k) => (await call("GET", `/people/${P[k]}/schedule`, { actor: as(who) })).json;
const item = (s, key) => [...s.weekday, ...s.weekend, ...s.other].find((x) => x.title === key || x.id === key);

before(async () => {
  store = memoryStore();
  server = createServer(createApp({ store, secret: SECRET, masterKey: randomBytes(32), clock: () => new Date(nowIso) })).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, kind] of [["f", "adult"], ["m", "adult"], ["c", "child"], ["c2", "child"], ["e", "adult"]])
    P[k] = (await call("POST", "/people", { body: { email: E[k], name_en: `QA ${k}`, name_ru: `QA ${k}`, kind } })).json.id;
  for (const g of ["f", "m"]) for (const c of ["c", "c2"])
    await call("POST", "/grants", { body: { guardian_id: P[g], child_id: P[c], relation: "parent", scopes: ["routines", "health", "education", "documents"] } });
  await call("PATCH", `/people/${P.c}`, { body: { birth_date: "2016-03-10" } });  // 10
  await call("PATCH", `/people/${P.c2}`, { body: { birth_date: "2020-12-20" } }); // 5
});
after(() => server.close());

// ---------- pure
test("pillars: the four crest pillars, their symbols and colours (bus 183 table)", () => {
  assert.deepEqual(PILLARS, ["regime", "knowledge", "strength", "virtue"]);
  assert.deepEqual(Object.values(PILLAR_META).map((p) => [p.ru, p.symbol, p.colour]), [
    ["Режим", "щит", "#6b6359"], ["Знание", "ключи", "#3f5675"], ["Сила", "мечи, грифон", "#4f6233"], ["Добродетель", "корона, лилии", "#7b1e2d"]]);
  assert.equal(cleanPillar(undefined), undefined); assert.equal(cleanPillar(null), null); assert.equal(cleanPillar("virtue"), "virtue");
  for (const bad of ["health", "", 1, "Режим"]) assert.equal(cleanPillar(bad), false, String(bad));
  assert.equal(untilOk("08:30", "15:00"), true); assert.equal(untilOk("08:30", null), true);
  assert.equal(untilOk("15:00", "08:30"), false); assert.equal(untilOk(null, "15:00"), false, "an end needs a start"); assert.equal(untilOk("08:30", "25:00"), false);
});

test("roles come from the record — kind, the parent grant, parent_title — never from a name", () => {
  const g = [{ guardian_id: "f", child_id: "c", relation: "parent" }, { guardian_id: "r", child_id: "c", relation: "relative" }, { guardian_id: "x", child_id: "c", relation: "parent", revoked_at: new Date() }];
  assert.equal(roleOf({ id: "f", kind: "adult", parent_title: "father" }, g), "father");
  assert.equal(roleOf({ id: "f", kind: "adult", parent_title: "mother" }, g), "mother");
  assert.equal(roleOf({ id: "f", kind: "adult" }, g), "parent", "a parent without a title");
  assert.equal(roleOf({ id: "r", kind: "adult", parent_title: "father" }, g), "adult", "a relative is not a parent, whatever the title");
  assert.equal(roleOf({ id: "x", kind: "adult" }, g), "adult", "a revoked grant does not count");
  assert.equal(roleOf({ id: "c", kind: "child" }, g), "child");
  assert.equal(ageOn("2016-03-10", TODAY), 10); assert.equal(ageOn("2020-12-20", TODAY), 5); assert.equal(ageOn(null, TODAY), null);
  assert.deepEqual([readingMinutes(5), readingMinutes(10), readingMinutes(12), readingMinutes(null)], [10, 20, 30, 20]);
  const src = readFileSync(new URL("./ustav.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /name_(ru|en)|email/, "the defaults never look at a name or an address");
});

test("defaults: R0's times (bus 183 §5) marked 'r0'; the bus defaults (§6) marked 'example'", () => {
  const by = (role, age) => Object.fromEntries(defaultSchedule(role, age).map((x) => [x.seed_key, x]));
  const f = by("father"), m = by("mother"), p = by("parent"), c = by("child", 10), c5 = by("child", 5), a = by("adult");
  assert.deepEqual([f.wake.at_time, f.wake.seed_default], ["05:00", "r0"]);
  assert.deepEqual([m.wake.at_time, m.wake.seed_default], ["05:30", "r0"]);
  assert.deepEqual([c.wake.at_time, c.wake.seed_default], ["06:00", "r0"]);
  assert.deepEqual([p.wake.at_time, p.wake.seed_default], ["05:30", "example"], "a parent without a title: an example to correct");
  assert.equal(f.wake.rrule, "FREQ=DAILY", "weekends: the same wake time");
  for (const s of [f, m, c, a]) assert.deepEqual([s.lights_out.at_time, s.lights_out.seed_default, s.lights_out.pillar], ["22:00", "r0", "regime"], "lights out for everyone");
  assert.deepEqual([c.school.until_time, c.school.seed_default, c.school.rrule, c.school.pillar], ["15:00", "r0", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "knowledge"]);
  assert.deepEqual([f.work.until_time, f.work.seed_default, f.work.rrule], ["15:00", "r0", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"]);
  assert.equal(a.work, undefined, "an adult who is not a parent: no work slot assumed"); assert.equal(f.school, undefined); assert.equal(c.work, undefined);
  assert.deepEqual([c.maths.rrule, c.maths.at_time, c.maths.seed_default], ["FREQ=WEEKLY;BYDAY=TU,TH", "16:00", "example"]); assert.equal(f.maths, undefined);
  assert.deepEqual([c.gym.rrule, c.gym.at_time, c.gym.pillar], ["FREQ=WEEKLY;BYDAY=MO,WE,FR", "17:30", "strength"]);
  assert.deepEqual([c.gym_sat.rrule, c.gym_sat.at_time], ["FREQ=WEEKLY;BYDAY=SA", "10:00"], "a longer David Lloyd slot on Saturday");
  assert.deepEqual([f.breakfast.at_time, c.breakfast.at_time, c.lunch.at_time, c.dinner.at_time], ["06:15", "06:40", "15:30", "19:00"]);
  assert.deepEqual([c.reading.title, c5.reading.title], ["Чтение 20 минут", "Чтение 10 минут"], "by age from the record");
  assert.deepEqual([c.good_deed.pillar, c.evening_q.pillar, c.exercise.pillar], ["virtue", "virtue", "strength"]);
  for (const s of [f, m, p, c, a]) for (const x of Object.values(s)) {
    assert.ok(PILLARS.includes(x.pillar) && ["r0", "example"].includes(x.seed_default) && /^[a-z_]+$/.test(x.seed_key));
    assert.ok(untilOk(x.at_time, x.until_time) && (x.at_time === null || x.at_time <= "22:00"), `${x.seed_key} inside the day`);
  }
});

test("masks, day types, the day's items, progress per pillar, «Пропущено» after 30 minutes", () => {
  assert.equal(maskOf("FREQ=DAILY"), "1111111"); assert.equal(maskOf("FREQ=WEEKLY;BYDAY=TU,TH"), "0101000"); assert.equal(maskOf("FREQ=MONTHLY;BYMONTHDAY=1"), null);
  assert.equal(maskOf("FREQ=DAILY;INTERVAL=2"), null);
  assert.deepEqual(["1111111", "1111100", "0000011", "0100010", null].map(dayType), ["all", "weekday", "weekend", "mixed", "mixed"]);
  const rows = [{ id: "w", title: "Подъём", pillar: "regime", rrule: "FREQ=DAILY", dtstart: "2026-11-01", at_time: "06:00" },
    { id: "s", title: "Школа", pillar: "knowledge", rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", dtstart: "2026-11-01", at_time: "08:30", until_time: "15:00" },
    { id: "g", title: "Доброе дело", pillar: "virtue", rrule: "FREQ=DAILY", dtstart: "2026-11-01", at_time: null },
    { id: "x", title: "Без столпа", pillar: null, rrule: "FREQ=DAILY", dtstart: "2026-11-01", at_time: "07:00" }];
  const day = scheduleOn(rows, [{ routine_id: "w", on_date: TODAY, done: true }, { routine_id: "s", on_date: "2026-11-30", done: true }], TODAY);
  assert.deepEqual(day.map((x) => [x.id, x.done]), [["w", true], ["s", false], ["g", false]], "by time, untimed last; only pillar routines; ticks of that day only");
  assert.deepEqual(scheduleOn(rows, [], "2026-12-05").map((x) => x.id), ["w", "g"], "Saturday: no school");
  assert.deepEqual(scheduleOn(rows, [], TODAY, () => true), [], "a paused day has no items");
  assert.deepEqual(pillarProgress(day), { regime: { done: 1, total: 1 }, knowledge: { done: 0, total: 1 }, strength: { done: 0, total: 0 }, virtue: { done: 0, total: 1 } });
  const school = day[1];
  assert.equal(overdue(school, TODAY, TODAY, "15:29"), false); assert.equal(overdue(school, TODAY, TODAY, "15:30"), true, "counts from the end time");
  assert.equal(overdue({ at_time: "06:00", done: false }, TODAY, TODAY, "06:29"), false); assert.equal(overdue({ at_time: "06:00", done: false }, TODAY, TODAY, "06:30"), true);
  assert.equal(overdue(day[2], TODAY, TODAY, "23:59"), false, "no time → due by the end of the day");
  assert.equal(overdue({ at_time: "06:00", done: false }, "2026-11-30", TODAY, "10:00"), false, "only today");
  assert.equal(overdue({ at_time: "06:00", done: true }, TODAY, TODAY, "10:00"), false);
});

// ---------- API
test("parent_title: the owner sets «мама» / «папа» on an adult; nobody else; never on a child", async () => {
  assert.equal((await call("PATCH", `/people/${P.f}`, { actor: as("m"), body: { parent_title: "father" } })).status, 403);
  assert.equal((await call("PATCH", `/people/${P.f}`, { body: { parent_title: "dad" } })).status, 400);
  const child = await call("PATCH", `/people/${P.c}`, { body: { parent_title: "mother" } });
  assert.equal(child.status, 400); assert.equal(child.json.error, "adult_only");
  assert.equal((await call("PATCH", `/people/${P.f}`, { body: { parent_title: "father" } })).status, 200);
  assert.equal((await call("PATCH", `/people/${P.m}`, { body: { parent_title: "mother" } })).status, 200);
  assert.equal((await store.getPerson(P.f)).parent_title, "father");
});

test("seed: a parent seeds every member once; a second run creates nothing; nobody else may", async () => {
  for (const k of ["c", "e"]) assert.equal((await call("POST", "/ustav/seed", { actor: as(k), body: {} })).status, 403, `${k} is not a parent`);
  assert.equal((await call("POST", "/ustav/seed", { body: {} })).status, 403, "the owner without a person row is not a parent");
  assert.equal((await call("POST", "/ustav/seed", { actor: as("f"), body: { person_ids: ["nope"] } })).status, 400);
  assert.equal((await call("POST", "/ustav/seed", { actor: as("f"), body: { everyone: true } })).status, 400);
  const want = ["father", "mother", "child", "child", "adult"].reduce((n, role, i) => n + defaultSchedule(role, [null, null, 10, 5, null][i]).length, 0);
  const r = (await call("POST", "/ustav/seed", { actor: as("m"), body: {} })).json;
  assert.deepEqual(r, { created: want, kept: 0 });
  assert.deepEqual((await call("POST", "/ustav/seed", { actor: as("f"), body: {} })).json, { created: 0, kept: want }, "idempotent");
  const writes = (await store.accessLog()).filter((x) => x.entity === "ustav:seed");
  assert.equal(writes.length, 4 + 4, "each run logs a write for every other member (not for the parent themself)");
});

test("schedule: weekday/weekend from the RRULE; the person and any parent read it; marks say where a time came from", async () => {
  const f = await sched("f"), m = await sched("m", "f"), c = await sched("c"), c2 = await sched("c2", "m");
  assert.equal(f.role, "father"); assert.equal(m.role, "mother"); assert.equal(c.role, "child");
  assert.deepEqual([item(f, "Подъём").at_time, item(f, "Подъём").seed_default], ["05:00", "r0"]);
  assert.equal(item(m, "Подъём").at_time, "05:30"); assert.equal(item(c, "Подъём").at_time, "06:00");
  assert.ok(item(c2, "Чтение 10 минут"), "the five-year-old reads 10 minutes");
  const titles = (list) => list.map((x) => x.title);
  assert.ok(titles(c.weekday).includes("Школа") && !titles(c.weekend).includes("Школа"));
  assert.ok(titles(c.weekend).includes("Дэвид Ллойд, Актон — тренировка, бассейн, отдых") && !titles(c.weekday).includes("Дэвид Ллойд, Актон — тренировка, бассейн, отдых"));
  assert.ok(titles(c.weekday).includes("Подъём") && titles(c.weekend).includes("Подъём"), "a daily item is in both");
  assert.equal(item(c, "Школа").day_type, "weekday"); assert.equal(item(c, "Подъём").day_type, "all");
  assert.equal(c.can_manage, false, "a child does not manage their schedule"); assert.equal(c2.can_manage, true, "a parent manages a child's");
  assert.equal(m.can_manage, false, "one parent reads the other's schedule but does not edit it");
  assert.equal((await call("GET", `/people/${P.f}/schedule`, { actor: as("c") })).status, 403, "a child reads only their own");
  assert.equal((await call("GET", `/people/${P.f}/schedule`, { actor: as("e") })).status, 403);
  assert.ok((await store.accessLog()).some((x) => x.entity === "ustav:schedule" && x.subject === P.m && x.actor === E.f), "a parent's read of another member is logged");
  assert.ok(!(await store.accessLog()).some((x) => x.entity === "ustav:schedule" && x.subject === P.f && x.actor === E.f), "your own read is not");
});

test("edit: pillar and end time on routines; an edit clears the default mark; an archived default is not seeded again", async () => {
  const c = await sched("c"), school = item(c, "Школа"), maths = item(c, "Математика");
  assert.equal((await call("PATCH", `/routines/${school.id}`, { actor: as("c"), body: { at_time: "08:45" } })).status, 403, "a child cannot");
  for (const b of [{ pillar: "health" }, { until_time: "08:00" }, { at_time: "16:00" }, { until_time: "9:00" }])
    assert.equal((await call("PATCH", `/routines/${school.id}`, { actor: as("m"), body: b })).status, 400, JSON.stringify(b));
  assert.equal((await call("PATCH", `/routines/${school.id}`, { actor: as("m"), body: { at_time: "08:40" } })).status, 200);
  const after1 = item(await sched("c"), "Школа");
  assert.deepEqual([after1.at_time, after1.until_time, after1.seed_default], ["08:40", "15:00", null], "now the family's own");
  assert.equal((await call("PATCH", `/routines/${maths.id}`, { actor: as("f"), body: { archived: true } })).status, 200);
  await call("POST", "/ustav/seed", { actor: as("f"), body: { person_ids: [P.c] } });
  assert.equal(item(await sched("c"), "Математика"), undefined, "archived stays archived");
  // A new routine may carry a pillar and an end; a bad one is refused.
  const ok = await call("POST", `/people/${P.e}/routines`, { actor: as("e"), body: { kind: "routine", title: "Английский", rrule: "FREQ=WEEKLY;BYDAY=SA", at_time: "11:00", until_time: "12:00", pillar: "knowledge" } });
  assert.equal(ok.status, 201);
  assert.equal((await call("POST", `/people/${P.e}/routines`, { actor: as("e"), body: { kind: "routine", title: "x", rrule: "FREQ=DAILY", pillar: "joy" } })).status, 400);
  const r = (await call("GET", `/people/${P.e}/routines`, { actor: as("e") })).json.routines.find((x) => x.title === "Английский");
  assert.deepEqual([r.pillar, r.until_time, r.seed_default], ["knowledge", "12:00", null]);
});

test("day: a child sees their own day; a parent sees everyone («Контроль дня»); ticks count per pillar; misses after 30 min", async () => {
  const c = (await call("GET", "/ustav/day", { actor: as("c") })).json;
  assert.equal(c.people.length, 1); assert.equal(c.people[0].id, P.c); assert.equal(c.parent, false);
  const wake = c.people[0].items.find((x) => x.title === "Подъём");
  assert.deepEqual([wake.at_time, wake.pillar, wake.done, wake.overdue], ["06:00", "regime", false, true], "10:00 and not ticked → missed");
  assert.equal(c.people[0].items.find((x) => x.title === "Школа").overdue, false, "school runs until 15:00");
  assert.equal((await call("POST", `/routines/${wake.id}/check`, { actor: as("c"), body: { date: TODAY, done: true } })).status, 200);
  const c2 = (await call("GET", "/ustav/day", { actor: as("c") })).json.people[0];
  assert.equal(c2.items.find((x) => x.id === wake.id).done, true);
  assert.equal(c2.progress.regime.done, 1); assert.ok(c2.progress.knowledge.total >= 2, "school + reading (+ maths on a Tuesday, archived here)");
  assert.equal(c2.missed, c2.items.filter((x) => x.overdue).length);
  assert.deepEqual(Object.keys(c2.health).sort(), ["move", "sleep"]);
  const all = (await call("GET", "/ustav/day", { actor: as("f") })).json;
  assert.equal(all.parent, true); assert.equal(all.people.length, 5);
  assert.deepEqual(Object.fromEntries(all.people.map((x) => [x.id, x.role]))[P.m], "mother");
  for (const k of ["m", "c", "c2", "e"]) assert.ok((await store.accessLog()).some((x) => x.entity === "ustav:day" && x.subject === P[k] && x.actor === E.f), `the parent's read of ${k} is logged`);
  assert.equal((await call("GET", `/ustav/day?person=${P.c2}`, { actor: as("c") })).status, 403, "a child never reads a sibling's day");
  assert.equal((await call("GET", `/ustav/day?person=${P.c2}`, { actor: as("m") })).json.people.length, 1);
  for (const d of ["2026-11-24", "2026-12-03", "tomorrow"]) assert.equal((await call("GET", `/ustav/day?date=${d}`, { actor: as("c") })).status, 400, d);
  assert.equal((await call("GET", "/ustav/day")).status, 403, "the owner without a person row");
  store.failLog = true;
  try { assert.equal((await call("GET", "/ustav/day", { actor: as("f") })).status, 503, "fail-closed"); } finally { store.failLog = false; }
});

test("health is open (R0 decision 2): «Сила» schedule items counted per person for the week, for every member", async () => {
  const h = (await call("GET", "/health", { actor: as("c2") })).json;
  const f = h.people.find((x) => x.id === P.f), c = h.people.find((x) => x.id === P.c);
  // Week Mon 30.11 – Tue 01.12 so far: father's «Зарядка» daily ×2 (seeded today, so only today) + David Lloyd Mon (before the seed) → today only.
  assert.deepEqual(f.strength, { done: 0, total: 1 }, "seeded today: today's «Зарядка» only (Tuesday: no David Lloyd)");
  assert.deepEqual(c.strength, { done: 0, total: 1 });
});

test("plan for tomorrow: built from the schedule, templates (with pillars) and open homework; either parent approves once; it is published to everyone", async () => {
  assert.equal((await call("GET", "/ustav/plan", { actor: as("c") })).status, 403);
  assert.equal((await call("GET", "/ustav/plan", { actor: as("e") })).status, 403, "an adult without children is not a parent");
  // A homework template for the older child and an open homework task from today.
  const tpl = await call("POST", "/templates", { actor: as("m"), body: { title: "Домашнее задание", mask: "1111100", assignee_id: P.c, due_time: "17:00", pillar: "knowledge" } });
  assert.equal(tpl.status, 201);
  assert.equal((await call("POST", "/templates", { actor: as("m"), body: { title: "x", mask: "1111111", assignee_id: P.c, pillar: "fun" } })).status, 400);
  assert.equal((await call("GET", "/templates", { actor: as("m") })).json.templates.find((t) => t.id === tpl.json.id).pillar, "knowledge");
  const hw = await call("POST", `/plan/${TODAY}/tasks`, { actor: as("f"), body: { title: "Прописи", assignee_id: P.c2, pillar: "knowledge" } });
  assert.equal(hw.status, 201);
  assert.equal((await call("PUT", `/plan/${TODAY}`, { actor: as("f"), body: { items: [{ id: hw.json.id }] } })).json.published, 5, "today's approval publishes too");
  let plan = (await call("GET", "/ustav/plan", { actor: as("f") })).json;
  assert.equal(plan.date, TOMORROW); assert.equal(plan.built, null); assert.equal(plan.approval, null); assert.equal(plan.approve_by, "21:00");
  const byId = (pl) => Object.fromEntries(pl.people.map((x) => [x.id, x]));
  assert.ok(byId(plan)[P.c].trainings.some((x) => x.title.startsWith("Дэвид Ллойд")), "Wednesday: David Lloyd");
  assert.ok(!byId(plan)[P.c].schedule.some((x) => x.title === "Математика"));
  assert.deepEqual(byId(plan)[P.c2].homework.map((x) => [x.title, x.from]), [["Прописи", TODAY]], "open homework from today");
  // 20:30 build (here: a parent's «Собрать план») stamps the day.
  assert.equal((await call("POST", `/plan/${TOMORROW}/build`, { actor: as("f") })).json.created, 1);
  plan = (await call("GET", "/ustav/plan", { actor: as("m") })).json;
  assert.deepEqual([plan.built.by, plan.built.created], [P.f, 1]);
  assert.deepEqual(byId(plan)[P.c].tasks.map((x) => [x.title, x.pillar, x.state]), [["Домашнее задание", "knowledge", "proposed"]]);
  // Before approval the child does not see tomorrow; the parent does.
  const before = (await call("GET", `/ustav/day?date=${TOMORROW}`, { actor: as("c") })).json;
  assert.deepEqual([before.published, before.people[0].items], [false, []]);
  assert.ok((await call("GET", `/ustav/day?date=${TOMORROW}&person=${P.c}`, { actor: as("m") })).json.people[0].items.some((x) => x.state === "proposed"));
  // Either parent approves; the first wins; the stamp says which parent.
  assert.equal((await call("POST", `/ustav/plan/${TOMORROW}/approve`, { actor: as("c") })).status, 403);
  const ok = await call("POST", `/ustav/plan/${TOMORROW}/approve`, { actor: as("m") });
  assert.deepEqual(ok.json, { approved: 1, skipped: 0, published: 5 });
  const second = await call("POST", `/ustav/plan/${TOMORROW}/approve`, { actor: as("f") });
  assert.equal(second.status, 409); assert.deepEqual([second.json.approval.by, second.json.approval.title], [P.m, "mother"]);
  assert.equal((await call("PUT", `/plan/${TOMORROW}`, { actor: as("f"), body: { items: [] } })).status, 409, "the old route shares the claim");
  // Published to each member: the child now sees tomorrow, with «Мама утвердила».
  const c = (await call("GET", `/ustav/day?date=${TOMORROW}`, { actor: as("c") })).json;
  assert.equal(c.published, true); assert.equal(c.approval.title, "mother");
  assert.ok(c.people[0].items.some((x) => x.title === "Домашнее задание" && x.state === "approved" && x.pillar === "knowledge"));
  assert.ok(c.people[0].items.some((x) => x.title === "Подъём"));
  for (const k of ["f", "m", "c", "c2", "e"]) assert.ok(await store.publication(TOMORROW, P[k]), `${k} has the publication row`);
  const pubEvents = store._raw.events.filter((x) => x.type === "plan.published" && x.ref === TOMORROW);
  assert.equal(pubEvents.length, 5, "one event per member, once");
  for (const bad of ["2026-11-30", "2026-12-20"]) assert.equal((await call("POST", `/ustav/plan/${bad}/approve`, { actor: as("f") })).status, 400, bad);
});

test("approve builds the day first if the 20:30 build has not run", async () => {
  const d = "2026-12-03";
  assert.equal(await store.planBuilt(d), null);
  const r = await call("POST", `/ustav/plan/${d}/approve`, { actor: as("f") });
  assert.equal(r.status, 200); assert.equal(r.json.approved, 1, "Thursday's homework task was built, then approved");
  assert.ok(await store.planBuilt(d));
});

test("guests never reach «Устав дня»; routes are classed without ids or dates; the module ships", async () => {
  const g = await call("POST", "/guests", { body: { email: "accountant@example.test", label: "Бухгалтер", sections: ["calendar", "review", "kodeks", "companies"], until: "2027-03-01" } });
  assert.equal(g.status, 201);
  for (const [m, p] of [["GET", "/ustav/day"], ["GET", "/ustav/plan"], ["GET", `/people/${P.c}/schedule`], ["GET", "/health"], ["POST", "/ustav/seed"], ["POST", `/ustav/plan/${TOMORROW}/approve`]]) {
    const r = await call(m, p, { actor: `guest:${g.json.id}`, body: m === "POST" ? {} : undefined });
    assert.equal(r.status, 403, `${m} ${p}`); assert.ok(["section_closed", "read_only"].includes(r.json.error));
  }
  assert.equal(routeClass(`/people/${P.c}/schedule`), "/people/:id/schedule");
  assert.equal(routeClass(`/ustav/plan/${TOMORROW}/approve`), "/ustav/plan/:date/approve");
  for (const p of ["/ustav/seed", "/ustav/day", "/ustav/plan"]) assert.equal(routeClass(`${p}?date=${TODAY}`), p);
  assert.match(readFileSync(new URL("./Dockerfile", import.meta.url), "utf8"), /\bustav\.mjs\b/);
  const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8"), block = schema.slice(schema.indexOf("bus 183 U1"));
  // bus 184: a trigger's event clause («BEFORE UPDATE OR DELETE ON r0_decisions», append-only) names DELETE without doing one
  assert.doesNotMatch(block.split("\n").filter((l) => !l.trim().startsWith("--") && !/^CREATE OR REPLACE TRIGGER \w+ BEFORE (UPDATE OR DELETE|TRUNCATE) ON \w+ FOR EACH (ROW|STATEMENT) EXECUTE FUNCTION \w+\(\);$/.test(l.trim())).join("\n"), /\bDROP\b|ALTER COLUMN|RENAME|DELETE/i, "additive only");
  const roles = readFileSync(new URL("./roles.sql", import.meta.url), "utf8");
  assert.match(roles, /GRANT SELECT, INSERT, UPDATE \(built_at, built_by, created\) ON ustav_plan TO kfo_app;/);
  assert.match(roles, /GRANT SELECT, INSERT, UPDATE \(notified_at\) ON plan_publication TO kfo_app;/);
  assert.doesNotMatch(roles, /DELETE[^;]* ON (ustav_plan|plan_publication)/);
});
