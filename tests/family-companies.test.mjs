// Bus 172 P6: «Компании и проекты» in Family OS — cards from the vendored registry only, no invented figures,
// no sparklines without a time series, the last-change date from the registry's own notes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync, statSync, existsSync } from "node:fs";
import { tx } from "../app/lib/typograph.mjs";
import { companyCards, lastChange, stateCounts, longDate, privateCompanyCards, mergeCards } from "../app/lib/family-companies.mjs";

const registry = JSON.parse(readFileSync("app/content/registry.public.json", "utf8"));
const src = (p) => readFileSync(p, "utf8");
/** The code without its comments (the comments name what was left out, on purpose). */
const code = (p) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("one card per registry project, nothing else; active, then retired, then planned", () => {
  const cards = companyCards(registry);
  assert.deepEqual(cards.map((c) => c.key).sort(), registry.projects.map((p) => p.key).sort());
  const order = { active: 0, retired: 1, planned: 2 };
  for (let i = 1; i < cards.length; i++) assert.ok(order[cards[i - 1].state] <= order[cards[i].state]);
  for (const c of cards) {
    const p = registry.projects.find((x) => x.key === c.key);
    assert.equal(c.name, p.name); assert.equal(c.role, p.role);
    // bus 173: the retired MoyPolk card names its successor and links there; every other card keeps its registry url
    if (c.key === "moypolk") assert.equal(c.url, registry.projects.find((x) => x.key === "community-group").url);
    else assert.equal(c.url, p.url ?? null);
    assert.deepEqual(c.layers, Object.entries(p.layers ?? {}).map(([key, status]) => ({ key, status })));
  }
});

test("the last change is the highest «vNN (date)» in the entry's note; none without a note", () => {
  assert.deepEqual(lastChange({ note: "v14 (2026-11-26): a. Was: x. v12 (2026-11-25): b." }), { version: 14, date: "2026-11-26" });
  assert.deepEqual(lastChange({ note: "v9 (2026-10-01): a. v13 (2026-11-25): b." }), { version: 13, date: "2026-11-25" });
  assert.equal(lastChange({}), null);
  assert.equal(lastChange({ note: "no version here" }), null);
  for (const c of companyCards(registry)) {
    const p = registry.projects.find((x) => x.key === c.key);
    if (c.changed) assert.ok(p.note.includes(`v${c.changed.version} (${c.changed.date})`));
    else assert.ok(!/\bv\d+ \(\d{4}-\d{2}-\d{2}\)/.test(p.note ?? ""));
  }
});

test("state counts leave zeros out; dates in words", () => {
  assert.deepEqual(stateCounts([{ state: "active" }, { state: "active" }, { state: "planned" }]), [{ state: "active", count: 2 }, { state: "planned", count: 1 }]);
  assert.equal(longDate("2026-11-26", "RU"), "26 ноября 2026");
  assert.equal(longDate("2026-03-01", "EN"), "1 March 2026");
});

test("the page: server-side registry, no sparkline, no mockup companies or figures, a child goes home, members and the owner only", () => {
  const c = code("app/components/FamilyCompanies.tsx");
  assert.doesNotMatch(c, /^"use client"/, "a server component: the registry stays on the server");
  assert.doesNotMatch(c, /spark|<svg|polyline/i, "no sparkline: the registry is not a time series");
  // bus 176 P3: the company names live in the server-only data file, never in the component
  for (const w of ["Craft Resin", "Eco Lock", "+12%", "заказов", "участник", "релиз"]) assert.ok(!c.includes(w), w);
  const p = src("app/[lang]/family/os/companies/page.tsx");
  assert.match(p, /if \(!state\.me && !state\.admin && !session\.guest\) notFound\(\);\n  childHome\(lang, state\.me\);/);
  // bus 176 P4: a read-only guest only when «Компании и проекты» is one of their sections
  assert.match(p, /decision === "guest" && guestMay\(session, "companies"\)/);
  assert.match(p, /mergeCards\(companyCards\(registry\), privateCompanyCards\(PRIVATE_COMPANIES\)\)/);
  assert.doesNotMatch(p, /getBoard|getCalendar|getCouncil|getSprint/, "no Family OS data of its own");
});

test("P6 acceptor QA: the subtitle says the family runs the projects, not that it owns them (as on the P5 home)", () => {
  const c = code("app/components/FamilyCompanies.tsx");
  // bus 181 F2 (audit 180 M2): the registry is members-only, so it is no longer called public.
  assert.ok(c.includes("Проекты из реестра KARTEL и компании, которые ведёт семья"));
  assert.ok(c.includes("Projects from the KARTEL registry and the companies the family runs"));
  assert.doesNotMatch(c, /публичн|the public KARTEL registry/);
  assert.ok(!c.includes("Проекты семьи по") && !c.includes("The family's projects"));
});

// Bus 176 P3: Craft Resin, Eco Lock HD and KARTEL in the cabinet only, from the Vault, server-only.
const PRIVATE = "app/content/companies-private.ts";
/** The private list, read from the source (the .ts file imports "server-only", which node:test cannot load). */
function privateList() {
  const s = src(PRIVATE);
  const body = s.slice(s.indexOf("PRIVATE_COMPANIES: PrivateCompany[] = ") + 38, s.lastIndexOf("];") + 1);
  return Function(`return ${body}`)();
}
const list = privateList();
/** Bus 178: the old home's family-office intro (as of 3b1623f), now cabinet only — read from the component source. */
function introCopy() {
  const s = src("app/components/FamilyCompanies.tsx");
  return ["RU", "EN"].map((l) => {
    const block = s.slice(s.indexOf(`  ${l}: {`)).match(/intro: \{([\s\S]*?)\n    \}/)[1];
    return Object.fromEntries([...block.matchAll(/(pill|title|lead): "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  });
}
const [introRU, introEN] = introCopy();
/** Strings that must never reach a public file: the names, their hosts and keys, every lead, the bus 178 intro. */
const SECRET = [...new Set([
  "Craft Resin", "Eco Lock", "craft-resin", "eco-lock-hd", "ecolockhd",
  ...list.flatMap((c) => [c.lead.EN, c.lead.RU]),
  ...[introRU, introEN].flatMap((i) => [i.pill, i.title, i.lead]),
  // and the distinctive pieces, in case a public file carries them typographed or split
  "дело на поколения", "work that lasts for generations", "Семейный офис · Лондон", "Family office · London",
  "KARTEL объединяет проекты федерации", "KARTEL brings together the federation projects",
])];

test("bus 178: the old home's intro above the cards — the 3b1623f text, Playfair heading, Manrope text, theme tokens, RU typographed", () => {
  assert.deepEqual(introRU, {
    pill: "Семейный офис · Лондон",
    title: "Семья KARTEL — дело на поколения.",
    lead: "KARTEL объединяет проекты федерации, которые ведёт семья, — в образовании, культуре и сообществах — общими правилами, решениями и ответственностью.",
  });
  assert.deepEqual(introEN, {
    pill: "Family office · London",
    title: "The KARTEL family — work that lasts for generations.",
    lead: "KARTEL brings together the federation projects the family runs — in education, culture and communities — under shared rules, decisions and responsibility.",
  });
  const c = code("app/components/FamilyCompanies.tsx");
  const intro = c.slice(c.indexOf("data-companies-intro"), c.indexOf("</section>", c.indexOf("data-companies-intro")));
  assert.ok(c.indexOf("data-companies-intro") < c.indexOf("data-companies-grid"), "above the cards");
  assert.match(intro, /<h2 id="companies-intro-h" className="[^"]*font-serif/, "Playfair heading");
  assert.doesNotMatch(intro, /font-serif[^"]*"\>\{noDashLineStart/, "the lead is body text (Manrope)");
  assert.doesNotMatch(intro, /#[0-9a-fA-F]{3,6}\b|text-white|bg-white/, "theme tokens only, so both themes hold");
  assert.match(c, /const t = tx\(T, lang\);/, "RU through the typographer (non-breaking spaces)");
  const ru = tx({ EN: introEN, RU: introRU }, "RU");
  assert.ok(ru.lead.includes("\u00a0") && ru.title.includes("\u00a0"), "non-breaking spaces in the RU intro");
});

test("P3 data: server-only; exactly Craft Resin, Eco Lock HD and KARTEL; only recorded fields, no figures", () => {
  assert.match(src(PRIVATE), /^import "server-only";/);
  assert.deepEqual(list.map((c) => c.name).sort(), ["Craft Resin", "Eco Lock HD", "KARTEL"]);
  for (const c of list) {
    assert.deepEqual(Object.keys(c).sort(), ["key", "lead", "name", "recorded", "status", "url"], c.key);
    assert.equal(c.status, "active", c.key);
    assert.match(c.recorded, /^\d{4}-\d{2}-\d{2}$/, c.key);
    assert.ok(c.url === null || /^https:\/\/[a-z0-9.-]+$/.test(c.url), c.key);
    for (const l of [c.lead.EN, c.lead.RU]) assert.doesNotMatch(l, /\d|[£$€%]/, `${c.key}: no figures in the lead`);
  }
  // Craft Resin: the Vault records no website, so none is shown (not «Сайта пока нет», which would be a claim)
  assert.equal(list.find((c) => c.name === "Craft Resin").url, null);
  // none of them is in the public registry
  for (const c of list) assert.ok(!registry.projects.some((p) => p.name === c.name || p.key === c.key), c.key);
});

test("P3 data: only the cabinet page imports the private file", () => {
  const files = (function walk(d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); })("app");
  const importers = files.filter((f) => /\.(tsx?|mjs)$/.test(f) && /(from|import)\s*\(?\s*["'][^"']*companies-private["']/.test(src(f)) && f !== PRIVATE);
  assert.deepEqual(importers, [join("app/[lang]/family/os/companies/page.tsx")]);
  assert.doesNotMatch(src("app/[lang]/family/os/companies/page.tsx"), /^"use client"/);
});

test("P3 cards: name, lead, state, website and the recorded date; merged active first, registry first within a state", () => {
  const priv = privateCompanyCards(list);
  for (const c of priv) {
    assert.equal(c.source, "vault");
    assert.ok(!("role" in c) && !("layers" in c), "no registry terms on a Vault card");
  }
  const merged = mergeCards(companyCards(registry), priv);
  assert.equal(merged.length, registry.projects.length + list.length);
  const order = { active: 0, retired: 1, planned: 2 };
  for (let i = 1; i < merged.length; i++) assert.ok(order[merged[i - 1].state] <= order[merged[i].state]);
  const active = merged.filter((c) => c.state === "active").map((c) => c.source);
  assert.deepEqual(active, [...active].sort((a, b) => (a === "registry" ? 0 : 1) - (b === "registry" ? 0 : 1)));
  assert.ok(merged.filter((c) => c.source === "registry").every((c) => "layers" in c));
});

test("P3 + bus 178 public build: no public HTML, RSC payload, client chunk or public file names these companies or carries the cabinet intro", { skip: !existsSync(".next/static") && "needs npm run build" }, () => {
  const walk = (d) => (existsSync(d) ? readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
  // bus 178 acceptor: RU renders typographed, so fold NBSP (raw, escaped or as an HTML entity) back to a space before matching
  const unescape = (s) => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/\u00a0/g, " ");
  const prerendered = walk(".next/server/app").filter((f) => /\.(html|rsc|body|meta|txt|xml|json)$/.test(f));
  const files = [...walk(".next/static"), ...walk("public"), ...prerendered];
  assert.ok(files.some((f) => f.endsWith("en.html")) && files.some((f) => f.startsWith(".next/static/chunks")), "the scan saw the build");
  const hits = files.flatMap((f) => { const t = unescape(readFileSync(f, "utf8")); return SECRET.filter((w) => t.includes(w)).map((w) => `${f}: ${w}`); });
  assert.deepEqual(hits, []);
});

test("P3 acceptor QA: every monogram colour meets AA with its white letters (P3 is the first to use the fifth)", () => {
  const sq = code("app/components/FamilyCompanies.tsx").match(/const SQ = (\[[^\]]+\])/)[1];
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const h of JSON.parse(sq)) assert.ok(1.05 / (lum(h) + 0.05) >= 4.5, h);
});
