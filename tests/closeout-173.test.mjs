// Bus 173 (redesign close-out): the heritage page sends a child home; the family area is «Семейный кабинет» everywhere
// (heritage stays «Наследие» inside it); the home names KARTEL the family office; the retired MoyPolk card points at
// Community Group, never at moypolk.uk; the registry is not widened (no Craft Resin / Eco Lock HD).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homeCompanies, cardIdentity } from "../app/content/publicHome.mjs";
import { companyCards } from "../app/lib/family-companies.mjs";
import { sectionTitle } from "../app/lib/family-os-shell.mjs";

const src = (p) => readFileSync(p, "utf8");
const registry = JSON.parse(src("app/content/registry.public.json"));
const summaries = { EN: {}, RU: {} };

test("heritage /[lang]/family: a child is sent to «Мой день» on the server, before the page renders", () => {
  const s = src("app/[lang]/family/page.tsx");
  const body = s.slice(s.indexOf("export default async function"));
  const at = body.indexOf("childHome(lang, me);");
  assert.ok(at > 0, "the page calls childHome with the viewer from /me");
  assert.ok(at < body.indexOf("<FamilyClient"), "before the heritage renders");
  assert.match(body, /const \{ me, member \} = await getOsNav\(session\);/, "no extra Family OS call: /me is the one getOsNav already reads");
  assert.match(src("app/lib/family-os.ts"), /return \{ os: Boolean\(me\) \|\| admin, member: Boolean\(me\), me: me \? \{ id: me\.id, kind: me\.kind \} : null \};/);
});

test("naming: «Семейный кабинет» / “Family area” in the menu, titles and sign-in; no «Семейное наследие» or «Герб» menu item", () => {
  const nav = src("app/content/siteNav.ts");
  assert.match(nav, /\{ label: "Семейный кабинет", path: "family\/os" \}/);
  assert.match(nav, /\{ label: "Family area", path: "family\/os" \}/);
  assert.doesNotMatch(nav, /label: "(Герб|Coat of Arms|Семейное наследие|Family Heritage)"/);
  // bus 181 F2 (audit 180 M1): every cabinet <title> is sectionTitle — «<раздел> · Семейный кабинет», from one source.
  assert.equal(sectionTitle("RU", "heritage"), "Наследие · Семейный кабинет");
  assert.equal(sectionTitle("EN", "board"), "Tasks · Family area");
  // bus 176 P1: the sign-in's title is the mockup's «Вход для семьи — KARTEL»; the page itself says «Семейный кабинет».
  assert.match(src("app/[lang]/family/signin/page.tsx"), /"Вход для семьи — KARTEL" : "Family sign-in — KARTEL"/);
  assert.match(src("app/components/FamilyGateNotice.tsx"), /eyebrow: "Семейный кабинет",/);
  assert.match(src("app/[lang]/family/pending/page.tsx"), /title: "Семейный кабинет — ожидает одобрения"/);
  assert.match(src("app/[lang]/family/page.tsx"), /title: sectionTitle\("RU", "heritage"\),/, "heritage keeps its name inside the cabinet");
  for (const p of ["os/page.tsx", "os/board/page.tsx", "os/calendar/page.tsx", "os/council/page.tsx", "os/people/page.tsx", "os/review/page.tsx", "os/companies/page.tsx", "os/kodeks/page.tsx", "os/access/page.tsx", "os/week/page.tsx", "admin/page.tsx"]) {
    const t = src(`app/[lang]/family/${p}`);
    assert.match(t, /title: sectionTitle\(|const title = sectionTitle\(/, p);
    assert.doesNotMatch(t, / · Семья"| · Family"/, p);
  }
  assert.match(src("app/[lang]/family/[...missing]/page.tsx"), / · Семейный кабинет"/);
  // nothing user-facing says «Семейное наследие» / "Family Heritage" any more
  for (const f of ["app/components/crest/CrestHome.tsx", "app/content/crestHome.ts", "app/components/FamilyAdmin.tsx", "app/[lang]/family/pending/page.tsx", "app/[lang]/family/signin/page.tsx", "app/content/siteNav.ts"]) {
    assert.doesNotMatch(src(f), /Семейное наследие|Семейном наследии|Family Heritage/, f);
  }
});

// bus 176 P1 supersedes the bus 173 family-office home: the public home is the coat of arms only (R0 2026-11-27).
// bus 177: the search-facing Organization JSON-LD is back (R0 2026-11-27 «Для поисковиков можешь оставить»); the
// title, the description and the share card stay the crest.
test("home (bus 176 supersedes 173, bus 177): the title and share card name the crest; only the Organization JSON-LD names the family office", () => {
  const og = src("app/lib/ogCard.tsx");
  assert.match(og, /headline: \["Фамильный герб", "Картель"\]/);
  assert.match(og, /headline: \["The Kartel", "Coat of Arms"\]/);
  assert.doesNotMatch(og, /headline: \[[^\]]*(Family office|Семейный офис)/);
  const page = src("app/[lang]/page.tsx"), meta = src("app/content/crestHome.ts");
  assert.match(meta, /title: "Фамильный герб Картель — Virtus et Potestas",/);
  assert.match(page, /"@type": "ImageObject"/);
  assert.doesNotMatch(meta, /семейный офис|family office|#organization/i);
  const org = page.slice(page.indexOf('"@type": "Organization"'), page.indexOf('"@type": "ImageObject"'));
  assert.match(org, /"@id": "https:\/\/kartel\.org\.uk\/#organization"/);
  assert.doesNotMatch(page.replace(org, ""), /семейный офис|family office|#organization/i);
});

test("MoyPolk: «MoyPolkUK — теперь часть Community Group», linked to the registry's Community Group url — never moypolk.uk", () => {
  const cg = registry.projects.find((p) => p.key === "community-group");
  for (const cards of [homeCompanies(registry, summaries), companyCards(registry)]) {
    const mp = cards.find((c) => c.key === "moypolk");
    assert.equal(mp.state, "retired");
    assert.deepEqual(mp.title, { EN: "MoyPolkUK — now part of Community Group", RU: "MoyPolkUK — теперь часть Community Group" });
    assert.equal(mp.url, cg.url);
    assert.ok(cards.every((c) => !String(c.url ?? "").includes("moypolk.uk")));
    // every other card keeps its registry name and url
    for (const c of cards.filter((x) => x.key !== "moypolk")) {
      const p = registry.projects.find((x) => x.key === c.key);
      assert.deepEqual(c.title, { EN: p.name, RU: p.name }); assert.equal(c.url, p.url ?? null);
    }
  }
  // an active project is never re-pointed, even if it were in the merged list
  assert.equal(cardIdentity(registry, { key: "moypolk", name: "MoyPolk", role: "Consumer", type: "project", url: "https://moypolk.uk" }).url, "https://moypolk.uk");
  assert.match(src("app/components/FamilyCompanies.tsx"), /\{c\.title\[lang\]\}<\/h2>/);
});

test("the registry is not widened: no Craft Resin or Eco Lock HD (R0: leave those projects alone)", () => {
  const all = JSON.stringify(registry) + src("app/content/publicHome.mjs") + src("app/content/federationCopy.ts");
  assert.doesNotMatch(all, /craft.?resin|eco.?lock/i);
});

test("family 404 for a child: their two sections, «Мой день» as the way back, no «Наследие» (QA bus 173, bus 181 F2)", async () => {
  // bus 181 F2: the 404 sits inside the cabinet shell, so a child's menu there is the shell's: «Мой день» + «Календарь».
  const { osShellNav } = await import("../app/lib/family-os-shell.mjs");
  const child = osShellNav({ lang: "RU", admin: false, os: true, member: true, child: true });
  assert.deepEqual(child.groups.flatMap((g) => g.items).map((x) => [x.label, x.href]), [["Мой день", "/ru/family/os"], ["Календарь", "/ru/family/os/calendar"]]);
  assert.ok(osShellNav({ lang: "RU", admin: false, os: true, member: true }).groups.flatMap((g) => g.items).some((x) => x.id === "heritage"), "adults keep heritage");
  const nf = src("app/[lang]/family/not-found.tsx");
  assert.match(nf, /child: me\?\.kind === "child"/);
  assert.match(nf, /<CabinetShell lang=/);
  const view = src("app/components/NotFoundView.tsx");
  assert.match(view, /child=\{family\.child\}/);
  assert.match(view, /\{refCode && !child && !guest && \(/, "the heritage button is not drawn for a child or a guest");
  assert.match(view, /sectionName\(L, child \? "myDay" : "today"\)/);
});
