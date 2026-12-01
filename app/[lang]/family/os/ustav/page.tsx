import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { familyGateDecision } from "@/app/lib/family-gate";
import { familyEnv } from "@/app/lib/family-env";
import { getOsState, getUstavDay, getUstavPlan, getSchedule } from "@/app/lib/family-os";
import FamilyUstav from "@/app/components/FamilyUstav";
import FamilyOsDown from "@/app/components/FamilyOsDown";
import { OS_DOWN_TITLE } from "@/app/lib/family-os-down";
import { childHome } from "@/app/lib/family-child";
import { sectionTitle } from "@/app/lib/family-os-shell.mjs";
import { shortNames } from "@/app/lib/family-today.mjs";

// Gated like every Family OS page; the service (bus 183 U1) decides who reads what and logs every read of another person.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: sectionTitle(lang === "ru" ? "RU" : "EN", "ustav"), robots: { index: false, follow: false } };
}

const addDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);

/**
 * «Устав дня» (bus 183 U2, approved mockup 01.12). Two tabs on one address:
 *  - «Контроль дня» (?tab=control, the parents' default): GET /ustav/day (every member, today) and GET /ustav/plan
 *    (tomorrow's plan, its stamps). Not fetched at all for anyone who is not a parent.
 *  - «Распорядок недели» (?tab=schedule, ?part=weekday|weekend): GET /people/:id/schedule — a parent reads every
 *    member's column (the service allows it and logs it), anyone else their own. Who may edit a column is the service's
 *    `can_manage` (an adult edits their own, a parent their children's; nobody another adult's).
 * Members only: the owner who is not a member gets the family 404; a child is sent back to «Мой день»; a guest has no
 * such section (the gate refuses a guest before this page).
 */
export default async function FamilyUstavPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ tab?: string; part?: string }> }) {
  const { lang } = await params;
  if (lang !== "en" && lang !== "ru") notFound();
  if (!familyEnv.gateOn()) notFound();
  const { decision, session } = await familyGateDecision();
  if (decision !== "allow" || !session) notFound();
  const L = lang === "ru" ? "RU" : "EN";
  const state = await getOsState(session);
  if (state.status !== "ok") return <FamilyOsDown lang={L} status={state.status} title={OS_DOWN_TITLE.ustav[L]} />;
  if (!state.me) notFound();
  childHome(lang, state.me);
  const me = state.me;
  const parent = state.grants.some((g) => g.guardian_id === me.id && g.relation === "parent");
  const sp = await searchParams;
  const tab = parent && sp.tab !== "schedule" ? "control" : "schedule";
  const part = sp.part === "weekend" ? "weekend" : "weekday";
  const short = shortNames(state.people.map((p) => ({ id: p.id, name: L === "EN" ? p.name_en : p.name_ru })));
  const people = state.people.map((p) => ({ id: p.id, name: short.get(p.id) ?? p.name_ru, kind: p.kind }));
  const now = new Date();
  const dateLine = ((d) => d.charAt(0).toUpperCase() + d.slice(1))(now.toLocaleDateString(L === "EN" ? "en-GB" : "ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" }));
  if (tab === "control") {
    const [day, plan] = await Promise.all([getUstavDay(session), getUstavPlan(session)]);
    const tomorrow = plan?.date ?? (day ? addDay(day.today) : addDay(now.toISOString().slice(0, 10)));
    return <FamilyUstav lang={L} tab="control" parent dateLine={dateLine} people={people} day={day} plan={plan} columns={[]} part={part} tomorrow={tomorrow} />;
  }
  // Parents: every member, adults first (the mockup's order: the parents, then the children); anyone else: themselves.
  const who = parent ? [...people].sort((a, b) => Number(a.kind === "child") - Number(b.kind === "child")) : people.filter((p) => p.id === me.id);
  const schedules = await Promise.all(who.map((w) => getSchedule(session, w.id)));
  const columns = who.map((w, i) => ({ who: w, schedule: schedules[i] }));
  return <FamilyUstav lang={L} tab="schedule" parent={parent} dateLine={dateLine} people={people} day={null} plan={null} columns={columns} part={part} tomorrow="" />;
}
