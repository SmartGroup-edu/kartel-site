import "server-only";
/**
 * Server-side client for kartel-family-os (family-os/ in this repo, Hetzner app-01).
 *
 * DORMANT unless FAMILY_OS_URL and FAMILY_OS_SECRET are both set. Every call is HMAC-signed with the
 * same scheme as family-media (app/lib/media-signature.mjs) and carries the actor as
 * "admin:<email>" or "member:<email>" — the service authorises on that, so only this server can say
 * who is asking. Optional Cloudflare Access service token: FAMILY_OS_ACCESS_CLIENT_ID / _SECRET.
 */
import { cache } from "react";
import { signMediaRequest } from "@/app/lib/media-signature.mjs";
import { isFamilyAdmin } from "@/app/lib/family-gate";

export type OsPerson = { id: string; name_en: string; name_ru: string; kind: "adult" | "child"; email?: string };
export type OsScope = "routines" | "health" | "education" | "documents";
export type OsGrant = { id: string; guardian_id: string; child_id: string; relation: "parent" | "relative"; scopes: OsScope[] };
export type OsState =
  | { status: "off" }
  | { status: "error" }
  /** QA-158 N2: the service answered 429 — it is up, the family's read budget is spent for now. */
  | { status: "busy" }
  /** `onboarded` (bus 172 P4): has this member finished the first-login tour? undefined = a service from before P4.
   *  `guest` (bus 176 P4): the viewer is a read-only guest — `me` is null, `people` and `grants` are empty. */
  | { status: "ok"; admin: boolean; me: Omit<OsPerson, "email"> | null; people: OsPerson[]; grants: OsGrant[]; onboarded?: boolean; guest?: OsGuest };
export type OsGuest = { id: string; label: string; sections: ("calendar" | "kodeks" | "companies" | "review")[]; until: string };

/** The signed-in viewer. `issuedAt` travels as `sat` on every call (QA-156 H1); missing = 0 = refused after a cut-off.
 *  `guest` (bus 176 P4): set by familyGateDecision for a read-only guest; the actor is then "guest:<grant id>". */
export type OsViewer = { email?: string | null; cpifSubjectId: string; issuedAt?: Date | null; guest?: { id: string } };

export function osEnabled(): boolean {
  return Boolean(process.env.FAMILY_OS_URL && process.env.FAMILY_OS_SECRET);
}

export function osActor(session: OsViewer): string {
  if (session.guest) return `guest:${session.guest.id}`;
  const email = (session.email ?? session.cpifSubjectId).toLowerCase();
  return `${isFamilyAdmin(session.cpifSubjectId) ? "admin" : "member"}:${email}`;
}

/**
 * Go-live R1: every call carries the session's issued-at (`sat`, seconds) inside the signed path, so the service
 * can refuse a session older than the owner's «Завершить сеансы» cut-off — on every route since QA-156 H1.
 */
export function withSat(path: string, session: { issuedAt?: Date | null }): string {
  const sat = session.issuedAt ? Math.floor(session.issuedAt.getTime() / 1000) : 0;
  return `${path}${path.includes("?") ? "&" : "?"}sat=${sat}`;
}

function accessHeaders(): Record<string, string> {
  const id = process.env.FAMILY_OS_ACCESS_CLIENT_ID, secret = process.env.FAMILY_OS_ACCESS_CLIENT_SECRET;
  return id && secret ? { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret } : {};
}

export async function osCall(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, actor: string, body?: unknown) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const headers = await signMediaRequest({ secret: process.env.FAMILY_OS_SECRET!, method, path, actor, body: raw });
  return fetch(new URL(path, process.env.FAMILY_OS_URL), {
    method,
    headers: { ...headers, ...accessHeaders(), ...(raw ? { "content-type": "application/json" } : {}) },
    body: raw || undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
}

/**
 * QA-158 N2: a page render asks Family OS for each GET once. React `cache` lives for one request (one render) and is
 * keyed on the signed path (it carries `sat`) and the actor, so nothing is shared between viewers or requests.
 * Mutations never go through here. The parsed body is cached, not the Response (a body can be read once).
 */
type OsGet = { ok: boolean; status: number; json: unknown };
const osGet = cache(async (path: string, actor: string): Promise<OsGet> => {
  const r = await osCall("GET", path, actor);
  return { ok: r.ok, status: r.status, json: r.ok ? await r.json() : null };
});

/** Who I am and who is in the family. Never throws: the page shows a calm error state instead. */
export async function getOsState(session: OsViewer): Promise<OsState> {
  if (!osEnabled()) return { status: "off" };
  const actor = osActor(session);
  try {
    const meRes = await osGet(withSat("/me", session), actor);
    if (!meRes.ok) return { status: meRes.status === 429 ? "busy" : "error" };
    const { me, admin, onboarded, guest } = meRes.json as { me: OsPerson | null; admin: boolean; onboarded?: unknown; guest?: OsGuest };
    // bus 176 P4: a guest is never a person — no /people read (the service refuses it anyway).
    if (session.guest) return { status: "ok", admin: false, me: null, people: [], grants: [], ...(guest ? { guest } : {}) };
    if (!me && !admin) return { status: "ok", admin, me: null, people: [], grants: [] };
    const pRes = await osGet(withSat("/people", session), actor);
    if (!pRes.ok) return { status: pRes.status === 429 ? "busy" : "error" };
    const { people, grants } = pRes.json as { people: OsPerson[]; grants: OsGrant[] };
    return { status: "ok", admin, me, people, grants, ...(typeof onboarded === "boolean" ? { onboarded } : {}) };
  } catch {
    return { status: "error" };
  }
}

/** For pages outside Family OS (heritage, editor): is the viewer in Family OS? Fail-soft: false. */
export async function getOsNav(session: OsViewer): Promise<{ os: boolean; member: boolean; me: { id: string; kind: string } | null }> {
  if (!osEnabled()) return { os: false, member: false, me: null };
  try {
    const r = await osGet(withSat("/me", session), osActor(session));
    if (!r.ok) return { os: false, member: false, me: null };
    const { me, admin } = r.json as { me: { id: string; kind: string } | null; admin: boolean };
    return { os: Boolean(me) || admin, member: Boolean(me), me: me ? { id: me.id, kind: me.kind } : null };
  } catch { return { os: false, member: false, me: null }; }
}

// ---- Stage 2a: profiles and documents ---------------------------------------------------------
export type OsDocFile = { id: string; mime: string; size: number; name: string };
export type OsDocument = {
  id: string; type: "passport" | "national_id" | "ni_number" | "residence" | "other"; country: string | null;
  issue_date: string | null; expiry_date: string | null; number_hint: string | null; has_number: boolean; has_pcode: boolean;
  fields: { authority?: string; holder?: string; birth_date?: string | null; birth_place?: string; sex?: string; nationality?: string };
  files: OsDocFile[];
};
export type OsProfile = {
  person: { id: string; name_en: string; name_ru: string; kind: "adult" | "child"; birth_date?: string | null; adult_confirmed?: boolean };
  guardians: { guardian_id: string; relation: "parent" | "relative"; scopes: OsScope[] }[];
  can: { documents: boolean; add_documents: boolean; retype_documents: boolean; routines: OsRoutineAccess; prefs?: boolean; notes?: ("health" | "education")[]; goals?: boolean; ics?: boolean };
};
export type OsReminder = { id: string; person_id: string; type: OsDocument["type"]; country: string | null; expiry_date: string; days_left: number; tier: "expired" | "lt3" | "lt6" | "lt12" | null };

async function getJson<T>(path: string, session: OsViewer): Promise<T | null> {
  const r = await osGet(withSat(path, session), osActor(session));
  return r.ok ? (r.json as T) : null;
}

/** Person page data. null = not found / no access / service down (the page says so calmly). */
export async function getPersonPage(session: OsViewer, id: string) {
  if (!osEnabled() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  try {
    const profile = await getJson<OsProfile>(`/people/${id}`, session);
    if (!profile) return null;
    const [docs, routines, prefs, pauses, goals, notes, ics] = await Promise.all([
      profile.can.documents ? getJson<{ documents: OsDocument[] }>(`/people/${id}/documents`, session) : null,
      profile.can.routines?.read ? getJson<OsRoutines>(`/people/${id}/routines?days=7`, session) : null,
      profile.can.prefs ? getJson<{ prefs: OsPrefs }>(`/people/${id}/prefs`, session) : null,
      profile.can.prefs ? getJson<{ pauses: OsPause[] }>(`/people/${id}/pauses`, session) : null,
      getJson<OsGoals>(`/people/${id}/goals`, session),
      profile.can.notes?.length ? getJson<OsNotes>(`/people/${id}/notes`, session) : null,
      profile.can.ics ? getJson<OsIcs>(`/people/${id}/ics`, session) : null,
    ]);
    return { profile, documents: docs?.documents ?? null, routines, prefs: prefs?.prefs ?? null, pauses: pauses?.pauses ?? null, goals, notes, ics };
  } catch { return null; }
}

/** scope "family": the admin's overview of every upcoming expiry (type, person, date only). */
export async function getReminders(session: OsViewer, scope: "mine" | "family" = "mine"): Promise<OsReminder[]> {
  if (!osEnabled()) return [];
  try { return (await getJson<{ reminders: OsReminder[] }>(scope === "family" ? "/reminders?scope=family" : "/reminders", session))?.reminders ?? []; } catch { return []; }
}

// ---- Stage 2: routines and chores ---------------------------------------------------------------
export type OsRoutineAccess = { read: boolean; manage: boolean; check: boolean; reason: string | null };
export type OsRoutine = {
  id: string; kind: "routine" | "chore" | "rotation"; title: string; rrule: string; dtstart: string; at_time: string | null; members?: number;
  due_today: boolean; done_today: boolean; done_recent: string[];
  /** bus 86: «N из M на этой неделе» — always present for routines; `streak` only when an adult chose it. */
  week?: { done: number; of: number }; streak?: number; next: string[];
  anchor_text?: string | null; anchor_routine_id?: string | null; anchor_title?: string | null;
};
export type OsRoutines = { today: string; can: OsRoutineAccess; paused_today?: boolean; count_mode?: "week" | "streak"; routines: OsRoutine[] };

/** The member's own routines (Today). null = not a member, no access, or the service is down. */
export async function getMyRoutines(session: OsViewer, personId: string | null): Promise<OsRoutines | null> {
  if (!osEnabled() || !personId) return null;
  try { return await getJson<OsRoutines>(`/people/${personId}/routines?days=1`, session); } catch { return null; }
}

// ---- Stage 3a: notification settings, pauses, rules -------------------------------------------
export type OsPrefs = { email_on: boolean; digest_time: string; evening_on: boolean; evening_time: string; lang: "ru" | "en"; count_mode?: "week" | "streak" };
export type OsPause = { id: string; from_date: string; to_date: string };
export type OsRule = { id: string; enabled: boolean; dry_run: boolean; last7: Record<string, number> };

/** Admin: the engine rules with on/off, dry-run and last-7-day outcome counts. */
export async function getRules(session: OsViewer): Promise<OsRule[] | null> {
  if (!osEnabled()) return null;
  try { return (await getJson<{ rules: OsRule[] }>("/rules", session))?.rules ?? null; } catch { return null; }
}

// ---- Stage 3b: council, goals, calendar, notes, ICS -------------------------------------------
export type OsTask = { id: string; title: string; owner_id: string; due_date: string; done: boolean };
export type OsCouncil = {
  date: string; today: string; held: boolean; status: "upcoming" | "today" | "live" | "held" | "missed"; days_until: number; notes: string; can: { write: boolean; mark_held: boolean; pick_principle?: boolean }; tasks: OsTask[];
  principle?: { this_week: OsPrinciple; next_week: OsPrinciple };
  previous: { date: string; tasks: OsTask[] } | null;
  agenda: { from: string; to: string; items: { scheduled: number; done: number }; tasks: { done: number; open: number } };
};
export type OsWoop = { wish?: string; outcome?: string; obstacle?: string; plan?: string };
export type OsGoal = { id: string; sphere: string; visibility: "owner" | "guardians" | "family"; status: "active" | "done"; title: string; checkins: { week_start: string; mood: "on_track" | "slow" | "paused"; note: string }[]; checked_this_week: boolean;
  /** Present only for the goal's owner (bus 86). */ woop?: OsWoop | null };
export type OsGoals = { can: { write: boolean; visibilities: OsGoal["visibility"][] }; week: string; goals: OsGoal[] };
export type OsNotes = { kinds: ("health" | "education")[]; notes: { id: string; kind: "health" | "education"; updated_at: string; title: string; body: string }[] };
export type OsIcs = { active: boolean; created_at: string | null };
export type OsCalItem = { date: string; time: string | null; kind: "council" | "event" | "birthday"; id?: string; title?: string; person_id?: string; name_ru?: string; name_en?: string; age?: number };
export type OsCalendar = { today: string; can: { write: boolean }; items: OsCalItem[] };

type S = OsViewer;
const safe = async <T,>(path: string, session: S): Promise<T | null> => { if (!osEnabled()) return null; try { return await getJson<T>(path, session); } catch { return null; } };
export const getCouncil = (session: S, date?: string) => safe<OsCouncil>(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `/council?date=${date}` : "/council", session);
export const getCalendar = (session: S) => safe<OsCalendar>("/calendar?days=62", session);

// ---- Stage 3d-1: Кодекс, принцип недели, признание (bus 86) ------------------------------------
export type OsKodeksPrinciple = { element: string; element_ru: string; meaning: string; principle: string; practice: string };
export type OsKodeksBody = { principles: OsKodeksPrinciple[]; motto: string };
export type OsKodeks = {
  can: { edit: boolean };
  current: { version: number; status: "approved" | "draft"; approved_on: string | null; body: OsKodeksBody } | null;
  history: { version: number; status: "approved" | "draft"; approved_on: string | null; at: string; by: { name_ru: string; name_en: string } | null }[];
};
export type OsPrinciple = { week_start: string; index: number; picked: boolean; element: string; principle: string; practice: string; can?: { pick: boolean } };
export type OsRecognition = { id: string; from: { id: string; name_ru?: string; name_en?: string }; to: { id: string; name_ru?: string; name_en?: string }; index: number; principle: string; on_date: string; text: string };
export const getKodeks = (session: S) => safe<OsKodeks>("/kodeks", session);
export const getPrinciple = (session: S) => safe<OsPrinciple>("/principle", session);
export const getRecognitions = async (session: S, week?: string) =>
  (await safe<{ week_start: string; recognitions: OsRecognition[] }>(week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? `/recognitions?week=${week}` : "/recognitions", session));

// ---- Stage 3c: the family board (bus 82, amended by 83/84) ------------------------------------
export type OsTaskState = "proposed" | "approved" | "accepted" | "in_progress" | "done" | "reviewed" | "declined" | "declined_by_adult" | "carried_over" | "cancelled";
export type OsWhenSlot = "morning" | "after_school" | "after_dinner" | "evening";
export type OsDeclineCode = "lessons" | "away" | "unwell" | "other";
export type OsBoardTask = {
  id: string; plan_date: string; title: string; kind: "chore" | "rotation" | "sprint" | "oneoff"; origin: "template" | "rotation" | "sprint" | "carry" | "adhoc";
  assignee_id: string; co_ids: string[]; accountable_id: string | null; state: OsTaskState; due_time: string | null; when_slot: OsWhenSlot | null; estimate_min: number | null;
  needs_review: boolean; sprint_goal_id: string | null; started_at: string | null; done_at: string | null; reviewed_by: string | null;
  decline_code?: OsDeclineCode; decline_reason?: string; rework_note?: string; why?: "declined" | "not_accepted"; nudge?: true;
};
export type OsBoardMember = {
  id: string; name_en: string; name_ru: string; kind: "adult" | "child";
  current: { id: string; title: string; started_at: string | null; kind: OsBoardTask["kind"]; co_ids: string[] } | null;
  waiting: number; done: number; total: number;
  routines?: { done: number; total: number };
  next?: { date: string; title: string; due_time: string | null; when_slot: OsWhenSlot | null };
  /** bus 172 P2: on a child's board, someone they do a task together with — a name only, never their lane. */
  peer?: boolean;
};
export type OsProgress = { done: number; in_progress: number; accepted: number; waiting: number; total: number };
export type OsSprintGoal = { id: string; title: string; done: number; total: number };
/** by: a member id, "auto", "system" or "admin". */
export type OsApprovalStamp = { auto: boolean; by: string | null; at: string | null };
export type OsBoard = {
  date: string; today: string; now: string; members: OsBoardMember[]; tasks: OsBoardTask[]; progress: OsProgress; approval: OsApprovalStamp | null; can: { approve: boolean; sprint: boolean };
  sprint: { week_start: string; goals: OsSprintGoal[] };
  needs_decision?: OsBoardTask[]; plan?: { date: string; proposed: number; approved: boolean; auto: boolean; ready: boolean }; carry_offer?: OsBoardTask[];
};
export type OsMyBoard = { today: string; new: OsBoardTask[]; mine: OsBoardTask[] };
export type OsPlan = { date: string; approval: OsApprovalStamp | null; tasks: OsBoardTask[] };
export type OsTemplate = { id: string; title: string; mask: string; dtstart: string; assignee_id: string | null; members: string[] | null; due_time: string | null; when_slot: OsWhenSlot | null; estimate_min: number | null; needs_review: boolean; active: boolean };
export type OsSprint = { week_start: string; can: { write: boolean }; goals: OsSprintGoal[] };
export type OsTaskHistory = { step: string; origin?: OsBoardTask["origin"]; at: string; by: string | null }[];

export const getBoard = (session: S, date?: string) => safe<OsBoard>(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `/board?date=${date}` : "/board", session);
export const getMyBoard = (session: S) => safe<OsMyBoard>("/my-tasks", session);
export const getPlan = (session: S, date?: string) => safe<OsPlan>(date ? `/plan?date=${date}` : "/plan", session);
export const getTemplates = async (session: S) => (await safe<{ templates: OsTemplate[] }>("/templates", session))?.templates ?? null;
export const getSprint = (session: S, week?: string) => safe<OsSprint>(week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? `/sprint?week=${week}` : "/sprint", session);

// ---- Stage 3d-2 (bus 84/97 item 3): «Кто уже с нами» -----------------------------------------------
export type OsAdoptionRow = {
  id: string; name_en: string; name_ru: string; kind: "adult" | "child";
  signed_in: { first_on: string; last_on: string } | null;
  digest: { on: boolean; time: string };
  passkey: boolean | null;
  /** `cancelled` (bus 172 P4) is absent from a service from before P4 — the site then offers no «Отменить». */
  invite: { on_date: string; sent: boolean; sent_at: string | null; cancelled?: boolean } | null;
};
export type OsAdoption = { people: OsAdoptionRow[]; family: { week_start: string; active: number; of: number } };
export async function getAdoption(session: OsViewer): Promise<OsAdoption | null> {
  if (!osEnabled()) return null;
  try { return await getJson<OsAdoption>("/adoption", session); } catch { return null; }
}
// ---- bus 176 P4: read-only guests (the owner's list in «Доступ и безопасность») ----------------------------------
export type OsGuestRow = OsGuest & {
  email: string; active: boolean; created_at: string | null; revoked_at: string | null;
  last_signin: string | null; last_read: string | null; reads_30d: number;
};
export type OsGuests = { today: string; guests: OsGuestRow[] };
/** null = not the owner, or a service from before P4 / down (the page then says the list cannot be read). */
export async function getGuests(session: OsViewer): Promise<OsGuests | null> {
  if (!osEnabled()) return null;
  try { return await getJson<OsGuests>("/guests", session); } catch { return null; }
}

/** After a completed sign-in: record the DATE (first/last) for «Кто уже с нами». Never blocks sign-in. */
export async function noteSignIn(email: string): Promise<void> {
  if (!osEnabled()) return;
  try { await osCall("POST", "/signins", osActor({ email, cpifSubjectId: email })); } catch { console.warn("[family-os] signin note failed"); }
}

// ---- bus 183 U2: «Устав дня» (service routes from U1) ------------------------------------------------
export type OsPillar = "regime" | "knowledge" | "strength" | "virtue";
export type OsUstavItem = { type: "schedule" | "task"; id: string; title: string; pillar: OsPillar | null; at_time: string | null; until_time: string | null; done: boolean; overdue: boolean; state?: OsTaskState };
export type OsUstavPerson = {
  id: string; name_ru: string; name_en: string; kind: "adult" | "child"; role: "father" | "mother" | "parent" | "adult" | "child";
  items: OsUstavItem[]; progress: Record<OsPillar, { done: number; total: number }>; missed: number; health: { move: boolean; sleep: boolean };
};
/** approval.title: "father" | "mother" of the parent who approved («Мама утвердила»); null for «auto» or no title. */
export type OsUstavStamp = { auto: boolean; by: string | null; title: "father" | "mother" | null; at: string | null };
// bus 183 U3: screen notifications. The status is the viewer's own; «Напомнить» answers counts only.
export type OsRemind = { reached: number; no_device: number; quiet: number; nothing: number; limited: number };
export type OsPushStatus = { enabled: boolean; fingerprint: string | null; this_device: boolean | null; devices: { id: string; device: string; since: string; last_ok: string | null }[]; quiet: { from: string; to: string } };
export type OsUstavDay = { date: string; today: string; now: string; parent: boolean; published: boolean; approval: OsUstavStamp | null; people: OsUstavPerson[] };
export type OsScheduleItem = { id: string; title: string; pillar: OsPillar; rrule: string; mask: string | null; day_type: "weekday" | "weekend" | "all" | "mixed"; at_time: string | null; until_time: string | null; seed_default: "r0" | "example" | null };
export type OsSchedule = { person_id: string; role: OsUstavPerson["role"]; can_manage: boolean; weekday: OsScheduleItem[]; weekend: OsScheduleItem[]; other: OsScheduleItem[] };
export type OsUstavPlan = {
  date: string; built: { at: string | null; by: string | null; created: number } | null; approval: OsUstavStamp | null; approve_by: string;
  people: { id: string; name_ru: string; name_en: string; kind: "adult" | "child"; schedule: unknown[]; trainings: unknown[]; tasks: unknown[]; homework: unknown[] }[];
};
const DAY_Q = /^\d{4}-\d{2}-\d{2}$/;
/** GET /ustav/day: a parent gets every member, anyone else their own day only (the service decides and logs). */
export const getUstavDay = (session: S, date?: string, person?: string) => {
  const q = new URLSearchParams();
  if (date && DAY_Q.test(date)) q.set("date", date);
  if (person && /^[0-9a-f-]{36}$/.test(person)) q.set("person", person);
  return safe<OsUstavDay>(q.size ? `/ustav/day?${q}` : "/ustav/day", session);
};
export const getSchedule = (session: S, personId: string) => safe<OsSchedule>(`/people/${personId}/schedule`, session);
/** GET /ustav/plan (parents): tomorrow's plan, its build and approval stamps. */
export const getUstavPlan = (session: S) => safe<OsUstavPlan>("/ustav/plan", session);
