// Go-live bundle (bus 103/105): the `__Secure-` session cookie and R1 «Завершить сеансы» on the site side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { familySessionCookie, SESSION_COOKIE_PROD, SESSION_COOKIE_DEV } from "../app/lib/family-cookie.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("session cookie (QA-156 L2): __Host-kartel_family_session in production, the plain name in dev; no env override", () => {
  assert.equal(familySessionCookie({ NODE_ENV: "production" }), "__Host-kartel_family_session");
  assert.equal(familySessionCookie({ NODE_ENV: "development" }), "kartel_family_session");
  assert.equal(familySessionCookie({ NODE_ENV: "production", FAMILY_SESSION_COOKIE: "kartel_family_session" }), SESSION_COOKIE_PROD, "a stale env value can't bring the old name back");
  assert.equal(SESSION_COOKIE_DEV, "kartel_family_session");
  for (const f of ["proxy.ts", "app/lib/family-env.ts", "app/lib/family-auth.ts"]) assert.doesNotMatch(src(f), /process\.env\.FAMILY_SESSION_COOKIE/, `${f} must not read FAMILY_SESSION_COOKIE`);
  const proxy = src("proxy.ts");
  assert.ok((proxy.match(/familySessionCookie\(\)/g) ?? []).length >= 2, "the family gate and the dev console gate read the same name");
  assert.match(src("app/lib/family-env.ts"), /sessionCookie: \(\): string => familySessionCookie\(\)/);
});

test("session cookie (QA-156 L2): Secure exactly in production, host-only — no Domain anywhere; the console has its own cookie", () => {
  const auth = src("app/lib/family-auth.ts");
  const set = auth.slice(auth.indexOf("export async function createSession"), auth.indexOf("export async function destroySession"));
  assert.match(set, /secure: process\.env\.NODE_ENV === "production"/);
  assert.match(set, /httpOnly: true/); assert.match(set, /sameSite: "lax"/); assert.match(set, /path: "\/"/);
  assert.doesNotMatch(auth, /domain:/, "no Domain on any family cookie");
  for (const f of ["proxy.ts", "app/lib/family-auth.ts", "app/api/family-auth/console/route.ts"]) assert.doesNotMatch(src(f), /FAMILY_COOKIE_DOMAIN/, f);
  assert.doesNotMatch(src(".env.example"), /^FAMILY_COOKIE_DOMAIN=/m, "bus 160: no longer part of the env contract");
  const del = auth.slice(auth.indexOf("export async function destroySession"));
  assert.match(del.slice(0, 300), /secure: process\.env\.NODE_ENV === "production"[\s\S]*maxAge: 0/, "sign-out clears the same cookie");
});

test("R1: every Family OS call from the proxy carries the signed `sat`; the register routes too; session_ended ends the site session", () => {
  const proxy = src("app/api/family-os/[...op]/route.ts");
  assert.match(proxy, /const path = withSat\(rawPath, who\.session\), actor = who\.actor;\s*const h = await signMediaRequest\(\{[^}]*path,/, "sat is inside the signed path");
  assert.doesNotMatch(proxy, /^let /m, "no module-level request state (concurrent requests share an instance)");
  assert.match(proxy, /if \(status === 401 && body\?\.error === "session_ended"\) \{ await destroySession\(\);/);
  assert.match(proxy, /if \(r\.status === 401\) \{[\s\S]{0,200}const res = await ended\(401,/, "a document file read also ends the session");
  assert.match(proxy, /people\/\$\{ID\}\/end-sessions\|sessions\/end-all[|)]/, "the owner's two actions are forwarded (the service checks the owner)");
  for (const step of ["options", "verify"]) {
    const r = src(`app/api/family-auth/passkey/register/${step}/route.ts`);
    assert.match(r, new RegExp(`osPk\\(withSat\\("/passkeys/register/${step}", session\\)`));
    assert.match(r, /if \(r\.status === 401 && r\.body\.error === "session_ended"\) \{ await destroySession\(\);/);
  }
  const os = src("app/lib/family-os.ts");
  assert.match(os, /export function withSat\(path: string, session: \{ issuedAt\?: Date \| null \}\): string \{\s*const sat = session\.issuedAt \? Math\.floor\(session\.issuedAt\.getTime\(\) \/ 1000\) : 0;/);
});

test("R1 UI: the owner's «Завершить все сеансы» on «Кто уже с нами» and «Завершить сеансы» in a person's «Вход»; both ask first", () => {
  const a = src("app/components/FamilyAdoption.tsx"), k = src("app/components/FamilyPasskeys.tsx");
  assert.match(a, /<EndAll lang=\{lang\} \/>/); assert.match(a, /"\/api\/family-os\/sessions\/end-all"/);
  assert.match(a, /endAllConfirm: "Завершить все открытые сеансы в семье\?"/);
  assert.match(k, /\{!self && personId && data\?\.can\.clear && <EndSessions/, "owner only (can.clear is the owner's capability)");
  assert.match(k, /`\/api\/family-os\/people\/\$\{personId\}\/end-sessions`/);
  assert.match(k, /ended: "Сеанс завершён главой семьи\. Войди заново по ссылке из письма\."/); // bus 181 F2 L2: the page map's role name
  assert.match(k, /\{self \? t\.lead : data\?\.can\.clear \? t\.leadOwner : t\.leadOther\}/, "the owner's lead points to the button; a parent keeps the 8-hour sentence");
  assert.match(k, /leadOwner: "[^"]*Открытые сеансы завершает кнопка ниже\."/); // bus 182 G3: shorter copy, same pointer to the button
  assert.doesNotMatch(a + k, /text-\[1[0-3]px\]/, "text ≥ 14 px");
});

test("session_ended in the browser: one calm status on sign-in; autofill never reports a failure on its own", () => {
  const ended = src("app/lib/family-ended.ts");
  assert.match(ended, /if \(b\?\.error === "session_ended"\) window\.location\.assign\(endedHref\(window\.location\.pathname\)\);/);
  for (const f of ["app/components/FamilyOsPerson.tsx", "app/components/FamilyOsAccess.tsx", "app/components/FamilyPasskeys.tsx"]) assert.match(src(f), /\.then\(checkEnded\)/, `${f} sends an ended session to sign-in`);
  const n = src("app/components/FamilyGateNotice.tsx");
  // bus 176 P1: an info box (role=status, the mockup's «Сеанс завершён»), not an alert
  assert.match(n, /\{state === "ended" && <Alert kind="info" data-session-ended="">\{c\.ended\}<\/Alert>\}/, "a status line, not an alert");
  assert.match(n, /role=\{kind === "err" \? "alert" : "status"\}/);
  assert.match(n, /ended: "Сеанс завершён\. /);
  assert.match(n, /if \(!autofill\) setPk\(aborted \? "idle" : "fail"\);/, "only the button reports a failure");
  assert.match(src("app/[lang]/family/signin/page.tsx"), /const STATES = \[[^\]]*"ended"[^\]]*\] as const;[\s\S]*STATES\.find\(\(s\) => s === family_auth\)/);
  const proxy = src("app/api/family-os/[...op]/route.ts");
  assert.match(proxy, /return Response\.redirect\(new URL\(endedHref\(/, "a document opened in its own tab goes to sign-in");
});
