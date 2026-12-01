// Family OS Stage 3b (bus 79): council agenda, goal weeks, calendar items and the ICS feed. Pure,
// unit-tested in stage3b.test.mjs. Nothing here reads a clock, a database or decrypts anything.
import { parseRule, occursOn, addDays } from "./recur.mjs";
import { rotationAssignee, pausedOn } from "./engine.mjs";

const weekday = (d) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday … 6 = Sunday
export const COUNCIL_TIME = "19:00";
export const COUNCIL_END = "21:00";

/**
 * Council state for the chip (bus 80 #1) at local date `today` and time `hhmm`:
 *   "upcoming" (days > 0) → "today" (before 19:00) → "live" (19:00–21:00) → "held" | "missed".
 * «Прошёл» can be set only from the start time: canMarkHeld is false before 19:00 on that Sunday.
 */
export function councilStatus(date, today, hhmm, held) {
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400_000);
  const started = days < 0 || (days === 0 && hhmm >= COUNCIL_TIME);
  if (held) return { status: "held", days, canMarkHeld: true };
  if (days > 0) return { status: "upcoming", days, canMarkHeld: false };
  if (days === 0 && hhmm < COUNCIL_TIME) return { status: "today", days, canMarkHeld: false };
  if (days === 0 && hhmm < COUNCIL_END) return { status: "live", days, canMarkHeld: true };
  return { status: "missed", days, canMarkHeld: started };
}

/** The council date for a given day: that day if it is a Sunday, else the next Sunday. */
export const councilDate = (today) => addDays(today, (6 - weekday(today) + 7) % 7);
/** Monday of the week a date falls in (goal check-ins are weekly). */
export const weekStart = (d) => addDays(d, -weekday(d));

/**
 * The week before a council, in aggregate only (plan §3.6, bus 77: «done/not done in aggregate, no
 * per-child shaming»). Counts scheduled vs done across the whole family; no names, no per-person rows.
 * Days after `today` are not counted (the week may not be over yet). Paused days are not scheduled.
 */
export function buildAgenda(meetingDate, today, { routines, rotations = [], checks, rotationChecks = [], pauses = [], prevTasks = [] }) {
  const from = addDays(meetingDate, -6), to = meetingDate < today ? meetingDate : today;
  const doneR = new Set(checks.filter((c) => c.done).map((c) => `${c.routine_id}|${c.on_date}`));
  const doneX = new Set(rotationChecks.filter((c) => c.done).map((c) => `${c.rotation_id}|${c.on_date}`));
  let scheduled = 0, done = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const r of routines) {
      if (!occursOn(parseRule(r.rrule), r.dtstart, d) || pausedOn(pauses, r.person_id, d)) continue;
      scheduled++; if (doneR.has(`${r.id}|${d}`)) done++;
    }
    for (const x of rotations) {
      const who = rotationAssignee(x, d);
      if (!who || pausedOn(pauses, who, d)) continue;
      scheduled++; if (doneX.has(`${x.id}|${d}`)) done++;
    }
  }
  const tasksDone = prevTasks.filter((t) => t.done_at).length;
  return { from, to, items: { scheduled, done }, tasks: { done: tasksDone, open: prevTasks.length - tasksDone } };
}

/**
 * Calendar items in [from, to] for one viewer: council Sundays, family events, and birthdays of people
 * whose birth date this viewer may see (the caller filters `birthdayPeople` with canSeeBirthday).
 */
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** Does a birthday (MM-DD) fall on date d? 29 February is kept on 28 February in other years. */
export const birthdayOn = (md, d) => md === d.slice(5) || (md === "02-29" && d.slice(5) === "02-28" && !leap(Number(d.slice(0, 4))));
/** Next date (≥ today) of a birthday — the ICS start, so the feed never carries a birth year. */
export function nextBirthday(md, today) {
  for (let i = 0; i < 400; i++) { const d = addDays(today, i); if (birthdayOn(md, d)) return d; }
  return null;
}

export function calendarItems(from, to, { events, birthdayPeople, nameOf }) {
  const out = [];
  // Only the next council is listed (bus 80 #3): the weekly rhythm is shown once, pinned, by the page.
  const next = councilDate(from);
  if (next <= to) out.push({ date: next, time: COUNCIL_TIME, kind: "council" });
  // birthdayPeople: [{ id, md: "MM-DD", year: number | null }] — year only for viewers with the full
  // birth-date right; without it, nothing here can produce or leak the year (bus 81).
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const p of birthdayPeople) if (birthdayOn(p.md, d) && (!p.year || p.year <= Number(d.slice(0, 4))))
      out.push({ date: d, time: null, kind: "birthday", person_id: p.id, name: nameOf(p), ...(p.year ? { age: Number(d.slice(0, 4)) - p.year } : {}) });
  }
  for (const e of events) if (e.on_date >= from && e.on_date <= to) out.push({ date: e.on_date, time: e.at_time ?? null, kind: "event", id: e.id, title: e.title });
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99"));
}

// ---- ICS (RFC 5545) ------------------------------------------------------------------------------
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (d) => d.replaceAll("-", "");
const hm = (t) => `${t.replace(":", "")}00`;
/** Europe/London with its standard rules (BST from the last Sunday of March 01:00 UTC to the last Sunday of October). */
export const VTIMEZONE_LONDON = [
  "BEGIN:VTIMEZONE", "TZID:Europe/London",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0000", "TZOFFSETTO:+0100", "TZNAME:BST", "DTSTART:19810329T010000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0000", "TZNAME:GMT", "DTSTART:19961027T020000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];
/** Fold lines at 75 octets (RFC 5545 §3.1), never splitting a UTF-8 character. */
export function fold(line) {
  const out = []; let cur = "", n = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; n = 0; }
    cur += ch; n += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** The first date ≥ dtstart on which a rule fires (RFC 5545: DTSTART must be an occurrence, else clients add it as one). */
export function firstOccurrence(rule, dtstart, horizon = 400) {
  for (let i = 0; i < horizon; i++) { const d = addDays(dtstart, i); if (occursOn(rule, dtstart, d)) return d; }
  return null;
}

/**
 * One person's feed: their routines (as RRULEs), their rotation turns (next 30 days, single events),
 * the weekly council, family events and the birthdays they may see. Times are Europe/London wall time.
 * bus 183 U4: a schedule item («Устав дня», a routine with a pillar) carries its end time (DTEND), its pillar
 * (CATEGORIES) and, for the person's paused days («День без ритма»), EXDATEs; `tasks` are the person's own tasks of
 * approved plans (already filtered and decrypted by the caller), as single events.
 */
export function buildIcs({ today, stamp, calName, routines, rotations, personId, events, birthdayPeople, nameOf, labels, tasks = [], pausedDates = [] }) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KARTEL//Family OS//RU", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(calName)}`, "X-WR-TIMEZONE:Europe/London",
    // A hint to clients that honour it (Apple, Outlook). Google ignores it and refreshes subscribed feeds on its own
    // schedule (every few hours); the instant reminders are the screen notifications (U3).
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H", ...VTIMEZONE_LONDON];
  const ev = (uid, start, time, summary, extra = [], { until = null, minutes = 30 } = {}) => {
    L.push("BEGIN:VEVENT", `UID:${uid}@family.kartel.org.uk`, `DTSTAMP:${stamp}`);
    if (time) L.push(`DTSTART;TZID=Europe/London:${ymd(start)}T${hm(time)}`, until && until > time ? `DTEND;TZID=Europe/London:${ymd(start)}T${hm(until)}` : `DURATION:PT${minutes}M`);
    else L.push(`DTSTART;VALUE=DATE:${ymd(start)}`, `DTEND;VALUE=DATE:${ymd(addDays(start, 1))}`);
    L.push(`SUMMARY:${esc(summary)}`, ...extra, "END:VEVENT");
  };
  const pillarOf = (p) => (p && labels.pillars?.[p]) || null;
  for (const r of routines) {
    const rule = parseRule(r.rrule), first = rule ? firstOccurrence(rule, r.dtstart) : r.dtstart;
    if (!first) continue;
    const p = pillarOf(r.pillar), training = r.pillar === "strength" && Boolean(r.until_time);
    const ex = rule ? pausedDates.filter((d) => d >= first && occursOn(rule, r.dtstart, d))
      .map((d) => (r.at_time ? `EXDATE;TZID=Europe/London:${ymd(d)}T${hm(r.at_time)}` : `EXDATE;VALUE=DATE:${ymd(d)}`)) : [];
    const info = p ? [`CATEGORIES:${esc(p)}`, `DESCRIPTION:${esc([labels.ustav, p, training ? labels.training : null].filter(Boolean).join(" · "))}`] : [];
    ev(`routine-${r.id}`, first, r.at_time, r.title, [`RRULE:${r.rrule}`, ...ex, ...info], { until: r.until_time ?? null });
  }
  for (const x of rotations) for (let i = 0; i <= 30; i++) { const d = addDays(today, i); if (rotationAssignee(x, d) === personId) ev(`rotation-${x.id}-${ymd(d)}`, d, x.at_time, x.title); }
  ev("council", councilDate(today), COUNCIL_TIME, labels.council, ["RRULE:FREQ=WEEKLY;BYDAY=SU"]);
  for (const e of events) ev(`event-${e.id}`, e.on_date, e.at_time, e.title);
  // Birthdays start on their next date, never on the birth date: the feed carries no birth year (bus 81).
  for (const p of birthdayPeople) { const d = nextBirthday(p.md, today); if (d) ev(`birthday-${p.id}`, d, null, `${labels.birthday}: ${nameOf(p)}`, ["RRULE:FREQ=YEARLY"]); }
  // The approved plan: the person's own tasks, one event each. A task without a time is a whole-day item («после школы»).
  for (const t of tasks) {
    const p = pillarOf(t.pillar);
    const desc = [labels.plan, p, !t.due_time && t.when_slot ? labels.slots?.[t.when_slot] : null, t.done ? labels.done : null].filter(Boolean).join(" · ");
    ev(`task-${t.id}`, t.plan_date, t.due_time ?? null, t.title, [...(p ? [`CATEGORIES:${esc(p)}`] : []), `DESCRIPTION:${esc(desc)}`], { minutes: t.estimate_min ?? 30 });
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
