/**
 * bus 181 F3 (audit 180 M10): the Content Security Policy.
 *
 * Every page rendered per request — the whole cabinet, «Вход», «Ожидает одобрения», KARTEL Core, the registry and the
 * 404s — gets a strict policy from proxy.ts: scripts run only with this request's nonce (Next adds it to its own
 * scripts) or when they are one of the site's own inline scripts, named below by hash; `'strict-dynamic'` lets those
 * scripts load the rest (the chunks, Speed Insights). No `'unsafe-inline'` for scripts.
 *
 * The two crest homes (/en, /ru) are prerendered at build time, the 176c LCP gate depends on it, and a prerendered page
 * has no request to take a nonce from (Next's nonce works only in a per-request render). They keep BASE_CSP from
 * next.config.ts, which still allows inline scripts; they render no user data and take no input.
 */
import { createHash, randomBytes } from "node:crypto";
import { themeBootScript, SW_REGISTER_SCRIPT } from "./theme.mjs";

const sha256 = (s) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;

/** The site's own inline scripts on per-request pages: the theme boot (layout; the 404 without theme-color) and the SW. */
export const INLINE_SCRIPT_HASHES = [themeBootScript(), themeBootScript(false), SW_REGISTER_SCRIPT].map(sha256);

const COMMON = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
];

/** The site-wide policy (next.config.ts): static files, the prerendered homes, the council mockup under /m/. */
export const BASE_CSP = ["default-src 'self'", "script-src 'self' 'unsafe-inline'", ...COMMON.slice(1)].join("; ");

/** A fresh nonce for one response: 128 random bits. */
export const cspNonce = () => randomBytes(16).toString("base64");

/**
 * The strict policy for one per-request page.
 * @param {string} nonce
 * @param {{ dev?: boolean }} [o] `dev`: React's dev build needs eval for its error overlay — never in production.
 */
export function strictCsp(nonce, { dev = false } = {}) {
  const script = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...INLINE_SCRIPT_HASHES, ...(dev ? ["'unsafe-eval'"] : [])].join(" ");
  return [COMMON[0], `script-src ${script}`, ...COMMON.slice(1)].join("; ");
}

/**
 * A policy for a route handler that serves its own HTML with fixed inline scripts (the operations console): only
 * those scripts, by hash.
 * @param {string[]} scripts
 */
export function hashedCsp(scripts) {
  return [COMMON[0], `script-src 'self' ${scripts.map(sha256).join(" ")}`, ...COMMON.slice(1)].join("; ");
}
