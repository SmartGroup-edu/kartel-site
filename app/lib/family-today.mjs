/**
 * «Сегодня» (bus 171, mockup v5): the page's model, built on the server from what Family OS already returns —
 * /my-tasks, the member's routines, /board, /calendar and /reminders. Nothing here is invented. bus 182 G2: the page
 * hides a block without data (no «Очередь пуста» cards) and has no KPI cards — one summary strip instead. Pure; tested
 * in tests/family-today.test.mjs.
 *
 * Roles: a child (Family OS person kind "child") gets only their own blocks — no «Ждут решения», no «Семья сегодня»,
 * no decisions count. The page does not even fetch the family board for a child, and this model drops those blocks, so
 * the browser never receives them.
 */
import { hasUstav, timeline, progressOf } from "./family-ustav.mjs";

const DONE = new Set(["done", "reviewed"]);
const CHECKABLE = new Set(["accepted", "in_progress"]);

/** Hour of the day (0–23) in the family's time zone. */
export function familyHour(now = new Date(), timeZone = "Europe/London") {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now));
}

/** «18:05» — the time of day in the family's time zone, to compare with a task's «до 18:00» (bus 182 G4). */
export function familyClock(now = new Date(), timeZone = "Europe/London") {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(now);
}

/** «Доброе утро, Анна» — by the time of day. Without a name, no dangling comma; never an email. */
export function greetingAt(lang, name, hour) {
  const n = typeof name === "string" ? name.trim() : "";
  const safe = n && !n.includes("@") ? n : "";
  const part = hour >= 5 && hour < 12 ? 0 : hour >= 12 && hour < 17 ? 1 : hour >= 17 && hour < 23 ? 2 : 3;
  const word = lang === "EN" ? ["Good morning", "Good afternoon", "Good evening", "Good night"][part] : ["Доброе утро", "Добрый день", "Добрый вечер", "Доброй ночи"][part];
  return safe ? `${word}, ${safe}` : word;
}

/** Russian plural: 1 дело, 2 дела, 5 дел. */
export function plural(n, [one, few, many]) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

const nameOf = (p, lang) => (p ? (lang === "EN" ? p.name_en : p.name_ru) : "");

/**
 * My items for today: board tasks (accepted / in progress / done / waiting for parents) and the routines due today.
 * A task is checked off through POST tasks/:id/done (allowed from accepted and in progress); a routine through its
 * check route, both ways. Done tasks cannot be unticked (the board has no undo), so they are shown ticked and inert.
 */
export function myItems({ myBoard, routines }) {
  const items = [];
  for (const x of myBoard?.mine ?? []) {
    items.push({
      key: `t:${x.id}`, type: "task", id: x.id, title: x.title, state: x.state,
      done: DONE.has(x.state), checkable: CHECKABLE.has(x.state) && !x.nudge, nudge: Boolean(x.nudge),
      time: x.due_time ?? null, slot: x.when_slot ?? null, inProgress: x.state === "in_progress", pillar: x.pillar ?? null, until: null,
    });
  }
  const paused = Boolean(routines?.paused_today);
  if (!paused) for (const r of routines?.routines ?? []) {
    if (!r.due_today) continue;
    items.push({
      key: `r:${r.id}`, type: "routine", id: r.id, title: r.title, kind: r.kind,
      done: Boolean(r.done_today), checkable: Boolean(routines?.can?.check), nudge: false, time: r.at_time ?? null, slot: null, inProgress: false,
      pillar: r.pillar ?? null, until: r.until_time ?? null,
    });
  }
  return items;
}

/**
 * bus 182 G4: names as the mockup shows them in lists and chips — the given name («Мира», not «Мира Образцова»). Two
 * people with the same given name keep their full names, so no one is mistaken for another.
 * @param {{ id: string, name: string }[]} list
 * @returns {Map<string, string>}
 */
export function shortNames(list) {
  const first = (s) => String(s ?? "").trim().split(/\s+/)[0] || String(s ?? "");
  const count = new Map();
  for (const x of list) { const f = first(x.name).toLocaleLowerCase(); count.set(f, (count.get(f) ?? 0) + 1); }
  return new Map(list.map((x) => [x.id, (count.get(first(x.name).toLocaleLowerCase()) ?? 0) > 1 ? x.name : first(x.name)]));
}

/** The most urgent open item: what is running, then the earliest time, then board tasks before routines. */
export function mostUrgent(items) {
  const open = items.filter((x) => !x.done);
  if (open.length === 0) return null;
  const rank = (x) => [x.inProgress ? 0 : 1, x.time ?? "99:99", x.type === "task" ? 0 : 1];
  return [...open].sort((a, b) => {
    const [p, q] = [rank(a), rank(b)];
    for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
    return 0;
  })[0];
}

/** What waits for a parent's decision on the board: declined or not accepted tasks, and tomorrow's plan before approval. */
export function waitingDecisions(board, people, lang) {
  if (!board?.can?.approve) return [];
  const byId = new Map((people ?? []).map((p) => [p.id, p]));
  const out = (board.needs_decision ?? []).map((x) => ({ key: `d:${x.id}`, type: "task", title: x.title, who: nameOf(byId.get(x.assignee_id), lang), why: x.why ?? (x.state === "declined" ? "declined" : "not_accepted") }));
  const p = board.plan;
  if (p && p.ready && !p.approved && p.proposed > 0) out.push({ key: `plan:${p.date}`, type: "plan", title: null, who: "", why: "plan", date: p.date, count: p.proposed });
  return out;
}

/**
 * The whole page model.
 * @param {{ lang: "EN" | "RU", me: { id: string, kind: "adult" | "child", name_en: string, name_ru: string } | null, admin: boolean,
 *   people: { id: string, name_en: string, name_ru: string, kind: string }[], myBoard: any, routines: any, board: any, calendar: any,
 *   hour: number, today: string, clock?: string | null }} o  (clock: «HH:MM», familyClock — marks overdue tasks)
 */
export function todayModel({ lang, me, admin, people, myBoard, routines, board, calendar, hour, today, clock = null }) {
  const child = me?.kind === "child";
  const adult = Boolean(me) && !child;
  // bus 182 G4 (mockup «Мои дела»): an open task past its «до HH:MM» today is «просрочено». Decided here, on the
  // server's clock, so the page and the browser agree.
  const own = myItems({ myBoard, routines }).map((x) => ({ ...x, overdue: Boolean(clock && x.type === "task" && !x.done && x.time && x.time < clock) }));
  // bus 183 U2: once the day carries the «Устав» (a pillar on any item), «Мои дела» / a child's «Мой день» is the day's
  // timeline — by time, the current item marked — with the progress per pillar. Without it, the list is as before.
  const ustav = hasUstav(own);
  const items = ustav ? timeline(own, clock) : own;
  const day = calendar?.today ?? myBoard?.today ?? routines?.today ?? today;
  const cal = calendar?.items ?? null;
  const schedule = cal ? cal.filter((i) => i.date === day).map((i) => ({
    key: `${i.kind}:${i.id ?? i.person_id ?? i.date}`, kind: i.kind, time: i.time ?? null,
    title: i.kind === "birthday" ? (lang === "EN" ? i.name_en : i.name_ru) ?? "" : i.title ?? "", age: i.age ?? null,
  })).sort((a, b) => (a.time ?? "").localeCompare(b.time ?? "")) : null;
  const decisions = adult ? waitingDecisions(board, people, lang) : null;
  // Without the board (it did not answer) there is no number to show — not a zero.
  const decisionsCount = adult && board ? (board.can?.approve ? decisions.length : 0) : null;
  const family = adult && board?.members ? board.members.map((m) => ({
    id: m.id, name: nameOf(m, lang), open: Math.max(0, m.total - m.done), done: m.done, total: m.total,
    current: m.current?.title ?? null, routines: m.routines ?? null, me: m.id === me?.id,
  })) : null;
  // bus 182 G2: the greeting and «Привет» use the given name only («Добрый день, Анна», not the full name).
  const meName = me ? nameOf(me, lang) : null;
  const given = meName && !meName.includes("@") ? meName.trim().split(/\s+/)[0] || null : null;
  return {
    child, adult, owner: Boolean(admin), today: day,
    greeting: greetingAt(lang, given, hour), name: given,
    items, newTasks: myBoard?.new?.length ?? 0, paused: Boolean(routines?.paused_today),
    ustav, progress: ustav ? progressOf(items) : null,
    summary: { decisions: decisionsCount },
    // A parent adds a task to today's plan for themselves (POST plan/:date/tasks is parents-only in the service).
    canAdd: adult && Boolean(board?.can?.approve),
    schedule, decisions, family,
  };
}
