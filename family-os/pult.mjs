// bus 184 B2 «Пульт R0» — the service side: the Mac relay's three endpoints, the item/decision ledger, «Система молчит»,
// the step-up decision. Pure where it can be; server.mjs adds the routes, runner.mjs the ticks.
//
// Relay contract (answers ~/Sites/kartel-relay/CODEX-REPORT-B1.md Q1–Q9; documented in README «Пульт R0»):
//   path      POST {base}/relay/v1/items · GET {base}/relay/v1/decisions?since=<iso> · POST {base}/relay/v1/heartbeat,
//             base = https://kartel.org.uk/api — the site forwards to this service (as it does every other call), signed
//             as the actor "relay:mac" on top of the relay's own signature, which only this service can check.
//   headers   X-Relay-Ts (unix seconds) · X-Relay-Nonce (32 lowercase hex) · X-Relay-Sig =
//             hex(HMAC-SHA256(secret, ts + "\n" + nonce + "\n" + hex(sha256(raw body)))); a GET signs the empty body.
//   window    |now − ts| ≤ 300 s. Each nonce is accepted once across ALL three endpoints (relay_nonce, primary key) —
//             the signature does not bind method and path (Q4), so the shared nonce set is what stops a cross-endpoint
//             replay. The nonce is taken only after the signature verified (a forged request cannot burn nonces).
//   secret    the file /run/secrets/relay_key (app-01 secrets/relay.key, mode 400). Missing or short → every relay
//             route answers 503 relay_off (fail-closed; the relay backs off, it does not treat 503 as a wrong secret).
import { createHmac, createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { localParts } from "./engine.mjs";

export const RELAY_WINDOW_S = 300;
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/; // = relay.py ID_RE
/** Topics the relay may send (Q2): `system.silent` is raised here only, never accepted from outside. */
export const ITEM_TOPICS = ["r0.decision", "r0.info", "system.drift", "system.card-stale", "system.outage"];
export const DECISIONS = ["approve", "reject", "later"];
export const STEP_UP = ["approve", "reject"];
export const SILENT_AFTER_MS = 24 * 3600_000;
export const CARD_BY = "09:00";
export const STEPUP_TTL_MS = 5 * 60_000;
const FIELDS = ["id", "topic", "priority", "title", "ask", "risk", "ifLater"];
const MAX = { title: 60, ask: 200, risk: 200, ifLater: 200 }; // = relay.py caps (Q8)
// = relay.py PII heuristics (defence in depth: the relay already refuses these)
const PII = [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, /(?:\+|\b0)\d[\d ()-]{8,16}\d/, /\d{9,}/];

const sha256hex = (b) => createHash("sha256").update(b).digest("hex");
export const relaySign = (secret, ts, nonce, raw) => createHmac("sha256", secret).update(`${ts}\n${nonce}\n${sha256hex(raw)}`).digest("hex");

/** The relay key file: ≥ 32 characters after trimming, or null (relay routes off). Never logged. */
export async function loadRelayKey(readFile, path) {
  try { const s = (await readFile(path, "utf8")).trim(); return s.length >= 32 ? s : null; } catch { return null; }
}

/**
 * Check one relay request. `takeNonce(nonce)` → true the first time (store.relayNonce, shared by all endpoints).
 * @returns {Promise<{ ok: true } | { status: number, error: string }>}
 */
export async function verifyRelay({ headers, raw, secret, now, takeNonce }) {
  const ts = headers["x-relay-ts"], nonce = headers["x-relay-nonce"], sig = headers["x-relay-sig"];
  if (!/^\d{1,12}$/.test(ts ?? "") || !/^[0-9a-f]{32}$/.test(nonce ?? "") || !/^[0-9a-f]{64}$/.test(sig ?? "")) return { status: 401, error: "unauthorized" };
  if (Math.abs(now.getTime() / 1000 - Number(ts)) > RELAY_WINDOW_S) return { status: 401, error: "stale" };
  const want = Buffer.from(relaySign(secret, ts, nonce, raw), "hex");
  if (!timingSafeEqual(want, Buffer.from(sig, "hex"))) return { status: 401, error: "unauthorized" };
  if (!(await takeNonce(nonce))) return { status: 401, error: "replay" };
  return { ok: true };
}

const str = (v, n, required) => (v === undefined || v === null ? (required ? null : "") : typeof v === "string" && v.trim().length <= n && (!required || v.trim()) ? v.trim() : null);

/** One item as the relay sends it (Q1: the body IS the item; exactly these keys). Returns { item } or { error }. */
export function cleanItem(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "bad_item" };
  if (Object.keys(b).some((k) => !FIELDS.includes(k))) return { error: "unknown_field" };
  if (typeof b.id !== "string" || !ID_RE.test(b.id)) return { error: "bad_id" };
  if (!ITEM_TOPICS.includes(b.topic)) return { error: "bad_topic" };
  // a system.* id belongs to a system.* topic and back (relay.py refuses a bus file named system.*)
  if (b.id.startsWith("system.") !== b.topic.startsWith("system.")) return { error: "bad_id" };
  if (!["urgent", "digest", "info"].includes(b.priority)) return { error: "bad_priority" };
  const item = { id: b.id, topic: b.topic, priority: b.priority, title: str(b.title, MAX.title, true), ask: str(b.ask, MAX.ask, true), risk: str(b.risk, MAX.risk, false), ifLater: str(b.ifLater, MAX.ifLater, false) };
  for (const k of ["title", "ask", "risk", "ifLater"]) if (item[k] === null) return { error: `bad_${k}` };
  if (["title", "ask", "risk", "ifLater"].some((k) => PII.some((re) => re.test(item[k])))) return { error: "pii" };
  return { item };
}
/** Q1: (id, sha256 of the canonical payload) is the idempotency key — a resend after a lost relay state is a no-op. */
export const itemHash = (it) => sha256hex(JSON.stringify(FIELDS.map((k) => [k, it[k] ?? ""])));

/** What the R0 screen shows for an item (mockup v2, lock screen): never more than the relay sent. */
export function itemNotice(it, personId, lang = "ru") {
  const l = lang === "en" ? "en" : "ru";
  const decision = it.topic === "r0.decision";
  return { personId, topic: it.topic, priority: it.priority, kind: it.topic, itemId: it.id, collapseKey: `pult-${it.id}`.slice(0, 64),
    title: decision ? (l === "en" ? "Your decision is needed" : "Нужно ваше решение") : it.title,
    body: decision ? it.title : it.ask ?? "", url: decision ? `/${l}/family/os/pult/r/${it.id}` : `/${l}/family/os/pult` };
}

/**
 * Ingest one item. New → stored and announced; same hash → nothing; changed → stored, announced again only while it is
 * still open (the screen replaces the old one: same tag). A decided item is never re-opened by a resend.
 * @returns {Promise<{ status: number, body: object }>}
 */
export async function ingestItem({ store, announce }, it, now) {
  const hash = itemHash(it), prev = await store.r0Item(it.id);
  if (prev && prev.payload_hash === hash) return { status: 200, body: { ok: true, duplicate: true } };
  await store.r0Upsert({ ...it, if_later: it.ifLater, payload_hash: hash }, now);
  if (!prev || ["open", "later"].includes(prev.status)) await announce(it);
  return { status: prev ? 200 : 201, body: { ok: true, ...(prev ? { updated: true } : {}) } };
}

/** Q3: decisions since `since` (inclusive; the relay dedupes by id|decision|decidedAt), oldest first, 100 per page. */
export async function decisionsSince(store, since) {
  const at = since === undefined || since === null ? new Date(0) : new Date(since);
  if (Number.isNaN(at.getTime()) || (since !== undefined && since !== null && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(since))) return { status: 400, body: { error: "bad_since" } };
  const rows = await store.r0DecisionsSince(at, 101);
  const page = rows.slice(0, 100).map((d) => ({ id: d.item_id, decision: d.decision, decidedAt: new Date(d.decided_at).toISOString(), stepUp: Boolean(d.step_up) }));
  return { status: 200, body: { decisions: page, ...(rows.length > 100 ? { next: page[page.length - 1].decidedAt } : {}) } };
}

/** Q6: the heartbeat body (relay.py) — counts and the card's presence, time and verdict word; nothing from the card. */
export function cleanHeartbeat(b) {
  if (!b || typeof b !== "object") return { error: "bad_heartbeat" };
  const iso = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(v) : null;
  const n = (v) => (Number.isInteger(v) && v >= 0 && v < 100000 ? v : null);
  const card = b.card && typeof b.card === "object" ? b.card : {};
  const hb = { relay_version: typeof b.relayVersion === "string" && /^[A-Za-z0-9._-]{1,40}$/.test(b.relayVersion) ? b.relayVersion : null,
    pending_items: n(b.pendingItems), rejected_files: n(b.rejectedFiles), card_present: card.present === true,
    card_mtime: card.present === true ? iso(card.mtime) : null, card_verdict: typeof card.verdict === "string" && /^[A-Z_]{2,20}$/.test(card.verdict) ? card.verdict : null };
  if (!hb.relay_version || hb.pending_items === null || hb.rejected_files === null) return { error: "bad_heartbeat" };
  return { hb };
}

/** The family-local midnight of `date` as an instant (Europe/London; DST-safe by probing the offset). */
export function localMidnight(date) {
  const probe = new Date(`${date}T12:00:00Z`), { hhmm } = localParts(probe);
  const offsetMin = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) - 12 * 60;
  return new Date(Date.parse(`${date}T00:00:00Z`) - offsetMin * 60_000);
}

/**
 * «Система молчит» (spec § B2): which reasons are due now. `hb`: no heartbeat for 24 h (or never). `card`: after 09:00
 * family time, no heartbeat today has reported a status card written today (the 07:40 card was not ingested).
 * @returns {{ id: string, reason: "hb" | "card" }[]}
 */
export function silentDue(now, { lastHeartbeat, cardToday }) {
  const { date, hhmm } = localParts(now), out = [];
  if (!lastHeartbeat || now.getTime() - new Date(lastHeartbeat).getTime() > SILENT_AFTER_MS) out.push({ id: `system.silent-${date}-hb`, reason: "hb" });
  if (hhmm >= CARD_BY && !cardToday) out.push({ id: `system.silent-${date}-card`, reason: "card" });
  return out;
}
const SILENT_TEXT = {
  hb: { title: "Система молчит", ask: "Помощник на Mac не выходил на связь больше суток." },
  card: { title: "Система молчит", ask: "Утренняя проверка 07:40 не пришла к 09:00." },
};

/** The runner's tick: raise each due «Система молчит» once a day (the id carries the date and the reason). */
export async function silentTick({ store, announce }, now) {
  const { date } = localParts(now), since = localMidnight(date);
  const lastHeartbeat = await store.lastHeartbeat(), cardToday = await store.cardSince(since);
  const out = [];
  for (const s of silentDue(now, { lastHeartbeat: lastHeartbeat?.received_at ?? null, cardToday })) {
    if (await store.r0Item(s.id)) continue;
    const it = { id: s.id, topic: "system.silent", priority: "urgent", ...SILENT_TEXT[s.reason], risk: "", ifLater: "" };
    await store.r0Upsert({ ...it, if_later: "", payload_hash: itemHash(it) }, now);
    await announce(it);
    out.push(s.reason);
  }
  return out;
}

/**
 * «Состояние системы» — four tiles (check, site, agents, pilot). Each says only what the service knows:
 * check  — the latest heartbeat's card: written today? its verdict word;
 * site   — this page was served through the site by this service (so both answered); runtime errors are not seen here;
 * agents — the relay's last heartbeat (on time ≤ 15 min, late ≤ 24 h, silent after);
 * pilot  — no source yet: the relay sends no pilot status (residual; the tile says «нет данных», never «в порядке»).
 */
export function tiles(now, { lastHeartbeat }) {
  const { date } = localParts(now), since = localMidnight(date);
  const hb = lastHeartbeat, at = hb ? new Date(hb.received_at) : null, age = at ? now.getTime() - at.getTime() : Infinity;
  const cardToday = Boolean(hb?.card_present && hb.card_mtime && new Date(hb.card_mtime) >= since);
  const verdict = hb?.card_verdict ?? null;
  return {
    check: !hb ? { state: "unknown" } : !hb.card_present ? { state: "bad", detail: "missing" } : !cardToday ? { state: "warn", detail: "stale", at: hb.card_mtime }
      : { state: verdict === "VERIFIED" ? "ok" : verdict === "PARTIAL" ? "warn" : verdict === "DRIFT" || verdict === "FAILED" ? "bad" : "unknown", verdict, at: new Date(hb.card_mtime).toISOString() },
    site: { state: "ok" },
    agents: !hb ? { state: "unknown" } : { state: age <= 15 * 60_000 ? "ok" : age <= SILENT_AFTER_MS ? "warn" : "bad", at: at.toISOString(), pending: hb.pending_items, rejected: hb.rejected_files },
    pilot: { state: "unknown" },
  };
}

/** One item for the page: what the relay sent, plus its state and the decisions so far. */
export const itemView = (it, decisions = []) => ({ id: it.id, topic: it.topic, priority: it.priority, title: it.title, ask: it.ask, risk: it.risk || null, ifLater: it.if_later || null,
  status: it.status, received_at: new Date(it.received_at).toISOString(), decided_at: it.decided_at ? new Date(it.decided_at).toISOString() : null,
  decisions: decisions.map((d) => ({ decision: d.decision, at: new Date(d.decided_at).toISOString(), step_up: Boolean(d.step_up) })) });

/** «Пульт»: waiting items (urgent first, then oldest), the tiles, and «Сегодня» (items and decisions of the family day). */
export async function pultView(store, now) {
  const { date } = localParts(now), since = localMidnight(date);
  const [waiting, today, decided, lastHeartbeat] = await Promise.all([store.r0Waiting(), store.r0ReceivedSince(since), store.r0DecisionsSince(since, 200), store.lastHeartbeat()]);
  const rank = { urgent: 0, digest: 1, info: 2 };
  const items = waiting.filter((it) => it.topic === "r0.decision" || it.topic.startsWith("system."))
    .sort((a, b) => rank[a.priority] - rank[b.priority] || new Date(a.received_at) - new Date(b.received_at)).map((it) => itemView(it));
  const events = [
    ...today.filter((it) => !(it.topic === "r0.decision" && ["open", "later"].includes(it.status))).map((it) => ({ kind: "item", topic: it.topic, title: it.title, at: new Date(it.received_at).toISOString() })),
    ...decided.map((d) => ({ kind: "decision", decision: d.decision, title: d.title ?? d.item_id, at: new Date(d.decided_at).toISOString(), step_up: Boolean(d.step_up) })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
  return { date, items, tiles: tiles(now, { lastHeartbeat }), today: events };
}

/** Step 1 of an approve/reject: options for this person's own keys, the challenge bound to (item, decision). */
export async function stepUp({ store, cfg, email, itemId, decision, now, options }) {
  if (!STEP_UP.includes(decision)) return { status: 400, body: { error: "bad_decision" } };
  const it = await store.r0Item(itemId);
  if (!it || it.topic !== "r0.decision") return { status: 404, body: { error: "not_found" } };
  if (!["open", "later"].includes(it.status)) return { status: 409, body: { error: "decided" } };
  const o = await options({ store, cfg, email });
  if (o.error) return { status: o.status, body: { error: o.error } };
  const id = randomUUID();
  await store.stepUpPrune(now);
  await store.stepUpAdd({ id, email, item_id: itemId, decision, challenge: o.options.challenge, expires_at: new Date(now.getTime() + STEPUP_TTL_MS) });
  return { status: 200, body: { challenge_id: id, options: o.options } };
}

/**
 * Step 2: verify the assertion server-side for THIS decision, then append the decision (step_up true, the key's id).
 * Without a valid step-up nothing is written (spec acceptance: «a decision without step-up is rejected»).
 */
export async function decide({ store, cfg, email, itemId, decision, challengeId, response, now, verify }) {
  if (!STEP_UP.includes(decision)) return { status: 400, body: { error: "bad_decision" } };
  const c = typeof challengeId === "string" && /^[0-9a-f-]{36}$/.test(challengeId) ? await store.stepUpTake(challengeId, email, itemId, decision, now) : null;
  if (!c) return { status: 401, body: { error: "step_up_required" } };
  const v = await verify({ store, cfg, challenge: c.challenge, response, now, email });
  if (!v.key) return { status: 401, body: { error: "step_up_failed" } };
  const at = await store.r0Decide(itemId, decision, { stepUp: true, passkeyId: v.key.id }, now);
  if (!at) return { status: 409, body: { error: "decided" } };
  await store.openedByItem(itemId, now);
  return { status: 200, body: { ok: true, decision, decided_at: new Date(at).toISOString() } };
}

/** «Позже»: no step-up; logged as a decision (stepUp false) and the item goes into the next digest again. */
export async function later({ store, itemId, now, requeue }) {
  const it = await store.r0Item(itemId);
  if (!it || it.topic !== "r0.decision") return { status: 404, body: { error: "not_found" } };
  if (!["open", "later"].includes(it.status)) return { status: 409, body: { error: "decided" } };
  const at = await store.r0Decide(itemId, "later", { stepUp: false, passkeyId: null }, now);
  if (!at) return { status: 409, body: { error: "decided" } };
  await store.openedByItem(itemId, now);
  await requeue(it);
  return { status: 200, body: { ok: true, decision: "later", decided_at: new Date(at).toISOString() } };
}

/** Pult config from env: on only with PULT_ENABLED=1 and an R0 address. Fail-closed. */
export function pultConfig(env = process.env) {
  const r0 = String(env.PULT_R0_EMAIL ?? "").trim().toLowerCase();
  return env.PULT_ENABLED === "1" && /^[^\s@]+@[^\s@]+$/.test(r0) ? { r0Email: r0 } : null;
}

