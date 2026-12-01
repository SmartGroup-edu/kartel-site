// bus 184 «Пульт R0» on the site: the worker (crest icon + badge, the open beacon, Пульт paths), the crest icons and
// manifests, the relay's way in (dormant, byte-for-byte, no relay key on the site), the decision route (R0, Origin, the
// bound challenge), the shell's Пульт item, and the R0 style rules on the new screens (weights ≤ 500, no capitals, the
// serif at regular weight). Static checks; the e2e (tests/e2e/pult-184.e2e.mjs) runs it all against `next start`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { osShellNav, activeOsSection, sectionName } from "../app/lib/family-os-shell.mjs";

const src = (p) => readFileSync(p, "utf8");
const png = (p) => { const b = readFileSync(p); assert.equal(b.subarray(1, 4).toString(), "PNG", p); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 6 }; };

test("worker: crest icon and badge; the delivery id goes back as a beacon on tap; Пульт paths with agent ids pass, `..` never", () => {
  const sw = src("app/sw.js/route.ts");
  assert.match(sw, /icon: "\/crest-icon-192\.png", badge: "\/crest-badge-96\.png"/);
  assert.doesNotMatch(sw, /icon-192\.png", badge: "\/icon-192/);
  assert.match(sw, /fetch\("\/api\/family-os\/push\/opened", \{ method: "POST", credentials: "same-origin", keepalive: true/);
  const lit = (name) => eval(sw.match(new RegExp(`const ${name} = (\\/.*\\/);`))[1].replace(/\\\\/g, "\\")); // the worker source is a template literal
  const SAFE = lit("SAFE_PATH");
  for (const ok of ["/ru/family/os", "/ru/family/os/pult", "/ru/family/os/pult/r/rusjaz.fix-1", "/en/family/os/pult/r/Act_2026-12-01"]) assert.ok(SAFE.test(ok), ok);
  for (const bad of ["/ru/family/os/pult/r/..", "/ru/family/../admin", "/ru/family/os/.hidden", "https://evil.example/ru/family", "/ru/family/os?x=1"]) assert.ok(!SAFE.test(bad), bad);
  const ID = lit("DELIVERY_ID");
  assert.ok(ID.test("3b9a7f1c-1d2e-4f00-8a00-123456789abc")); assert.ok(!ID.test("x"));
});

test("crest icons: generated, committed, the right sizes; manifests list any + maskable; the cabinet's own apple-touch icon", () => {
  assert.ok(existsSync("scripts/gen-crest-icons.mjs"));
  assert.deepEqual(png("public/crest-icon-192.png"), { w: 192, h: 192, alpha: false });
  assert.deepEqual(png("public/crest-icon-512.png"), { w: 512, h: 512, alpha: false });
  assert.deepEqual(png("public/crest-icon-maskable-512.png"), { w: 512, h: 512, alpha: false });
  assert.deepEqual(png("public/crest-apple-touch-180.png"), { w: 180, h: 180, alpha: false });
  assert.deepEqual(png("app/[lang]/family/apple-icon.png"), { w: 180, h: 180, alpha: false });
  assert.deepEqual(png("public/crest-mark-64.png"), { w: 64, h: 64, alpha: false });
  assert.deepEqual(png("public/crest-badge-96.png"), { w: 96, h: 96, alpha: true });
  for (const l of ["ru", "en"]) {
    const m = JSON.parse(src(`public/family-${l}.webmanifest`));
    assert.deepEqual(m.icons.map((i) => [i.src, i.purpose]), [["/crest-icon-192.png", "any"], ["/crest-icon-512.png", "any"], ["/crest-icon-maskable-512.png", "maskable"], ["/crest-apple-touch-180.png", "any"]]);
  }
});

test("relay route: dormant unless PULT_ENABLED=on; the body byte for byte with the relay's three headers; actor relay:mac; no relay key on the site", () => {
  const r = src("app/api/relay/v1/[op]/route.ts");
  assert.match(r, /if \(!familyEnv\.pultOn\(\) \|\| !osEnabled\(\)\) return json\(404/);
  assert.match(r, /const OPS = \{ items: "POST", decisions: "GET", heartbeat: "POST" \} as const;/);
  assert.match(r, /new Uint8Array\(await req\.arrayBuffer\(\)\)/);
  assert.match(r, /actor: "relay:mac", body: raw/);
  assert.match(r, /"x-relay-ts": ts, "x-relay-nonce": nonce, "x-relay-sig": sig/);
  assert.match(r, /redirect: "error"/);
  assert.match(src("app/lib/family-env.ts"), /pultOn: \(\): boolean => process\.env\.PULT_ENABLED === "on",/);
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const f of [...walk("app"), "proxy.ts", "next.config.ts"].filter((f) => /\.(ts|tsx|mjs|js)$/.test(f)))
    assert.doesNotMatch(src(f), /relay\.key|relay_key|RELAY_KEY|KARTEL_RELAY_SECRET|NEXT_PUBLIC_[A-Z_]*RELAY/, f);
});

test("decision route: owner only, the site's Origin, JSON; step-up binds the challenge to the browser, decide takes it once; nothing else", () => {
  const r = src("app/api/family-os/pult/[...op]/route.ts");
  assert.match(r, /if \(!isFamilyAdmin\(session\.cpifSubjectId\)\) return json\(403/);
  assert.match(r, /req\.headers\.get\("origin"\) !== familyEnv\.siteOrigin\(\)/);
  assert.match(r, /\["stepup", "decide", "later"\]\.includes\(op\[2\]\)/);
  assert.match(r, /challenge_id: await takeChallenge\(\)/);
  assert.match(r, /await bindChallenge\(out\.challenge_id\); return json\(200, \{ options: out\.options \}\)/, "the challenge id never reaches the page");
  assert.doesNotMatch(r, /export async function (GET|PUT|PATCH|DELETE)/);
  const p = src("app/api/family-os/[...op]/route.ts");
  assert.match(p, /onboarding\|push\/opened\|ustav\/seed/); assert.match(p, /notify\/prefs\|health\/prefs/);
  assert.match(p, /if \(path === "\/notify\/prefs"\) \{ const r = await forward\("GET"/);
});

test("shell: «Пульт» heads the main group for the owner while it is on — nobody else, never off", () => {
  const first = (o) => osShellNav({ lang: "RU", os: true, member: true, ...o }).groups[0].items[0].id;
  assert.equal(first({ admin: true, pult: true }), "pult");
  assert.equal(first({ admin: true, pult: false }), "today");
  assert.equal(first({ admin: false, pult: true }), "today");
  assert.equal(osShellNav({ lang: "RU", os: true, member: true, child: true, admin: true, pult: true }).groups[0].items.some((x) => x.id === "pult"), false);
  assert.equal(activeOsSection("/ru/family/os/pult"), "pult"); assert.equal(activeOsSection("/ru/family/os/pult/r/x.1"), "pult");
  assert.equal(sectionName("RU", "pult"), "Пульт");
  assert.match(src("app/components/CabinetShell.tsx"), /pult: state\.admin && familyEnv\.pultOn\(\)/);
});

test("R0 style on the new screens: weights ≤ 500, no capitals-only labels, headings in the serif at regular weight, the crest as the mark", () => {
  for (const f of ["app/components/FamilyPult.tsx", "app/components/FamilyPultDecision.tsx", "app/components/FamilyNotifyPrefs.tsx"]) {
    const s = src(f);
    assert.doesNotMatch(s, /font-(semibold|bold|extrabold|black)|font-\[[6-9]00\]|fontWeight/, `${f}: weight`);
    assert.doesNotMatch(s, /uppercase|text-transform|tracking-\[0\.1/, `${f}: capitals`);
    assert.doesNotMatch(s, /<b[ >]|<strong/, `${f}: bold tags`);
    assert.doesNotMatch(s, /font-serif/, `${f}: Playfair (600) — the Пульт uses data-pult-serif`);
    for (const h of s.match(/<h[123][^>]*>/g) ?? []) assert.match(h, /data-pult-serif="(h1|h2|h3|q)"/, `${f}: ${h}`);
  }
  const css = src("app/globals.css");
  assert.match(css, /\[data-fos\] \[data-pult-serif\] \{\n {2}font-family: Georgia, "Times New Roman", Times, serif;\n {2}font-weight: 400;/);
  assert.match(src("app/components/FamilyPult.tsx"), /src="\/crest-mark-64\.png"/);
  assert.doesNotMatch(src("app/components/FamilyPult.tsx"), />K</);
});

test("the served worker, run: a push shows the crest and keeps the delivery id; a tap opens the Пульт path and sends the beacon once", async () => {
  const m = src("app/sw.js/route.ts").match(/const SW_CONTENT = (`[\s\S]*?`);\n\nexport function GET/);
  const code = new Function("VERSION", `return ${m[1]};`)("test");
  const on = {}, shown = [], fetched = [], opened = [];
  const self = { addEventListener: (t, f) => { on[t] = f; }, location: { origin: "https://kartel.org.uk" }, skipWaiting: () => {},
    registration: { showNotification: async (title, opts) => { shown.push({ title, ...opts }); } }, clients: { claim: async () => {}, matchAll: async () => [], openWindow: async (p) => { opened.push(p); } } };
  new Function("self", "caches", "fetch", "URL", code)(self, { open: async () => ({ addAll: async () => {} }), keys: async () => [] }, async (url, init) => { fetched.push({ url, init }); return { ok: true }; }, URL);
  const waits = [];
  const id = "3b9a7f1c-1d2e-4f00-8a00-123456789abc";
  on.push({ data: { json: () => ({ title: "Нужно ваше решение", body: "RusJAz: выпуск", url: "/ru/family/os/pult/r/rusjaz.fix-1", tag: "pult-rusjaz.fix-1", id }) }, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(shown[0].icon, "/crest-icon-192.png"); assert.equal(shown[0].badge, "/crest-badge-96.png");
  assert.deepEqual(shown[0].data, { url: "/ru/family/os/pult/r/rusjaz.fix-1", id });
  const tap = (data) => { const w = []; on.notificationclick({ notification: { data, close: () => {} }, waitUntil: (p) => w.push(p) }); return Promise.all(w); };
  await tap(shown[0].data);
  assert.deepEqual(opened, ["/ru/family/os/pult/r/rusjaz.fix-1"]);
  assert.equal(fetched.length, 1); assert.equal(fetched[0].url, "/api/family-os/push/opened"); assert.equal(fetched[0].init.method, "POST");
  assert.deepEqual(JSON.parse(fetched[0].init.body), { id });
  // a forged id or url: no beacon, the cabinet home
  await tap({ url: "https://evil.example/", id: "not-a-uuid" });
  assert.equal(fetched.length, 1); assert.equal(opened.at(-1), "/ru/family/os");
});
