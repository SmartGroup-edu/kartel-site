// Bus 179 A (R0-approved mockup bus/assets/2026-11-30-home-crest-v7-fulltext-APPROVED.html, #description): the full
// description of the coat of arms on the public home — the old home's 16 paragraphs (f596134), RU and EN, unchanged,
// in 12 sections; server-rendered, below the fold. Prerendered checks read .next/server/app (after `npm run build`).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";

const src = (f) => readFileSync(f, "utf8");
const CONTENT = src("app/content/crestDescription.ts");
const CSS = src("app/components/crest/crest.module.css");
const IDS = ["intro", "shield", "griffin", "staff", "keys", "wings", "coronet", "fleurdelis", "swords", "motto", "colours", "closing"];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const NAMES = {
  ru: ["Вступление", "Щит", "Грифон", "Жезл", "Ключи", "Крылья", "Корона", "Лилии", "Мечи", "Девиз", "Цвета", "Заключение"],
  en: ["Introduction", "Shield", "Griffin", "Staff", "Keys", "Wings", "Coronet", "Fleur-de-lis", "Swords", "Motto", "Colours", "Closing"],
};
// sha256 of the 16 paragraphs joined by a blank line, as they stand in HomeClient.tsx at f596134
// (intro, leftCol, rightCol, finalLeft, finalRight split on "\n\n").
const F596134 = { ru: "2c607a3e70389da6394ea1a6ed9a8b5e8bd140c68a9d0f3a996e7fb83f132773", en: "a79dcb5bca8c1841eeb4c55cf72683f12138c61cd1ea359d0ab98900cb2e535b" };
// The brief's mapping: intro[0..2] → I–III, leftCol[0] → IV, leftCol[1..2] → V, leftCol[3] → VI, rightCol[0..3] → VII–X,
// finalLeft[0..3] → XI, finalRight[0] → XII.
const COUNTS = [1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 4, 1];

/** The sections of one language, read from the content file's literal (no TS loader in node --test). */
function sections(lang) {
  const body = CONTENT.slice(CONTENT.indexOf(`  ${lang}: [`));
  const block = body.slice(0, body.indexOf("\n  ],"));
  return [...block.matchAll(/\{ id: ("[^"]+"), name: ("[^"]+"), p: \[\n([\s\S]*?)\n {4}\] \}/g)].map((m) => ({
    id: JSON.parse(m[1]),
    name: JSON.parse(m[2]),
    p: m[3].split("\n").map((l) => JSON.parse(l.trim().replace(/,$/, ""))),
  }));
}
const fold = (s) => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/ /g, " ")
  .replace(/&quot;/g, "\"").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/<!-- -->/g, "")
  // the motto inside running text is marked lang="la" (latinMotto)
  .replace(/<span lang="la">Virtus et Potestas<\/span>/g, "Virtus et Potestas");

describe("bus 179 A — the text", () => {
  for (const lang of ["ru", "en"]) {
    const s = sections(lang);
    test(`${lang}: 12 sections in the brief's order, 16 paragraphs, byte-equal to f596134`, () => {
      assert.deepEqual(s.map((x) => x.id), IDS);
      assert.deepEqual(s.map((x) => x.name), NAMES[lang]);
      assert.deepEqual(s.map((x) => x.p.length), COUNTS);
      assert.equal(createHash("sha256").update(s.flatMap((x) => x.p).join("\n\n")).digest("hex"), F596134[lang]);
    });
  }
  test("the eight element sections carry the explorer's ids, so «Читать полностью →» lands on its own section", () => {
    const crest = src("app/content/crest.ts");
    const elementIds = [...crest.matchAll(/^ {4}id: "([a-z]+)",$/gm)].map((m) => m[1]);
    assert.equal(elementIds.length, 8);
    for (const id of elementIds) assert.ok(IDS.includes(id), id);
    assert.match(src("app/components/crest/CrestHome.tsx"), /className=\{s\.more\} href=\{`#ft-\$\{el\.id\}`\}/);
  });
  test("RU is typographed with the repo's helper; EN is left as is", () => {
    assert.match(CONTENT, /lang === "ru" \? typographDict\(SECTIONS\.ru\) : SECTIONS\.en/);
  });
});

describe("bus 179 A — layout rules (crest.module.css)", () => {
  const rule = (sel) => (CSS.match(new RegExp(`^${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "m")) ?? [])[1] ?? "";
  test("hyphens:auto in the body paragraphs only; the lede and the closing are manual", () => {
    assert.match(rule(".ftsec p"), /hyphens: auto/);
    assert.match(rule(".ftLede p, .ftClosing p"), /hyphens: manual/);
    const autos = [...CSS.matchAll(/^([^{\n]+)\{[^}]*hyphens: auto/gm)].map((m) => m[1].trim());
    assert.ok(autos.includes(".ftsec p"), autos.join(" | "));
    assert.ok(autos.every((sel) => !/ftLede|ftClosing|toc|ftx|\.sh\b/.test(sel)), autos.join(" | "));
  });
  test("no horizontal overflow: the grid tracks are minmax(0,1fr) and the children may shrink", () => {
    assert.match(rule(".ftx"), /grid-template-columns: 240px minmax\(0, 1fr\)/);
    assert.match(rule(".ftx > *"), /min-width: 0/);
    assert.match(rule(".ftbody"), /min-width: 0/);
    assert.match(CSS, /\.ftx \{ grid-template-columns: minmax\(0, 1fr\); gap: 18px; \}/);
  });
  test("the TOC is sticky; on phones a row of chips under the 70 px header, its bleed equal to the page padding", () => {
    assert.match(rule(".toc"), /position: sticky; top: 96px/);
    assert.match(CSS, /\.toc \{ top: 70px;[^}]*flex-direction: row; overflow-x: auto;[^}]*padding: 8px 28px; margin: 0 -28px;/);
    assert.match(CSS, /\.toc \{ padding: 8px 20px; margin: 0 -20px; \}/);
    assert.match(CSS, /\.wrap \{ max-width: 1180px; margin: 0 auto; padding: 0 28px; \}/);
    assert.match(CSS, /\.wrap \{ padding-inline: 20px; \}/);
  });
  test("LCP (176c gate): the long text is skipped until near the viewport, so its extra faces load after the hero", () => {
    assert.match(CSS, /\.ftbody \{ content-visibility: auto; contain-intrinsic-size: auto 5400px; \}/);
    assert.match(CSS, /\.ftbody \{ contain-intrinsic-size: auto 7800px; \}/);
  });
  test("the lede has the drop cap; lede and closing are large italic", () => {
    assert.match(rule(".ftLede p::first-letter"), /float: left/);
    assert.match(rule(".ftLede p, .ftClosing p"), /font-style: italic; font-size: 24px/);
  });
});

const BUILT = existsSync(".next/server/app/ru.html");
describe("bus 179 A — the prerendered home", { skip: !BUILT && "needs npm run build" }, () => {
  for (const lang of ["ru", "en"]) {
    const html = src(`.next/server/app/${lang}.html`);
    const flat = fold(html);
    const s = sections(lang);
    test(`${lang}: every paragraph is in the server HTML (SEO), in order, between the explorer and the colours`, () => {
      const at = ['id="explore"', 'id="description"', 'id="colours"'].map((k) => html.indexOf(k));
      assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), String(at));
      assert.match(html.slice(html.indexOf('id="ft-motto"')), /^[^]*?<p>[^<]*<span lang="la">Virtus et Potestas<\/span>/, "the motto is marked Latin");
      let from = flat.indexOf('id="description"');
      for (const p of s.flatMap((x) => x.p)) {
        const i = flat.indexOf(p, from);
        assert.ok(i > 0, p.slice(0, 60));
        from = i;
      }
    });
    test(`${lang}: 12 sections, a 12-link TOC with Roman numerals, «↑» links on the 10 titled ones`, () => {
      assert.equal((html.match(/data-ftsec="/g) ?? []).length, 12);
      const toc = [...flat.matchAll(/<a href="#ft-([a-z]+)" data-toc="\1"[^>]*><i aria-hidden="true">([IVX]+)<\/i>([^<]+)<\/a>/g)];
      assert.deepEqual(toc.map((m) => m[1]), IDS);
      assert.deepEqual(toc.map((m) => m[2]), ROMAN);
      assert.deepEqual(toc.map((m) => m[3]), NAMES[lang]);
      assert.equal((html.match(/href="#description"/g) ?? []).length, 10 + 2, "10 back links + header nav + drawer");
      assert.ok(flat.includes(lang === "ru" ? "↑ К оглавлению" : "↑ Back to contents"));
    });
    test(`${lang}: header nav «${lang === "ru" ? "Описание" : "Description"}»; the explorer panel links its element's section`, () => {
      assert.match(flat, new RegExp(`<a href="#description">${lang === "ru" ? "Описание" : "Description"}</a>`));
      assert.match(flat, new RegExp(`href="#ft-coronet" data-more="coronet">${lang === "ru" ? "Читать полностью →" : "Read in full →"}</a>`));
    });
    test(`${lang}: one H1 still; the section's H2 and 12 H3s, the lede and closing headings visually hidden`, () => {
      assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1);
      assert.match(flat, new RegExp(`<h2[^>]*id="description-h">${lang === "ru" ? "Описание герба" : "The coat of arms described"}</h2>`));
      for (const id of ["intro", "closing"]) assert.match(html, new RegExp(`<h3 id="fth-${id}" class="[^"]*srOnly`));
    });
  }
  test("RU paragraphs reach the HTML typographed (NBSP after short words)", () => {
    const html = src(".next/server/app/ru.html");
    assert.ok(html.includes("в элементах") || html.includes("в&nbsp;элементах"));
  });
});
