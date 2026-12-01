// bus 181 F3 (audit 180): cabinet details, security and build. M4 (dates that read the same on the server and in
// Safari), M8 (gated pages never cached by a shared cache), M9 + L8 (44 px targets), M10 (strict CSP, no inline scripts
// without a nonce or a hash), M11 (calendar chips), M12 (the «Задачи» badge and the board agree), M13 (no project-wide
// trace), L1 (plurals), L4 (decorative numerals at AA). Rendered checks: tests/e2e/cabinet-rendered.e2e.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dayText, stampText } from "../app/lib/date-text.mjs";
import { strictCsp, hashedCsp, BASE_CSP, INLINE_SCRIPT_HASHES, cspNonce } from "../app/lib/csp.mjs";
import { themeBootScript, SW_REGISTER_SCRIPT } from "../app/lib/theme.mjs";
import { openTaskCount, laterOpenTasks } from "../app/lib/family-os-shell.mjs";
import { ruPlural } from "../app/lib/family-routines.mjs";

const src = (p) => readFileSync(p, "utf8");

test("M4: short dates come from fixed tables — Safari's ICU («Сб», «марта», \"Sep\", \" at \") cannot change them", () => {
  assert.equal(dayText("2026-12-05", "RU", { weekday: "short", day: "numeric", month: "short" }), "сб, 5 дек.");
  assert.equal(dayText("2026-03-05", "RU", { day: "numeric", month: "short" }), "5 мар.");
  assert.equal(dayText("2026-06-11", "RU", { weekday: "short", day: "numeric", month: "short" }), "чт, 11 июн.");
  assert.equal(dayText("2026-09-17", "EN", { weekday: "short", day: "numeric", month: "short" }), "Thu 17 Sept");
  assert.equal(dayText("2026-11-29", "RU", { weekday: "short" }), "вс");
  // the long forms are Intl's (they agree across engines)
  assert.equal(dayText("2026-11-30", "RU", { weekday: "long", day: "numeric", month: "long" }), "понедельник, 30 ноября");
  assert.equal(stampText("2026-12-05T19:00:00Z", "EN"), "5 Dec 2026, 19:00");
  assert.equal(stampText("2026-07-05T19:00:00Z", "RU").replace(/\s/g, " "), "5 июл. 2026 г., 20:00"); // London summer time
  // Intl is asked for the layout only: a browser that capitalises the weekday or writes the month in full changes nothing
  const real = Intl.DateTimeFormat;
  try {
    globalThis.Intl.DateTimeFormat = function (l, o) {
      const f = new real(l, o);
      return { formatToParts: (d) => f.formatToParts(d).map((p) => (p.type === "weekday" ? { ...p, value: p.value.toUpperCase() } : p.type === "month" ? { ...p, value: "МЕСЯЦ" } : p)), format: (d) => f.format(d) };
    };
    assert.equal(dayText("2026-12-05", "RU", { weekday: "short", day: "numeric", month: "short" }), "сб, 5 дек.");
  } finally { globalThis.Intl.DateTimeFormat = real; }
  // every cabinet short form goes through it
  assert.match(src("app/components/FamilyBoard.tsx"), /const shortDate = \(d: string, lang: Lang\) => dayText\(d, lang, \{ weekday: "short", day: "numeric", month: "short" \}\);/);
  for (const f of ["FamilyCalendar", "FamilyWeek", "FamilyWeekReview", "FamilyRoutines"]) assert.match(src(`app/components/${f}.tsx`), /=> dayText\(d, lang/, f);
  assert.match(src("app/components/FamilyOsGuests.tsx"), /const stamp = \(iso: string, lang: Lang\) => stampText\(iso, lang\);/);
  for (const f of ["FamilyBoard", "FamilyCalendar", "FamilyWeek", "FamilyWeekReview", "FamilyRoutines", "FamilyOsGuests"])
    assert.doesNotMatch(src(`app/components/${f}.tsx`), /toLocale(?:Date)?String\([^)]*?(weekday|month): "short"/, f);
});

test("M10: per-request pages run only nonced or hashed scripts — no 'unsafe-inline' for scripts", () => {
  const n = cspNonce();
  assert.match(n, /^[A-Za-z0-9+/]{22}==$/);
  assert.notEqual(cspNonce(), n);
  const p = strictCsp(n), script = p.split("; ").find((d) => d.startsWith("script-src "));
  assert.ok(script.includes(`'nonce-${n}'`) && script.includes("'strict-dynamic'"));
  assert.doesNotMatch(script, /unsafe-inline|unsafe-eval/);
  assert.match(strictCsp(n, { dev: true }), /'unsafe-eval'/);
  for (const d of ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'", "default-src 'self'"]) assert.ok(p.includes(d), d);
  // the site's own inline scripts are allowed by their exact hash
  const h = (s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
  for (const s of [themeBootScript(), themeBootScript(false), SW_REGISTER_SCRIPT]) assert.ok(INLINE_SCRIPT_HASHES.includes(h(s)) && script.includes(h(s)));
  assert.match(src("app/[lang]/layout.tsx"), /__html: themeBootScript\(\),/);
  assert.match(src("app/[lang]/layout.tsx"), /__html: SW_REGISTER_SCRIPT,/);
  assert.match(src("app/global-not-found.tsx"), /__html: themeBootScript\(false\),/);
  // the console serves its own HTML: its one script by hash
  assert.doesNotMatch(hashedCsp(["x()"]).split("; ").find((d) => d.startsWith("script-src ")), /unsafe-inline|nonce/);
  assert.match(src("app/console/route.ts"), /"content-security-policy": CONSOLE_CSP/);
  // the base policy (static files, the prerendered homes) and COOP come from next.config.ts
  assert.match(src("next.config.ts"), /value: BASE_CSP/);
  assert.match(src("next.config.ts"), /key: "Cross-Origin-Opener-Policy",\s*value: "same-origin"/);
  assert.match(BASE_CSP, /script-src 'self' 'unsafe-inline'/);
});

test("M10: proxy.ts gives every page it passes on the strict policy, request and response; only the two prerendered homes keep the base one", () => {
  const s = src("proxy.ts");
  // every NextResponse.next/rewrite that renders a page goes through page()/pageHeaders()
  const bare = [...s.matchAll(/NextResponse\.(next|rewrite)\(/g)].length;
  const inHelpers = [...s.matchAll(/withCsp\(NextResponse\.(next|rewrite)\(/g)].length;
  const console = [...s.matchAll(/noindex\(NextResponse\.(next|rewrite)\(/g)].length; // the console route sets its own CSP
  assert.equal(bare - inHelpers - console, 1, "only the prerendered-home branch passes without the strict CSP");
  assert.match(s, /const PRERENDERED = \/\^\\\/\(en\|ru\)\\\/\?\$\/;/);
  assert.match(s, /if \(PRERENDERED\.test\(pathname\)\) \{\s*const forwarded/);
  assert.match(s, /headers\.set\("content-security-policy", csp\);/);
  assert.match(s, /res\.headers\.set\("Content-Security-Policy", csp\);/);
  for (const page of ["page(request)", "page(request, { \"x-kartel-locale\": lang })", "page(request, { \"x-kartel-locale\": firstSegment })"]) assert.ok(s.includes(page), page);
});

test("M12: the badge counts what the board shows — today's tasks in the columns, open council decisions under «Решения совета на тебе»", () => {
  const my = { today: "2026-11-30", new: [{ id: "n1", plan_date: "2026-11-30", state: "approved" }], mine: [
    { id: "a", plan_date: "2026-11-30", state: "accepted" }, { id: "c2", plan_date: "2026-12-05", state: "accepted" }, { id: "c1", plan_date: "2026-12-03", state: "in_progress" },
    { id: "d", plan_date: "2026-12-01", state: "done" }, { id: "x", plan_date: "2026-12-02", state: "declined" }] };
  assert.equal(openTaskCount(my), 4);
  assert.deepEqual(laterOpenTasks(my).map((x) => x.id), ["c1", "c2"]);
  // every counted task is on the board: in today's columns or in the later list
  const today = [...my.new, ...my.mine].filter((x) => x.plan_date === my.today && x.state !== "done" && x.state !== "declined");
  assert.equal(today.length + laterOpenTasks(my).length, openTaskCount(my));
  assert.deepEqual(laterOpenTasks(null), []);
  assert.match(src("app/[lang]/family/os/board/page.tsx"), /const later = state\.me \? laterOpenTasks\(await getMyBoard\(session\)\) : \[\];/);
  assert.match(src("app/components/FamilyBoard.tsx"), /\{board\.date === board\.today && later\.length > 0 && <Later c=\{c\} tasks=\{later\} \/>\}/);
  // bus 182 G2: «Сегодня» has no «Открытых задач» card any more (one summary strip), so the badge is the only open count
  assert.doesNotMatch(src("app/components/FamilyToday.tsx"), /kpi|Открытых задач/i);
  assert.match(src("app/components/CabinetShell.tsx"), /board = openTaskCount\(await getMyBoard\(session\)\)/);
});

test("L1: Russian plurals use ruPlural — «0 событий», «11 дней», «21 событие»", () => {
  const f = (n) => `${n} ${ruPlural(n, ["событие", "события", "событий"])}`;
  assert.deepEqual([0, 1, 2, 5, 11, 12, 21, 22, 25, 111].map(f), ["0 событий", "1 событие", "2 события", "5 событий", "11 событий", "12 событий", "21 событие", "22 события", "25 событий", "111 событий"]);
  for (const p of ["app/components/FamilyToday.tsx", "app/components/FamilyWeekReview.tsx"]) assert.doesNotMatch(src(p), /n === 1 \? "[а-яё ]+" : n < 5/, p);
  assert.match(src("app/components/FamilyToday.tsx"), /eventsToday: \(n: number\) => `\$\{n\} \$\{ruPlural\(n, \["событие", "события", "событий"\]\)\} сегодня`/);
});

test("M9 + L8: the dialog close and the small targets are 44 px", () => {
  const d = src("app/components/ui/dialog.tsx");
  assert.match(d, /data-dialog-close="" className="[^"]*\bsize-11\b[^"]*\bfocus-visible:outline-2\b/);
  assert.doesNotMatch(d, /opacity-70|focus:ring-1/);
  const css = src("app/components/crest/crest.module.css");
  for (const r of [/\.back \{[^}]*min-width: 44px/, /\.tab \{ min-height: 44px/, /\.pnav button \{ min-height: 44px/, /\.sm \{[^}]*min-height: 44px/, /\.more \{[^}]*min-height: 44px/, /\.toc a \{[^}]*min-height: 44px/, /\.toTop \{[^}]*min-height: 44px/, /\.nav a \{ position: relative; padding: 13px 0; \}/, /\.lang a::after \{ content: ""; position: absolute; inset: -4px 0; \}/]) assert.match(css, r);
  assert.match(src("app/components/SiteHeader.tsx"), /"flex h-11 w-11 flex-col items-center justify-center/);
  assert.match(src("app/components/FamilyOsPerson.tsx"), /className="inline-flex min-h-11 items-center text-\[var\(--text-secondary\)\]/);
  assert.match(src("app/components/FamilyCompanies.tsx"), /rel="noopener" className="inline-flex min-h-11 items-center underline/);
  assert.match(src("app/components/FamilyOsShell.tsx"), /className="flex min-h-11 items-center gap-2 rounded-\[10px\]"/);
});

test("M11: a week chip shows the time first, the title in at most two lines, the full text as its tooltip", () => {
  const c = src("app/components/FamilyCalendar.tsx");
  assert.match(c, /title=\{`\$\{x\.time\} \$\{itemText\(x, t, lang\)\}`\}/);
  assert.match(c, /<span data-cal-time="" [^>]*>\{x\.time\}<\/span>\s*<span data-cal-title="" className="line-clamp-2 /);
  assert.match(c, /<button type="button" onClick=\{onClick\} title=\{text\}/);
});

test("M13: ogCard reads four literal paths — the build no longer traces the whole project", () => {
  const s = src("app/lib/ogCard.tsx");
  assert.doesNotMatch(s, /join\(process\.cwd\(\), p\)/);
  assert.equal([...s.matchAll(/readFile\(join\(process\.cwd\(\), "(public|app)", /g)].length, 4);
});

test("L4: the decorative numerals reach AA on every crest background", () => {
  const css = src("app/components/crest/crest.module.css");
  const L = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const toc = css.match(/\.toc a i \{[^}]*color: (#[0-9a-f]{6})/)[1], num = css.match(/\.ftsec \.num \{[^}]*color: (#[0-9a-f]{6})/)[1];
  for (const bg of ["#0a0908", "#12100e", "#17130f", "#1b1713"]) for (const fg of [toc, num]) assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg}: ${ratio(fg, bg).toFixed(2)}`);
});
