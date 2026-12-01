// Stage 3e-1 «Здоровье-лайт» on the site: copy red lines (plan §2.4), the proxy routes, Today placement.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("copy: no scores, no judgement, no medical advice, no weight or calories, no sleep hours; «ты»", () => {
  const c = src("app/components/FamilyHealth.tsx");
  const copy = c.slice(c.indexOf("const T = {"), c.indexOf("} as const;"));
  assert.doesNotMatch(copy, /плохо|лишн|норм[ау]|должен|должна|провал|серия|streak|bad|fail|should|must/i, "no reproach, no streaks");
  assert.doesNotMatch(copy, /вес|калор|кг|ИМТ|BMI|weight|calorie|kcal/i, "no weight or calories in 3e-1");
  assert.doesNotMatch(copy, /диагноз|лекарств|таблет|симптом|diagnos|medic|symptom/i, "no medical advice");
  assert.doesNotMatch(copy, /\d+\s*(час|ч\b|hours?)\s*сна|\d+\s*hours? of sleep|сон\s*[—-]\s*\d/i, "no sleep hours (NHS figures not yet checked)");
  assert.doesNotMatch(copy, /\bВы\b|\bВаш/, "«ты» in Family OS");
  assert.doesNotMatch(c, /--destructive|text-red|text-green|bg-red|bg-green|#[0-9a-f]{6}/i, "no judgement colours; tokens only");
  // bus 183 U1, R0 decision 2 (2026-12-01): movement/sleep ticks are open to the family — the copy must not say otherwise.
  assert.match(copy, /Отметки видны всей семье/);
  assert.doesNotMatch(copy, /хотя бы трое|итог за неделю\.|Видишь только ты; в общий итог|Only you see it; the family total/, "no leftover of the private-ticks model");
  assert.match(copy, /Видишь только ты/, "the evening answer stays the author's");
  assert.match(c, /<p data-evening-only="" className="-mt-1 text-\[14px\] text-\[var\(--text-secondary\)\]">\{t\.only\}<\/p>/, "«Видишь только ты.» is its own muted line, no leading dot (bus 113 L1, 117)");
  assert.doesNotMatch(c, /· \{t\.only\}/);
  assert.match(c, /\{h\.family\.ready \? t\.total\(h\.family\.move, h\.family\.sleep, h\.family\.of\) : t\.notYet\}/, "under the floor the line explains, it never disappears (bus 113 L2)");
  assert.doesNotMatch(c, /text-\[1[0-3]px\]/, "text ≥ 14 px");
  assert.match(c, /border-l-2 border-\[var\(--pillar-health\)\]/, "Здоровье = червлень, a thin rule only");
});

test("the NHS movement guide is shown to children only; sleep has no number", () => {
  const c = src("app/components/FamilyHealth.tsx");
  assert.match(c, /\{h\.mine\.kind === "child" && <p[^>]*>\{t\.guide\}<\/p>\}/);
  assert.match(c, /guide: "Ориентир NHS для 5–18 лет: в среднем час движения в день\."/);
});

test("proxy: GET /health and /evening (JSON), POST /health/tick, PUT /health/prefs and /evening/<date> — nothing else new", () => {
  const p = src("app/api/family-os/[...op]/route.ts");
  assert.match(p, /if \(\/\^\\\/\(health\|evening\)\$\/\.test\(path\)\)/);
  assert.match(p, /\|health\/tick\)\$`\)\.test\(path\)\) return forwardJson\(req, "POST"/);
  assert.match(p, /\|health\/prefs\|evening\/\\\\d\{4\}-\\\\d\{2\}-\\\\d\{2\}[|)]/, "PUT allowlist has /health/prefs and /evening/<date>");
  assert.doesNotMatch(p, /people\/\$\{ID\}\/(health|evening)/, "no route reads someone else's health");
});

test("bus 182 G2: «Здоровье» and «Вечерний вопрос» live on the person's own page, not on «Сегодня»", () => {
  const f = src("app/components/FamilyToday.tsx");
  assert.doesNotMatch(f, /FamilyHealth|data-health|data-evening/, "nothing of it left on «Сегодня» or «Мой день»");
  const p = src("app/components/FamilyOsPerson.tsx");
  assert.match(p, /const own = "me" in state && state\.me\?\.id === p\.id;/);
  assert.match(p, /\{own && <FamilyHealth lang=\{lang\} onShown=\{setHealthShown\} \/>\}/, "own page only — child or adult");
  const h = src("app/components/FamilyHealth.tsx");
  assert.match(h, /<section id="health" aria-labelledby="health-h" data-health=""/, "the index can link it");
  assert.match(h, /useEffect\(\(\) => \{ onShown\?\.\(Boolean\(h\)\); \}, \[h, onShown\]\);/);
  assert.match(h, /data-evening=""/, "the evening question comes along, same features");
});
