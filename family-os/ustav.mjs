// bus 183 U1 «Устав дня» (R0-approved 2026-12-01). Pure rules, unit-tested in ustav.test.mjs; the server stores and serves.
// - Four pillars from the crest («Описание герба»): Режим (щит), Знание (ключи), Сила (мечи, грифон), Добродетель (корона, лилии).
// - A person's weekly schedule is their routines that carry a pillar (the existing RRULE subset, recur.mjs): weekday
//   items use BYDAY=MO..FR, weekend items BYDAY=SA,SU, everyday items FREQ=DAILY.
// - Defaults are seeded once per (person, seed_key) from R0's times (05:00 / 05:30 / 06:00 wake, 22:00 lights out,
//   school and work until 15:00) and the bus defaults (meals, maths, David Lloyd). Every seeded row is marked
//   `seed_default` = 'r0' (R0's own words) or 'example' (a default to correct); any edit clears the mark.
// - Names are never hard-coded: the role comes from the person record (kind, parent grant, parent_title) and the
//   age from birth_date.
import { parseRule, occursOn } from "./recur.mjs";

export const PILLARS = ["regime", "knowledge", "strength", "virtue"];
export const PILLAR_META = {
  regime: { ru: "Режим", en: "Order", symbol: "щит", colour: "#6b6359" },
  knowledge: { ru: "Знание", en: "Knowledge", symbol: "ключи", colour: "#3f5675" },
  strength: { ru: "Сила", en: "Strength", symbol: "мечи, грифон", colour: "#4f6233" },
  virtue: { ru: "Добродетель", en: "Virtue", symbol: "корона, лилии", colour: "#7b1e2d" },
};
export const PARENT_TITLES = ["father", "mother"];
export const SEED_SOURCES = ["r0", "example"];
export const DAILY = "FREQ=DAILY", WEEKDAYS = "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** undefined → not given; null → clear; a pillar → itself; anything else → false (refuse). */
export function cleanPillar(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return PILLARS.includes(v) ? v : false;
}

/** An end time must come after the start time; both HH:MM. null clears it. */
export function untilOk(at, until) {
  if (until === null || until === undefined) return true;
  return TIME_RE.test(String(until)) && TIME_RE.test(String(at ?? "")) && until > at;
}

/** father | mother | parent (a parent without a title) | adult | child — from the record, never from a name. */
export function roleOf(person, grants) {
  if (!person) return null;
  if (person.kind === "child") return "child";
  const parent = grants.some((g) => !g.revoked_at && g.relation === "parent" && g.guardian_id === person.id);
  if (!parent) return "adult";
  return PARENT_TITLES.includes(person.parent_title) ? person.parent_title : "parent";
}

export const isParentRole = (role) => role === "father" || role === "mother" || role === "parent";

/** Full years on `date` (YYYY-MM-DD), or null without a birth date. */
export function ageOn(birth, date) {
  if (!birth) return null;
  const b = String(birth instanceof Date ? birth.toISOString().slice(0, 10) : birth);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
  let a = Number(date.slice(0, 4)) - Number(b.slice(0, 4));
  if (date.slice(5) < b.slice(5)) a--;
  return a;
}

/** Minutes of reading by age (an editable default): under 7 → 10, 7–11 → 20, 12+ → 30; unknown age → 20. */
export const readingMinutes = (age) => (age === null || age === undefined ? 20 : age < 7 ? 10 : age < 12 ? 20 : 30);

const plus = (hhmm, min) => { const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + min; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };

/**
 * The default weekly schedule of one person. R0's times (bus 183 §5) are marked 'r0'; everything else is 'example'.
 * @param {"father"|"mother"|"parent"|"adult"|"child"} role
 * @returns {{ seed_key: string, title: string, pillar: string, rrule: string, at_time: string|null, until_time: string|null, seed_default: "r0"|"example" }[]}
 */
export function defaultSchedule(role, age = null) {
  const child = role === "child", parent = isParentRole(role);
  const wake = child ? "06:00" : role === "father" ? "05:00" : role === "mother" ? "05:30" : role === "parent" ? "05:30" : "06:00";
  const wakeFromR0 = child || role === "father" || role === "mother";
  const item = (seed_key, title, pillar, rrule, at_time, until_time, from = "example") => ({ seed_key, title, pillar, rrule, at_time, until_time, seed_default: from });
  const out = [
    item("wake", "Подъём", "regime", DAILY, wake, null, wakeFromR0 ? "r0" : "example"),
    item("wash", child ? "Умыться и заправить кровать" : "Умыться", "regime", DAILY, plus(wake, 5), null),
    item("exercise", "Зарядка", "strength", DAILY, plus(wake, 15), null),
    item("breakfast", "Завтрак", "regime", DAILY, child ? "06:40" : "06:15", null),
  ];
  if (child) {
    out.push(item("ready", "Собраться в школу", "regime", WEEKDAYS, "07:30", null),
      item("school", "Школа", "knowledge", WEEKDAYS, "08:30", "15:00", "r0"),
      item("maths", "Математика", "knowledge", "FREQ=WEEKLY;BYDAY=TU,TH", "16:00", "17:00"));
  } else if (parent) {
    out.push(item("work", "Работа", "regime", WEEKDAYS, "08:30", "15:00", "r0"));
  }
  out.push(
    item("lunch", "Обед", "regime", DAILY, "15:30", null),
    item("gym", "Дэвид Ллойд, Актон — тренировка и бассейн", "strength", "FREQ=WEEKLY;BYDAY=MO,WE,FR", "17:30", "19:00"),
    item("gym_sat", "Дэвид Ллойд, Актон — тренировка, бассейн, отдых", "strength", "FREQ=WEEKLY;BYDAY=SA", "10:00", "12:00"),
    item("dinner", "Ужин вместе", "regime", DAILY, "19:00", null),
    item("good_deed", "Доброе дело дня", "virtue", DAILY, null, null),
    child ? item("reading", `Чтение ${readingMinutes(age)} минут`, "knowledge", DAILY, "20:00", null)
      : item("reading", "Чтение и самообразование", "knowledge", DAILY, "21:00", null),
    item("evening_q", "Вечерний вопрос: что сегодня получилось?", "virtue", DAILY, "21:30", null),
    item("lights_out", "Отбой", "regime", DAILY, "22:00", null, "r0"),
  );
  return out;
}

/** The 7-day mask (Mon..Sun) of a daily/weekly rule; a monthly rule has none (null). */
export function maskOf(rrule) {
  const r = parseRule(rrule);
  if (!r || r.interval !== 1) return null;
  if (r.freq === "DAILY") return "1111111";
  if (r.freq === "WEEKLY") return DAYS.map((_, i) => (r.byday.includes(i) ? "1" : "0")).join("");
  return null;
}

/** weekday (Mon–Fri only) · weekend (Sat/Sun only) · all (every day) · mixed. */
export function dayType(mask) {
  if (!mask) return "mixed";
  if (mask === "1111111") return "all";
  if (!mask.slice(5).includes("1")) return "weekday";
  if (!mask.slice(0, 5).includes("1")) return "weekend";
  return "mixed";
}

/**
 * One person's schedule items on `date` (pillar routines only), with their done state, sorted by time.
 * @param {{ id, title, pillar, rrule, dtstart, at_time, until_time }[]} routines
 * @param {{ routine_id, on_date, done }[]} checks latest state per (routine, day)
 */
export function scheduleOn(routines, checks, date, paused = () => false) {
  if (paused(date)) return [];
  const done = new Set(checks.filter((c) => c.done && c.on_date === date).map((c) => c.routine_id));
  return routines.filter((r) => r.pillar && occursOn(parseRule(r.rrule), r.dtstart, date))
    .map((r) => ({ type: "schedule", id: r.id, title: r.title, pillar: r.pillar, at_time: r.at_time ?? null, until_time: r.until_time ?? null, done: done.has(r.id) }))
    .sort(byTime);
}

export const byTime = (a, b) => (a.at_time ?? "99:99").localeCompare(b.at_time ?? "99:99");

/** Per pillar: { done, total } over the items that carry a pillar. */
export function pillarProgress(items) {
  const out = Object.fromEntries(PILLARS.map((p) => [p, { done: 0, total: 0 }]));
  for (const x of items) if (out[x.pillar]) { out[x.pillar].total++; if (x.done) out[x.pillar].done++; }
  return out;
}

export const GRACE_MIN = 30;
/**
 * Not done 30 minutes after its time («Пропущено сегодня»). Only for today; an item without a time is due by the end
 * of the day, so it is never overdue before the day ends. An item with an end time counts from the end.
 */
export function overdue(item, date, today, hhmm) {
  if (item.done || date !== today) return false;
  const by = item.until_time ?? item.at_time;
  return Boolean(by) && by < "23:30" && plus(by, GRACE_MIN) <= hhmm;
}
