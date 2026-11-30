// Bus 63 gave every family page one sub-nav; bus 171 moved Family OS into its app shell; bus 181 F2 (audit 180 H2) puts
// every cabinet page in that one shell — heritage, the editor, Core and the registry, the 404 — and removes the old
// site header, family tab row and site footer from the members' UI. One menu, from family-os-shell.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const src = (p) => readFileSync(p, "utf8");

test("the old family tab row is gone: no FamilySubNav, FamilyChrome or family-nav.mjs", () => {
  for (const f of ["app/components/FamilySubNav.tsx", "app/components/FamilyChrome.tsx", "app/lib/family-nav.mjs"]) assert.ok(!existsSync(f), f);
  const files = readdirSync("app/components").filter((f) => f.endsWith(".tsx"));
  for (const f of files) assert.doesNotMatch(src(`app/components/${f}`), /<FamilySubNav |<FamilyChrome |family-nav\.mjs/, f);
});

test("no cabinet page draws the site header, menu or footer of its own", () => {
  const cabinet = ["FamilyClient", "FamilyAdmin", "CoreAbout", "RegistryDashboard", "LayersDashboard", "OrganisationsRegistry", "CampusRegistry", "FederationMap", "ProjectsDirectory",
    "FamilyOs", "FamilyToday", "FamilyBoard", "FamilyCalendar", "FamilyCouncil", "FamilyKodeks", "FamilyOsAccess", "FamilyOsPerson", "FamilyWeek", "FamilyOsDown", "FamilyErrorBody"];
  for (const f of cabinet) {
    const s = src(`app/components/${f}.tsx`);
    assert.doesNotMatch(s, /<SiteHeader |<SiteFooter |from "\.\/SiteHeader"|from "\.\/SiteFooter"/, f);
    assert.doesNotMatch(s, /<main /, `${f}: the shell owns <main>`);
  }
  assert.doesNotMatch(src("app/[lang]/family/error.tsx") + src("app/components/FamilyErrorBody.tsx"), /SiteHeader|SiteFooter/, "the error page has no site menu either");
});

test("every cabinet page renders in the one shell: Family OS layout, heritage, the editor, Core, the registry, the 404", () => {
  assert.match(src("app/[lang]/family/os/layout.tsx"), /await cabinetShellProps\(L\)/);
  for (const f of ["app/[lang]/family/page.tsx", "app/[lang]/family/admin/page.tsx", "app/[lang]/core/layout.tsx", "app/[lang]/registry/layout.tsx", "app/[lang]/family/not-found.tsx"])
    assert.match(src(f), /<CabinetShell lang=/, f);
  // the registry and Core: per request (never a shared-cache prerender), noindex, no canonical
  for (const f of ["app/[lang]/core/layout.tsx", "app/[lang]/registry/layout.tsx"]) {
    assert.match(src(f), /export const dynamic = "force-dynamic";/, f);
    assert.match(src(f), /alternates: null, robots: \{ index: false, follow: false \}/, f);
  }
});

test("the shell passes the editor role in both branches (service up and «не отвечает»), so «Редактор наследия» never vanishes", () => {
  const s = src("app/components/CabinetShell.tsx");
  assert.match(s, /editor: down\.editor/); assert.match(s, /editor: role === "editor"/);
});
