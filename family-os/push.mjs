// bus 183 U3 «Устав дня» — screen notifications (Web Push). Pure planning, unit-tested in push.test.mjs; runner.mjs and
// server.mjs add the database and the push services (webpush.mjs).
//
// Triggers (family-local time, Europe/London; the runner ticks every 5 minutes, a due time fires within 10 minutes):
//   wake      — at the person's wake-up item: «Доброе утро! Подъём», how many items today and the first one;
//   soon      — 15 minutes before each of the person's timed items (schedule + their own approved tasks), not done yet;
//   plan      — «План на завтра утверждён» once the day is published to them (plan_publication.notified_at, U1);
//   unticked  — 21:00: what is still not ticked today (items due by 21:00, or with no time);
//   approve   — 20:30, parents only: tomorrow's plan still waits for approval;
//   remind    — a parent's «Напомнить» on «Контроль дня»: the person's own overdue items (server route);
//   test      — the person's own «Прислать проверочное» (server route).
// Quiet hours: 22:00 until the person's wake time (their «Подъём» item that day; 07:00 without one). Nothing is sent in
// them, «Напомнить» included; only the person's own test message ignores them.
// Privacy: a message goes to ONE person and carries only that person's own items. The only other person it may name is
// the approving parent, by role («Мама» / «Папа»), never by name. A guest has no person record, so no subscription.
import { randomUUID } from "node:crypto";
import { localParts, isDue, inQuiet, pausedOn } from "./engine.mjs";
import { scheduleOn, byTime, overdue, PILLAR_META } from "./ustav.mjs";
import { participants } from "./board.mjs";
import { addDays } from "./recur.mjs";
import { newDataKey, unwrapDataKey, seal, open } from "./crypto.mjs";
import { sendPush, endpointHash } from "./webpush.mjs";
import { notify } from "./notify.mjs";

export const QUIET_START = "22:00", DEFAULT_WAKE = "07:00", SOON_MIN = 15, APPROVE_REMIND = "20:30", UNTICKED_AT = "21:00";
export const MAX_DEVICES = 10;         // active subscriptions per person
export const FAIL_LIMIT = 5;           // consecutive failures before a subscription is dropped
export const PLAN_FRESH_H = 12;        // a publication older than this is not announced any more
const LIVE = ["approved", "accepted", "in_progress", "done", "reviewed"];
const MAX_TITLE = 80;

const mins = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const cut = (s) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > MAX_TITLE ? `${t.slice(0, MAX_TITLE - 1)}…` : t; };
const isWake = (r) => r.seed_key === "wake" || /^(подъём|подъем|wake)/i.test(String(r.title ?? ""));

/** The person's wake-up item on `date` (their «Подъём»), or null. */
export function wakeOf(routines, date, paused = () => false) {
  if (paused(date)) return null;
  const on = scheduleOn(routines.filter(isWake), [], date);
  return on.find((x) => x.at_time) ?? null;
}

/** Quiet hours for one person at `hhmm`: 22:00 until their wake time that day (07:00 without a wake item). */
export const quietFor = (hhmm, wake) => inQuiet(hhmm, QUIET_START, wake?.at_time && wake.at_time < QUIET_START ? wake.at_time : DEFAULT_WAKE);

/**
 * One person's items on `date`: their pillar schedule (with ticks) and their own live tasks (titles already opened).
 * @param {{ routines, checks, tasks, pauses }} d tasks: [{ id, title, pillar, due_time, state, assignee_id, co_ids }]
 */
export function itemsOf(pid, date, { routines, checks, tasks, pauses }) {
  const paused = (x) => pausedOn(pauses, pid, x);
  if (paused(date)) return [];
  const wakeIds = new Set(routines.filter(isWake).map((r) => r.id));
  const sched = scheduleOn(routines, checks, date).map((x) => ({ ...x, wake: wakeIds.has(x.id) }));
  const own = tasks.filter((t) => t.plan_date === date && LIVE.includes(t.state) && participants(t).includes(pid))
    .map((t) => ({ type: "task", id: t.id, title: t.title, pillar: t.pillar ?? null, at_time: t.due_time ?? null, until_time: null, done: t.state === "done" || t.state === "reviewed", wake: false }));
  return [...sched, ...own].sort(byTime);
}

const T = {
  ru: {
    wake: "Доброе утро! Подъём", today: (n, first) => (n ? `Сегодня ${n} ${plural(n, ["дело", "дела", "дел"])}.${first ? ` Первое — ${first}.` : ""}` : "Хорошего дня."),
    soon: (t) => `Через 15 минут — ${t}`,
    planTomorrow: "План на завтра утверждён", planToday: "План на сегодня утверждён",
    by: { mother: "Мама утвердила план.", father: "Папа утвердил план.", parent: "План утверждён.", auto: "План утверждён автоматически." },
    lights: (t) => ` Отбой в ${t}.`,
    unticked: (n) => `Не отмечено: ${n}`, more: (n) => ` и ещё ${n}`,
    approve: "План на завтра ждёт утверждения", approveBody: (by) => `Утвердите до ${by} — «Устав дня» → «Контроль дня».`,
    remind: { mother: "Мама напоминает", father: "Папа напоминает", parent: "Напоминание" }, remindBody: (list) => `Не отмечено: ${list}`,
    test: "Уведомления включены", testBody: "Так будут приходить напоминания «Устава дня».",
  },
  en: {
    wake: "Good morning! Time to get up", today: (n, first) => (n ? `${n} ${n === 1 ? "item" : "items"} today.${first ? ` First: ${first}.` : ""}` : "Have a good day."),
    soon: (t) => `In 15 minutes — ${t}`,
    planTomorrow: "Tomorrow's plan is approved", planToday: "Today's plan is approved",
    by: { mother: "Mum approved the plan.", father: "Dad approved the plan.", parent: "The plan is approved.", auto: "The plan was approved automatically." },
    lights: (t) => ` Lights out at ${t}.`,
    unticked: (n) => `Not ticked yet: ${n}`, more: (n) => ` and ${n} more`,
    approve: "Tomorrow's plan is waiting for approval", approveBody: (by) => `Approve by ${by} — «Daily Charter» → «Day control».`,
    remind: { mother: "A reminder from Mum", father: "A reminder from Dad", parent: "A reminder" }, remindBody: (list) => `Not ticked yet: ${list}`,
    test: "Notifications are on", testBody: "This is how «Daily Charter» reminders will look.",
  },
};
function plural(n, [one, few, many]) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; }
const langOf = (l) => (l === "en" ? "en" : "ru");
const home = (lang) => `/${lang}/family/os`;
const pillarName = (p, lang) => (p && PILLAR_META[p] ? PILLAR_META[p][lang] : null);
const listOf = (items, lang) => { const t = T[lang], names = items.slice(0, 3).map((x) => cut(x.title)); return names.join(", ") + (items.length > 3 ? t.more(items.length - 3) : ""); };

/** Messages, one per kind. `tag` lets a newer message of the same kind replace the older one on the screen. */
export const msg = {
  wake(items, lang, date) {
    const rest = items.filter((x) => !x.wake), first = rest.find((x) => !x.done);
    return { kind: "wake", title: T[lang].wake, body: T[lang].today(rest.length, first ? cut(first.title) : null), url: home(lang), tag: `wake-${date}` };
  },
  soon(item, lang) {
    const when = item.until_time ? `${item.at_time}–${item.until_time}` : item.at_time, p = pillarName(item.pillar, lang);
    return { kind: "soon", title: T[lang].soon(cut(item.title)), body: p ? `${when} · ${p}` : when, url: home(lang), tag: `soon-${item.id}` };
  },
  plan({ date, today, by, lights }, lang) {
    const t = T[lang];
    return { kind: "plan", title: date > today ? t.planTomorrow : t.planToday, body: t.by[by] + (lights ? t.lights(lights) : ""), url: home(lang), tag: `plan-${date}` };
  },
  unticked(open, lang, date) { return { kind: "unticked", title: T[lang].unticked(open.length), body: listOf(open, lang), url: home(lang), tag: `unticked-${date}` }; },
  approve(lang, date, by = "21:00") { return { kind: "approve", title: T[lang].approve, body: T[lang].approveBody(by), url: `${home(lang)}/ustav`, tag: `approve-${date}` }; },
  remind(open, lang, from) { return { kind: "remind", title: T[lang].remind[from] ?? T[lang].remind.parent, body: T[lang].remindBody(listOf(open, lang)), url: home(lang), tag: "remind" }; },
  test(lang) { return { kind: "test", title: T[lang].test, body: T[lang].testBody, url: home(lang), tag: "test" }; },
};

/** Who approved, as a role only: mother | father | parent | auto. */
export function approverRole(approvedBy, people) {
  if (approvedBy === "auto") return "auto";
  const p = people.find((x) => x.email === approvedBy);
  return p?.parent_title === "mother" || p?.parent_title === "father" ? p.parent_title : "parent";
}

/**
 * The runner's plan for one tick: the timed messages (wake, soon, unticked, approve) and the pending «план утверждён».
 * Only people with at least one active subscription are planned for. Each entry has an idempotency key per person.
 * @param {Date} now
 * @param {{ people, isParent: (p) => boolean, subscribers: Set<string>, lang: (pid) => string, routinesOf: (pid) => any[],
 *   checks: any[], tasks: any[], pauses: any[], ledger: Set<string>, tomorrowApproved: boolean,
 *   publications: { plan_date: string, person_id: string, approved_by: string, at: Date|string }[] }} c
 */
export function planPushes(now, c) {
  const { date, hhmm } = localParts(now), out = [];
  const tomorrow = addDays(date, 1);
  for (const p of c.people) {
    if (!c.subscribers.has(p.id)) continue;
    const lang = langOf(c.lang(p.id)), routines = c.routinesOf(p.id), paused = (d) => pausedOn(c.pauses, p.id, d);
    const wake = wakeOf(routines, date, paused);
    if (quietFor(hhmm, wake)) continue;
    const items = itemsOf(p.id, date, { routines, checks: c.checks, tasks: c.tasks, pauses: c.pauses });
    const add = (key, message) => { if (!c.ledger.has(`${p.id}|${key}`)) out.push({ person_id: p.id, key, message }); };
    const wakeNow = Boolean(wake && isDue(wake.at_time, hhmm));
    if (wakeNow) add(`wake:${date}`, msg.wake(items, lang, date));
    for (const x of items) {
      if (x.wake || x.done || !x.at_time || mins(x.at_time) < SOON_MIN) continue;
      const fire = mins(x.at_time) - SOON_MIN;
      // the wake message already names the first item: nothing «через 15 минут» inside the wake window
      if (wake && fire < mins(wake.at_time) + 10) continue;
      if (isDue(hm(fire), hhmm)) add(`soon:${x.id}:${date}`, msg.soon(x, lang));
    }
    if (isDue(UNTICKED_AT, hhmm)) {
      const open = items.filter((x) => !x.done && !x.wake && (!x.at_time || x.at_time <= UNTICKED_AT));
      if (open.length) add(`unticked:${date}`, msg.unticked(open, lang, date));
    }
    if (isDue(APPROVE_REMIND, hhmm) && c.isParent(p) && !c.tomorrowApproved) add(`approve:${tomorrow}`, msg.approve(lang, tomorrow));
    for (const pub of c.publications) {
      if (pub.person_id !== p.id || pub.approved_by === p.email) continue; // the approving parent knows
      if (now.getTime() - new Date(pub.at).getTime() > PLAN_FRESH_H * 3600_000) continue;
      const lights = itemsOf(p.id, pub.plan_date, { routines, checks: [], tasks: [], pauses: c.pauses }).find((x) => /^(отбой|lights out)/i.test(x.title))?.at_time ?? null;
      out.push({ person_id: p.id, key: `plan:${pub.plan_date}`, publication: pub.plan_date,
        message: msg.plan({ date: pub.plan_date, today: date, by: approverRole(pub.approved_by, c.people), lights }, lang) });
    }
  }
  return out;
}

/** The person's own overdue items now («Пропущено сегодня»), for a parent's «Напомнить». */
export function overdueOf(pid, now, d) {
  const { date, hhmm } = localParts(now);
  return itemsOf(pid, date, d).filter((x) => !x.wake && overdue(x, date, date, hhmm));
}

// ---- subscriptions: sealed at rest (endpoint + keys are a capability), found by the endpoint's SHA-256
export function sealSub(kek, id, sub) {
  const { dek, wrapped } = newDataKey(kek, "push", id);
  try { return { wrapped_key: wrapped, sub_ct: seal(dek, Buffer.from(JSON.stringify(sub)), `push:${id}`) }; } finally { dek.fill(0); }
}
export function openSub(kek, row) {
  const k = unwrapDataKey(kek, row.wrapped_key, "push", row.id);
  try { return JSON.parse(open(k, row.sub_ct, `push:${row.id}`).toString("utf8")); } finally { k.fill(0); }
}
/** A coarse device label from the user agent, for «Устройства» — never the user agent itself. */
export function deviceOf(ua = "") {
  const s = String(ua);
  return /iPhone|iPad|iPod/.test(s) ? "ios" : /Android/.test(s) ? "android" : /Macintosh/.test(s) ? "mac" : /Windows/.test(s) ? "windows" : /Linux|CrOS/.test(s) ? "linux" : "other";
}

/** Store (or move to this person) one browser subscription. Returns { id } or { error }. */
export async function subscribe(store, kek, personId, sub, device) {
  const hash = endpointHash(sub.endpoint), existing = await store.pushSubByHash(hash);
  if (!existing && (await store.listPushSubs(personId)).length >= MAX_DEVICES) return { error: "too_many_devices" };
  const id = existing?.id ?? randomUUID();
  await store.upsertPushSub({ id, person_id: personId, endpoint_hash: hash, device, ...sealSub(kek, id, sub) });
  return { id, moved: Boolean(existing && existing.person_id !== personId) };
}

/**
 * Deliver one message to every active device of one person. Never throws; logs counts only.
 * @returns {Promise<{ devices: number, ok: number, gone: number, retry: number, error: number }>}
 */
export async function deliver(store, kek, push, personId, message, { urgency = null } = {}) {
  const out = { devices: 0, ok: 0, gone: 0, retry: 0, error: 0 };
  if (!push) return out;
  for (const row of await store.listPushSubs(personId)) {
    out.devices++;
    // An unreadable row is skipped, never revoked: a wrong master key must not wipe every subscription.
    let sub; try { sub = openSub(kek, row); } catch { out.error++; console.error("[push] subscription unreadable"); continue; }
    const r = await sendPush(sub, message, { vapid: push.vapid, subject: push.subject, fetchImpl: push.fetchImpl, ttl: message.kind === "soon" ? 900 : 3600,
      urgency: urgency ?? (message.kind === "test" || message.kind === "remind" ? "high" : "normal") });
    out[r]++;
    try {
      if (r === "ok") await store.pushOk(row.id);
      else if (r === "gone") await store.revokePushSub(row.id, "gone");
      else if (r === "error" && (await store.pushFail(row.id)) >= FAIL_LIMIT) await store.revokePushSub(row.id, "failing");
    } catch { console.error("[push] subscription update failed"); }
  }
  return out;
}

const openTask = (kek, t) => { if (!t.title_ct) return ""; const k = unwrapDataKey(kek, t.wrapped_key, "task", t.id); try { return open(k, t.title_ct, `task:${t.id}`).toString("utf8"); } finally { k.fill(0); } };

/**
 * One tick: plan and deliver. The runner calls it every 5 minutes (owner connection: it uses the push_sent ledger);
 * the API calls it with `only: "plan"` right after an approval, so «План утверждён» arrives at once (no ledger there —
 * the claim is plan_publication.notified_at, which kfo_app may set). Returns counts only.
 * @param {{ vapid, subject, fetchImpl? } | null} push null → push is off (no VAPID key on this host)
 */
export async function pushTick(now, store, kek, push, { only = null } = {}) {
  const out = { due: 0, ok: 0, none: 0, retry: 0, failed: 0 };
  if (!push) return { ...out, off: true };
  const subscribers = new Set(await store.pushSubscribers());
  if (!subscribers.size) return out;
  const { date } = localParts(now), tomorrow = addDays(date, 1);
  const [people, grants, pauses, tasks, approval, publications, ledger] = await Promise.all([store.listPeople(), store.listGrants(), store.allPauses(), store.boardTasks(date, date),
    store.planApproval(tomorrow), store.pendingPublications(date, tomorrow), only ? [] : store.pushLedger(addDays(date, -1))]);
  const routines = new Map(), langs = new Map();
  for (const pid of subscribers) { routines.set(pid, (await store.listRoutines(pid)).filter((r) => r.pillar)); langs.set(pid, (await store.getPrefs(pid))?.lang ?? "ru"); }
  const ids = [...routines.values()].flat().map((r) => r.id);
  const mine = tasks.filter((t) => participants(t).some((x) => subscribers.has(x))).map((t) => ({ ...t, title: openTask(kek, t) }));
  const ctx = { ...notifyCtx(store, kek, push), quiet: async () => false };
  const plan = planPushes(now, { people, isParent: (p) => grants.some((g) => !g.revoked_at && g.relation === "parent" && g.guardian_id === p.id), subscribers,
    lang: (pid) => langs.get(pid), routinesOf: (pid) => routines.get(pid) ?? [], checks: await store.listChecks(ids, date), tasks: mine, pauses,
    ledger: new Set(ledger), tomorrowApproved: Boolean(approval), publications });
  for (const s of plan) {
    if (only && s.message.kind !== only) continue;
    const claimed = s.publication ? await store.claimPlanNotice(s.publication, s.person_id) : await store.claimPush(s.person_id, s.key, date);
    if (!claimed) continue; // another tick (or the API) got there first
    out.due++;
    // bus 184 § A: through the one send function — family triggers are urgent (their bus 183 behaviour); the person's
    // «Сводка» / «Нет» for «Семья» queues or drops them. The planner already kept quiet hours.
    const sent = await notify(ctx, { personId: s.person_id, topic: `family.${s.message.kind}`, priority: "urgent", kind: s.message.kind, title: s.message.title, body: s.message.body,
      url: s.message.url, collapseKey: s.message.tag }, { now });
    const r = sent.r ?? { ok: 1, devices: 1 }; // queued, emailed or off: done for this trigger
    const outcome = r.ok ? "ok" : !r.devices ? "none" : r.retry ? "retry" : "failed";
    out[outcome]++;
    if (outcome === "retry") { if (s.publication) await store.releasePlanNotice(s.publication, s.person_id); else await store.settlePush(s.person_id, s.key, "retry"); }
    else if (outcome === "failed" && !s.publication) await store.settlePush(s.person_id, s.key, "failed");
  }
  return out;
}

/** Quiet hours for one person right now (22:00 until their wake time today), as the planner computes them. */
export async function quietNow(store, personId, now) {
  const { date, hhmm } = localParts(now), pauses = await store.allPauses();
  const wake = wakeOf((await store.listRoutines(personId)).filter((r) => r.pillar), date, (d) => pausedOn(pauses, personId, d));
  return quietFor(hhmm, wake);
}

/** What notify() needs from this host: the store, the master key, delivery through this host's push, quiet hours. */
export const notifyCtx = (store, kek, push) => ({
  store, kek, push,
  deliver: (pid, message, opts) => deliver(store, kek, push, pid, message, opts),
  quiet: (pid, now) => quietNow(store, pid, now),
});

/** The push config of this host: the VAPID key file (app-01 only). Missing or unreadable → null (push off, fail-closed). */
export async function loadPush(readFile, path, subject = "https://kartel.org.uk") {
  const { vapidFrom } = await import("./webpush.mjs");
  try { return { vapid: vapidFrom(await readFile(path)), subject }; } catch { return null; }
}
