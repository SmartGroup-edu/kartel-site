// Project wording derived from the vendored registry (bus 168, C4).
// Plain .mjs so the TS pages and the node tests share it (tests must not import .ts).
// No Node built-ins: client components import the copy that uses it.

/** Project names in registry order. `which`: "all" | "active" (live projects, not retired). */
export function projectNames(registry, which = "all") {
  return registry.projects
    .filter((p) => which === "all" || (p.type === "project" && p.role !== "Retired"))
    .map((p) => p.name);
}

/** "A, B and C" / "A, B и C". */
export function listJoin(names, lang) {
  const and = lang === "RU" ? " и " : " and ";
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")}${and}${names.at(-1)}`;
}

/**
 * bus 181 F2 (audit 180 M3): a layer's change note comes from the registry in English, but may quote an R0 order by its
 * Russian name («Исправить всё»). On the English page the quote is given in English; the registry itself is untouched
 * (it is synced from kartel-core, never edited here).
 */
const RU_ORDER_EN = { "«Исправить всё»": "“Fix everything”" };
export function layerNote(note, lang) {
  if (lang !== "EN" || typeof note !== "string") return note;
  return Object.entries(RU_ORDER_EN).reduce((s, [ru, en]) => s.split(ru).join(en), note);
}
