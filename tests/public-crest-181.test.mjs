// bus 181 F1 — the public crest pages after audit 180: reduced motion (H1), the hero clear of the ornament (M14), one
// crest download (M6), robots (M7), no canonical on noindex pages (L5), favicon.ico (L6), the sitemap's <lastmod> from
// the content (L7) and «Вступление» active in the TOC from the start (L13). Source and build-output checks; the runtime
// checks (running animations under reduce, crest requests in Chromium and WebKit, geometry) are in the F1 impl report.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const src = (f) => readFileSync(f, "utf8");
const read = (f) => src(`.next/server/app/${f}`);
const CSS = src("app/components/crest/crest.module.css");

describe("bus 181 F1 — public crest pages", () => {
  test("H1: the reduced-motion block wins over every selector — !important, and nothing else in the file uses !important on motion", () => {
    const block = CSS.match(/@media \(prefers-reduced-motion: reduce\) \{\n([\s\S]*?)\n\}/)[1];
    assert.match(block, /\.site \*, \.site \*::before, \.site \*::after \{ animation: none !important; transition: none !important; scroll-behavior: auto !important; \}/);
    const outside = CSS.replace(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/, "");
    assert.doesNotMatch(outside.replace(/\/\*[\s\S]*?\*\//g, ""), /(animation|transition)[^;{}]*!important/);
    // the selectors audit 180 caught running under reduce are still there (so the block still has something to stop)
    for (const sel of [".scrollhint i {", ".touch .lit {", ".aside.touch .lit {"]) assert.ok(CSS.includes(sel), sel);
  });

  test("M14: the hero sets only its block padding; .wrap sets only its inline padding on phones — the CTAs keep 70 px above the ornament", () => {
    assert.match(CSS, /\.hgrid \{[^}]*padding-block: 40px 70px; \}/);
    assert.match(CSS, /  \.hgrid \{[^}]*padding-block: 24px 70px;[^}]*\}/);
    assert.doesNotMatch(CSS, /\.hgrid \{[^}]*[^-]padding: /, "no padding shorthand on .hgrid (it zeroed the page grid's side padding)");
    assert.match(CSS, /  \.wrap \{ padding-inline: 20px; \}/);
    assert.doesNotMatch(CSS, /  \.wrap \{ padding: 0 20px; \}/, "the phone .wrap no longer resets the hero's bottom padding");
    assert.match(CSS, /\.scrollhint \{ position: absolute; left: 50%; bottom: 40px;/);
    assert.match(CSS, /\.orn \{ position: absolute; top: -12px;[^}]*height: 24px;/, "the ornament reaches 12 px into the hero; 70 px and 40 px clear it");
  });

  test("M6: the explorer crest uses the hero's sizes and is not lazy; the service worker no longer pre-caches the raw crests", () => {
    const h = src("app/components/crest/CrestHome.tsx");
    assert.match(h, /\{late \? <CrestImg alt=\{t\.altEx\} sizes=\{HERO_SIZES\} eager \/>/);
    assert.doesNotMatch(h, /92vw/);
    const sw = read("sw.js.body");
    assert.doesNotMatch(sw.match(/const STATIC_ASSETS = \[[^\]]*\]/)[0], /crest/);
    assert.match(sw, /const STATIC_ASSETS = \[\n  "\/",\n  "\/icon\.svg",\n  "\/manifest\.json",\n\];/);
    // the worker does not claim the installing page (WebKit: a second download through it), and caches only the public crest
    assert.doesNotMatch(sw.replace(/\/\/[^\n]*/g, ""), /clients\.claim\(\)/);
    assert.match(sw, /\(url\.pathname === "\/_next\/image" && url\.searchParams\.get\("url"\) === "\/crest\.jpeg"\)/);
    assert.match(sw, /if \(!response\.ok\) return response;/);
  });

  test("M7: robots.txt does not block /_next/ (CSS, JS and the crest image), and keeps the R0 crawler policy", () => {
    const r = src("public/robots.txt");
    assert.doesNotMatch(r, /^Disallow: \/_next/m);
    assert.doesNotMatch(r, /^Disallow:/m);
    assert.match(r, /User-agent: \*\nAllow: \//);
    for (const bot of ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "Applebot-Extended", "Meta-ExternalAgent"]) assert.match(r, new RegExp(`User-agent: ${bot}\\nAllow: /`), bot);
    assert.match(r, /^Sitemap: https:\/\/kartel\.org\.uk\/sitemap\.xml$/m);
  });

  test("L5: the family area (sign-in, pending, cabinet — all noindex) carries no canonical and no hreflang", () => {
    // bus 183 U3: generateMetadata (the cabinet's own manifest per language) — still no canonical / hreflang
    assert.match(src("app/[lang]/family/layout.tsx"), /return \{ alternates: null, manifest: /);
    assert.doesNotMatch(src("app/[lang]/family/page.tsx"), /canonical:/);
    for (const f of ["signin", "pending"]) assert.doesNotMatch(src(`app/[lang]/family/${f}/page.tsx`), /alternates/, f);
    // the public homes keep theirs
    for (const l of ["en", "ru"]) assert.match(read(`${l}.html`), new RegExp(`<link rel="canonical" href="https://kartel\\.org\\.uk/${l}"/>`));
  });

  test("L6: /favicon.ico is a real ICO (the K mark, 32×32 PNG inside)", () => {
    const b = readFileSync("public/favicon.ico");
    assert.deepEqual([...b.subarray(0, 6)], [0, 0, 1, 0, 1, 0], "ICO header, one image");
    assert.equal(b[6], 32);
    assert.equal(b[7], 32);
    assert.deepEqual([...b.subarray(22, 26)], [0x89, 0x50, 0x4e, 0x47], "PNG payload");
    // public files bypass the proxy (the matcher skips any path with a dot)
    assert.match(src("proxy.ts"), /\|\.\*\\\\\.\)\.\*\)"/);
  });

  test("L7: the sitemap's <lastmod> is the content's revision date, and that date moves when the content does", () => {
    const CREST_REVISED = src("app/content/crestHome.ts").match(/^export const CREST_REVISED = "(\d{4}-\d{2}-\d{2})";$/m)[1];
    const xml = read("sitemap.xml.body");
    const mods = [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1].slice(0, 10));
    assert.deepEqual(mods, [CREST_REVISED, CREST_REVISED]);
    // Content guard: if this hash changes, the home's copy changed — set CREST_REVISED to the day of the change and
    // update both values here.
    const h = createHash("sha256");
    for (const f of ["app/content/crestHome.ts", "app/content/crest.ts", "app/content/crestDescription.ts"]) h.update(src(f).replace(/^export const CREST_REVISED = .*$/m, ""));
    assert.deepEqual({ revised: CREST_REVISED, sha: h.digest("hex").slice(0, 16) }, { revised: "2026-11-30", sha: "fe28ca76873b0c4e" });
  });

  test("L13: «Вступление» / Introduction is the active TOC item in the prerendered page, before any scroll", () => {
    assert.match(src("app/components/crest/CrestToc.tsx"), /useState<string \| null>\(items\[0\]\?\.id \?\? null\)/);
    for (const [l, name] of [["ru", "Вступление"], ["en", "Introduction"]]) {
      const html = read(`${l}.html`);
      const cur = [...html.matchAll(/<a href="#ft-([a-z-]+)" data-toc="\1" class="[^"]+" aria-current="location">/g)].map((m) => m[1]);
      assert.deepEqual(cur, ["intro"], l);
      assert.match(html, new RegExp(`data-toc="intro"[^>]*aria-current="location"><i aria-hidden="true">I</i>${name}<`), l);
    }
  });
});
