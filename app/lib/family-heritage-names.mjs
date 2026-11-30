/**
 * The heritage names block (bus 179 B): «Семья Картель — имена и наследие» on /[lang]/family. The names are PII and
 * the repo is public, so they are never in the code: the gated page reads FAMILY_HERITAGE_NAMES on the server, per
 * request, and parses it here. Anything but `{"ru":[…],"en":[…]}` with two non-empty lists of the same length of
 * short non-empty strings → null, and the page renders nothing (no placeholder names). Pure; tests use synthetic names.
 */
const MAX = 40;
const MAX_LEN = 120;

/** @param {unknown} xs @returns {xs is string[]} */
const list = (xs) => Array.isArray(xs) && xs.length > 0 && xs.length <= MAX && xs.every((x) => typeof x === "string" && x.trim().length > 0 && x.length <= MAX_LEN);

/**
 * @param {string | undefined} raw
 * @returns {{ ru: string[]; en: string[] } | null}
 */
export function parseHeritageNames(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let v;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const { ru, en } = /** @type {{ ru?: unknown; en?: unknown }} */ (v);
  if (!list(ru) || !list(en) || ru.length !== en.length) return null;
  return { ru: ru.map((x) => x.trim()), en: en.map((x) => x.trim()) };
}
