import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { familyGateDecision } from "@/app/lib/family-gate";
import { familyEnv } from "@/app/lib/family-env";
import { canRegister } from "@/app/lib/family-passkey-rules.mjs";
import { getOsState, getPersonPage } from "@/app/lib/family-os";
import FamilyOsPerson from "@/app/components/FamilyOsPerson";
import FamilyOsDown from "@/app/components/FamilyOsDown";
import { OS_DOWN_TITLE } from "@/app/lib/family-os-down";
import { childHome } from "@/app/lib/family-child";
import { sectionTitle } from "@/app/lib/family-os-shell.mjs";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string; id: string }> }): Promise<Metadata> {
  const { lang, id } = await params;
  // "<display name> · Люди · Семейный кабинет" (bus 68 #5). Only for a signed-in, approved viewer; otherwise generic.
  let name: string | null = null;
  if (familyEnv.gateOn()) {
    const { decision, session } = await familyGateDecision();
    if (decision === "allow" && session) {
      // bus 172 P3: a child is sent home from anyone else's page — so the title does not read it either
      const state = await getOsState(session);
      const page = state.status === "ok" && state.me?.kind === "child" && state.me.id !== id ? null : await getPersonPage(session, id);
      if (page) name = lang === "ru" ? page.profile.person.name_ru : page.profile.person.name_en;
    }
  }
  // bus 181 F2 (M1): «<имя> · Люди · Семейный кабинет» — the section's name from the one naming source.
  return { title: sectionTitle(lang === "ru" ? "RU" : "EN", "people", name ?? undefined), robots: { index: false, follow: false } };
}

export default async function FamilyOsPersonPage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (lang !== "en" && lang !== "ru") notFound();
  if (!familyEnv.gateOn()) notFound();
  const { decision, session } = await familyGateDecision();
  if (decision !== "allow" || !session) notFound();
  const state = await getOsState(session);
  const L = lang === "ru" ? "RU" : "EN";
  if (state.status !== "ok") return <FamilyOsDown lang={L} status={state.status} title={OS_DOWN_TITLE.person[L]} />;
  // bus 172 P3: a child opens only their own page; any other person page sends them to «Мой день» unread.
  childHome(lang, state.me, state.me?.id === id);
  const page = await getPersonPage(session, id);
  if (!page) notFound();
  // Passkeys «Вход» (bus 98/100): the person, a parent of a child, or the owner. Adding needs a fresh link session.
  const subject = state.people.find((x) => x.id === id);
  const self = state.me?.id === id;
  const parentOfChild = subject?.kind === "child" && state.grants.some((g) => g.guardian_id === state.me?.id && g.child_id === id && g.relation === "parent");
  const passkeys = familyEnv.passkeysOn() && (self || parentOfChild || state.admin) ? { self, canAdd: self && canRegister(session) } : null;
  return <FamilyOsPerson passkeys={passkeys} lang={lang === "ru" ? "RU" : "EN"} state={state} profile={page.profile} documents={page.documents} routines={page.routines} prefs={page.prefs} pauses={page.pauses} goals={page.goals} notes={page.notes} ics={page.ics} pushKey={self ? familyEnv.pushPublicKey() : null} />;
}
