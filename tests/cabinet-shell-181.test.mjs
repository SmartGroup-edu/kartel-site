// bus 181 F2 (audit 180): one cabinet shell and one naming source. H2 (heritage, the editor, Core and the registry in
// the Family OS shell; no legacy header, tab row or footer), M1 + L2 + L3 + L9 (one name per section, the page map's
// role names), M2 (no «public» on the members' registry), M3 (EN/RU parity), M5 (signed-in → not the sign-in form),
// L11 (sign-out keeps the language), L12 (a child is sent home, not to a 404). Rendered checks: tests/e2e/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sectionName, sectionTitle, ROLE_NAMES, registryTabs, osShellNav, childMayOpenPath } from "../app/lib/family-os-shell.mjs";
import { kodeksText, kodeksElement, KODEKS_EN_V1 } from "../app/lib/kodeks-text.mjs";
import { KODEKS_V1 } from "../family-os/kodeks.mjs";
import { layerNote } from "../app/content/registryText.mjs";

const src = (p) => readFileSync(p, "utf8");

test("M1: one name per section, from the page map; <title> = «<раздел> · Семейный кабинет»", () => {
  const ru = { today: "Сегодня", board: "Задачи", calendar: "Календарь", council: "Решения", review: "Обзор недели", people: "Люди", kodeks: "Документы и правила",
    heritage: "Наследие", companies: "Компании и проекты", registry: "Реестр и KARTEL Core", access: "Доступ и безопасность", admin: "Редактор наследия", myDay: "Мой день" };
  for (const [id, name] of Object.entries(ru)) assert.equal(sectionName("RU", id), name, id);
  assert.equal(sectionTitle("RU", "board"), "Задачи · Семейный кабинет");
  assert.equal(sectionTitle("EN", "registry", "Layers"), "Layers · Registry and KARTEL Core · Family area");
  assert.throws(() => sectionName("RU", "nope"));
  // the menu reads the same names
  const items = osShellNav({ lang: "RU", admin: true, os: true, member: true }).groups.flatMap((g) => g.items);
  for (const x of items) assert.equal(x.label, sectionName("RU", x.id), x.id);
  // the registry's seven pages: one tab row, Core last
  assert.deepEqual(registryTabs("RU").map((t) => t.label), ["Обзор", "Слои", "Организации", "Кампусы", "Карта федерации", "Проекты", "Ядро KARTEL"]);
  assert.deepEqual(registryTabs("EN").map((t) => t.href), ["/en/registry", "/en/registry/layers", "/en/registry/organisations", "/en/registry/campuses", "/en/registry/federation", "/en/registry/projects", "/en/core"]);
});

test("M1: the H1 and <title> of every section read the one source (no second spelling in a page)", () => {
  assert.match(src("app/components/FamilyBoard.tsx"), /title: sectionName\("RU", "board"\)/);
  assert.match(src("app/components/FamilyKodeks.tsx"), /title: sectionName\("RU", "kodeks"\), doc: "Кодекс семьи Картель"/);
  assert.match(src("app/components/FamilyAdmin.tsx"), /title: sectionName\("RU", "admin"\)/);
  assert.match(src("app/components/FamilyClient.tsx"), /\{sectionName\(lang, "heritage"\)\}<\/h1>/);
  assert.match(src("app/components/CoreAbout.tsx"), /\{sectionName\(lang, "core"\)\}<\/h1>/);
  assert.match(src("app/components/RegistryDashboard.tsx"), /\{sectionName\(lang, "registry"\)\}<\/h1>/);
  for (const f of ["LayersDashboard", "OrganisationsRegistry", "CampusRegistry", "FederationMap", "ProjectsDirectory"]) assert.match(src(`app/components/${f}.tsx`), /\{sectionName\(lang, "[a-z]+"\)\}<\/h1>/, f);
  for (const s of ["Семейная доска", "Редактор семьи", "Family board", "Family editor", "Кодекс семьи Картель"]) assert.doesNotMatch(src("app/components/FamilyBoard.tsx") + src("app/components/FamilyAdmin.tsx") + src("app/lib/family-os-down.ts"), new RegExp(`"${s}"`), s);
  for (const p of ["core/page.tsx", "registry/page.tsx", "registry/layers/page.tsx"]) assert.match(src(`app/[lang]/${p}`), /return registryMetadata\(key, "[a-z]+", /, p);
});

test("L2: the page map's role names in the shell and on «Доступ и безопасность»; the group is «Управление» / Management", () => {
  assert.deepEqual(ROLE_NAMES.RU, { owner: "Глава семьи", editor: "Редактор наследия", member: "Взрослый член семьи", child: "Ребёнок", guest: "Гость · только чтение" });
  assert.equal(ROLE_NAMES.EN.owner, "Head of the family");
  assert.match(src("app/components/FamilyOsShell.tsx"), /role: ROLE_NAMES\.RU,/);
  assert.match(src("app/components/FamilyOsAccess.tsx"), /roleName: roleNames\("RU"\),/);
  assert.equal(sectionName("EN", "settings"), "Management");
  assert.equal(sectionName("RU", "settings"), "Управление");
  const visible = ["FamilyOsShell", "FamilyOsAccess", "FamilyPasskeys", "FamilyCouncil", "FamilyAdmin"].map((f) => src(`app/components/${f}.tsx`)).join("\n");
  assert.doesNotMatch(visible, /"Владелец"|"владелец"|владельцем|"Owner"|"the owner"|ended this session\. The owner|The owner ended/);
});

test("L3: the cabinet 404's H1 has no full stop in either language; its buttons are section names", () => {
  const msgs = [...src("app/content/notFound.ts").slice(src("app/content/notFound.ts").indexOf("familyRefText")).matchAll(/message: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(msgs.length, 2);
  for (const m of msgs) assert.ok(!m.endsWith("."), m);
  const v = src("app/components/NotFoundView.tsx");
  assert.match(v, /sectionName\(L, child \? "myDay" : "today"\)/);
  assert.match(v, /\{sectionName\(L, "heritage"\)\}/);
});

test("L9: no internal names on screen — «Семейный кабинет», not «Family OS»; who changes a setting is said", () => {
  const files = ["FamilyOsAccess", "FamilyOsGuests", "FamilyOsDown", "FamilyOs"].map((f) => `app/components/${f}.tsx`).concat(["app/[lang]/family/os/page.tsx"]);
  for (const f of files) for (const lit of src(f).match(/"[^"\n]*"/g) ?? []) assert.doesNotMatch(lit, /Family OS|Раздел «Семья»|при выпуске сайта|family admin/, `${f}: ${lit}`);
  assert.match(src("app/components/FamilyOsAccess.tsx"), /readOnly: "Только просмотр: это задаётся в настройках сайта, меняет глава семьи\."/);
});

test("M2: the members' registry and Core do not call themselves public", () => {
  for (const f of ["registry", "coreAbout", "layers", "organisations", "campuses", "federation", "projects"]) {
    const s = src(`app/content/${f}.ts`).replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(s, /публичн|Публичн|public registry|Public registry|public record|The public/, f);
  }
  assert.match(src("app/content/registry.ts"), /"Запись федерации KARTEL для семьи\. /);
  assert.doesNotMatch(src("app/components/FamilyCompanies.tsx"), /публичного реестра|the public KARTEL registry/);
});

test("M3: the Кодекс in English — every version-1 text has its English; a later wording is shown as written", () => {
  const ru = [...KODEKS_V1.principles.flatMap((p) => [p.principle, p.practice, p.meaning]), KODEKS_V1.motto];
  assert.equal(ru.length, 25);
  for (const s of ru) {
    assert.ok(KODEKS_EN_V1.has(s), s);
    assert.doesNotMatch(kodeksText(s, "EN"), /[А-Яа-яЁё]/, s);
  }
  assert.equal(kodeksText("Учусь каждый день. Двери открывает тот, кто готов", "EN"), "I learn every day. Doors open for those who are ready");
  assert.equal(kodeksText("Новая редакция", "EN"), "Новая редакция", "no English yet → as written");
  assert.match(kodeksText("Ты не один. Прошу помощи и поддерживаю других", "RU"), /и поддерживаю/, "RU is typographed");
  assert.equal(kodeksElement({ element: "griffin", element_ru: "Грифон" }, "EN"), "Griffin");
  for (const f of ["FamilyKodeks", "FamilyWeek"]) assert.match(src(`app/components/${f}.tsx`), /kodeksText\(s, lang\)/, f);
  // the registry note quotes an R0 order by its Russian name: given in English on the English page
  assert.equal(layerNote("v10 (R0 order «Исправить всё» on X)", "EN"), "v10 (R0 order “Fix everything” on X)");
  assert.equal(layerNote("v10 (R0 order «Исправить всё» on X)", "RU"), "v10 (R0 order «Исправить всё» on X)");
});

test("M5: a signed-in person on «Вход» is sent on at the edge (a real 307), never via returnTo off-site", () => {
  const p = src("proxy.ts");
  const at = p.indexOf("if (/^\\/(en|ru)\\/family\\/signin\\/?$/.test(pathname)) {");
  assert.ok(at > 0, "the sign-in branch asks signedInDestination");
  assert.match(p, /const to = await signedInDestination\(request, lang\);\s*return noindex\(to \? NextResponse\.redirect\(new URL\(to, request\.url\), 307\) : page\(request\)\);/); // bus 181 F3: page() adds the CSP
  const fn = p.slice(p.indexOf("async function signedInDestination"), p.indexOf("// --- Family gate, enforced at the EDGE"));
  assert.match(fn, /return g\.state === "active" \? guestHome\(lang, g\.guest\.sections\) : null;/, "a guest → their first section; pending → the form");
  assert.match(fn, /if \(os\.state === "ended"\) return null;/);
  assert.match(fn, /if \(os\.state === "ok" && os\.child\) return home;/);
  assert.match(fn, /safeReturnTo\(request\.nextUrl\.searchParams\.get\("returnTo"\), home\)/);
});

test("L11: sign-out posts the language; the route reads it before the Referer", () => {
  assert.match(src("app/components/FamilyOsShell.tsx"), /<input type="hidden" name="lang" value=\{lang === "EN" \? "en" : "ru"\} \/>/);
  assert.match(src("app/api/family-auth/logout/route.ts"), /const posted = form\?\.get\("lang"\);/);
});

test("L12: a child is sent to «Мой день» from «Доступ и безопасность» and the heritage editor — before the 404 refusals", () => {
  for (const p of ["/ru/family/admin", "/en/family/admin/", "/ru/family/os/access", "/ru/family"]) assert.equal(childMayOpenPath(p, "k1"), false, p);
  for (const p of ["/ru/family/os", "/ru/family/os/calendar", "/ru/family/os/people/k1"]) assert.equal(childMayOpenPath(p, "k1"), true, p);
  const g = src("proxy.ts");
  const child = g.indexOf("if (os.state === \"ok\" && os.child && !childMayOpenPath(pathname, os.id))");
  assert.ok(child > 0);
  assert.ok(child < g.indexOf("/^\\/(en|ru)\\/family\\/admin(\\/|$)/.test(pathname)"), "before the editor's refusal");
  assert.ok(child < g.indexOf("/^\\/(en|ru)\\/family\\/os\\/access(\\/|$)/.test(pathname)"), "before the access refusal");
});
