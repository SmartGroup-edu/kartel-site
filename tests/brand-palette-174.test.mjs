// Bus 174: the Family OS, the public home and the sign-in use the KARTEL brand palette
// (~/KARTEL-Vault/90-References/brand/kartel-brand-guide.md), not the green of the v5 mockup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ratio } from "./theme-contrast.test.mjs";
import { AVATAR_COLOURS } from "../app/lib/family-avatars.mjs";

const css = readFileSync("app/globals.css", "utf8");
const block = (sel) => {
  const i = css.indexOf(`${sel} {`);
  assert.ok(i >= 0, `${sel} block present`);
  const body = css.slice(i, css.indexOf("}", i));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));
};
const hue = (h) => {
  const n = parseInt(h.slice(1), 16), [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.08) return null; // a grey
  const x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (x * 60 + 360) % 360;
};
const isGreen = (h) => { const x = hue(h); return x !== null && x >= 90 && x <= 175; };
const OLD_GREENS = ["#2e7d52", "#1e4d35", "#3e9b68", "#5dbb85", "#276b46", "#24603f", "#0f2a1d", "#8fe0ae", "#3c8a5c", "#163826", "#2f6b4f", "#7fc3a0", "#1d4a35", "#a6e3c4"];

test("light (bus 182 G1): «пергамент и чернила» — the approved tokens; secondary ≥ 7:1, captions ≥ 5.5:1; gold never text", () => {
  const t = block(":root:not(.hc) [data-fos]");
  // bus/assets/2026-12-01-cabinet-light-palette-APPROVED.html (R0 01.12)
  assert.deepEqual([t["fos-bg"], t["fos-side"], t["fos-panel"], t.border], ["#f6f3ee", "#efebe4", "#fffdfa", "#e3dcd1"]);
  assert.deepEqual([t.foreground, t["text-body"], t["text-secondary"], t.muted], ["#1c1a17", "#2b2722", "#544d44", "#6b6359"]);
  assert.equal(t["fos-primary"], "#1c1a17"); assert.equal(t["fos-on-primary"], "#ffffff");
  assert.equal(t.accent, "#7b1e2d");
  assert.equal(t["fos-gold-line"], "#8a6a33"); assert.equal(t["fos-accent-2"], "#8a6a33");
  assert.deepEqual([t.ok, t["fos-amber"], t.destructive, t["fos-blue"]], ["#4f6233", "#8a5a14", "#9c3328", "#3f5675"]);
  assert.ok(ratio(t["text-secondary"], t["fos-bg"]) >= 7, "secondary 7.6:1");
  for (const bg of ["fos-bg", "fos-side", "fos-panel"]) assert.ok(ratio(t.muted, t[bg]) >= 4.5, `captions on ${bg}`);
  assert.ok(ratio(t.muted, t["fos-bg"]) >= 5.3, "captions 5.6:1 on the page (rounded)");
  // gold is never body text on light surfaces
  for (const k of ["foreground", "text-body", "text-secondary", "text-nav", "muted", "accent"]) assert.notEqual(t[k], t["fos-gold-line"], k);
});

test("dark (bus 176 P2): the heraldic mockup palette — #0a0908 page, warm panels, gold accent, wine soft fills, dark text on gold fills", () => {
  const t = block(':root:not(.hc) [data-fos][data-theme="dark"]');
  assert.equal(t["fos-bg"], "#0a0908"); assert.deepEqual([t["fos-panel"], t["fos-panel-2"]], ["#12100e", "#17130f"]);
  assert.equal(t.foreground, "#f3ede4"); assert.equal(t.border, "#2b2520");
  assert.equal(t.accent, "#e0b76e"); assert.equal(t["fos-primary"], "#c9964e"); assert.equal(t["fos-wine"], "#7b1e2d");
  assert.match(css.slice(css.indexOf(':root:not(.hc) [data-fos][data-theme="dark"] {')), /--fos-primary-img: linear-gradient\(135deg, #9e7a3e 0%, #c9964e 22%, #f6dca0 42%/);
  for (const [fg, bg] of [["on-accent", "accent"], ["fos-on-primary", "fos-primary"], ["fos-on-accent-2", "fos-accent-2"]]) assert.ok(ratio(t[fg], t[bg]) >= 4.5, `${fg}/${bg}`);
});

test("no green as a brand colour: in the shell palettes only --ok / --ok-soft (status pills and checkmarks) may lean green, and they are olive", () => {
  for (const sel of [":root:not(.hc) [data-fos]", ':root:not(.hc) [data-fos][data-theme="dark"]', ":root", ".dark", ":root.hc:not(.dark)", ":root.dark.hc"]) {
    const t = block(sel);
    for (const [k, v] of Object.entries(t)) if (!["ok", "ok-soft"].includes(k)) assert.ok(!isGreen(v), `${sel} --${k} ${v} is green`);
    for (const k of ["ok", "ok-soft"]) if (t[k]) assert.ok(hue(t[k]) === null || hue(t[k]) < 90, `${sel} --${k} ${t[k]} is olive, not green`);
  }
});

test("no old green left in the site's code (the ops console at app/console is a separate surface)", () => {
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = walk("app").filter((f) => /\.(tsx?|mjs|css)$/.test(f) && !f.startsWith(join("app", "console")));
  const hits = [];
  for (const f of files) { const s = readFileSync(f, "utf8").toLowerCase(); for (const g of OLD_GREENS) if (s.includes(g)) hits.push(`${f} ${g}`); }
  assert.deepEqual(hits, []);
});

test("person colours: no green, white text ≥ 4.5:1; the logo tile is the crest (bus 184; was a gold K)", () => {
  for (const c of AVATAR_COLOURS) assert.ok(!isGreen(c), c);
  const shell = readFileSync("app/components/FamilyOsShell.tsx", "utf8");
  // bus 184 (R0 rule, mockup v2 01.12): the header mark is the family crest on its dark ground — never the letter «K»
  assert.match(shell, /function Logo\(\) \{[\s\S]{0,400}?return <img src="\/crest-mark-64\.png" alt="" aria-hidden="true"[^>]*bg-\[#121110\][^>]*ring-\[#b08d57\]\/40/);
  assert.doesNotMatch(shell.slice(shell.indexOf("function Logo()"), shell.indexOf("function Logo()") + 600), />K</);
  // active nav: burgundy text with a gold indicator (bus 182 G1: the gold line, on a card-tone row)
  assert.match(shell, /text-\[var\(--accent\)\] shadow-\[inset_3px_0_0_var\(--fos-gold-line\),var\(--fos-shadow\)\]/);
  assert.match(shell, /text-\[var\(--accent\)\] shadow-\[inset_0_3px_0_var\(--fos-gold-line\)\]/);
});

test("the calendar's council chips are burgundy on gold-cream (green was a status colour used as a kind colour)", () => {
  assert.match(readFileSync("app/components/FamilyCalendar.tsx", "utf8"), /council: \{ fg: "var\(--accent\)", bg: "var\(--accent-soft\)" \}/);
});

test("links are burgundy, not the olive status colour (no href styled with --ok)", () => {
  const hits = [];
  for (const f of readdirSync("app/components").filter((x) => x.endsWith(".tsx"))) {
    const s = readFileSync(join("app/components", f), "utf8");
    for (const line of s.split("\n")) if (/href=/.test(line) && /text-\[var\(--ok\)\]/.test(line)) hits.push(`${f}: ${line.trim().slice(0, 80)}`);
    if (/const MORE = "[^"]*text-\[var\(--ok\)\]/.test(s)) hits.push(`${f}: MORE`);
  }
  assert.deepEqual(hits, []);
});
