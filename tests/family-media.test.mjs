// Family photos & stories (Phase A, 2026-11-16) — site side. Source-level invariants + pure units.
// The service itself is tested in family-media/media.test.mjs. No names, no personal data here.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatPartialDate, formatDateRange } from "../app/lib/partial-date.mjs";

const src = (p) => readFileSync(p, "utf8");

describe("dormant until configured, fail-soft for viewers", () => {
  const lib = src("app/lib/family-media.ts");
  test("enabled only when both URL and secret are set", () => {
    assert.match(lib, /return Boolean\(process\.env\.FAMILY_MEDIA_URL && process\.env\.FAMILY_MEDIA_SECRET\);/);
  });
  test("viewer read never throws: any failure → empty content (static page as before)", () => {
    const fn = lib.slice(lib.indexOf("export async function getPublishedMedia"), lib.indexOf("export async function getDraft"));
    assert.match(fn, /if \(!mediaEnabled\(\)\) return EMPTY_MEDIA;/);
    assert.match(fn, /catch \{\s*return EMPTY_MEDIA;/);
  });
  test("server-only module", () => assert.match(lib, /^import "server-only";/));
});

describe("photo route: approved viewers only, never cached", () => {
  const r = src("app/api/family-media/[id]/[variant]/route.ts");
  test("gate, session and approval checked in the route (/api is outside proxy.ts)", () => {
    assert.match(r, /if \(decision !== "allow" \|\| !session\) return deny\(401\);/);
    assert.match(r, /if \(!familyEnv\.gateOn\(\) \|\| !mediaEnabled\(\)\) return deny\(404\);/);
  });
  test("strict id and variant, viewers get published files only", () => {
    assert.match(r, /const VARIANT = \/\^\(256\|640\|1280\)\\\.\(webp\|avif\)\$\/;/);
    // bus 87: members get published files; the owner and editors the editor scope, under their signed role
    assert.match(r, /role === "member" \? "published" : "admin", mediaActor\(session\.cpifSubjectId\)/);
  });
  test("private, no-store, noindex, nosniff", () => {
    for (const h of [/"cache-control": "private, no-store"/, /"x-robots-tag": "noindex, nofollow"/, /"x-content-type-options": "nosniff"/]) assert.match(r, h);
  });
});

describe("editor API and page: the owner and editors only (bus 87)", () => {
  const a = src("app/api/family-admin/[...op]/route.ts");
  test("guard: gate on, approved session, owner or editor, same-origin writes; owner-only actions", () => {
    assert.match(a, /if \(role === "member"\) return json\(403/);
    assert.match(a, /op === "undo" \|\| op === "publish"\) return g\.role === "owner" \?/);
    assert.match(a, /\(action === "approve" \|\| action === "reject"\) && g\.role !== "owner"\) return ownerOnly\(\)/);
    assert.match(a, /g\.role === "owner" \? `\/draft\/\$\{kind\}\/\$\{id\}` : `\/revisions\/\$\{kind\}\/\$\{id\}`/, "an editor's save is a proposal");
    assert.match(a, /req\.method !== "GET" && req\.headers\.get\("origin"\) !== familyEnv\.siteOrigin\(\)/);
  });
  test("only existing people and chronicle entries can be edited", () => {
    // bus 181 F4: the ids come from FAMILY_PRIVATE_JSON, per request; unset → none is known.
    assert.match(a, /const known = kind === "person" \? !!fp\?\.nodes\.some\(\(n\) => n\.id === id\) : kind === "event" \? !!fp\?\.events\.some\(\(e\) => e\.id === id\) : false;/);
  });
  test("uploads: JPEG/PNG/WebP only, at most 4 MB", () => {
    assert.match(a, /\^image\\\/\(jpeg\|png\|webp\)\$/);
    assert.match(a, /buf\.length > 4 \* 1024 \* 1024/);
  });
  test("members get the family 404 page with a real 404 at the edge (QA-156 M6); «Доступы» owner-only (bus 87)", () => {
    const p = src("proxy.ts");
    assert.match(p, /\\\/\(en\|ru\)\\\/family\\\/admin\(\\\/\|\$\)/);
    assert.match(p, /familyRoleOf\(sub, list\(process\.env\.FAMILY_ADMIN_EMAILS\), list\(process\.env\.FAMILY_EDITOR_EMAILS\)\) === "member"\) return familyNotFound\(request, lang, pathname\);/);
    assert.match(p, /\\\/family\\\/os\\\/access\(\\\/\|\$\)\/\.test\(pathname\) && !owner\) return familyNotFound\(request, lang, pathname\);/);
    assert.match(p, /NextResponse\.rewrite\(new URL\(`\/\$\{lang\}\/family\/not-found\/page`, request\.url\), \{ request: \{ headers \}, status: 404 \}\)/); // bus 181 F3: headers from pageHeaders() (CSP)
    assert.doesNotMatch(p, /new NextResponse\("Not found"/, "no bare-text 404 left");
    assert.match(src("app/[lang]/family/[...missing]/page.tsx"), /return <FamilyNotFound \/>;/);
  });
  test("editor page never prerendered or indexed", () => {
    const pg = src("app/[lang]/family/admin/page.tsx");
    assert.match(pg, /export const dynamic = "force-dynamic";/);
    assert.match(pg, /robots: \{ index: false, follow: false \}/);
  });
  test("the editor cannot change names or existing chronicle text", () => {
    const v = src("family-media/validate.mjs");
    assert.doesNotMatch(v, /name(EN|RU)|title(EN|RU)|desc(EN|RU)/);
  });
});

describe("display", () => {
  test("portrait or monogram (no stock image); photos keep for print", () => {
    const p = src("app/components/FamilyPortrait.tsx");
    assert.match(p, /data-portrait="monogram"/);
    assert.doesNotMatch(p, /https?:\/\//, "no external image source");
    assert.doesNotMatch(src("app/globals.css").slice(src("app/globals.css").indexOf("@media print")), /\[data-photos\][^{]*\{\s*display: none/);
  });
  test("story is plain text (no HTML injection path)", () => {
    const tl = src("app/components/FamilyTimeline.tsx");
    const block = tl.slice(tl.indexOf("Story and photos from the editor"), tl.indexOf("Memorial (cycle 12 #1)"));
    assert.doesNotMatch(block, /dangerouslySetInnerHTML/);
  });
});

describe("partial dates", () => {
  test("year, month-year, full date; EN and RU", () => {
    assert.equal(formatPartialDate("1955", "EN"), "1955");
    assert.equal(formatPartialDate("1955-02", "EN"), "February 1955");
    assert.equal(formatPartialDate("1955-02-08", "EN"), "8 February 1955");
    assert.equal(formatPartialDate("1955-02-08", "RU"), "8 февраля 1955");
    assert.equal(formatPartialDate("bad", "EN"), "");
    assert.equal(formatDateRange("1955", "2026-01", "EN"), "1955 — January 2026");
    assert.equal(formatDateRange("", "2026", "RU"), "2026");
  });
});
