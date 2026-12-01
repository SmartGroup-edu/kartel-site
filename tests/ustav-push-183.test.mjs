// bus 183 U3: screen notifications on the site — the service worker's push handlers, the cabinet's own app manifest, the
// proxy (own status read, four writes), «Моя страница» card, «Напомнить» wired to the service, sign-out turning push off
// on the browser, no private key anywhere on the site, and the bus 182 style rules on the new card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const src = (p) => readFileSync(p, "utf8");
/** The worker exactly as served: the route's template literal, evaluated. */
function servedWorker() {
  const m = src("app/sw.js/route.ts").match(/const SW_CONTENT = (`[\s\S]*?`);\n\nexport function GET/);
  return new Function("VERSION", `return ${m[1]};`)("test");
}

test("service worker: parses; shows every push (userVisibleOnly), opens only a cabinet path; never caches the cabinet or the API", () => {
  const sw = servedWorker();
  assert.doesNotThrow(() => new Function(sw));
  assert.match(sw, /addEventListener\("push"/); assert.match(sw, /addEventListener\("notificationclick"/); assert.match(sw, /addEventListener\("pushsubscriptionchange"/);
  assert.match(sw, /showNotification\(title,/);
  const SAFE = eval(sw.match(/const SAFE_PATH = (\/.*\/);/)[1]);
  for (const ok of ["/ru/family/os", "/en/family/os/ustav", "/ru/family"]) assert.equal(SAFE.test(ok), true, ok);
  for (const bad of ["//evil.test", "https://evil.test/ru/family/os", "/ru/family/os?x=1", "/ru/familyx", "/api/family-os/push/test", "javascript:alert(1)", "/ru/family/../api"]) assert.equal(SAFE.test(bad), false, bad);
  const NOCACHE = eval(sw.match(/if \((\/\^.*?\/)\.test\(url\.pathname\) \|\| url\.pathname\.startsWith\("\/api\/"\)\) return;/)[1]);
  for (const p of ["/ru/family", "/en/family/os", "/ru/family/os/people/x"]) assert.equal(NOCACHE.test(p), true, p);
  assert.equal(NOCACHE.test("/ru"), false, "the public crest home is still cached");
  assert.ok(sw.indexOf("never cached") < sw.indexOf("HTML pages: network-first"), "the bypass comes before any cache.put");
});

test("the cabinet's own app manifest per language: id /family-os, opens the cabinet, standalone, icons that exist", () => {
  for (const l of ["ru", "en"]) {
    const m = JSON.parse(src(`public/family-${l}.webmanifest`));
    assert.equal(m.id, "/family-os"); assert.equal(m.start_url, `/${l}/family/os?source=pwa`); assert.equal(m.display, "standalone"); assert.equal(m.scope, "/");
    for (const i of m.icons.filter((x) => x.src.endsWith(".png"))) assert.ok(statSync(join("public", i.src)).size > 0, i.src);
  }
  const layout = src("app/[lang]/family/layout.tsx");
  assert.match(layout, /manifest: `\/family-\$\{lang === "en" \? "en" : "ru"\}\.webmanifest`/);
  assert.match(layout, /appleWebApp: \{ capable: true/);
  assert.equal(JSON.parse(src("public/manifest.json")).start_url, "/en?source=pwa", "the public site keeps its own manifest");
});

test("proxy: the own status read (only `h` forwarded) and four writes; the service decides who may", () => {
  const r = src("app/api/family-os/[...op]/route.ts");
  assert.match(r, /if \(path === "\/push\/status"\) \{/);
  assert.match(r, /h && \/\^\[0-9a-f\]\{64\}\$\/\.test\(h\) \? `\$\{path\}\?h=\$\{h\}` : path/);
  assert.match(r, /\|ustav\/remind\|push\/\(subscribe\|unsubscribe\|test\)\|health\/tick\)\$/);
  const get = r.slice(r.indexOf("export async function GET"), r.indexOf("export async function POST"));
  assert.doesNotMatch(get, /push\/(subscribe|test|unsubscribe)|ustav/);
});

test("no private key on the site: only the public key, from the server env, validated; never NEXT_PUBLIC_", async () => {
  const env = src("app/lib/family-env.ts");
  assert.match(env, /pushPublicKey: \(\): string \| null => \{ const k = process\.env\.FAMILY_OS_PUSH_PUBLIC_KEY/);
  const re = /^B[A-Za-z0-9_-]{86}$/;
  assert.equal(re.test("B" + "a".repeat(86)), true); assert.equal(re.test("-----BEGIN PRIVATE KEY-----"), false);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  for (const f of [...walk("app"), "proxy.ts", "next.config.ts"].filter((x) => /\.(ts|tsx|mjs|js)$/.test(x))) {
    const s = src(f);
    assert.doesNotMatch(s, /VAPID_PRIVATE|vapid\.key|BEGIN (EC )?PRIVATE KEY/, f);
    assert.doesNotMatch(s, /NEXT_PUBLIC_[A-Z_]*(PUSH|VAPID)/, f);
  }
  assert.match(src("app/[lang]/family/os/people/[id]/page.tsx"), /pushKey=\{self \? familyEnv\.pushPublicKey\(\) : null\}/, "own page only");
});

test("«Моя страница»: the card on the person's own page, in the page index; iOS steps; one primary; bus 182 style", () => {
  const person = src("app/components/FamilyOsPerson.tsx");
  assert.match(person, /\{own && <FamilyPush lang=\{lang\} publicKey=\{pushKey\} \/>\}/);
  assert.match(person, /\.\.\.\(own \? \[\["#push", t\.push\]/);
  const f = src("app/components/FamilyPush.tsx");
  assert.equal((f.match(/BTN_PRIMARY/g) ?? []).length, 2, "imported once, used once: «Разрешить уведомления»");
  assert.doesNotMatch(f, /font-(bold|extrabold|black)|font-\[(6[5-9]\d|[7-9]\d\d)\]/);
  assert.doesNotMatch(f, /text-\[(1[0-9]|2[0-9])px\]/, "text-fos-* sizes only");
  assert.match(f, /«На экран „Домой“»/); assert.match(f, /iOS 16\.4/);
  for (const s of ["подъём", "за 15 минут до каждого дела", "«План на завтра утверждён»", "в 21:00", "родителям в 20:30"]) assert.ok(f.includes(s), s);
  assert.match(f, /Тихие часы: с \$\{from\} до \$\{to\}/);
  const lib = src("app/lib/family-push.ts");
  assert.match(lib, /userVisibleOnly: true/);
  assert.match(lib, /crypto\.subtle\.digest\("SHA-256"/, "this browser is matched by the endpoint's hash");
});

test("«Напомнить всем» calls the service with the people who have overdue items; the outcome is counted, never invented", () => {
  const f = src("app/components/FamilyUstav.tsx");
  assert.match(f, /osSend\("POST", "ustav\/remind", \{ person_ids: \[\.\.\.new Set\(missed\.map\(\(m\) => m\.person_id\)\)\] \}\)/);
  assert.match(f, /r\?\.status === 503 \? t\.remindOff/);
  assert.doesNotMatch(f, /появятся со следующим шагом/, "the U2 placeholder is gone");
});

test("sign-out turns push off on this browser first, for at most 2 s, then signs out regardless", () => {
  const s = src("app/components/FamilyOsShell.tsx");
  // U3 acceptor: requestSubmit() from a new task, never a microtask of the first submit (the browser would ignore it)
  assert.match(s, /Promise\.race\(\[disablePushHere\(\), new Promise\(\(r\) => setTimeout\(r, 2000\)\)\]\)\.finally\(\(\) => setTimeout\(\(\) => form\.requestSubmit\(\), 0\)\)/);
  assert.doesNotMatch(s, /\.finally\(\(\) => form\.requestSubmit\(\)\)/, "a microtask requestSubmit() is dropped while the first submit is dispatched");
  assert.match(s, /if \(form\.dataset\.pushOff\) return;/, "the second submit goes through");
});
