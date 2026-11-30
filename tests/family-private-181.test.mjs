// Bus 181 F4 (audit 180 C1): the heritage page's titles, tree and chronicle are PII and this repo is public. They are not
// in the code: the gated pages read FAMILY_PRIVATE_JSON on the server, per request. Synthetic data only in this file.
// The checks on the real data (the memorial's approved hash, one spelling per person) run against the local copy at
// ~/.kartel-keys/family-private.json when it exists, and are skipped elsewhere (CI, other machines).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";
import { parseFamilyPrivate, GENERATIONS } from "../app/lib/family-private-data.mjs";

const src = (p) => readFileSync(p, "utf8");
const code = (p) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const text = (t) => ({ title: `${t} title`, intro: `${t} intro`, homeLabel: "Home", familyLabel: "Family", footerMotto: "Motto", footerCopy: "©" });
const mem = (name) => ({ name, born: ["1 January 1900", "Testville"], died: ["2 February 1990", "Probetown"], burial: "Buried at Testville.", words: "In loving memory." });
const SYNTH = {
  content: { EN: text("EN"), RU: text("RU") },
  nodes: [
    { id: "testina", nameEN: "Testina Syntheva", nameRU: "Тестина Синтетова", roleEN: "Elder", roleRU: "Старшая", generation: "elder" },
    { id: "probius", nameEN: "Probius Vydumkin", nameRU: "Пробий Выдумкин", roleEN: "Next", roleRU: "Следующий", generation: "next" },
  ],
  events: [
    { id: "start", yearEN: "1900", yearRU: "1900", titleEN: "Start", titleRU: "Начало", descEN: "A test.", descRU: "Тест." },
    { id: "memory", yearEN: "1990", yearRU: "1990", titleEN: "Memory", titleRU: "Память", descEN: "A test.", descRU: "Тест.", memorial: { en: mem("Testina Syntheva"), ru: mem("Тестина Синтетова") } },
  ],
};

test("parse: the synthetic shape round-trips", () => {
  assert.deepEqual(parseFamilyPrivate(JSON.stringify(SYNTH)), SYNTH);
});

test("parse: unset, empty or malformed → null, so the pages render nothing of it (no placeholder people)", () => {
  const bad = (f) => { const v = structuredClone(SYNTH); f(v); return JSON.stringify(v); };
  for (const raw of [undefined, "", "  ", "not json", "[]", "null", "{}",
    bad((v) => delete v.content), bad((v) => delete v.content.RU), bad((v) => (v.content.EN.title = 1)),
    bad((v) => (v.nodes = [])), bad((v) => (v.events = [])), bad((v) => (v.nodes = "x")),
    bad((v) => (v.nodes[0].generation = "cousin")), bad((v) => delete v.nodes[0].nameRU), bad((v) => (v.nodes[1].id = v.nodes[0].id)),
    bad((v) => (v.nodes[0].id = "")), bad((v) => delete v.events[0].descRU), bad((v) => (v.events[1].id = v.events[0].id)),
    bad((v) => (v.events[1].memorial = { en: mem("A") })), bad((v) => (v.events[1].memorial.ru.born = ["1900"])),
    bad((v) => (v.events[0].descEN = "x".repeat(4001))), bad((v) => (v.nodes = Array(81).fill(v.nodes[0]).map((n, i) => ({ ...n, id: `n${i}` }))))])
    assert.equal(parseFamilyPrivate(raw), null, String(raw).slice(0, 80));
});

test("the file is gone from the repo, and nothing imports it", () => {
  assert.equal(existsSync("app/content/family-private.ts"), false);
  assert.equal(execFileSync("git", ["ls-files", "app/content/family-private.ts"], { encoding: "utf8" }).trim(), "");
  const files = (function walk(d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); })("app").filter((f) => /\.(tsx?|mjs)$/.test(f));
  assert.deepEqual(files.filter((f) => /content\/family-private/.test(code(f))), []);
});

test("the env is read on the server only: server-only module, no NEXT_PUBLIC_, only the gated pages and the editor API call it", () => {
  const lib = code("app/lib/family-private.ts");
  assert.match(lib, /^import "server-only";/m);
  assert.match(lib, /process\.env\.FAMILY_PRIVATE_JSON/);
  const files = (function walk(d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); })("app").filter((f) => /\.(tsx?|mjs)$/.test(f));
  assert.deepEqual(files.filter((f) => /FAMILY_PRIVATE_JSON/.test(code(f))), ["app/lib/family-private.ts"]);
  assert.deepEqual(files.filter((f) => /from\s+["'][^"']*lib\/family-private["']/.test(code(f))).sort(),
    ["app/[lang]/family/admin/page.tsx", "app/[lang]/family/page.tsx", "app/api/family-admin/[...op]/route.ts"]);
  assert.deepEqual(files.filter((f) => /family-private-data/.test(code(f))), ["app/lib/family-private.ts"]);
  assert.ok(files.every((f) => !/NEXT_PUBLIC_FAMILY_PRIVATE/.test(src(f))));
  assert.doesNotMatch(src("next.config.ts"), /FAMILY_PRIVATE_JSON/, "never inlined through next.config env");
  assert.doesNotMatch(code("app/components/FamilyClient.tsx"), /family-private/);
});

test("read only past the guards; missing → nothing rendered, nothing listed, no id known", () => {
  const page = code("app/[lang]/family/page.tsx");
  assert.ok(page.indexOf("familyPrivate()") > page.indexOf("childHome(lang, me)"), "after the gate and the child redirect");
  // acceptor (bus 181 F4): the empty branch keeps the section's H1 (M1), and nothing else.
  assert.match(page, /if \(!fp\) return <CabinetShell lang=\{upperLang\}><h1 className=\{H1\}>\{sectionName\(upperLang, "heritage"\)\}<\/h1><\/CabinetShell>;/);
  const admin = code("app/[lang]/family/admin/page.tsx");
  assert.ok(admin.indexOf("familyPrivate()") > admin.indexOf("notFound();\n  const L"), "after the owner/editor check");
  assert.match(admin, /people=\{\(fp\?\.nodes \?\? \[\]\)\.map/);
  assert.match(admin, /entries=\{\(fp\?\.events \?\? \[\]\)\.map/);
  const api = code("app/api/family-admin/[...op]/route.ts");
  assert.ok(api.indexOf("familyPrivate()") > api.indexOf("const g = await guard(req);\n  if (g instanceof Response) return g;\n  const [kind"), "after the API guard");
  assert.match(api, /!!fp\?\.nodes\.some\(/);
});

// ── The real data: the local copy only, never the repo. Skipped where it does not exist. ──
const LOCAL = join(homedir(), ".kartel-keys", "family-private.json");
const real = existsSync(LOCAL) ? parseFamilyPrivate(readFileSync(LOCAL, "utf8")) : undefined;
const skip = real === undefined ? "no local ~/.kartel-keys/family-private.json" : false;

test("real data: the local copy parses", { skip }, () => {
  assert.ok(real, "FAMILY_PRIVATE_JSON value is malformed");
  for (const n of real.nodes) assert.ok(GENERATIONS.includes(n.generation));
});

// Approved strings (cycle 12; EN closing words per R0 2026-11-15). Any change to wording, dates or names fails here and
// needs its own recorded decision. Moved from tests/prerendered.test.mjs with the data.
test("real data: the memorial rebuilds the approved sentence (hash)", { skip }, () => {
  const ev = real.events.find((e) => e.id === "elders");
  assert.ok(ev?.memorial);
  const sha = (x) => createHash("sha256").update(x, "utf8").digest("hex");
  for (const [lang, key, want] of [["en", "descEN", "d26f712fe20fa696dc74da964687183ed66f2797dc8f0a6329750e15e8fdb324"], ["ru", "descRU", "8a7859972305629e97ff3de7f84335f9eea545a42827a01e25b9086454ec39e1"]]) {
    const m = ev.memorial[lang];
    assert.equal(sha(`${ev[key]} ${m.name}: ${m.born[0]}, ${m.born[1]} — ${m.died[0]}, ${m.died[1]}. ${m.burial} ${m.words}`), want, lang);
    assert.doesNotMatch(ev[key], /\d{4}/, `${lang}: dates left the entry paragraph`);
  }
});

test("real data: one spelling per person — every memorial name is, verbatim, a tree-card name (R0 2026-11-15)", { skip }, () => {
  const mems = real.events.filter((e) => e.memorial);
  assert.ok(mems.length >= 1);
  for (const e of mems) {
    assert.ok(real.nodes.some((n) => n.nameEN === e.memorial.en.name), "en memorial name is not spelled as on the tree");
    assert.ok(real.nodes.some((n) => n.nameRU === e.memorial.ru.name), "ru memorial name is not spelled as on the tree");
  }
});

test("real data: no placeholder generation label used as body text", { skip }, () => {
  const all = JSON.stringify(real);
  assert.doesNotMatch(all, /"Next generation\."|"Новое поколение\."|Representative of the older generation of the Kartel family\./);
});
