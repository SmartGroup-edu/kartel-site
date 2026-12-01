// bus 183 U2: «Устав дня» in the cabinet — the pure shaping (app/lib/family-ustav.mjs), «Мой день» merged into «Сегодня»,
// the new section's wiring (menu, edge gate, proxy, roles) and the bus 182 style rules on the new files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PILLARS, PILLAR_NAMES, pillarVar, progressOf, pct, dayPct, tone, hasUstav, timeline, controlRows, missedToday, ruleFor, daysOf, timeLabel, scheduleGrid, someDays, weekUstav } from "../app/lib/family-ustav.mjs";
import { todayModel, myItems } from "../app/lib/family-today.mjs";
import { osShellNav, activeOsSection, childMayOpenPath, OS_PATHS } from "../app/lib/family-os-shell.mjs";
import { guestMayOpenPath } from "../app/lib/family-guest.mjs";

const src = (p) => readFileSync(p, "utf8");
const P = (done, total) => ({ done, total });

test("pillars: the crest's four, in order, named in both languages; a mark per pillar and a neutral one", () => {
  assert.deepEqual(PILLARS, ["regime", "knowledge", "strength", "virtue"]);
  assert.deepEqual(Object.values(PILLAR_NAMES.RU), ["Режим", "Знание", "Сила", "Добродетель"]);
  assert.equal(pillarVar("virtue"), "var(--ustav-virtue)");
  assert.equal(pillarVar(null), "var(--ustav-none)");
  assert.equal(pillarVar("nope"), "var(--ustav-none)");
  const css = src("app/globals.css");
  // the bus's colours in the light cabinet; lighter ones in the dark; the text colour in high contrast; black in print
  for (const [p, c] of [["regime", "#6b6359"], ["knowledge", "#3f5675"], ["strength", "#4f6233"], ["virtue", "#7b1e2d"]]) assert.match(css, new RegExp(`--ustav-${p}: ${c};`));
  assert.match(css, /--ustav-knowledge: #9fb3d1;/);
  assert.match(css, /--ustav-virtue: var\(--foreground\);/);
  assert.match(css, /--ustav-virtue: #000000;/);
});

test("progress and percent: per pillar over pillar items only; the day is the mean of the pillars that have items", () => {
  const items = [{ pillar: "regime", done: true }, { pillar: "regime", done: false }, { pillar: "strength", done: true }, { pillar: null, done: false }];
  assert.deepEqual(progressOf(items), { regime: P(1, 2), knowledge: P(0, 0), strength: P(1, 1), virtue: P(0, 0) });
  assert.equal(pct(P(1, 3)), 33);
  assert.equal(pct(P(0, 0)), null);
  assert.equal(dayPct({ regime: P(1, 2), knowledge: P(0, 0), strength: P(1, 1), virtue: P(0, 0) }), 75);
  assert.equal(dayPct({ regime: P(0, 0) }), null);
  assert.deepEqual([tone(75), tone(74), tone(50), tone(49), tone(null)], ["ok", "warn", "warn", "bad", null]);
  assert.equal(hasUstav([{ pillar: null }]), false);
  assert.equal(hasUstav([{ pillar: "virtue" }]), true);
});

test("timeline: by time, untimed last, input order kept; the current item is the last one whose time has come", () => {
  const xs = [{ k: "deed", time: null }, { k: "school", time: "08:30" }, { k: "wake", time: "06:00" }, { k: "lunch", time: "15:30" }, { k: "task", time: "08:30" }];
  const t = timeline(xs, "14:38");
  assert.deepEqual(t.map((x) => x.k), ["wake", "school", "task", "lunch", "deed"]);
  assert.deepEqual(t.filter((x) => x.now).map((x) => x.k), ["task"]);
  assert.equal(timeline(xs, null).some((x) => x.now), false, "another day: no current item");
  assert.equal(timeline(xs, "05:00").some((x) => x.now), false, "before the first item: none");
});

test("«Мой день» in «Сегодня»: once the day has a pillar item the list becomes the timeline with the per-pillar progress", () => {
  const routines = { today: "2026-12-01", can: { check: true }, routines: [
    { id: "r1", kind: "routine", title: "Отбой", due_today: true, done_today: false, at_time: "22:00", pillar: "regime" },
    { id: "r2", kind: "routine", title: "Подъём", due_today: true, done_today: true, at_time: "06:00", pillar: "regime" },
    { id: "r3", kind: "routine", title: "Школа", due_today: true, done_today: false, at_time: "08:30", until_time: "15:00", pillar: "knowledge" },
  ] };
  const myBoard = { today: "2026-12-01", new: [], mine: [{ id: "t1", title: "Домашка", state: "accepted", due_time: "17:00", pillar: "knowledge" }] };
  const items = myItems({ myBoard, routines });
  assert.equal(items.find((x) => x.id === "r3").until, "15:00");
  assert.equal(items.find((x) => x.id === "t1").pillar, "knowledge");
  const me = { id: "m", kind: "adult", name_ru: "Мира Образцова", name_en: "Mira Sample" };
  const m = todayModel({ lang: "RU", me, admin: false, people: [me], myBoard, routines, board: null, calendar: null, hour: 14, today: "2026-12-01", clock: "14:38" });
  assert.equal(m.ustav, true);
  assert.deepEqual(m.items.map((x) => x.title), ["Подъём", "Школа", "Домашка", "Отбой"]);
  assert.equal(m.items.find((x) => x.now)?.title, "Школа");
  assert.deepEqual(m.progress, { regime: P(1, 2), knowledge: P(0, 2), strength: P(0, 0), virtue: P(0, 0) });
  // without any pillar: the list and its order are as before (bus 182 G2)
  const plain = todayModel({ lang: "RU", me, admin: false, people: [me], myBoard: null, routines: { ...routines, routines: routines.routines.map((r) => ({ ...r, pillar: null })) }, board: null, calendar: null, hour: 14, today: "2026-12-01", clock: "14:38" });
  assert.equal(plain.ustav, false);
  assert.equal(plain.progress, null);
  assert.deepEqual(plain.items.map((x) => x.title), ["Отбой", "Подъём", "Школа"]);
});

const DAY = { people: [
  { id: "a", name_ru: "Мира Образцова", kind: "adult", items: [{ type: "schedule", id: "1", title: "Подъём", pillar: "regime", at_time: "05:30", done: true, overdue: false }, { type: "schedule", id: "2", title: "Зарядка", pillar: "strength", at_time: "05:45", done: false, overdue: true }], progress: { regime: P(1, 1), knowledge: P(0, 0), strength: P(0, 1), virtue: P(0, 0) } },
  { id: "c", name_ru: "Тим Образцов", kind: "child", items: [{ type: "schedule", id: "3", title: "Школа", pillar: "knowledge", at_time: "08:30", until_time: "15:00", done: false, overdue: true }], progress: { regime: P(0, 0), knowledge: P(0, 1), strength: P(0, 0), virtue: P(0, 0) } },
  { id: "x", name_ru: "Алекс Образцов", kind: "adult", items: [], progress: { regime: P(0, 0), knowledge: P(0, 0), strength: P(0, 0), virtue: P(0, 0) } },
] };

test("«Контроль дня»: people × pillars in percent, the day's percent and tone, what is overdue; names from the records", () => {
  const names = new Map([["a", "Мира"], ["c", "Тим"]]);
  const rows = controlRows(DAY, names);
  assert.deepEqual(rows.map((r) => [r.name, r.cells.map((c) => c.pct), r.day, r.tone, r.missed, r.empty]), [
    ["Мира", [100, null, 0, null], 50, "warn", ["Зарядка"], false],
    ["Тим", [null, 0, null, null], 0, "bad", ["Школа"], false],
    ["Алекс Образцов", [null, null, null, null], null, null, [], true],
  ]);
  const missed = missedToday(DAY, names);
  assert.deepEqual(missed.map((m) => [m.name, m.title, m.time]), [["Мира", "Зарядка", "05:45"], ["Тим", "Школа", "15:00"]], "an item with an end time counts from the end");
  assert.deepEqual(controlRows(null, names), []);
});

test("«Распорядок недели»: rows of times × people; the editor's day choice ↔ the service's RRULE subset", () => {
  assert.equal(ruleFor("weekday"), "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
  assert.equal(ruleFor("weekend"), "FREQ=WEEKLY;BYDAY=SA,SU");
  assert.equal(ruleFor("all"), "FREQ=DAILY");
  assert.equal(ruleFor("custom"), null, "a rule the three choices cannot say is never rewritten");
  assert.deepEqual(["1111111", "1111100", "0000011", "0101000", null].map(daysOf), ["all", "weekday", "weekend", "custom", "custom"]);
  assert.equal(timeLabel({ at_time: "08:30", until_time: "15:00" }), "08:30–15:00");
  assert.equal(timeLabel({ at_time: null }), "—");
  const grid = scheduleGrid([
    { id: "p", items: [{ id: "1", at_time: "05:00", until_time: null }, { id: "2", at_time: null, until_time: null }] },
    { id: "c", items: [{ id: "3", at_time: "06:00", until_time: null }, { id: "4", at_time: "08:30", until_time: "15:00" }] },
  ]);
  assert.deepEqual(grid.map((r) => [r.time, r.cells.map((c) => c.map((x) => x.id))]), [["05:00", [["1"], []]], ["06:00", [[], ["3"]]], ["08:30–15:00", [[], ["4"]]], ["—", [["2"], []]]]);
  assert.equal(someDays("0101000", "weekday", "RU"), "вт/чт");
  assert.equal(someDays("1111100", "weekday", "RU"), "");
  assert.equal(someDays("0000010", "weekend", "EN"), "Sat");
});

test("«Обзор недели»: totals per pillar per person, the streak for an adult, a count (never a streak) for a child", () => {
  const day = (date, a, c) => ({ date, people: [
    { id: "a", name_ru: "Мира", kind: "adult", progress: { regime: P(a, 2), knowledge: P(0, 0), strength: P(0, 0), virtue: P(0, 0) } },
    { id: "c", name_ru: "Тим", kind: "child", progress: { regime: P(c, 1), knowledge: P(0, 0), strength: P(0, 0), virtue: P(0, 0) } },
  ] });
  // Mon full, Tue partial, Wed full, Thu full, Fri (today) still open → the adult's streak is Wed+Thu = 2
  const days = [day("2026-11-30", 2, 1), day("2026-12-01", 1, 1), day("2026-12-02", 2, 0), day("2026-12-03", 2, 1), day("2026-12-04", 0, 1)];
  const rows = weekUstav(days, new Map());
  const a = rows.find((r) => r.id === "a"), c = rows.find((r) => r.id === "c");
  assert.deepEqual(a.totals.regime, P(7, 10));
  assert.equal(a.pct, 70);
  assert.equal(a.streak, 2, "today, still open, does not break it");
  assert.equal(c.streak, null, "bus 86 / ICO: a child carries no streak");
  assert.deepEqual([c.full, c.of], [4, 5]);
  // today full: it counts
  assert.equal(weekUstav([...days.slice(0, 4), day("2026-12-04", 2, 1)], new Map()).find((r) => r.id === "a").streak, 3);
  // a day that did not answer is skipped; a person with nothing all week is left out
  assert.equal(weekUstav([null, { date: "2026-12-01", people: [{ id: "x", kind: "adult", name_ru: "X", progress: {} }] }], new Map()).length, 0);
});

test("the section: «Устав дня» heads «Ещё» for adult members; a child and a guest never get it", () => {
  const n = osShellNav({ lang: "RU", admin: false, os: true, member: true });
  const more = n.groups.find((g) => g.id === "more").items;
  assert.deepEqual([more[0].id, more[0].label, more[0].href], ["ustav", "Устав дня", "/ru/family/os/ustav"]);
  assert.deepEqual(n.tabs.map((x) => x.id), ["today", "board", "calendar", "council"], "the phone tab bar keeps the main four");
  assert.ok(!osShellNav({ lang: "RU", admin: false, os: true, member: true, child: true }).groups.flatMap((g) => g.items).some((x) => x.id === "ustav"));
  assert.ok(!osShellNav({ lang: "RU", admin: false, os: true, guest: ["calendar", "review", "kodeks", "companies"] }).groups.flatMap((g) => g.items).some((x) => x.id === "ustav"));
  assert.ok(!osShellNav({ lang: "RU", admin: true, os: true, member: false }).groups.flatMap((g) => g.items).some((x) => x.id === "ustav"), "the owner who is not a member");
  assert.equal(OS_PATHS.ustav, "/os/ustav");
  assert.equal(activeOsSection("/ru/family/os/ustav"), "ustav");
  assert.equal(childMayOpenPath("/ru/family/os/ustav", "c"), false, "the edge sends a child back to «Мой день»");
  assert.equal(guestMayOpenPath("/ru/family/os/ustav", ["calendar", "review", "kodeks", "companies"]), false, "not a guest section");
  const proxy = src("proxy.ts");
  assert.match(proxy, /MEMBER_ONLY = [^\n]*\|review\|ustav\)/);
  assert.match(proxy, /FAMILY_ROUTES = [^\n]*\|review\|ustav\|companies\|/);
});

test("the page: «Контроль дня» is fetched for parents only; schedule columns are every member for a parent, else oneself", () => {
  const p = src("app/[lang]/family/os/ustav/page.tsx");
  assert.match(p, /const parent = state\.grants\.some\(\(g\) => g\.guardian_id === me\.id && g\.relation === "parent"\);/);
  assert.match(p, /const tab = parent && sp\.tab !== "schedule" \? "control" : "schedule";/);
  assert.ok(p.indexOf("getUstavDay(session)") > p.indexOf('if (tab === "control")'), "the family's day is read only on the parents' tab");
  assert.match(p, /const who = parent \? \[\.\.\.people\][^\n]* : people\.filter\(\(p\) => p\.id === me\.id\);/);
  assert.match(p, /if \(!state\.me\) notFound\(\);\n  childHome\(lang, state\.me\);/);
  // the review reads the «Устав» only for a member, never for a guest
  assert.match(src("app/[lang]/family/os/review/page.tsx"), /const ustavDays = session\.guest \? \[\] : await Promise\.all\(days\.map\(\(d\) => getUstavDay\(session, d\)\)\);/);
});

test("proxy: only the two new writes (seed, approve) — reads stay on the server; no new GET path", () => {
  const r = src("app/api/family-os/[...op]/route.ts");
  // bus 183 U3 adds «Напомнить» and the push routes between approve and health/tick (tests/ustav-push-183.test.mjs)
  assert.match(r, /\|ustav\/seed\|ustav\/plan\/\\\\d\{4\}-\\\\d\{2\}-\\\\d\{2\}\/approve\|ustav\/remind\|push\/\(subscribe\|unsubscribe\|test\)\|health\/tick\)\$`\)\.test\(path\)\) return forwardJson\(req, "POST"/);
  const get = r.slice(r.indexOf("export async function GET"), r.indexOf("export async function POST"));
  assert.doesNotMatch(get, /ustav|schedule/);
});

test("bus 182 style on the new screens: weights ≤ 600, compact sizes, no Playfair below the H1, one primary per view", () => {
  const f = src("app/components/FamilyUstav.tsx");
  assert.doesNotMatch(f, /font-(bold|extrabold|black)|font-\[(6[5-9]\d|[7-9]\d\d)\]/);
  assert.doesNotMatch(f, /text-\[(1[0-9]|2[0-9])px\]/, "text-fos-* sizes only (fields use 1rem for iOS)");
  assert.equal((f.match(/font-serif/g) ?? []).length, 2, "the two H1s only");
  // the control view: «Утвердить план на завтра» is its one primary; the schedule view: «+ Пункт» (the editor's «Сохранить» while open)
  const control = f.slice(f.indexOf("function Control"), f.indexOf("type Edit ="));
  assert.equal((control.match(/BTN_PRIMARY/g) ?? []).length, 1);
  const sched = f.slice(f.indexOf("function Schedule"), f.indexOf("function Editor"));
  assert.equal((sched.match(/BTN_PRIMARY/g) ?? []).length, 1);
  // acceptor U1 O1: where a pillar is chosen, the editor says the parents will see it
  assert.match(f, /visible: "Пункт со столпом виден маме и папе\."/);
  // the colour is never the only carrier: the pillar's name is written beside every mark
  assert.match(f, /PILLAR_NAMES\[lang\]\[x\.pillar\]/);
  const today = src("app/components/FamilyToday.tsx");
  assert.match(today, /\{model\.ustav && <PillarTiles/);
  // acceptor (bus 183 U2): a routine tick is optimistic (no refresh), so the tiles count the same items as the list and
  // the ring — never the server's model.progress, which stays as it was until the next refresh.
  assert.equal((today.match(/<PillarTiles lang=\{lang\} progress=\{progressOf\(items\)\}/g) ?? []).length, 2);
  assert.doesNotMatch(today, /progress=\{model\.progress\}/);
  // acceptor (bus 183 U2): the editor validates itself — WebKit blocks a form whose emptied time field stays invalid.
  assert.match(f, /<form noValidate onSubmit=\{submit\}/);
  assert.match(f, /if \(!title\) \{ setErr\(/);
  assert.equal((today.match(/<PillarTiles/g) ?? []).length, 2, "adult «Мои дела» and a child's «Мой день»");
});
