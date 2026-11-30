// E2E (bus 181 F2): KARTEL Core and the registry are cabinet pages — members only (bus 176 P1), rendered per request
// inside the one cabinet shell (audit 180 H2) — so their rendered content is checked here, against a real
// `next start` with a signed member session, instead of in the prerendered HTML (tests/prerendered.test.mjs).
// NOT part of `npm test`; CI runs it in the `e2e` job (.github/workflows/ci.yml). Synthetic addresses, test secrets.
// Family OS does not run here (the shell shows its «не отвечает» menu); family-os-calls.e2e.mjs covers the live menu.
//   npm run build && (env as in the e2e job) npx next start -p 3999 &
//   FAMILY_SESSION_SECRET=… node tests/e2e/cabinet-rendered.e2e.mjs
// Never point this at production: it mints sessions with the secret it is given.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { SignJWT } from "jose";
import { familySessionCookie } from "../../app/lib/family-cookie.mjs";
import { registryTabs, sectionName, sectionTitle } from "../../app/lib/family-os-shell.mjs";

const B = process.env.E2E_BASE ?? "http://localhost:3999";
const SESSION = familySessionCookie({ NODE_ENV: "production" });
const KEY = new TextEncoder().encode(process.env.FAMILY_SESSION_SECRET);
const nowS = () => Math.floor(Date.now() / 1000);
const session = (email) => new SignJWT({ email, typ: "session", amr: "link" }).setProtectedHeader({ alg: "HS256" }).setSubject(email).setIssuedAt(nowS() - 5).setExpirationTime(nowS() + 3600).sign(KEY);
const MEMBER = await session("member@example.com"), ADMIN = await session("admin@example.com");
const get = (path, tok = MEMBER, opts = {}) => fetch(B + path, { redirect: "manual", ...opts, headers: { ...(tok ? { cookie: `${SESSION}=${tok}` } : {}), ...(opts.headers ?? {}) } });

// The pages, as the prerendered test named them ("en/registry/layers.html"), fetched once with a member session.
const PAGE_PATHS = ["core", "registry", "registry/layers", "registry/projects", "registry/organisations", "registry/campuses", "registry/federation"];
const HTML = {};
for (const l of ["en", "ru"]) for (const p of PAGE_PATHS) {
  const r = await get(`/${l}/${p}`);
  if (r.status !== 200) throw new Error(`/${l}/${p}: ${r.status} (is the e2e server up with FAMILY_GATE=on?)`);
  HTML[`${l}/${p}.html`] = await r.text();
}
// The RU copy is typographed now (bus 181 F2: NBSP after short words); the content checks read it with plain spaces.
const read = (f) => { if (!(f in HTML)) throw new Error(`not fetched: ${f}`); return HTML[f].replace(/\u00a0/g, " "); };
const body = (h) => h.slice(h.indexOf("<body")).replace(/<script[\s\S]*?<\/script>/g, "").replace(/<noscript>[\s\S]*?<\/noscript>/g, "");

describe("snapshot label (moved from prerendered.test.mjs cycle 4 #4)", () => {
  test("#4 snapshot label wording EN/RU (registry v14 and federation)", () => {
    assert.ok(read("en/registry.html").includes("Snapshot v14 · data as of 26 November 2026"));
    assert.ok(read("ru/registry.html").includes("Снимок v14 · данные на 26 ноября 2026"));
    assert.ok(read("en/registry/federation.html").includes("Snapshot · data as of 25 November 2026"));
    assert.ok(read("ru/registry/federation.html").includes("Снимок · данные на 25 ноября 2026"));
    assert.doesNotMatch(read("en/registry.html"), /Updated: 2026/);
  });
});

describe("registry v11 rendered (bus 155: v9 one CEA CIC, v10 country → region, v11 Keycloak retired)", () => {
  const text = (f) => read(f).replace(/<[^>]+>/g, " ");
  const PAGES = ["core", "registry", "registry/layers", "registry/projects", "registry/organisations", "registry/campuses", "registry/federation"];
  test("no page presents Keycloak as required or as the identity steward", () => {
    for (const l of ["en", "ru"]) for (const p of PAGES) {
      const t = text(`${l}/${p}.html`);
      assert.doesNotMatch(t, /Keycloak realm|shared Keycloak|Keycloak\/OIDC identity|mirrored Keycloak/, `${l}/${p}`);
    }
  });
  test("the gate says sign-in through Keycloak is not required (EN + RU)", () => {
    assert.ok(text("en/registry.html").includes("Sign-in through Keycloak is not required."));
    assert.ok(text("ru/registry.html").includes("Вход через Keycloak не требуется."));
  });
  test("layers: geography is countries → regions, with the v10 and v11 change notes", () => {
    const t = text("en/registry/layers.html");
    assert.ok(t.includes("CountryCode (ISO 3166-1 alpha-2, e.g. GB, LV)"));
    assert.ok(t.includes("ISO 3166-2 elsewhere"));
    assert.ok(t.includes("v10 (2026-11-15"));
    assert.ok(t.includes("v11 (2026-11-24): Keycloak retired as an ecosystem requirement"));
    assert.ok(t.includes("KARTEL Core (identity provider under replacement)"));
  });
  test("organisations: one CEA CIC, RUSJAZ-FDN only as lineage, ZNANIYE and BALTICA under CEA", () => {
    const en = read("en/registry/organisations.html"), ru = read("ru/registry/organisations.html");
    assert.doesNotMatch(en, />RUSJAZ-FDN</);
    assert.ok(text("en/registry/organisations.html").includes("RUSJAZ-FDN retired"));
    assert.ok(en.includes(">RU-ONLINE-EUREKA<"));
    assert.ok(ru.includes("Русский Онлайн с ЭВРИКОЙ"));
    assert.doesNotMatch(en + ru, /RusJAz Foundation/);
  });
  test("core: geography is countries and regions (EN + RU)", () => {
    assert.ok(text("en/core.html").includes("countries (ISO 3166-1) and, within them, regions"));
    assert.ok(text("ru/core.html").includes("страны (ISO 3166-1) и регионы внутри них"));
  });
});


describe("registry v12 rendered (bus 161: federation snapshot regenerated, MoyPolk retired)", () => {
  const text = (f) => read(f).replace(/<[^>]+>/g, " ");
  test("projects: MoyPolk retired into Community Group; community.group serves geography (EN + RU)", () => {
    const en = text("en/registry/projects.html"), ru = text("ru/registry/projects.html");
    assert.ok(en.includes("Brand retired into Community Group on 3 November 2026"));
    assert.ok(ru.includes("Бренд упразднён 3 ноября 2026 года и вошёл в Community Group"));
    assert.ok(en.includes("Serves the canonical geography taxonomy (regions and countries)"));
    assert.doesNotMatch(en + ru, /Produces and serves the canonical geography|first geography consumer|Производит и обслуживает каноническую/);
  });
  test("federation map: no RUSJAZ-FDN, all five campuses, community.group steward", () => {
    for (const l of ["en", "ru"]) {
      const h = read(`${l}/registry/federation.html`);
      assert.doesNotMatch(h, /RUSJAZ-FDN|RusJAz Foundation/, l);
      for (const c of ["ZNANIYE-CHELSEA", "ZNANIYE-EALING", "ZNANIYE-STRATFORD", "ZNANIYE-FINCHLEY", "BALTICA-LEEDS", "RU-ONLINE-EUREKA"]) assert.ok(h.includes(`>${c}<`), `${l} ${c}`);
    }
    assert.ok(read("ru/registry/federation.html").includes(">Упразднён<"));
  });
});

describe("registry v13 rendered (bus 163: community.group identity off, drift fixes)", () => {
  const text = (f) => read(f).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  test("community.group identity is off on projects and the federation map (EN + RU)", () => {
    assert.ok(read("en/registry/projects.html").includes(">Off<"));
    assert.ok(read("ru/registry/projects.html").includes(">Отключено<"));
    assert.ok(text("en/registry/federation.html").includes("Community Group Steward 0 Identity: Off"));
    assert.ok(text("ru/registry/federation.html").includes("Community Group Стюард 0 Идентичность: Отключено"));
    assert.ok(text("en/registry/projects.html").includes("Federated sign-in has been switched off since 6 November 2026."));
    assert.ok(text("ru/registry/projects.html").includes("Федеративный вход отключён с 6 ноября 2026 года."));
    assert.doesNotMatch(text("en/registry/projects.html") + text("ru/registry/projects.html"), /consumes identity\. Home|потребляет идентичность\. Здесь/);
  });
  test("integrity: stray nodes back to 1, subjects band Active, band localised on RU", () => {
    assert.ok(text("en/registry/federation.html").includes("Stray nodes 1 Federated subjects on non-canonical nodes Active"));
    assert.ok(text("ru/registry/federation.html").includes("Висячие узлы 1 Федеративные субъекты на неканонических узлах Активно"));
  });
});

describe("registry v14 rendered (bus 164: MoyPolk stewards nothing, post-v9 organisation model)", () => {
  const text = (f) => read(f).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  test("MoyPolk is steward of no layer; audit steward is pending R0 (EN + RU)", () => {
    for (const l of ["en", "ru"]) assert.doesNotMatch(text(`${l}/registry.html`) + text(`${l}/registry/layers.html`), /Audit Envelope contract MoyPolk|Конверт аудита контракт MoyPolk/, l);
    assert.ok(text("en/registry.html").includes("Unknown (pending R0)"));
    assert.ok(text("ru/registry.html").includes("не определён (ждёт решения R0)"));
    assert.ok(read("ru/registry/projects.html").includes(">Упразднено<"));
  });
  test("/core and the site description no longer list MoyPolk as a live platform (EN + RU)", () => {
    assert.ok(text("en/core.html").includes("MoyPolk (Immortal Regiment UK memorial) was retired as a brand on 3 November 2026"));
    assert.ok(text("ru/core.html").includes("Бренд MoyPolk (мемориал «Бессмертный полк UK») упразднён 3 ноября 2026 года"));
    assert.doesNotMatch(read("en/core.html") + read("ru/core.html"), /shared by MoyPolk, RusJAz|для MoyPolk, RusJAz/);
  });
});


describe("bus 181 F2 — Core and the registry in the cabinet shell", () => {
  const L = { en: "EN", ru: "RU" };
  test("H2: the cabinet shell, «Реестр и KARTEL Core» current, the registry's own tab row; no site header, menu or footer", () => {
    for (const f of Object.keys(HTML)) {
      const h = read(f);
      assert.ok(h.includes('data-fos-sidebar=""'), `${f}: shell`);
      assert.match(h, /aria-current="page" data-nav-item="registry"/, `${f}: current section`);
      assert.ok(h.includes('data-registry-tabs=""'), `${f}: tab row`);
      assert.doesNotMatch(h, /data-site-header|data-family-subnav|<footer/, `${f}: legacy chrome`);
      assert.equal((body(h).match(/<main[\s>]/g) ?? []).length, 1, `${f}: one <main>`);
    }
  });
  test("M1: tab label == H1 == the first part of <title>; the overview is the menu name (EN + RU)", () => {
    let n = 0;
    for (const lang of Object.values(L)) for (const t of registryTabs(lang)) {
      const f = `${t.href.slice(1)}.html`, h = read(f);
      const h1 = h.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
      const title = h.match(/<title>([^<]*)<\/title>/)?.[1];
      const want = t.id === "overview" ? sectionName(lang, "registry") : t.label;
      assert.equal(h1, want, `${f} H1`);
      assert.equal(title, `${t.id === "overview" ? sectionTitle(lang, "registry") : sectionTitle(lang, "registry", t.label)} | KARTEL`, `${f} title`);
      assert.match(h, new RegExp(`<a aria-current="page"[^>]*href="${t.href}"`), `${f}: its tab is current`);
      n++;
    }
    assert.equal(n, 14);
  });
  test("M2: no «публичный» / “public” wording on the members' registry and Core", () => {
    for (const f of Object.keys(HTML)) assert.doesNotMatch(body(read(f)).replace(/<[^>]+>/g, " "), /публичн|Публичн|\bpublic (registry|record)|\bPublic (registry|record)/, f);
  });
  test("M3: the English layers page quotes no Russian order name", () => {
    assert.doesNotMatch(body(read("en/registry/layers.html")), /[А-Яа-яЁё]/);
  });
  test("noindex, and no canonical or hreflang on a members' page", () => {
    for (const f of Object.keys(HTML)) {
      const h = read(f);
      assert.match(h, /<meta name="robots" content="noindex, nofollow"\/>/, f);
      assert.doesNotMatch(h, /rel="canonical"|hrefLang=/, f);
    }
  });
  test("casing: one dictionary, sentence case (moved from cycle 5 #4–5)", () => {
    const ru = read("ru/registry/organisations.html"), en = read("en/registry/organisations.html");
    assert.ok(ru.includes(">Школа<") && !ru.includes(">SCHOOL<"));
    assert.ok(en.includes(">School<") && !en.includes(">SCHOOL<"));
    assert.ok(read("ru/registry/projects.html").includes(">Упразднён<"));
    assert.ok(read("en/registry/projects.html").includes(">Retired<"));
    assert.ok(!read("en/registry/projects.html").includes(">RETIRED<"));
  });
  test("RU pages: every aria-label / title / alt is Russian; one H1, no skipped levels (moved from cycle 8)", () => {
    const LATIN_OK = /^(|KARTEL|Virtus et Potestas|MoyPolk|RusJAz|RusJAzz|Community Group|community\.group|[a-z0-9.:/_-]+|[A-Za-z]+[A-Z][A-Za-z0-9]*)$/;
    const bad = [];
    for (const f of Object.keys(HTML)) {
      const b = body(read(f));
      if (f.startsWith("ru/")) for (const m of b.matchAll(/\s(aria-label|title|alt)="([^"]*)"/g)) {
        const v = m[2].replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
        if (!/[А-Яа-яЁё]/.test(v) && !LATIN_OK.test(v)) bad.push(`${f}: ${m[1]}="${v}"`);
      }
      const levels = [...b.matchAll(/<h([1-6])[\s>]/g)].map((m) => +m[1]);
      assert.equal(levels.filter((x) => x === 1).length, 1, `${f}: H1 count`);
      assert.equal(levels[0], 1, `${f}: first heading is H1`);
      levels.forEach((x, i) => i && assert.ok(x <= levels[i - 1] + 1, `${f}: h${levels[i - 1]} → h${x}`));
    }
    assert.deepEqual(bad, []);
  });
});

describe("bus 181 F2 — sign-in, sign-out, heritage, the editor and the 404", () => {
  test("M5: a signed-in member on «Вход» goes to returnTo or «Сегодня» (same-site paths only); without a session the form", async () => {
    const loc = async (q, tok = MEMBER) => { const r = await get(`/ru/family/signin${q}`, tok); return [r.status, r.headers.get("location") ? new URL(r.headers.get("location"), B).pathname : null]; };
    assert.deepEqual(await loc(""), [307, "/ru/family/os"]);
    assert.deepEqual(await loc("?returnTo=%2Fru%2Fregistry%2Flayers"), [307, "/ru/registry/layers"]);
    assert.deepEqual(await loc("?returnTo=%2F%2Fevil.example%2Fx"), [307, "/ru/family/os"]);
    assert.deepEqual(await loc("?returnTo=https%3A%2F%2Fevil.example"), [307, "/ru/family/os"]);
    assert.deepEqual(await loc("?returnTo=%2Fru%2Ffamily%2Fsignin"), [307, "/ru/family/os"]);
    assert.deepEqual(await loc("", null), [200, null]);
    const stranger = await session("stranger@example.com"); // signed in, not on the list: still the form (no «Выйти» on «Ожидает одобрения»)
    assert.deepEqual(await loc("", stranger), [200, null]);
  });
  test("L11: «Выйти» keeps the language from the form, with no Referer", async () => {
    for (const lang of ["ru", "en"]) {
      const r = await fetch(`${B}/api/family-auth/logout`, { method: "POST", redirect: "manual", headers: { origin: B, cookie: `${SESSION}=${MEMBER}`, "content-type": "application/x-www-form-urlencoded" }, body: `lang=${lang}` });
      assert.equal(r.status, 303);
      assert.equal(new URL(r.headers.get("location")).pathname, `/${lang}`);
    }
  });
  test("H2 + M1: «Наследие» and «Редактор наследия» in the cabinet shell, H1 and <title> from the menu name", async () => {
    for (const [p, tok, id, lang] of [["/en/family", MEMBER, "heritage", "EN"], ["/ru/family", MEMBER, "heritage", "RU"], ["/en/family/admin", ADMIN, "admin", "EN"], ["/ru/family/admin", ADMIN, "admin", "RU"]]) {
      const r = await get(p, tok), h = await r.text();
      assert.equal(r.status, 200, p);
      assert.ok(h.includes('data-fos-sidebar=""'), `${p}: shell`);
      assert.doesNotMatch(h, /data-site-header|data-family-subnav|<footer/, `${p}: legacy chrome`);
      assert.equal(h.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1], sectionName(lang, id), `${p}: H1`);
      assert.equal(h.match(/<title>([^<]*)<\/title>/)?.[1], `${sectionTitle(lang, id)} | KARTEL`, `${p}: title`);
    }
  });
  test("L3: the cabinet 404 sits in the shell; its H1 has no full stop; its buttons use the section names", async () => {
    for (const [p, lang] of [["/en/family/os/no-such-page", "EN"], ["/ru/family/os/no-such-page", "RU"]]) {
      const r = await get(p), h = await r.text();
      assert.equal(r.status, 404, p);
      assert.ok(h.includes('data-fos-sidebar=""'), `${p}: shell`);
      assert.doesNotMatch(h, /data-site-header|data-family-subnav/, `${p}: legacy chrome`);
      const h1 = h.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1] ?? "";
      assert.ok(h1.length > 0 && !h1.endsWith("."), `${p}: H1 «${h1}»`);
      assert.ok(h.includes(`>${sectionName(lang, "today")}</a>`) && h.includes(`>${sectionName(lang, "heritage")}</a>`), `${p}: buttons`);
    }
  });
});

describe("bus 181 F3: per-request pages — strict CSP with a nonce on every script (M10), never shared-cached (M8)", () => {
  test("cabinet pages: one strict policy, a fresh nonce per response, the nonce on each executable <script>", async () => {
    const seen = new Set();
    for (const path of ["/ru/core", "/en/registry/layers", "/ru/family/signin"]) {
      const r = await get(path, path.includes("signin") ? null : MEMBER);
      assert.equal(r.status, 200, path);
      const csp = r.headers.get("content-security-policy") ?? "";
      const script = csp.split("; ").find((d) => d.startsWith("script-src ")) ?? "";
      const nonce = script.match(/'nonce-([A-Za-z0-9+/=]+)'/)?.[1];
      assert.ok(nonce && script.includes("'strict-dynamic'"), path);
      assert.doesNotMatch(script, /unsafe-inline|unsafe-eval/, path);
      assert.ok(!seen.has(nonce), "a nonce is never reused"); seen.add(nonce);
      const html = await r.text();
      const tags = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]).filter((a) => !/type="application\/ld\+json"/.test(a));
      assert.ok(tags.length > 3, path);
      // every script either carries the nonce or is one of the site's own, allowed by hash (theme boot, service worker)
      const bare = tags.filter((a) => !a.includes(`nonce="${nonce}"`));
      assert.ok(bare.length <= 2, `${path}: ${bare.length} scripts without the nonce`);
    }
  });
  test("Core, the registry and the cabinet answer Cache-Control private, no-store — no shared cache may keep them", async () => {
    for (const path of ["/ru/core", "/en/registry", "/ru/registry/federation", "/ru/family"]) {
      const cc = (await get(path)).headers.get("cache-control") ?? "";
      assert.match(cc, /private/, path); assert.match(cc, /no-store/, path); assert.doesNotMatch(cc, /s-maxage|public/, path);
    }
  });
  test("the prerendered crest home keeps the base policy (no nonce is possible there)", async () => {
    const r = await get("/ru", null);
    assert.match(r.headers.get("content-security-policy") ?? "", /script-src 'self' 'unsafe-inline'/);
    assert.equal(r.headers.get("cross-origin-opener-policy"), "same-origin");
  });
});
