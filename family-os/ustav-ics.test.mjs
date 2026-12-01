// bus 183 U4 «Устав дня» in the personal calendar feed: the schedule as recurring events (RRULE, end times, pillars,
// paused days), the approved plan (the person's own tasks, a week back to a week ahead; tomorrow only once approved)
// and the trainings. Parsed with a real parser (ical.js). Synthetic people only; no real names anywhere.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import ICAL from "ical.js";
import { createApp } from "./server.mjs";
import { memoryStore } from "./store.mjs";
import { buildIcs, firstOccurrence } from "./council.mjs";
import { parseRule } from "./recur.mjs";
import { signMediaRequest } from "../app/lib/media-signature.mjs";

const SECRET = "os-ustav-ics-183-secret-at-least-32-chars!!";
const TODAY = "2026-12-01", TOMORROW = "2026-12-02"; // Tuesday, Wednesday (GMT: London = UTC)
let server, base, store, nowIso = `${TODAY}T10:00:00Z`;
const ADMIN = "admin:owner@example.test", as = (k) => `member:${E[k]}`;
const E = { f: "parent-a@example.test", m: "parent-b@example.test", c: "child-a@example.test", c2: "child-b@example.test", e: "adult@example.test" };
const P = {}, T = {};
async function call(method, path, { body, actor = ADMIN } = {}) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const h = await signMediaRequest({ secret: SECRET, method, path, actor, body: raw });
  const r = await fetch(base + path, { method, headers: { ...h, ...(raw ? { "content-type": "application/json" } : {}) }, body: method === "GET" ? undefined : raw });
  const txt = await r.text(); let json = null; try { json = JSON.parse(txt); } catch { /* ics */ }
  return { status: r.status, json, txt, type: r.headers.get("content-type") };
}
const tokens = {};
async function feed(k) {
  tokens[k] ??= (await call("POST", `/people/${P[k]}/ics`, { actor: as(k) })).json.token;
  const r = await call("GET", `/ics/${tokens[k]}`, { actor: "system:ics" });
  assert.equal(r.status, 200); assert.match(r.type, /text\/calendar/);
  return r.txt;
}
/** Events by summary, from a real parser; the timezone registered so occurrences convert to UTC. */
function parse(text) {
  const cal = new ICAL.Component(ICAL.parse(text));
  ICAL.TimezoneService.register(cal.getFirstSubcomponent("vtimezone"));
  return cal.getAllSubcomponents("vevent").map((v) => ({ v, e: new ICAL.Event(v) }));
}
const find = (evs, summary) => evs.filter((x) => x.e.summary === summary);
/** One VEVENT's lines, unfolded (RFC 5545 §3.1), found by its SUMMARY (escaped as in the feed). */
const block = (text, summary) => text.replace(/\r\n /g, "").split("BEGIN:VEVENT").find((b) => b.includes(`\r\nSUMMARY:${summary.replace(/,/g, "\\,")}\r\n`)) ?? null;
/** Local dates of a recurring event's occurrences in [from, to]. */
function dates(ev, from, to) {
  const out = [], it = ev.iterator();
  for (let n = it.next(); n && out.length < 400; n = it.next()) { const d = n.toString().slice(0, 10); if (d > to) break; if (d >= from) out.push(d); }
  return out;
}

before(async () => {
  store = memoryStore();
  server = createServer(createApp({ store, secret: SECRET, masterKey: randomBytes(32), clock: () => new Date(nowIso) })).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, kind] of [["f", "adult"], ["m", "adult"], ["c", "child"], ["c2", "child"], ["e", "adult"]])
    P[k] = (await call("POST", "/people", { body: { email: E[k], name_en: `QA ${k}`, name_ru: `QA ${k}`, kind } })).json.id;
  for (const g of ["f", "m"]) for (const c of ["c", "c2"])
    await call("POST", "/grants", { body: { guardian_id: P[g], child_id: P[c], relation: "parent", scopes: ["routines", "health", "education", "documents"] } });
  await call("PATCH", `/people/${P.c}`, { body: { birth_date: "2016-03-10" } });
  await call("PATCH", `/people/${P.f}`, { body: { parent_title: "father" } });
  await call("PATCH", `/people/${P.m}`, { body: { parent_title: "mother" } });
  assert.equal((await call("POST", "/ustav/seed", { actor: as("m"), body: {} })).status, 200);
  // Today's plan: one task each for the two children, approved (publishes today).
  T.room = (await call("POST", `/plan/${TODAY}/tasks`, { actor: as("f"), body: { title: "Убрать комнату", assignee_id: P.c, when_slot: "after_school", pillar: "regime" } })).json.id;
  T.copy = (await call("POST", `/plan/${TODAY}/tasks`, { actor: as("f"), body: { title: "Прописи", assignee_id: P.c2, pillar: "knowledge" } })).json.id;
  T.left = (await call("POST", `/plan/${TODAY}/tasks`, { actor: as("f"), body: { title: "Не включённое в план", assignee_id: P.c } })).json.id;
  assert.equal((await call("PUT", `/plan/${TODAY}`, { actor: as("f"), body: { items: [{ id: T.room }, { id: T.copy }, { id: T.left, include: false }] } })).status, 200);
  // Tomorrow: a homework template for the older child (17:00, 45 minutes, «Знание»).
  assert.equal((await call("POST", "/templates", { actor: as("m"), body: { title: "Домашнее задание", mask: "1111100", assignee_id: P.c, due_time: "17:00", estimate_min: 45, pillar: "knowledge" } })).status, 201);
});
after(() => server.close());

// ---------- pure
test("DTSTART is the first occurrence (RFC 5545), end times become DTEND, pillars CATEGORIES, paused days EXDATE", () => {
  assert.equal(firstOccurrence(parseRule("FREQ=WEEKLY;BYDAY=MO,WE,FR"), TODAY), TOMORROW, "seeded on a Tuesday: the first «Дэвид Ллойд» is Wednesday");
  assert.equal(firstOccurrence(parseRule("FREQ=DAILY"), TODAY), TODAY);
  assert.equal(firstOccurrence(parseRule("FREQ=WEEKLY;BYDAY=SA"), TODAY), "2026-12-05");
  const ics = buildIcs({ today: TODAY, stamp: "20261201T100000Z", calName: "t", rotations: [], personId: "p", events: [], birthdayPeople: [], nameOf: () => "",
    labels: { council: "c", birthday: "b", ustav: "Устав дня", plan: "План дня утверждён", training: "тренировка", done: "сделано", pillars: { strength: "Сила", regime: "Режим" }, slots: { evening: "вечером" } },
    routines: [
      { id: "g", title: "Тренировка", pillar: "strength", rrule: "FREQ=WEEKLY;BYDAY=MO,WE,FR", dtstart: TODAY, at_time: "17:30", until_time: "19:00" },
      { id: "w", title: "Подъём", pillar: "regime", rrule: "FREQ=DAILY", dtstart: TODAY, at_time: "06:00", until_time: null },
      { id: "d", title: "Доброе дело", pillar: null, rrule: "FREQ=DAILY", dtstart: TODAY, at_time: null, until_time: null },
    ],
    pausedDates: ["2026-12-03", "2026-12-04"],
    tasks: [{ id: "t1", plan_date: TODAY, title: "Чтение", due_time: null, when_slot: "evening", estimate_min: null, pillar: null, done: true },
      { id: "t2", plan_date: TOMORROW, title: "Бег", due_time: "07:00", when_slot: null, estimate_min: 20, pillar: "strength", done: false }] });
  const g = block(ics, "Тренировка");
  assert.match(g, /DTSTART;TZID=Europe\/London:20261202T173000\r\nDTEND;TZID=Europe\/London:20261202T190000\r\n/);
  assert.match(g, /RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR\r\nEXDATE;TZID=Europe\/London:20261204T173000\r\nCATEGORIES:Сила\r\nDESCRIPTION:Устав дня · Сила · тренировка\r\n/, "Thursday is not a gym day: no EXDATE for it");
  assert.match(block(ics, "Подъём"), /DURATION:PT30M[\s\S]*EXDATE;TZID=Europe\/London:20261203T060000\r\nEXDATE;TZID=Europe\/London:20261204T060000\r\nCATEGORIES:Режим\r\nDESCRIPTION:Устав дня · Режим\r\n/);
  const d = block(ics, "Доброе дело");
  assert.match(d, /EXDATE;VALUE=DATE:20261203\r\nEXDATE;VALUE=DATE:20261204\r\n/); assert.doesNotMatch(d, /CATEGORIES|DESCRIPTION/, "a routine without a pillar stays as before");
  assert.match(block(ics, "Чтение"), /DTSTART;VALUE=DATE:20261201\r\nDTEND;VALUE=DATE:20261202\r\n[\s\S]*DESCRIPTION:План дня утверждён · вечером · сделано\r\n/);
  assert.match(block(ics, "Бег"), /DTSTART;TZID=Europe\/London:20261202T070000\r\nDURATION:PT20M\r\nSUMMARY:Бег\r\nCATEGORIES:Сила\r\nDESCRIPTION:План дня утверждён · Сила\r\n/);
  assert.match(ics, /\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\nX-PUBLISHED-TTL:PT1H\r\n/);
  assert.ok(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "every line ≤ 75 octets");
});

// ---------- the feed, end to end
test("a child's feed: the weekly schedule with R0's times, school until 15:00, the trainings, by a real parser", async () => {
  const text = await feed("c"), evs = parse(text);
  const one = (s) => { const x = find(evs, s); assert.equal(x.length, 1, s); return x[0].e; };
  const wake = one("Подъём");
  assert.ok(wake.isRecurring()); assert.deepEqual(dates(wake, TODAY, "2026-12-07").length, 7, "every day, weekends too");
  const wakeUtc = (d) => { const it = wake.iterator(); for (let n = it.next(); n; n = it.next()) if (n.toString().startsWith(d)) return n.convertToZone(ICAL.Timezone.utcTimezone).toString(); return null; };
  assert.equal(wakeUtc("2026-12-02"), "2026-12-02T06:00:00Z", "December: 06:00 London = 06:00 UTC");
  assert.equal(wakeUtc("2027-06-01"), "2027-06-01T05:00:00Z", "June: 06:00 London = 05:00 UTC (BST)");
  const school = one("Школа");
  assert.deepEqual(dates(school, TODAY, "2026-12-07"), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"], "weekdays only");
  assert.equal(school.endDate.toString().slice(11, 16), "15:00", "school until 15:00 (R0)");
  assert.match(block(text, "Школа"), /CATEGORIES:Знание\r\nDESCRIPTION:Устав дня · Знание\r\n/);
  assert.equal(one("Отбой").startDate.toString().slice(11, 16), "22:00");
  const gym = one("Дэвид Ллойд, Актон — тренировка и бассейн");
  assert.deepEqual(dates(gym, TODAY, "2026-12-07"), ["2026-12-02", "2026-12-04", "2026-12-07"], "Mon/Wed/Fri — and NOT on the Tuesday it was seeded");
  assert.match(block(text, "Дэвид Ллойд, Актон — тренировка и бассейн"), /DTEND;TZID=Europe\/London:20261202T190000[\s\S]*DESCRIPTION:Устав дня · Сила · тренировка/);
  assert.deepEqual(dates(one("Дэвид Ллойд, Актон — тренировка, бассейн, отдых"), TODAY, "2026-12-13"), ["2026-12-05", "2026-12-12"], "Saturday 10:00");
  assert.deepEqual(dates(one("Математика"), TODAY, "2026-12-07"), ["2026-12-01", "2026-12-03"], "Tue/Thu 16:00");
  assert.equal(find(evs, "Работа").length, 0, "a child has no work slot");
  assert.ok(evs.every(({ e }) => e.uid && e.summary && e.startDate), "every event has UID, SUMMARY, DTSTART");
  assert.ok(text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  // A parent's feed: work until 15:00, the father's 05:00 wake.
  const fe = parse(await feed("f"));
  assert.equal(find(fe, "Работа")[0].e.endDate.toString().slice(11, 16), "15:00");
  assert.equal(find(fe, "Подъём")[0].e.startDate.toString().slice(11, 16), "05:00");
});

test("the approved plan: own tasks only; a task left out of the plan never; tomorrow only once a parent approves", async () => {
  let text = await feed("c");
  assert.match(block(text, "Убрать комнату"), /DTSTART;VALUE=DATE:20261201\r\n[\s\S]*CATEGORIES:Режим\r\nDESCRIPTION:План дня утверждён · Режим · после школы\r\n/);
  assert.equal(block(text, "Прописи"), null, "another child's task never reaches this feed");
  assert.equal(block(text, "Не включённое в план"), null, "a task left out of the plan (cancelled) is not in the feed");
  assert.ok(block(await feed("c2"), "Прописи"), "…it is in its own person's feed");
  assert.equal(block(await feed("e"), "Убрать комнату"), null, "nor in another adult's");
  // Tomorrow is built (20:30, here a parent's «Собрать план») but not approved: not in the feed yet.
  assert.equal((await call("POST", `/plan/${TOMORROW}/build`, { actor: as("f") })).json.created, 1);
  text = await feed("c");
  assert.equal(block(text, "Домашнее задание"), null, "a proposed plan is not published");
  // Either parent approves → the next fetch carries it, with its time and length.
  assert.equal((await call("POST", `/ustav/plan/${TOMORROW}/approve`, { actor: as("m") })).status, 200);
  text = await feed("c");
  assert.match(block(text, "Домашнее задание"), /DTSTART;TZID=Europe\/London:20261202T170000\r\nDURATION:PT45M\r\nSUMMARY:Домашнее задание\r\nCATEGORIES:Знание\r\nDESCRIPTION:План дня утверждён · Знание\r\n/);
  // Done → «сделано»; a past week stays, older days and days beyond a week do not.
  store._raw.btasks.get(T.room).state = "done";
  assert.match(block(await feed("c"), "Убрать комнату"), /DESCRIPTION:План дня утверждён · Режим · после школы · сделано\r\n/);
  nowIso = "2026-12-08T10:00:00Z";
  assert.ok(block(await feed("c"), "Убрать комнату"), "7 days back: still there");
  nowIso = "2026-12-09T10:00:00Z";
  assert.equal(block(await feed("c"), "Убрать комнату"), null, "8 days back: gone");
  nowIso = `${TODAY}T10:00:00Z`;
});

test("paused days («День без ритма») are taken out of the recurring schedule; an unreadable task is left out, the feed still serves", async () => {
  assert.equal((await call("POST", `/people/${P.c}/pauses`, { actor: as("m"), body: { from_date: "2026-12-05", to_date: "2026-12-06" } })).status, 201);
  const text = await feed("c"), evs = parse(text);
  assert.deepEqual(dates(find(evs, "Подъём")[0].e, TODAY, "2026-12-08"), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"]);
  assert.deepEqual(dates(find(evs, "Дэвид Ллойд, Актон — тренировка, бассейн, отдых")[0].e, TODAY, "2026-12-13"), ["2026-12-12"]);
  assert.match(block(text, "Доброе дело дня"), /EXDATE;VALUE=DATE:20261205\r\nEXDATE;VALUE=DATE:20261206\r\n/, "an untimed item: whole-day EXDATEs");
  assert.doesNotMatch(block(await feed("c2"), "Подъём"), /EXDATE/, "only that person's pause");
  // A task row that cannot be opened (e.g. a damaged ciphertext) is skipped, never a 500.
  const t = store._raw.btasks.get(T.room), keep = t.title_ct;
  t.title_ct = keep.slice(0, -4) + "AAAA";
  const r = await feed("c");
  assert.equal(block(r, "Убрать комнату"), null); assert.ok(block(r, "Подъём"));
  t.title_ct = keep;
});
