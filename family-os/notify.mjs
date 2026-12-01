// bus 184 § A — one send function for every screen notification (family «Устав дня» triggers and «Пульт R0»).
// Callers say WHAT happened ({ personId, topic, priority, title, body, url, collapseKey }); this module decides WHEN:
//   urgent → at once;  digest → queued, one notification per person at 08:00 / 13:00 / 19:00 (family-local time);
//   info   → only in the 07:40 morning letter.
// A person may override per topic group: «Сразу» (now) / «Сводка» (digest) / «Нет» (off). Quiet hours (22:00 until the
// person's wake time, bus 183 U3) hold a message until they end — only `system.outage` and `system.silent` break them.
// Every message is logged in push_delivery {id, topic, priority, route, status, sent_at, opened_at}; the text is sealed
// at rest while it waits and wiped once it is sent. `opened_at` comes from the service worker's notificationclick beacon
// (or the Пульт page); an urgent Пульт item still unopened after 2 h gets exactly one letter (escalate()).
// Privacy: title and body are cut to 80 characters; callers never put a name or anyone else's data in them (push transits
// Apple/Google). The URL is a cabinet path; the details stay behind the signed-in page.
import { randomUUID } from "node:crypto";
import { localParts, isDue } from "./engine.mjs";
import { newDataKey, unwrapDataKey, seal, open } from "./crypto.mjs";

export const PRIORITIES = ["urgent", "digest", "info"];
export const MODES = ["now", "digest", "off"];
export const DIGEST_SLOTS = ["08:00", "13:00", "19:00"];
export const MORNING_AT = "07:40";
export const ESCALATE_AFTER_MS = 2 * 3600_000;
export const MAX_TEXT = 80;
/** Only these topics may pass quiet hours (spec § A 3, brief 184-B). */
export const BREAKS_QUIET = new Set(["system.outage", "system.silent"]);

/**
 * Topic groups — the rows of «Что присылать» (mockup v2, view «Настройки»). `r0`: shown to, and accepted from, R0 only.
 * `pult`: an urgent item of this group is escalated by letter after 2 h. Family triggers keep their bus 183 behaviour
 * (urgent, the existing quiet hours); a person may still turn them into a digest or off.
 */
export const GROUPS = {
  decisions: { r0: true, pult: true, topics: ["r0.decision"] },
  alerts: { r0: true, pult: true, topics: ["system.outage", "system.silent", "system.card-stale"] },
  reports: { r0: true, pult: true, topics: ["r0.info", "system.drift"] },
  family: { r0: false, pult: false, topics: ["family.wake", "family.soon", "family.plan", "family.unticked", "family.approve", "family.remind", "family.test"] },
};
export const GROUP_ORDER = ["decisions", "alerts", "reports", "family"];
const TOPIC_RE = /^(family|r0|system)\.[a-z-]{1,24}$/;
export const groupOf = (topic) => GROUP_ORDER.find((g) => GROUPS[g].topics.includes(topic)) ?? null;
export const isPultTopic = (topic) => Boolean(GROUPS[groupOf(topic)]?.pult);

/** The route when the person has not chosen one: urgent → now, digest → digest, info → the morning letter. */
export const DEFAULT_ROUTE = { urgent: "now", digest: "digest", info: "email" };
/** «Сразу / Сводка / Нет» shown for a group when nothing is chosen: the default route of its usual priority. */
export const DEFAULT_MODE = { decisions: "now", alerts: "now", reports: "digest", family: "now" };
export function routeFor(priority, mode) {
  if (mode === "off") return "off";
  if (mode === "now" || mode === "digest") return mode;
  return DEFAULT_ROUTE[priority] ?? "digest";
}

const cut = (s, n = MAX_TEXT) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** A cabinet path only (the service worker re-checks it): /ru|en/family/… with plain segments, never `..`. */
export const PATH_RE = /^\/(en|ru)\/family(\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99})*$/;

/** Validate a caller's input. Returns { n } or { error }. */
export function cleanNotice(n) {
  if (!n || typeof n !== "object") return { error: "bad_notice" };
  if (!TOPIC_RE.test(n.topic ?? "") || !groupOf(n.topic)) return { error: "bad_topic" };
  if (!PRIORITIES.includes(n.priority)) return { error: "bad_priority" };
  const title = cut(n.title), body = cut(n.body);
  if (!title) return { error: "bad_title" };
  if (typeof n.url !== "string" || !PATH_RE.test(n.url)) return { error: "bad_url" };
  const tag = typeof n.collapseKey === "string" && /^[A-Za-z0-9._:-]{1,64}$/.test(n.collapseKey) ? n.collapseKey : null;
  return { n: { personId: n.personId ?? null, topic: n.topic, priority: n.priority, title, body, url: n.url, collapseKey: tag, kind: typeof n.kind === "string" ? n.kind : n.topic, itemId: n.itemId ?? null } };
}

// ---- the message while it waits: sealed with a per-row data key (a family item title is sealed everywhere else too)
export function sealMessage(kek, id, m) {
  const { dek, wrapped } = newDataKey(kek, "delivery", id);
  try { return { wrapped_key: wrapped, msg_ct: seal(dek, Buffer.from(JSON.stringify(m)), `delivery:${id}`) }; } finally { dek.fill(0); }
}
export function openMessage(kek, row) {
  const k = unwrapDataKey(kek, row.wrapped_key, "delivery", row.id);
  try { return JSON.parse(open(k, row.msg_ct, `delivery:${row.id}`).toString("utf8")); } finally { k.fill(0); }
}

const outcomeOf = (r) => (r.ok ? "sent" : !r.devices ? "none" : "failed");

/**
 * The one send function. ctx: { store, kek, push, deliver, quiet(personId, now) → Promise<boolean> }.
 * opts.test: the person's own test message — at once, through quiet hours and preferences (bus 183 U3).
 * opts.route: force a route (Пульт «Позже» → "digest").
 * @returns {Promise<{ id: string, route: string, status: string, r?: object }>}
 */
export async function notify(ctx, input, { now = new Date(), test = false, route: forced = null } = {}) {
  const c = cleanNotice(input);
  if (c.error) throw new Error(c.error);
  const n = c.n, id = randomUUID();
  const mode = test || forced || !n.personId ? null : await ctx.store.notifyPref(n.personId, groupOf(n.topic));
  const route = test ? "now" : forced ?? routeFor(n.priority, mode);
  const message = { kind: n.kind, title: n.title, body: n.body, url: n.url, tag: n.collapseKey ?? undefined, id };
  const row = { id, person_id: n.personId, topic: n.topic, priority: n.priority, route, item_id: n.itemId };
  if (route === "off") { await ctx.store.addDelivery({ ...row, status: "off" }); return { id, route, status: "off" }; }
  if (route === "digest" || route === "email") {
    await ctx.store.addDelivery({ ...row, status: route === "digest" ? "queued" : "email", ...sealMessage(ctx.kek, id, message) });
    return { id, route, status: route === "digest" ? "queued" : "email" };
  }
  if (!test && n.personId && !BREAKS_QUIET.has(n.topic) && (await ctx.quiet(n.personId, now))) {
    await ctx.store.addDelivery({ ...row, status: "held", ...sealMessage(ctx.kek, id, message) });
    return { id, route, status: "held" };
  }
  if (!n.personId) { await ctx.store.addDelivery({ ...row, status: "none", sent_at: now }); return { id, route, status: "none" }; }
  await ctx.store.addDelivery({ ...row, status: "sending" });
  const r = await ctx.deliver(n.personId, message, { urgency: test || (n.priority === "urgent" && isPultTopic(n.topic)) ? "high" : undefined });
  const status = outcomeOf(r);
  await ctx.store.settleDeliveries([id], status, now);
  return { id, route, status, r };
}

const T = {
  ru: { digest: (slot) => `Сводка ${slot}`, events: (n) => `${n} ${plural(n, ["событие", "события", "событий"])}: `, morning: "Утренняя сводка" },
  en: { digest: (slot) => `Digest ${slot}`, events: (n) => `${n} ${n === 1 ? "event" : "events"}: `, morning: "Morning summary" },
};
function plural(n, [one, few, many]) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; }
const mins = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** One digest notification from the waiting messages of one person (pure). */
export function digestMessage(messages, { slot, date, lang, flushId }) {
  const t = T[lang === "en" ? "en" : "ru"], titles = messages.map((m) => m.title);
  const pult = messages.some((m) => /\/family\/os\/pult(\/|$)/.test(m.url));
  const body = messages.length === 1 ? messages[0].title : t.events(messages.length) + titles.join(", ");
  return { kind: "digest", title: t.digest(slot), body: cut(body), url: pult ? `/${lang === "en" ? "en" : "ru"}/family/os/pult` : messages[0].url, tag: `digest-${date}-${slot.replace(":", "")}`, id: flushId };
}

async function openAll(ctx, rows) {
  const out = [];
  for (const r of rows) { try { out.push({ row: r, m: openMessage(ctx.kek, r) }); } catch { console.error("[notify] message unreadable"); out.push({ row: r, m: null }); } }
  return out;
}

/** 08:00 / 13:00 / 19:00: one notification per person for what was queued before the slot. Counts only. */
export async function flushDigests(ctx, now, langOf = async () => "ru") {
  const { date, hhmm } = localParts(now), slot = DIGEST_SLOTS.find((s) => isDue(s, hhmm)), out = { people: 0, rows: 0 };
  if (!slot) return out;
  const before = new Date(now.getTime() - (mins(hhmm) - mins(slot)) * 60_000 - now.getUTCSeconds() * 1000 - now.getUTCMilliseconds());
  const byPerson = new Map();
  for (const r of await ctx.store.deliveriesWaiting("queued", before)) if (r.person_id) byPerson.set(r.person_id, [...(byPerson.get(r.person_id) ?? []), r]);
  for (const [pid, rows] of byPerson) {
    if (!rows.some((r) => BREAKS_QUIET.has(r.topic)) && (await ctx.quiet(pid, now))) continue; // waits for the next slot
    const flushId = randomUUID(), claimed = await ctx.store.claimDeliveries(rows.map((r) => r.id), "queued", flushId);
    if (!claimed.length) continue;
    const opened = await openAll(ctx, claimed), good = opened.filter((x) => x.m);
    if (!good.length) { await ctx.store.settleDeliveries(claimed.map((r) => r.id), "failed", now); continue; }
    const r = await ctx.deliver(pid, digestMessage(good.map((x) => x.m), { slot, date, lang: await langOf(pid), flushId }), {});
    await ctx.store.settleDeliveries(claimed.map((x) => x.id), outcomeOf(r), now);
    out.people++; out.rows += claimed.length;
  }
  return out;
}

/** Messages held through quiet hours go out once the person's quiet hours end (each on its own). */
export async function releaseHeld(ctx, now) {
  const out = { rows: 0 };
  for (const row of await ctx.store.deliveriesWaiting("held", now)) {
    if (!row.person_id || (!BREAKS_QUIET.has(row.topic) && (await ctx.quiet(row.person_id, now)))) continue;
    const claimed = await ctx.store.claimDeliveries([row.id], "held", null);
    if (!claimed.length) continue;
    let m; try { m = openMessage(ctx.kek, claimed[0]); } catch { await ctx.store.settleDeliveries([row.id], "failed", now); continue; }
    const r = await ctx.deliver(row.person_id, m, { urgency: row.priority === "urgent" && isPultTopic(row.topic) ? "high" : undefined });
    await ctx.store.settleDeliveries([row.id], outcomeOf(r), now);
    out.rows++;
  }
  return out;
}

/**
 * 07:40: «info» messages go into one morning letter per person (through the mail relay; `mail(letter)` → boolean).
 * A failed letter puts the rows back for the next tick inside the window.
 */
export async function morningLetters(ctx, now, mail, whoOf) {
  const { date, hhmm } = localParts(now), out = { letters: 0, rows: 0 };
  if (!isDue(MORNING_AT, hhmm)) return out;
  const byPerson = new Map();
  for (const r of await ctx.store.deliveriesWaiting("email", now)) if (r.person_id) byPerson.set(r.person_id, [...(byPerson.get(r.person_id) ?? []), r]);
  for (const [pid, rows] of byPerson) {
    const who = await whoOf(pid);
    if (!who?.email) continue;
    const claimed = await ctx.store.claimDeliveries(rows.map((r) => r.id), "email", null);
    if (!claimed.length) continue;
    const items = (await openAll(ctx, claimed)).filter((x) => x.m).slice(0, 10).map((x) => ({ title: x.m.title }));
    const ok = items.length ? await mail({ to: who.email, kind: "morning", lang: who.lang, date, items, count: claimed.length }) : true;
    if (ok) { await ctx.store.settleDeliveries(claimed.map((x) => x.id), "emailed", now); out.letters++; out.rows += claimed.length; }
    else await ctx.store.unclaimDeliveries(claimed.map((x) => x.id), "email");
  }
  return out;
}

/**
 * Escalation (spec § B2): an urgent Пульт message pushed (or attempted) 2 h ago and still not opened gets ONE letter.
 * The claim (escalated_at) is taken before the letter; a failed letter releases it, so the next tick retries — never a
 * second letter for the same message. Items already decided are skipped (deciding marks them opened anyway).
 * @param {(itemId: string) => Promise<{ status: string, title: string } | null>} itemOf
 */
export async function escalate(ctx, now, mail, { r0Email, lang = "ru", itemOf }) {
  const out = { letters: 0, rows: 0 };
  if (!r0Email) return out;
  const due = (await ctx.store.escalationDue(new Date(now.getTime() - ESCALATE_AFTER_MS))).filter((r) => r.priority === "urgent" && r.route === "now" && isPultTopic(r.topic));
  const rows = [], items = [];
  for (const r of due) {
    const it = r.item_id ? await itemOf(r.item_id) : null;
    if (it && !["open", "later"].includes(it.status)) continue;
    if (!(await ctx.store.claimEscalation(r.id, now))) continue;
    rows.push(r); items.push({ title: cut(it?.title ?? r.topic) });
  }
  if (!rows.length) return out;
  const ok = await mail({ to: r0Email, kind: "urgent", lang, date: localParts(now).date, items: items.slice(0, 10), count: rows.length });
  if (!ok) { for (const r of rows) await ctx.store.releaseEscalation(r.id); return out; }
  out.letters = 1; out.rows = rows.length;
  return out;
}

/** The person's own preferences, as «Что присылать» shows them: every group they may see, chosen or default. */
export function prefsView(chosen, { r0 }) {
  return GROUP_ORDER.filter((g) => r0 || !GROUPS[g].r0).map((g) => ({ group: g, mode: MODES.includes(chosen?.[g]) ? chosen[g] : DEFAULT_MODE[g], chosen: MODES.includes(chosen?.[g]) }));
}
