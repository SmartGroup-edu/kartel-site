// bus 182 G3: «Задачи» in tabs (?tab=), one primary per screen, no «Пусто» boxes, the «Кто чем занят» line; the other
// cabinet sections hide their empty blocks and keep their microcopy short. Rendered checks: the acceptor's audit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(p, "utf8");
const comp = (f) => src(`app/components/${f}`);

test("«Задачи»: four tabs on one route, the tab in the URL; plan and templates are a parent's", () => {
  const b = comp("FamilyBoard.tsx");
  assert.match(b, /tabs: \{ board: "Доска", plan: "План на завтра", sprint: "Спринт недели", templates: "Шаблоны" \}/);
  assert.match(b, /tabs: \{ board: "Board", plan: "Plan for tomorrow", sprint: "Sprint of the week", templates: "Templates" \}/);
  assert.match(b, /const tabs: Tab\[\] = \["board", \.\.\.\(parent && board\?\.plan \? \["plan" as const\] : \[\]\), "sprint", \.\.\.\(parent && templates \? \["templates" as const\] : \[\]\)\];/);
  assert.match(b, /const tab: Tab = \(tabs as string\[\]\)\.includes\(asked\) \? \(asked as Tab\) : "board";/, "an unknown or not-allowed tab falls back to the board");
  assert.match(b, /if \(k !== "board"\) q\.set\("tab", k\);/);
  assert.match(b, /aria-current=\{k === tab \? "page" : undefined\}/, "the current tab is announced");
  const page = src("app/[lang]/family/os/board/page.tsx");
  assert.match(page, /tab=\{sp\.tab\} add=\{sp\.add === "1"\}/);
});

test("«Задачи»: one primary («+ Задача», a parent's, through tomorrow's plan); the other actions are outline buttons", () => {
  const b = comp("FamilyBoard.tsx");
  assert.match(b, /\{tabs\.includes\("plan"\) && <Link prefetch=\{false\} scroll=\{false\} href=\{href\("plan", true\)\} data-board-add="" className=\{`\$\{primary\} \$\{HEAD_ACT\}`\}>\{t\.newTask\}<\/Link>\}/);
  assert.match(b, /onClick=\{\(\) => setOpen\(!open\)\} className=\{`\$\{btn\} max-\[639px\]:ml-auto`\}>\{open \? t\.inboxClose : t\.inboxGo\}/, "«Разобрать» is not a second primary");
  assert.match(b, /<button type="button" className=\{btn\} onClick=\{approve\}>\{t\.approveN\(n\)\}<\/button>/);
  assert.match(b, /<button type="button" className=\{btn\} onClick=\{activate\}>\{t\.tplApprove\(drafts\.length\)\}<\/button>/);
  assert.match(b, /const d = addRef\.current\?\.querySelector\("details"\); if \(d\) d\.open = true;/, "?add=1 opens the add form and focuses it");
});

test("«Задачи»: an empty column shows «—», the calm decision line is gone, the strip is one line", () => {
  const b = comp("FamilyBoard.tsx");
  assert.match(b, /emptyCol: "—", everyone: "Все"/); assert.match(b, /emptyCol: "—", everyone: "Everyone"/);
  assert.doesNotMatch(b, /emptyCol: "Пусто"|emptyCol: "Empty"/);
  assert.match(b, /if \(!items\.length\) return null;/, "nothing to decide → no «Сегодня ничего не требует…» card");
  assert.doesNotMatch(b, /data-inbox="calm"/);
  assert.doesNotMatch(b, /function Progress\(/, "the progress is one text line in the header, not a bar block");
});

test("axe label-content-name-mismatch (G2 residual): the move menu's name starts with its visible text", () => {
  const b = comp("FamilyBoard.tsx");
  assert.match(b, /moveTo: "Переместить в…", moveMenu: \(x: string\) => `Переместить в… «\$\{x\}»`/);
  assert.match(b, /moveTo: "Move to…", moveMenu: \(x: string\) => `Move to… “\$\{x\}”`/);
});

test("Решения: an empty queue, an empty «Принято», no sprint goals and an empty week are not shown; one primary", () => {
  const c = comp("FamilyCouncil.tsx");
  assert.match(c, /const showPending = pending === null \|\| \(parent && pending\.length > 0\);/, "a board that did not answer is still said");
  assert.match(c, /\{accepted\.length > 0 && <Accepted /);
  assert.doesNotMatch(c, /data-pending-calm/);
  assert.doesNotMatch(c, /SMALL_PRIMARY/);
  assert.match(c, /<button type="submit" className=\{btn\}>\{t\.saveNotes\}<\/button>/);
  assert.match(c, /\{recognitions && recognitions\.length > 0 && <section aria-labelledby="council-rec-h"/, "no recognitions → no «признаний пока нет» block");
  assert.match(c, /\{\(council\.agenda\.items\.scheduled > 0 \|\| Boolean\(council\.previous\?\.tasks\.length\)\) && <section aria-labelledby="agenda-h"/);
  const b = comp("FamilyBoard.tsx");
  assert.match(b, /if \(!sprint\.goals\.length && !sprint\.can\.write\) return null;/);
});

test("person page and the rest: no «пока нет» lines; long hints cut to one line or folded", () => {
  const x = comp("FamilyPersonExtras.tsx");
  assert.match(x, /\{data\.goals\.length > 0 && \(/); assert.match(x, /\{data\.notes\.length > 0 && \(/);
  assert.ok(/phoneHint: "([^"]*)"/.exec(x)[1].length <= 120, "the calendar-link hint is one short line");
  assert.match(comp("FamilyOsPerson.tsx"), /documents\.length === 0 \? null : \(/);
  assert.match(comp("FamilyPrefs.tsx"), /\{pauses\.length > 0 && \(/);
  assert.match(comp("FamilyRoutines.tsx"), /if \(!routines\.length\) return null;/);
  assert.match(comp("FamilyRoutines.tsx"), /if \(!days\.length\) return null;/);
  assert.doesNotMatch(comp("FamilyOsAccess.tsx"), /t\.noGrants\}/);
  const g = comp("FamilyOsGuests.tsx");
  assert.match(g, /\{data\.guests\.length > 0 && \(/);
  assert.match(g, /<p data-guests-terms="" [^>]*>\{t\.intro\}<\/p>/, "the guest terms are kept in full, one click away");
  assert.match(comp("FamilyAdmin.tsx"), /if \(!revs\.length\) return null;/);
  assert.match(comp("FamilyCompanies.tsx"), /\{c\.url && <><dt className="text-\[var\(--muted\)\]">\{t\.site\}<\/dt>/);
  const w = comp("FamilyWeekReview.tsx");
  assert.match(w, /\{review\.done\.length > 0 && <div data-review="done"/);
  assert.match(w, /\{review\.slipped\.length \+ review\.waiting\.length > 0 && <div data-review="slipped"/);
});
