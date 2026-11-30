import { CONSOLE_HTML } from "./console-html";
import { renderLivePanel, renderRegistryPanel } from "./live-panel";
import { hashedCsp } from "../lib/csp.mjs";

// bus 181 F3 (audit 180 M10): the console's one inline script, allowed by its hash — no 'unsafe-inline'.
const CONSOLE_CSP = hashedCsp([...CONSOLE_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]));

// Ecosystem Operations Console — GATED (proxy.ts requires a Family-admin session). Serves the
// console shell (snapshot) with a LIVE Eureka-daily-report panel fetched from RusJAz (fail-soft).
// noindex; never cached. Access enforced at the edge.
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const live = await renderLivePanel();
  const reg = renderRegistryPanel();
  const html = CONSOLE_HTML.replace('<div class="hero">', `${live}${reg}\n  <div class="hero">`);
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-robots-tag": "noindex, nofollow",
      "cache-control": "private, no-store",
      "content-security-policy": CONSOLE_CSP,
    },
  });
}
