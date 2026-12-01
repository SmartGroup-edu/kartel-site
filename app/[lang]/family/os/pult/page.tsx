import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { familyGateDecision, isFamilyAdmin } from "@/app/lib/family-gate";
import { familyEnv } from "@/app/lib/family-env";
import { getPult } from "@/app/lib/family-pult";
import { sectionTitle } from "@/app/lib/family-os-shell.mjs";
import FamilyPult from "@/app/components/FamilyPult";
import FamilyOsDown from "@/app/components/FamilyOsDown";

// bus 184 B3 «Пульт R0»: gated like every Family OS page, never indexed, never cached. R0 only: the site lets the Family
// owner reach it (and shows it in the menu only to them); the service decides who R0 is and answers 403 to anyone else,
// which this page turns into the family 404 — the Пульт does not exist for anyone but R0. Off → 404.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: sectionTitle(lang === "ru" ? "RU" : "EN", "pult"), robots: { index: false, follow: false } };
}

export default async function PultPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (lang !== "en" && lang !== "ru") notFound();
  if (!familyEnv.gateOn() || !familyEnv.pultOn()) notFound();
  const { decision, session } = await familyGateDecision();
  if (decision !== "allow" || !session || !isFamilyAdmin(session.cpifSubjectId)) notFound();
  const L = lang === "ru" ? "RU" : "EN";
  const r = await getPult(session);
  if (r.status === "forbidden" || r.status === "off" || r.status === "missing") notFound();
  if (r.status !== "ok") return <FamilyOsDown lang={L} status="error" title={sectionTitle(L, "pult")} />;
  const d = new Date(`${r.data.date}T12:00:00Z`).toLocaleDateString(L === "EN" ? "en-GB" : "ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return <FamilyPult lang={L} view={r.data} dateLine={d.charAt(0).toUpperCase() + d.slice(1)} />;
}
