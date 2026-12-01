/**
 * Family-gate environment accessors (kartel-site).
 *
 * LAZY on purpose: auth/session vars are read only when the gate actually runs, so the
 * dormant (FAMILY_GATE unset/≠"on") build + all public routes never require them and never
 * throw at import.
 *
 * STANDALONE AUTH (R0 decision 2026-11-14): Keycloak OIDC is removed. kartel-site has its own
 * sign-in and its own user list; there is no ecosystem identity key here. The **email is the
 * identity** — the session subject is the lowercased email — so the allowlist is the user list
 * and no datastore is required. See docs/standalone-auth-design.md.
 */

import { familySessionCookie, linkNonceCookie } from "@/app/lib/family-cookie.mjs";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`[family-gate] required env ${name} is not set`);
  return v;
}

function csvLower(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export const familyEnv = {
  /** Master flag. The gate is inert unless this is exactly "on". */
  gateOn: (): boolean => process.env.FAMILY_GATE === "on",

  // Local session (HS256 JWT cookie). Subject = lowercased email.
  sessionSecret: (): string => need("FAMILY_SESSION_SECRET"),
  /** `__Host-kartel_family_session` in production (QA-156 L2), `kartel_family_session` in dev. */
  sessionCookie: (): string => familySessionCookie(),
  sessionMaxAgeSeconds: (): number => Number(process.env.FAMILY_SESSION_MAX_AGE ?? 28800), // 8h

  // Sign-in link (short-lived, same-device bound via the nonce cookie).
  linkTtlSeconds: (): number => Number(process.env.FAMILY_LINK_TTL ?? 600), // 10 min
  /** The same lifetime, in whole minutes, for the sign-in page's helper text (cycle 6 #2). */
  linkTtlMinutes: (): number => {
    const m = Math.round(Number(process.env.FAMILY_LINK_TTL ?? 600) / 60);
    return Number.isFinite(m) && m >= 1 ? m : 10;
  },
  /** `__Host-kartel_family_link` in production (bus 165), `kartel_family_link` in dev. */
  linkNonceCookie: (): string => linkNonceCookie(),
  /** Passkeys (bus 98/100): dormant unless "on". The service also needs its RP config, or it answers 404. */
  passkeysOn: (): boolean => process.env.FAMILY_PASSKEYS === "on",
  siteOrigin: (): string => process.env.FAMILY_SITE_ORIGIN ?? "https://kartel.org.uk",
  /**
   * bus 183 U3: the Web Push (VAPID) PUBLIC key — the browser needs it to subscribe; it is public by design (every
   * subscribing browser receives it). The private half exists only on app-01. Unset or malformed → screen notifications
   * are shown as not connected; the service also refuses a subscription made with any other key.
   */
  /**
   * bus 184 «Пульт R0»: dormant unless exactly "on" (Vercel, Production). The service has its own switch (PULT_ENABLED=1 +
   * PULT_R0_EMAIL in os.env) and decides who R0 is; the site shows the Пульт only to a Family owner and forwards the Mac
   * relay's calls only while this is on. Rollback: unset it (and `launchctl bootout` the relay on the Mac).
   */
  pultOn: (): boolean => process.env.PULT_ENABLED === "on",
  pushPublicKey: (): string | null => { const k = process.env.FAMILY_OS_PUSH_PUBLIC_KEY?.trim() ?? ""; return /^B[A-Za-z0-9_-]{86}$/.test(k) ? k : null; },

  // Mail goes through kartel-mail-relay on Hetzner (Brevo blocks unlisted IPs; Vercel has none
  // fixed). The relay holds the Brevo key, sender and template. See relay/README.md.
  mailRelayUrl: (): string => need("FAMILY_MAIL_RELAY_URL"),
  mailRelaySecret: (): string => need("FAMILY_MAIL_RELAY_SECRET"),

  /**
   * Admins: may reach /console and are always approved for /family. Email-keyed.
   * (The Keycloak-era FAMILY_ADMIN_SUBS was retired 2026-11-14 and is no longer read.)
   */
  adminEmails: (): string[] => csvLower(process.env.FAMILY_ADMIN_EMAILS),

  /**
   * Family editors (bus 87): may open the family editor, but every change is a proposal that waits
   * for an owner's approval. Not admins: no access lists, no Family OS «Доступы», no publishing.
   */
  editorEmails: (): string[] => csvLower(process.env.FAMILY_EDITOR_EMAILS),

  /**
   * Founder-seeded family allowlist (comma-separated, lowercased). This is the user list:
   * an address here may request a sign-in link. Runtime add/revoke lives in the Edge Config
   * `familyAccessEmails` item; this env is the static seed.
   */
  approvedEmails: (): string[] => csvLower(process.env.FAMILY_APPROVED_EMAILS),
};
