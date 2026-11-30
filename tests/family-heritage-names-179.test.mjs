// Bus 179 B: «Семья Картель — имена и наследие» on the heritage page, cabinet only. The names are PII and this repo is
// public: they come from FAMILY_HERITAGE_NAMES on the server, per request, and are never in the code. Synthetic names
// only in this file. The public-build scan uses the env value when it is set (CI sets a synthetic one for build + test),
// else the synthetic set below.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseHeritageNames } from "../app/lib/family-heritage-names.mjs";

const src = (p) => readFileSync(p, "utf8");
const code = (p) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const SYNTH = { ru: ["Тестина Синтетова", "Пробий Выдумкин"], en: ["Testina Syntheva", "Probius Vydumkin"] };

test("parse: two lists of the same length → the names, trimmed", () => {
  assert.deepEqual(parseHeritageNames(JSON.stringify(SYNTH)), SYNTH);
  assert.deepEqual(parseHeritageNames(JSON.stringify({ ru: [" Тестина "], en: ["Testina "] })), { ru: ["Тестина"], en: ["Testina"] });
});

test("parse: unset, empty or malformed → null, so the page renders nothing (no placeholder names)", () => {
  for (const raw of [undefined, "", "  ", "not json", "[]", "null", "{}", '{"ru":[]}', '{"ru":[],"en":[]}', '{"ru":["А"],"en":[]}', '{"ru":["А","Б"],"en":["A"]}',
    '{"ru":["А"],"en":[1]}', '{"ru":["А"],"en":[" "]}', '{"ru":"А","en":"A"}', JSON.stringify({ ru: ["x".repeat(121)], en: ["y"] }), JSON.stringify({ ru: Array(41).fill("x"), en: Array(41).fill("y") })])
    assert.equal(parseHeritageNames(raw), null, String(raw));
});

test("the env is read on the server only: server-only module, no NEXT_PUBLIC_, only the gated page calls it", () => {
  const lib = code("app/lib/family-heritage.ts");
  assert.match(lib, /^import "server-only";/m);
  assert.match(lib, /process\.env\.FAMILY_HERITAGE_NAMES/);
  const files = (function walk(d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); })("app").filter((f) => /\.(tsx?|mjs)$/.test(f));
  assert.deepEqual(files.filter((f) => /FAMILY_HERITAGE_NAMES/.test(code(f))), ["app/lib/family-heritage.ts"]);
  assert.deepEqual(files.filter((f) => /from\s+["'][^"']*family-heritage["']/.test(code(f))), ["app/[lang]/family/page.tsx"]);
  assert.ok(files.every((f) => !/NEXT_PUBLIC_FAMILY_HERITAGE/.test(src(f))));
  assert.doesNotMatch(src("next.config.ts"), /FAMILY_HERITAGE_NAMES/, "never inlined through next.config env");
});

test("the block is a server component passed into the client page as a slot; read only past the guard and after a child is sent home", () => {
  assert.match(code("app/components/FamilyHeritageNames.tsx"), /^import "server-only";/m);
  assert.doesNotMatch(src("app/components/FamilyHeritageNames.tsx"), /"use client"/);
  assert.doesNotMatch(code("app/components/FamilyClient.tsx"), /FamilyHeritageNames|family-heritage/);
  const page = code("app/[lang]/family/page.tsx");
  const guard = page.indexOf('if (decision !== "allow") return'), child = page.indexOf("childHome(lang, me)"), read = page.indexOf("heritageNames()");
  assert.ok(guard > 0 && child > guard && read > child, `${guard} < ${child} < ${read}`);
  assert.match(page, /heritageNames=\{names \? <FamilyHeritageNames lang=\{upperLang\} names=\{names\} \/> : undefined\}/);
  assert.match(page, /export const dynamic = "force-dynamic"/);
});

test("the block: both titles, both lists with lang, cabinet tokens only (both themes)", () => {
  const c = src("app/components/FamilyHeritageNames.tsx");
  assert.match(c, /The Kartel family — names & legacy/);
  assert.match(c, /Семья Картель — имена и(?:\u00a0|\\u00a0)наследие/, "RU heading typographed: no line ends on «и»");
  assert.match(c, /lang=\{c\.key\}/);
  const colours = [...c.matchAll(/(?:bg|text|border)-\[([^\]]+)\]/g)].map((m) => m[1]).filter((v) => !/^\d/.test(v));
  assert.ok(colours.length > 0 && colours.every((v) => /^var\(--[a-z-]+\)$/.test(v)), colours.join(" "));
});

test("no name of the real value (or the synthetic one) and no block heading in any public HTML, RSC payload, client chunk or public file", { skip: !existsSync(".next/static") && "needs npm run build" }, () => {
  const fromEnv = parseHeritageNames(process.env.FAMILY_HERITAGE_NAMES);
  const names = fromEnv ?? SYNTH;
  // Whole names and every part of three letters or more — "no part of the real value".
  const parts = [...new Set([...names.ru, ...names.en].flatMap((n) => [n, ...n.split(/\s+/)]).filter((w) => w.length >= 3))];
  // The surname is public (the crest is the Kartel family's): only whole names are checked for parts shared with it.
  const SECRET = [...parts.filter((w) => !/^(Kartel|Картель)$/i.test(w)), "names & legacy", "имена и наследие"];
  const walk = (d) => (existsSync(d) ? readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
  const unescape = (s) => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/ /g, " ").replace(/&amp;/g, "&");
  const prerendered = walk(".next/server/app").filter((f) => /\.(html|rsc|body|meta|txt|xml|json)$/.test(f));
  const files = [...walk(".next/static"), ...walk("public"), ...prerendered];
  assert.ok(files.some((f) => f.endsWith("en.html")) && files.some((f) => f.startsWith(".next/static/chunks")), "the scan saw the build");
  // Whole-word matches (Unicode letters), so a name part never matches inside an unrelated word.
  const re = SECRET.map((w) => [w, new RegExp(`(?<!\\p{L})${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "u")]);
  const hits = files.flatMap((f) => { const t = unescape(readFileSync(f, "utf8")); return re.filter(([, r]) => r.test(t)).map(([w]) => `${f}: ${fromEnv ? "<env name part>" : w}`); });
  assert.deepEqual(hits, []);
});
