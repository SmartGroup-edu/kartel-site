import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { familyGateDecision, familyRole } from "@/app/lib/family-gate";
import { familyEnv } from "@/app/lib/family-env";
import { mediaEnabled } from "@/app/lib/family-media";
import { familyPrivate } from "@/app/lib/family-private";
import FamilyAdmin from "@/app/components/FamilyAdmin";
import CabinetShell from "@/app/components/CabinetShell";
import { sectionTitle } from "@/app/lib/family-os-shell.mjs";

// Gated (proxy.ts covers /family/*); the owner and editors only (bus 87); never prerendered, never indexed.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: sectionTitle(lang === "ru" ? "RU" : "EN", "admin"), robots: { index: false, follow: false } };
}

export default async function FamilyAdminPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (lang !== "en" && lang !== "ru") notFound();
  if (!familyEnv.gateOn()) notFound();
  const { decision, session } = await familyGateDecision();
  // Neither owner nor editor → the page does not exist for you (no hint that an editor is here).
  const role = session ? familyRole(session.cpifSubjectId) : "member";
  if (decision !== "allow" || !session || role === "member") notFound();
  const L = lang === "ru" ? "RU" : "EN";
  // bus 181 F4 (audit 180 C1): the people and entries come from FAMILY_PRIVATE_JSON; unset → none listed.
  const fp = familyPrivate();
  // bus 181 F2 (audit 180 H2): inside the one cabinet shell, like every cabinet page.
  return (
    <CabinetShell lang={L}>
    <FamilyAdmin
      lang={L}
      role={role}
      enabled={mediaEnabled()}
      people={(fp?.nodes ?? []).map((n) => ({ id: n.id, nameEN: n.nameEN, nameRU: n.nameRU }))}
      entries={(fp?.events ?? []).map((e) => ({ id: e.id, titleEN: e.titleEN, titleRU: e.titleRU, yearEN: e.yearEN, yearRU: e.yearRU }))}
    />
    </CabinetShell>
  );
}
