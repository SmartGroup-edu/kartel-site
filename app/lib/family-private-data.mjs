/**
 * The heritage page's personal content (bus 181 F4, audit 180 C1): the family titles, the tree and the chronicle. It is
 * PII and the repo is public, so it is never in the code: the gated pages read FAMILY_PRIVATE_JSON on the server, per
 * request, and parse it here. Shape: {"content":{"EN":{…},"RU":{…}},"nodes":[TreeNode…],"events":[TimelineEvent…]}
 * (types in app/content/family.ts). Anything else → null, and the pages render nothing of it (no placeholder people).
 * Pure; tests use synthetic data.
 */
const MAX_ITEMS = 80;
const MAX_LEN = 4000;
const CONTENT_KEYS = ["title", "intro", "homeLabel", "familyLabel", "footerMotto", "footerCopy"];
const NODE_KEYS = ["id", "nameEN", "nameRU", "roleEN", "roleRU"];
const EVENT_KEYS = ["id", "yearEN", "yearRU", "titleEN", "titleRU", "descEN", "descRU"];
const MEMORIAL_KEYS = ["name", "burial", "words"];
export const GENERATIONS = ["root", "founder", "ancestor", "grandparent", "elder", "current", "next"];

/** @param {unknown} x */
const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** @param {unknown} x */
const str = (x) => typeof x === "string" && x.length <= MAX_LEN;
/** @param {unknown} x @param {string[]} keys */
const strings = (x, keys) => obj(x) && keys.every((k) => str(/** @type {Record<string, unknown>} */ (x)[k]));
/** @param {unknown} x */
const pair = (x) => Array.isArray(x) && x.length === 2 && x.every(str);
/** @param {unknown} xs @param {(x: unknown) => boolean} ok */
const list = (xs, ok) => Array.isArray(xs) && xs.length > 0 && xs.length <= MAX_ITEMS && xs.every(ok);
/** @param {unknown[]} xs */
const uniqueIds = (xs) => new Set(xs.map((x) => /** @type {{ id: string }} */ (x).id)).size === xs.length;

/** @param {unknown} m */
const memorial = (m) => strings(m, MEMORIAL_KEYS) && pair(/** @type {any} */ (m).born) && pair(/** @type {any} */ (m).died);
/** @param {unknown} n */
const node = (n) => strings(n, NODE_KEYS) && /** @type {any} */ (n).id.length > 0 && GENERATIONS.includes(/** @type {any} */ (n).generation);
/** @param {unknown} e */
const event = (e) => {
  if (!strings(e, EVENT_KEYS) || !(/** @type {any} */ (e).id.length > 0)) return false;
  const m = /** @type {any} */ (e).memorial;
  return m === undefined || (obj(m) && memorial(m.en) && memorial(m.ru));
};

/**
 * @param {string | undefined} raw
 * @returns {{ content: { EN: Record<string, string>; RU: Record<string, string> }; nodes: any[]; events: any[] } | null}
 */
export function parseFamilyPrivate(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let v;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!obj(v)) return null;
  const { content, nodes, events } = v;
  if (!obj(content) || !strings(content.EN, CONTENT_KEYS) || !strings(content.RU, CONTENT_KEYS)) return null;
  if (!list(nodes, node) || !uniqueIds(nodes) || !list(events, event) || !uniqueIds(events)) return null;
  return { content: { EN: content.EN, RU: content.RU }, nodes, events };
}
