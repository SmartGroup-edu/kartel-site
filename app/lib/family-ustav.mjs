/**
 * bus 183 U2 «Устав дня» in the cabinet (mockup bus/assets/2026-12-01-ustav-dnya-APPROVED.html, R0 01.12). Pure;
 * tested in tests/ustav-cabinet-183.test.mjs. The service (family-os/ustav.mjs, U1) owns the rules and the data; this
 * module only shapes what it serves for the screens:
 *  - «Мой день» — the day as a timeline with the pillar marks and the progress per pillar (merged into «Сегодня» for an
 *    adult; a child's «Мой день» keeps its own page);
 *  - «Контроль дня» — people × pillars in percent, «Пропущено сегодня» (parents);
 *  - «Распорядок недели» — a grid of times × people, weekday or weekend;
 *  - «Обзор недели» — totals per pillar per person, plus streaks.
 * Names are never hard-coded: every name comes from the person records the service sends.
 */

/** The four pillars of the crest («Описание герба»), in the crest's order. */
/** @type {("regime" | "knowledge" | "strength" | "virtue")[]} */
export const PILLARS = ["regime", "knowledge", "strength", "virtue"];

/** @type {Record<"RU" | "EN", Record<string, string>>} */
export const PILLAR_NAMES = {
  RU: { regime: "Режим", knowledge: "Знание", strength: "Сила", virtue: "Добродетель" },
  EN: { regime: "Order", knowledge: "Knowledge", strength: "Strength", virtue: "Virtue" },
};
/** The mockup's tiles on a phone are narrow: «Добро» stands for «Добродетель» there (the full name is the label). */
/** @type {Record<"RU" | "EN", Record<string, string>>} */
export const PILLAR_SHORT = {
  RU: { regime: "Режим", knowledge: "Знание", strength: "Сила", virtue: "Добро" },
  EN: { regime: "Order", knowledge: "Knowl.", strength: "Strength", virtue: "Virtue" },
};

/** The colour mark of a pillar (a CSS token per theme, app/globals.css); an item without a pillar gets the neutral one. */
export const pillarVar = (p) => (PILLARS.includes(p) ? `var(--ustav-${p})` : "var(--ustav-none)");

/** Per pillar { done, total } over the items that carry a pillar (the same rule as the service's pillarProgress). */
export function progressOf(items) {
  const out = Object.fromEntries(PILLARS.map((p) => [p, { done: 0, total: 0 }]));
  for (const x of items ?? []) if (out[x.pillar]) { out[x.pillar].total++; if (x.done) out[x.pillar].done++; }
  return out;
}

/** Whole percent, or null when there is nothing to count. */
export const pct = (c) => (c && c.total > 0 ? Math.round((c.done * 100) / c.total) : null);

/** The day in percent: the mean of the pillars that have items (the mockup's «День» column); null without any. */
export function dayPct(progress) {
  const xs = PILLARS.map((p) => pct(progress?.[p])).filter((x) => x !== null);
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

/** The pill tone of a day's percent: ≥ 75 in order, ≥ 50 attention, below that behind (the mockup's thresholds). */
export const tone = (p) => (p === null ? null : p >= 75 ? "ok" : p >= 50 ? "warn" : "bad");

/** Does the day have anything of the «Устав» in it? */
export const hasUstav = (items) => (items ?? []).some((x) => PILLARS.includes(x.pillar));

/**
 * Timeline order: by time, untimed items last (a good deed is due by the evening), the input order kept otherwise.
 * `now` marks the item the day is at (the latest one whose time has come, while the next one's has not) — today only.
 * @template {{ time?: string | null }} T @param {T[]} items @param {string | null} clock HH:MM, or null for another day
 * @returns {(T & { now: boolean })[]}
 */
export function timeline(items, clock) {
  const sorted = (items ?? []).map((x, i) => [x, i]).sort(([a, i], [b, j]) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99") || i - j).map(([x]) => x);
  let at = -1;
  if (clock) sorted.forEach((x, i) => { if (x.time && x.time <= clock) at = i; });
  return sorted.map((x, i) => ({ ...x, now: i === at }));
}

/**
 * «Контроль дня» rows from GET /ustav/day (a parent gets every member): per person the pillar cells, the day's percent
 * and what is overdue («Пропущено сегодня»).
 * @param {{ people: { id: string, name_ru: string, name_en: string, kind: string, items: any[], progress: Record<string, { done: number, total: number }> }[] } | null} day
 * @param {Map<string, string>} names display names (given names, shortNames)
 */
export function controlRows(day, names) {
  return (day?.people ?? []).map((p) => {
    const cells = PILLARS.map((pillar) => ({ pillar, ...p.progress?.[pillar] ?? { done: 0, total: 0 }, pct: pct(p.progress?.[pillar]) }));
    const missed = (p.items ?? []).filter((x) => x.overdue);
    const d = dayPct(p.progress);
    return { id: p.id, name: names.get(p.id) ?? p.name_ru, kind: p.kind, cells, day: d, tone: tone(d), missed: missed.map((x) => x.title), empty: !hasUstav(p.items) };
  });
}

/** «Пропущено сегодня»: every overdue item of the family, earliest first. */
export function missedToday(day, names) {
  const out = [];
  for (const p of day?.people ?? []) for (const x of p.items ?? []) if (x.overdue) out.push({ key: `${p.id}:${x.type}:${x.id}`, person_id: p.id, name: names.get(p.id) ?? p.name_ru, title: x.title, pillar: x.pillar ?? null, time: x.until_time ?? x.at_time ?? null });
  return out.sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));
}

const DAY_RULE = { weekday: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", weekend: "FREQ=WEEKLY;BYDAY=SA,SU", all: "FREQ=DAILY" };
/** The rule a new or edited item gets from the editor's «Дни» choice (the service's existing RRULE subset). */
export const ruleFor = (days) => DAY_RULE[days] ?? null;
/** The editor's «Дни» choice for an item, from its 7-day mask; a rule the three choices cannot say stays «как есть». */
export function daysOf(mask) {
  if (mask === "1111111") return "all";
  if (mask === "1111100") return "weekday";
  if (mask === "0000011") return "weekend";
  return "custom";
}

/** «08:30–15:00» or «06:00»; an untimed item is «—» (the editor's last row). */
export const timeLabel = (x) => (x.at_time ? (x.until_time ? `${x.at_time}–${x.until_time}` : x.at_time) : "—");

/**
 * «Распорядок недели»: rows of times × columns of people, for weekday or weekend (GET /people/:id/schedule per column).
 * An item that only runs on some of the days (maths on Tue/Thu) is in the row of its time like any other; the cell
 * says on which days. Untimed items sit in the last row.
 * @param {{ id: string, items: { id: string, at_time: string | null, until_time: string | null, mask: string | null }[] }[]} columns
 * @returns {{ time: string, cells: any[][] }[]}
 */
export function scheduleGrid(columns) {
  const keys = new Set();
  for (const c of columns) for (const x of c.items) keys.add(timeLabel(x));
  const order = [...keys].sort((a, b) => (a === "—" ? 1 : b === "—" ? -1 : a.localeCompare(b)));
  return order.map((time) => ({ time, cells: columns.map((c) => c.items.filter((x) => timeLabel(x) === time)) }));
}

const DAY_SHORT = { RU: ["пн", "вт", "ср", "чт", "пт", "сб", "вс"], EN: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] };
/** «вт/чт» for an item that runs on some days of the shown part of the week only; "" when it runs on all of them. */
export function someDays(mask, part, lang) {
  if (!mask) return "";
  const idx = part === "weekend" ? [5, 6] : [0, 1, 2, 3, 4];
  const on = idx.filter((i) => mask[i] === "1");
  return on.length === idx.length || on.length === 0 ? "" : on.map((i) => DAY_SHORT[lang === "EN" ? "EN" : "RU"][i]).join("/");
}

/**
 * «Обзор недели» → «Устав недели»: per person, totals per pillar over the week's days (GET /ustav/day for each day,
 * Monday to today), and the streak — full days in a row up to today (today counts once it is full; until then the
 * streak runs to yesterday). A day with no «Устав» items neither counts nor breaks it.
 * bus 86 / ICO Children's Code: a child never carries a streak (a streak is a named nudge). For a child the row says
 * how many of the week's days were full instead — a count, not a chain.
 * @param {({ date: string, people: any[] } | null)[]} days one answer per day, oldest first; null = it did not answer
 * @param {Map<string, string>} names
 */
export function weekUstav(days, names) {
  const byPerson = new Map();
  for (const d of days) for (const p of d?.people ?? []) {
    if (!byPerson.has(p.id)) byPerson.set(p.id, { id: p.id, kind: p.kind, name: names.get(p.id) ?? p.name_ru, totals: Object.fromEntries(PILLARS.map((x) => [x, { done: 0, total: 0 }])), days: [] });
    const row = byPerson.get(p.id);
    let done = 0, total = 0;
    for (const x of PILLARS) { const c = p.progress?.[x] ?? { done: 0, total: 0 }; row.totals[x].done += c.done; row.totals[x].total += c.total; done += c.done; total += c.total; }
    row.days.push({ date: d.date, done, total });
  }
  return [...byPerson.values()].filter((r) => r.days.some((x) => x.total > 0)).map((r) => {
    const counted = r.days.filter((x) => x.total > 0), full = counted.filter((x) => x.done === x.total).length;
    let streak = 0;
    const rev = [...counted].reverse();
    for (let i = 0; i < rev.length; i++) {
      const x = rev[i], isLast = i === 0 && x.date === days.at(-1)?.date;
      if (x.done === x.total) streak++;
      else if (isLast) continue; // today is still open: count from yesterday
      else break;
    }
    const all = PILLARS.reduce((a, x) => ({ done: a.done + r.totals[x].done, total: a.total + r.totals[x].total }), { done: 0, total: 0 });
    return { id: r.id, name: r.name, kind: r.kind, totals: r.totals, pct: pct(all), full, of: counted.length, streak: r.kind === "child" ? null : streak };
  });
}
