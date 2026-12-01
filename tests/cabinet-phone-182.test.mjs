// bus 182 G4: the phone pass (390 px) and the final sweep against the approved mockups — the page header keeps its one
// primary beside the H1, «Задачи» tabs share the width, the inbox banner is two rows, given names in lists and chips,
// «просрочено» on an overdue task, no Playfair outside the page H1 in the cabinet chrome. Rendered checks: the audit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shortNames, todayModel, familyClock } from "../app/lib/family-today.mjs";

const comp = (f) => readFileSync(`app/components/${f}`, "utf8");

test("shortNames: the given name; two people with the same given name keep their full names", () => {
  const m = shortNames([{ id: "a", name: "Мира Образцова" }, { id: "b", name: "Тим Образцов" }, { id: "c", name: "Тим Синицын" }, { id: "d", name: "Alex" }]);
  assert.equal(m.get("a"), "Мира");
  assert.equal(m.get("b"), "Тим Образцов");
  assert.equal(m.get("c"), "Тим Синицын");
  assert.equal(m.get("d"), "Alex");
});

test("«просрочено»: an open task past its «до HH:MM» by the family clock; done tasks and routines never", () => {
  const me = { id: "a1", kind: "adult", name_en: "Parent A", name_ru: "Родитель А" };
  const myBoard = { today: "2026-12-01", new: [], mine: [
    { id: "t1", title: "Записаться", state: "accepted", due_time: "12:00" },
    { id: "t2", title: "Оплатить", state: "accepted", due_time: "18:00" },
    { id: "t3", title: "Забрать", state: "done", due_time: "09:00" },
    { id: "t4", title: "Купить", state: "accepted" },
  ] };
  const routines = { today: "2026-12-01", can: { check: true }, routines: [{ id: "r1", title: "Читать", due_today: true, at_time: "07:00" }] };
  const base = { lang: "RU", me, admin: false, people: [me], myBoard, routines, board: null, calendar: null, hour: 13, today: "2026-12-01" };
  const at = (clock) => Object.fromEntries(todayModel({ ...base, clock }).items.map((x) => [x.id, x.overdue]));
  assert.deepEqual(at("13:05"), { t1: true, t2: false, t3: false, t4: false, r1: false });
  assert.deepEqual(at(null), { t1: false, t2: false, t3: false, t4: false, r1: false }, "no clock, no claim");
  assert.match(familyClock(new Date("2026-12-01T13:05:00Z")), /^13:05$/, "London in winter is UTC");
  const c = comp("FamilyToday.tsx");
  assert.match(c, /x\.overdue \? <span data-overdue="" className=\{pill\("r"\)\}>\{t\.overdue\}<\/span>/);
  assert.match(readFileSync("app/[lang]/family/os/page.tsx", "utf8"), /clock: familyClock\(now\)/, "decided on the server, so the page and the browser agree");
});

test("page header: the one primary sits beside the H1's line on a phone, at the top right from 640 px", () => {
  const ui = readFileSync("app/lib/family-ui.ts", "utf8");
  assert.match(ui, /export const HEAD_ACT = "col-start-2 row-start-2 self-end min-\[640px\]:row-span-3 min-\[640px\]:row-start-1";/);
  assert.match(ui, /export const HEAD_H1 = "col-span-2 min-\[640px\]:col-span-1";/);
  for (const [f, re] of [
    ["FamilyToday.tsx", /data-today-add="" onClick=\{openAdd\} className=\{`\$\{BTN_PRIMARY\} \$\{HEAD_ACT\}`\}/],
    ["FamilyBoard.tsx", /data-board-add="" className=\{`\$\{primary\} \$\{HEAD_ACT\}`\}/],
    ["FamilyCouncil.tsx", /data-propose="" className=\{`\$\{primary\} \$\{HEAD_ACT\}`\}/],
    ["FamilyOs.tsx", /<div className=\{HEAD_ACT\}><InviteWizard/],
  ]) assert.match(comp(f), re, f);
});

test("«Задачи» on a phone: the tabs share the width (no sideways scroll), the inbox is two rows, chips and the strip use given names", () => {
  const b = comp("FamilyBoard.tsx");
  assert.match(b, /data-board-tabs="" className="[^"]*max-\[639px\]:grid max-\[639px\]:auto-cols-fr max-\[639px\]:grid-flow-col[^"]*max-\[639px\]:overflow-visible"/);
  assert.match(b, /max-\[639px\]:whitespace-normal max-\[639px\]:px-1/);
  assert.match(b, /max-\[639px\]:order-last max-\[639px\]:basis-full/, "the inbox items take the full row under the line and «Разобрать»");
  assert.match(b, /<Avatar id=\{m\.id\} av=\{c\.av\} sm \/>\{short\.get\(m\.id\)\}/);
  assert.doesNotMatch(b, /nameOfM\(m, lang\)\.split\(" "\)\[0\]/);
  assert.match(comp("FamilyToday.tsx"), /\{short\.get\(f\.id\) \?\? f\.name\}/, "«Семья»: the given name");
});

test("the shell leaves just the tab bar's height (plus the safe area) under the content on a phone", () => {
  assert.match(comp("FamilyOsShell.tsx"), /pb-\[calc\(5rem\+env\(safe-area-inset-bottom\)\)\]/);
});

test("no Playfair outside the page H1 in the cabinet chrome: fold-out labels, the document type, the review counters, editor names", () => {
  assert.match(comp("FamilyRoutines.tsx"), /summaryClassName="w-fit text-fos-h2 font-semibold text-\[var\(--foreground\)\]"/);
  assert.match(comp("FamilyKodeks.tsx"), /summaryClassName="w-fit text-fos-h2 font-semibold text-\[var\(--foreground\)\]"/);
  assert.doesNotMatch(comp("FamilyOsPerson.tsx"), /font-serif text-\[18px\][^"]*">\{t\.type\[d\.type\]\}/);
  assert.doesNotMatch(comp("FamilyWeekReview.tsx"), /font-serif text-\[34px\]/);
  assert.doesNotMatch(comp("FamilyAdmin.tsx"), /<span className="min-w-0 flex-1 font-serif/);
});
