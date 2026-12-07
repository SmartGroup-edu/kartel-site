import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { isViewerApproved } from "@/app/lib/family-access";
import { consoleRedirectTarget, CONSOLE_HOST } from "@/app/lib/console-host.mjs";
import { familyRoleOf } from "@/app/lib/family-roles.mjs";
import { routeClass } from "@/app/lib/family-ref.mjs";
import { familySessionCookie, consoleSessionCookie } from "@/app/lib/family-cookie.mjs";
import { osSessionState } from "@/app/lib/family-os-session.mjs";
import { childMayOpenPath } from "@/app/lib/family-os-shell.mjs";
import { guestLookup, guestHome, guestMayOpenPath, guestSectionOfPath } from "@/app/lib/family-guest.mjs";
import { verifyConsoleToken, consoleAdmins } from "@/app/lib/console-auth.mjs";
import { ENDED_PARAM } from "@/app/lib/family-ended";
import { safeReturnTo } from "@/app/lib/family-safe-return.mjs";
import { cspNonce, strictCsp } from "@/app/lib/csp.mjs";

/**
 * bus 181 F3 (audit 180 M10): a page rendered per request gets the strict CSP — scripts only with this response's
 * nonce, or the site's own inline scripts by hash (app/lib/csp.mjs). The policy travels on the request too: Next reads
 * the nonce from it and puts it on its own scripts. `set`: the other request headers this branch forwards (locale,
 * route class), always overwritten, so a client cannot inject them.
 */
function pageHeaders(request: NextRequest, set: Record<string, string> = {}) {
  const csp = strictCsp(cspNonce(), { dev: process.env.NODE_ENV === "development" });
  const headers = new Headers(request.headers);
  for (const [k, v] of Object.entries(set)) headers.set(k, v);
  headers.set("content-security-policy", csp);
  return { headers, csp };
}
function withCsp<T extends Response>(res: T, csp: string): T {
  res.headers.set("Content-Security-Policy", csp);
  return res;
}
/** Render the page asked for, with its CSP. */
function page(request: NextRequest, set: Record<string, string> = {}) {
  const { headers, csp } = pageHeaders(request, set);
  return withCsp(NextResponse.next({ request: { headers } }), csp);
}
// The two crest homes are prerendered (no nonce possible): they keep the base CSP of next.config.ts.
const PRERENDERED = /^\/(en|ru)\/?$/;

const list = (v?: string) => (v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

/**
 * A refusal answers with the family not-found PAGE and a real 404 (QA-156 M6): the request is rewritten to a path no
 * route matches, so nothing streams first and the status cannot fall back to 200 (the L7 «Кодекс»/«Неделя» case).
 * The family layout and its reference code come from app/[lang]/family/[...missing]/page.tsx.
 */
function familyNotFound(request: NextRequest, lang: string, pathname: string) {
  const { headers, csp } = pageHeaders(request, { "x-kartel-locale": lang, "x-family-route": routeClass(pathname) });
  return withCsp(NextResponse.rewrite(new URL(`/${lang}/family/not-found/page`, request.url), { request: { headers }, status: 404 }), csp);
}

/** «Завершить сеансы» reached the site (QA-156 H1): clear the cookie and say so calmly on the sign-in page. */
function sessionEnded(request: NextRequest, lang: string, pathname: string) {
  const res = NextResponse.redirect(new URL(`/${lang}/family/signin?${ENDED_PARAM}&returnTo=${encodeURIComponent(pathname)}`, request.url));
  res.cookies.set(familySessionCookie(), "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}

// Family OS sections that only exist for members (bus 183 U2: + «Устав дня»): the owner who is not a member gets no nav item and a 404 (QA-156 L7).
const MEMBER_ONLY = /^\/(en|ru)\/family\/os\/(board|council|calendar|kodeks|week|review|ustav)(\/|$)/;
// Every family page there is. Anything else under /family is answered here with the 404 page (QA-156 L7).
// bus 184: + «Пульт R0» and one item of it (the id is the agent's own label: letters, digits, . _ -).
const FAMILY_ROUTES = /^\/(en|ru)\/family(\/admin|\/os(\/(access|board|council|calendar|kodeks|week|review|ustav|companies|pult(\/r\/[A-Za-z0-9][A-Za-z0-9._-]{0,99})?|people(\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?))?)?\/?$/;
// bus 184: the Пульт is R0's only — the owner, while PULT_ENABLED=on. Anyone else (and everyone while it is off) gets a
// real 404 here; the service refuses the data anyway (403), and the page is the third wall.
const PULT = /^\/(en|ru)\/family\/os\/pult(\/|$)/;

const LOCALES = ["en", "ru"] as const;
type Locale = (typeof LOCALES)[number];
const DEFAULT_LOCALE: Locale = "en";

/**
 * The family session key, or null when FAMILY_SESSION_SECRET is unset (audit H1): HS256 with an empty key would
 * verify any token signed with the same empty key, so we fail-closed here rather than admit a forged session.
 * Edge-safe (familyEnv.sessionSecret() throws, which would crash the gate on misconfig).
 */
function familySessionKey(): Uint8Array | null {
  const s = process.env.FAMILY_SESSION_SECRET;
  if (!s) return null;
  return new TextEncoder().encode(s);
}

/** The family session cookie, verified: its subject, address and issue time; null when absent, invalid or expired. */
async function readFamilySession(request: NextRequest): Promise<{ sub: string; email: string; iat: number } | null> {
  const token = request.cookies.get(familySessionCookie())?.value;
  if (!token) return null;
  const key = familySessionKey();
  if (!key) return null;
  try {
    const { payload } = await jwtVerify(token, key);
    // audit M1: typ check at the edge too, as defence-in-depth against future key-reuse at another call site.
    if (payload.typ !== "session") return null;
    return {
      sub: typeof payload.sub === "string" ? payload.sub : "",
      email: typeof payload.email === "string" ? payload.email : "",
      iat: typeof payload.iat === "number" ? payload.iat : 0,
    };
  } catch {
    return null;
  }
}

/**
 * bus 181 F2 (audit 180 M5): a signed-in person who opens «Вход» goes where the page map sends them — the page they
 * came for (`returnTo`) or «Сегодня»; a child to «Мой день»; a read-only guest to their first section. null: show the
 * form — no session, a session the owner ended, or an address still waiting for approval («Ожидает одобрения» has no
 * «Выйти», so the form stays the way to sign in with another address). Only a same-site path is followed
 * (safeReturnTo); the page itself is still guarded by the gate.
 */
async function signedInDestination(request: NextRequest, lang: string): Promise<string | null> {
  const s = await readFamilySession(request);
  if (!s?.sub) return null;
  const home = `/${lang}/family/os`;
  if (!(await isViewerApproved(s.sub, s.email))) {
    const g = await guestLookup({ email: s.email || s.sub, sat: s.iat, section: null });
    return g.state === "active" ? guestHome(lang, g.guest.sections) : null;
  }
  const owner = list(process.env.FAMILY_ADMIN_EMAILS).includes(s.sub.toLowerCase());
  const os = await osSessionState({ email: s.email || s.sub, admin: owner, iat: s.iat });
  if (os.state === "ended") return null;
  if (os.state === "ok" && os.child) return home;
  const to = safeReturnTo(request.nextUrl.searchParams.get("returnTo"), home);
  // Back to «Вход» itself would loop.
  return /^\/(en|ru)\/family\/signin(\/|\?|$)/.test(to) ? home : to;
}

// --- Family gate, enforced at the EDGE (fail-closed) --------------------------
// Enforcement lives here, not in the page: in this Next build a Server-Component
// redirect() does not reliably abort a force-dynamic render (it streamed a 200 with
// content — the 2026-07-17 leak). NextResponse.redirect at the edge runs before any
// render, so it cannot leak. Approval = FAMILY_ADMIN_EMAILS + the email allowlist
// (Edge Config / env seed); everyone else → pending. Mirrors app/lib/family-* contracts.
//
// bus 176 P1: KARTEL Core and the registry (`area: "business"`) pass the same gate — session, approval, ended
// sessions — and then open for every approved viewer except a child, who goes to «Мой день». They are not family
// pages, so the family route list and the owner/member rules below do not apply to them.
async function familyEdgeGate(request: NextRequest, pathname: string, area: "family" | "business" = "family") {
  const lang = pathname.startsWith("/ru") ? "ru" : "en";
  // No/invalid session → a PUBLIC sign-in landing (no PII). The form there posts an address to
  // /api/family-auth/request, which emails a short-lived link. No upstream IdP is involved.
  const signin = new URL(
    `/${lang}/family/signin?returnTo=${encodeURIComponent(pathname)}`,
    request.url,
  );
  const s = await readFamilySession(request);
  if (!s) return NextResponse.redirect(signin); // no, invalid or expired session → re-auth
  const { sub, email, iat } = s;
  // Approval = admin OR Edge Config `familyAccess[sub]`/`familyAccessEmails[email]` approved OR the
  // founder email seed (FAMILY_APPROVED_EMAILS), fail-closed. R0 approves/revokes without redeploy.
  if (!sub) return NextResponse.redirect(new URL(`/${lang}/family/pending`, request.url));
  if (!(await isViewerApproved(sub, email))) {
    // bus 176 P4: not on the family list — perhaps a read-only guest. Asked on every request, never cached, so
    // «Отозвать» and the end date take effect on the next page. Unknown, revoked, expired or a silent service → the
    // same «pending» as any address that is not on the list (fail-closed).
    const g = await guestLookup({ email: email || sub, sat: iat, section: area === "family" ? guestSectionOfPath(pathname) : null });
    if (g.state === "ended") return sessionEnded(request, lang, pathname);
    if (g.state !== "active") return NextResponse.redirect(new URL(`/${lang}/family/pending`, request.url));
    return guestEdge(request, lang, pathname, area, g.guest.sections);
  }
  const owner = list(process.env.FAMILY_ADMIN_EMAILS).includes(sub.toLowerCase());
  // QA-156 H1: a session older than the owner's «Завершить сеансы» cut-off ends here, on every family page.
  const os = await osSessionState({ email: email || sub, admin: owner, iat });
  if (os.state === "ended") return sessionEnded(request, lang, pathname);
  if (area === "business") {
    if (os.state === "ok" && os.child) return NextResponse.redirect(new URL(`/${lang}/family/os`, request.url), 307);
    return page(request, { "x-kartel-locale": lang });
  }
  if (!FAMILY_ROUTES.test(pathname)) return familyNotFound(request, lang, pathname);
  // bus 172 P3: a child's Family OS is «Мой день» + «Календарь» (and their own page). Any other family page sends them
  // to «Мой день» here, with a real 307 — a page-level redirect() in a streamed render answers 200 with a meta tag.
  // bus 181 F2 (audit 180 L12): before the owner/editor refusals below, so «Доступ и безопасность» and the heritage
  // editor send a child home too, not to the 404. Only when the service answered; the pages keep the same rule
  // (childHome) as a second wall.
  if (os.state === "ok" && os.child && !childMayOpenPath(pathname, os.id)) return NextResponse.redirect(new URL(`/${lang}/family/os`, request.url), 307);
  // The family editor is for the owner and editors only (bus 87: FAMILY_EDITOR_EMAILS — their changes wait for
  // the owner's approval). Refused here, at the edge, with a real 404: a page-level notFound() in a streamed
  // dynamic render still answers 200 (seen 2026-11-16).
  if (/^\/(en|ru)\/family\/admin(\/|$)/.test(pathname) && familyRoleOf(sub, list(process.env.FAMILY_ADMIN_EMAILS), list(process.env.FAMILY_EDITOR_EMAILS)) === "member") return familyNotFound(request, lang, pathname);
  // Family OS «Доступы» (grants, emails): the owner only — never an editor or a member (bus 87).
  if (/^\/(en|ru)\/family\/os\/access(\/|$)/.test(pathname) && !owner) return familyNotFound(request, lang, pathname);
  if (PULT.test(pathname) && (!owner || process.env.PULT_ENABLED !== "on")) return familyNotFound(request, lang, pathname);
  // The owner who is not a member has no board, council, calendar, Кодекс or week (QA-156 L7). Only when the
  // service answered: an outage leaves the page to say «не отвечает».
  if (MEMBER_ONLY.test(pathname) && owner && os.state === "ok" && !os.member) return familyNotFound(request, lang, pathname);
  // The family not-found page gets no params (bus 97 item 6): pass the language and a route CLASS
  // (no ids) so it can render in the right language and log its reference code. Always overwritten,
  // so a client cannot inject either header.
  return page(request, { "x-kartel-locale": lang, "x-family-route": routeClass(pathname) });
}

/**
 * bus 176 P4: a guest opens only their sections. Anything else — heritage, «Сегодня», people, the editor, Core and the
 * registry — is a real 307 to their first section, before any page renders; an address no family route matches is the
 * family 404, as for everyone.
 */
function guestEdge(request: NextRequest, lang: string, pathname: string, area: "family" | "business", sections: string[]) {
  const home = new URL(guestHome(lang, sections), request.url);
  if (area === "business") return NextResponse.redirect(home, 307);
  if (!FAMILY_ROUTES.test(pathname)) return familyNotFound(request, lang, pathname);
  if (!guestMayOpenPath(pathname, sections)) return NextResponse.redirect(home, 307);
  return page(request, { "x-kartel-locale": lang, "x-family-route": routeClass(pathname) });
}

function detectLocale(request: NextRequest): Locale {
  const accept = request.headers.get("accept-language") ?? "";
  // Take the first 2-letter primary tag from each candidate, in order.
  const primaries = accept
    .split(",")
    .map((part) => part.trim().split(";")[0].slice(0, 2).toLowerCase())
    .filter(Boolean);
  for (const p of primaries) {
    if (LOCALES.includes(p as Locale)) return p as Locale;
  }
  return DEFAULT_LOCALE;
}

function legacyLocaleFromQuery(value: string | null): Locale | null {
  if (!value) return null;
  const v = value.toLowerCase();
  return LOCALES.includes(v as Locale) ? (v as Locale) : null;
}

/** Gated surfaces (family area, console) must never be indexed — gated UI/UX audit 2026-11-14 #2.
 *  Set on every response from those branches, redirects included. */
function noindex<T extends Response>(res: T): T {
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  // Ecosystem Operations Console — gated (Family-admin only), at /console and on the
  // console.kartel.org.uk subdomain. Contains internal infra/governance detail → never public.
  // Sign-in runs on the apex (the link nonce cookie stays same-host). The family session is host-only
  // (QA-156 L2), so the console host gets its own cookie through the apex hand-off.
  //
  // Admins = FAMILY_ADMIN_EMAILS (the session subject is the lowercased email). Without it,
  // /console closes to everyone. Must stay in step with familyEnv.adminEmails().
  const host = request.headers.get("host") ?? "";
  // Layer 1: the console is served only on its own host, behind Cloudflare Access.
  const toConsoleHost = consoleRedirectTarget(host, pathname, request.nextUrl.search);
  if (toConsoleHost) return NextResponse.redirect(toConsoleHost, 308);
  const onConsoleHost = host === CONSOLE_HOST;
  if (onConsoleHost) {
    // QA-156 L2: the family session is host-only, so the console host reads its own cookie, minted from the
    // owner's apex session by the hand-off (app/api/family-auth/console*). Ended sessions end the console too.
    const c = await verifyConsoleToken(request.cookies.get(consoleSessionCookie())?.value, "console");
    const ok = !!c && consoleAdmins().includes(c.email) && (await osSessionState({ email: c.email, admin: true, iat: c.sat })).state !== "ended";
    if (!ok) return noindex(NextResponse.redirect(new URL("https://kartel.org.uk/api/family-auth/console-handoff"), 303));
    if (pathname === "/" || pathname === "") {
      const u = request.nextUrl.clone();
      u.pathname = "/console";
      return noindex(NextResponse.rewrite(u));
    }
    return noindex(NextResponse.next());
  }
  if (pathname === "/console" || pathname.startsWith("/console/")) {
    // Local dev only (any other host was sent to the console host above): the family session, as before.
    const token = request.cookies.get(familySessionCookie())?.value;
    const key = familySessionKey();
    let admin = false;
    if (token && key) {
      try {
        const { payload } = await jwtVerify(token, key);
        // audit M1: a non-session token (e.g. a link) must never admit the dev /console.
        if (payload.typ === "session") {
          const sub = typeof payload.sub === "string" ? payload.sub : "";
          admin = !!sub && list(process.env.FAMILY_ADMIN_EMAILS).includes(sub.toLowerCase());
        }
      } catch {
        admin = false;
      }
    }
    if (!admin) return noindex(NextResponse.redirect(new URL("https://kartel.org.uk/en/family/signin?returnTo=%2Fconsole")));
    return noindex(NextResponse.next());
  }

  // /en/family and /ru/family — the members-only family area («Семейный кабинет»).
  //
  // Option A (R0-signed 2026-07-16) specified gated access via CPIF / Keycloak and explicitly
  // "NOT bespoke auth". That is SUPERSEDED by the R0 decision of 2026-11-14 to retire Keycloak:
  // kartel-site now has its own sign-in and its own user list. The approval model is unchanged —
  // only who authenticates the address has changed. See docs/standalone-auth-design.md.
  // DORMANT by default: FAMILY_GATE ≠ "on" keeps the hard-redirect to home, so the public
  // no-PII authority surface is unchanged. When FAMILY_GATE = "on", the gate is enforced HERE at
  // the edge (session + approval) — fail-closed, before any render. /family/pending stays reachable
  // (no PII) so signed-in-but-unapproved users land somewhere. Reversible: unset FAMILY_GATE.
  if (/^\/(en|ru)\/family(\/|$)/.test(pathname)) {
    const lang = pathname.startsWith("/ru") ? "ru" : "en";
    if (process.env.FAMILY_GATE !== "on") {
      return noindex(NextResponse.redirect(new URL(`/${lang}`, request.url)));
    }
    // Public, no-PII landings reachable without a session:
    if (/^\/(en|ru)\/family\/signin\/?$/.test(pathname)) {
      const to = await signedInDestination(request, lang);
      return noindex(to ? NextResponse.redirect(new URL(to, request.url), 307) : page(request));
    }
    if (/^\/(en|ru)\/family\/pending\/?$/.test(pathname)) return noindex(page(request));
    return noindex(await familyEdgeGate(request, pathname));
  }

  // bus 176 P1 (R0 2026-11-27): the public site is the coat of arms and the sign-in only. KARTEL Core and the
  // registry are family-only: no session → 307 to the family sign-in with returnTo (familyEdgeGate). With the family
  // gate off there is no sign-in, so they close to everyone (→ home), the same as /family. Never indexed.
  if (/^\/(en|ru)\/(core|registry)(\/|$)/.test(pathname)) {
    const lang = pathname.startsWith("/ru") ? "ru" : "en";
    if (process.env.FAMILY_GATE !== "on") return noindex(NextResponse.redirect(new URL(`/${lang}`, request.url)));
    return noindex(await familyEdgeGate(request, pathname, "business"));
  }

  // If the path already starts with a known locale, leave it alone.
  // The locale also travels as a request header: app/global-not-found.tsx gets no route params
  // and reads it to render the 404 in the requested language (cycle 5 #1).
  const firstSegment = pathname.split("/")[1];
  if (LOCALES.includes(firstSegment as Locale)) {
    if (PRERENDERED.test(pathname)) {
      const forwarded = new Headers(request.headers);
      forwarded.set("x-kartel-locale", firstSegment);
      return NextResponse.next({ request: { headers: forwarded } });
    }
    return page(request, { "x-kartel-locale": firstSegment });
  }

  // Backwards compat: legacy ?lang=EN / ?lang=RU URLs → permanent redirect to /{lang}{path}
  const legacyLang = legacyLocaleFromQuery(searchParams.get("lang"));
  const target = request.nextUrl.clone();
  target.pathname = `/${legacyLang ?? detectLocale(request)}${pathname === "/" ? "" : pathname}`;
  target.searchParams.delete("lang");
  return NextResponse.redirect(target, legacyLang ? 308 : 307);
}

export const config = {
  // Skip Next internals, static assets, sitemap, robots, sw, llms files, and any
  // path with a file extension (favicon, images, etc.), and /m/ (the unlisted council mockup, bus 126).
  matcher: [
    "/((?!_next|api|m/|sitemap\\.xml|robots\\.txt|sw\\.js|humans\\.txt|llms\\.txt|llms-full\\.txt|opengraph-image|icon|apple-icon|.*\\.).*)",
    // bus 184: a Пульт item's id may carry a dot («rusjaz.fix-1»), which the pattern above skips as a file — gate it too.
    "/:lang(en|ru)/family/os/pult/r/:id",
  ],
};
