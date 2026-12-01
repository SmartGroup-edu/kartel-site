// bus 183 U4: «Подключить Google Календарь» on «Моя страница» — the subscribe links (Google by cid=webcal://…, Apple by
// webcal://), the steps for Google on a computer and a phone and for Apple, the refresh note (Google: every few hours;
// push is instant), one primary at rest, the bus 182 style rules, and the feed route unchanged as the only way out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { icsLinks } from "../app/lib/family-ics.mjs";

const src = (p) => readFileSync(p, "utf8");
const card = () => { const s = src("app/components/FamilyPersonExtras.tsx"); return s.slice(s.indexOf("const ICS_T = {")); };

test("subscribe links: Apple gets webcal://, Google gets render?cid=<webcal, encoded>; the token is carried unchanged", () => {
  const tok = "AbC_-123456789012345678901234567890123456789";
  const l = icsLinks(`https://kartel.org.uk/api/family-ics/${tok}.ics`);
  assert.equal(l.webcal, `webcal://kartel.org.uk/api/family-ics/${tok}.ics`);
  assert.equal(l.google, `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(l.webcal)}`);
  assert.equal(new URL(l.google).searchParams.get("cid"), l.webcal, "Google reads back exactly the webcal link");
  assert.equal(icsLinks("http://localhost:3000/api/family-ics/x.ics").webcal, "webcal://localhost:3000/api/family-ics/x.ics");
});

test("the card: «Подключить Google Календарь» when there is no link; Google, Apple and copy once it is made; actions are secondary (D3)", () => {
  const c = card();
  assert.match(c, /connect: "Подключить Google Календарь"/); assert.match(c, /connect: "Connect Google Calendar"/);
  assert.doesNotMatch(c, /BTN_PRIMARY/, "no filled primary: these are actions, not a form's submit (family-ui D3)");
  assert.match(c, /data-ics-state="none"[\s\S]*?<button type="button" className=\{btn\} onClick=\{make\}>\{busy \? t\.connecting : t\.connect\}/);
  assert.match(c, /<a data-ics-google="" href=\{links\.google\} target="_blank" rel="noopener noreferrer"/, "no referrer to Google");
  assert.match(c, /<a data-ics-apple="" href=\{links\.webcal\}/);
  assert.match(c, /remake: "Новая ссылка"/); assert.match(c, /старая перестанет работать везде/, "a new link warns that the old one stops");
  assert.ok(/phoneHint: "([^"]*)"/.exec(c)[1].length <= 120, "the hint is one short line (cabinet-sections-182)");
});

test("the steps: Google on a computer (Add by URL), Google on a phone (no add-by-URL in the app; Android «Синхронизация»), Apple; the refresh note", () => {
  const c = card();
  for (const s of ["Google — на компьютере", "«Добавить по URL»", "Google — на телефоне (Android и iPhone)", "В приложении Google Календарь добавить календарь по ссылке нельзя",
    "включи «Синхронизация»", "Календарь Apple — iPhone, iPad, Mac", "«Подписной календарь»", "«Новая подписка на календарь»"]) assert.ok(c.includes(s), s);
  for (const s of ["«From URL»", "«Sync»", "«Add Subscribed Calendar»", "«New Calendar Subscription»"]) assert.ok(c.includes(s), s);
  assert.match(c, /refresh: "Google обновляет такой календарь раз в несколько часов; мгновенные напоминания — уведомления на экран\."/, "the refresh note (bus 183 U4)");
  assert.match(c, /refresh: "Google refreshes such a calendar every few hours/);
  assert.match(c, /<p data-ics-refresh="" /, "shown, not folded away");
  assert.match(c, /У каждого в семье свой аккаунт/); assert.match(c, /Ссылку не пересылай/);
  assert.match(c, /Здоровье, заметки, документы и задачи других членов семьи в календарь не попадают/);
  assert.match(c, /<h3 className=\{OS_H3\}>/);
});

test("bus 182 style on the card; the page index and the calendar page point to it; the feed route is unchanged", () => {
  const c = card();
  assert.doesNotMatch(c, /font-(bold|extrabold|black)|font-\[(6[5-9]\d|[7-9]\d\d)\]/);
  assert.doesNotMatch(c, /text-\[(1[0-9]|2[0-9])px\]/, "text-fos-* sizes only");
  const person = src("app/components/FamilyOsPerson.tsx");
  assert.match(person, /phone: "Google Календарь"/); assert.match(person, /phone: "Google Calendar"/);
  assert.match(person, /\{ics && <FamilyIcs lang=\{lang\} personId=\{p\.id\} data=\{ics\} \/>\}/, "the person's own page only (the service gives `ics` to the owner of the link)");
  assert.match(src("app/components/FamilyCalendar.tsx"), /Google Календаре\? Подключи его на своей странице/);
  const route = src("app/api/family-ics/[token]/route.ts");
  assert.match(route, /"cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow"/);
  assert.match(route, /actor: "system:ics"/);
});
