import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { familyGateDecision, isFamilyAdmin } from "@/app/lib/family-gate";
import { familyEnv } from "@/app/lib/family-env";
import { getPultItem } from "@/app/lib/family-pult";
import { getOsState } from "@/app/lib/family-os";
import { sectionTitle } from "@/app/lib/family-os-shell.mjs";
import { PultHead, hm } from "@/app/components/FamilyPult";
import FamilyPultDecision from "@/app/components/FamilyPultDecision";
import FamilyOsDown from "@/app/components/FamilyOsDown";

// bus 184 B3 «Решение» — one Пульт item (opened from the notification or the list). Opening it records it as opened (no
// 2-hour letter then). Same gate as the Пульт: R0 only, 404 for anyone else; the item id is the agent's own label.
export const dynamic = "force-dynamic";
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const L = lang === "ru" ? "RU" : "EN";
  return { title: sectionTitle(L, "pult", L === "EN" ? "Decision" : "Решение"), robots: { index: false, follow: false } };
}

export default async function PultItemPage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id: raw } = await params;
  const id = decodeURIComponent(raw);
  if (lang !== "en" && lang !== "ru") notFound();
  if (!familyEnv.gateOn() || !familyEnv.pultOn() || !ID.test(id)) notFound();
  const { decision, session } = await familyGateDecision();
  if (decision !== "allow" || !session || !isFamilyAdmin(session.cpifSubjectId)) notFound();
  const L = lang === "ru" ? "RU" : "EN";
  const r = await getPultItem(session, id);
  if (r.status === "forbidden" || r.status === "off" || r.status === "missing") notFound();
  if (r.status !== "ok") return <FamilyOsDown lang={L} status="error" title={sectionTitle(L, "pult")} />;
  const { item, step_up } = r.data;
  // «Добавить Face ID» lives on the owner's own page («Вход»); without a person row, on «Доступ и безопасность».
  const state = await getOsState(session);
  const keyHref = state.status === "ok" && state.me ? `/${lang}/family/os/people/${state.me.id}#signin-keys` : `/${lang}/family/os/access`;
  const from = L === "EN" ? `received ${hm(item.received_at)}` : `получено в ${hm(item.received_at)}`;
  return (
    <div data-pult="" className="mx-auto max-w-[720px] pb-8">
      <PultHead title={L === "EN" ? "Decision" : "Решение"} sub={from} back={{ href: `/${lang}/family/os/pult`, label: L === "EN" ? "Back to the control panel" : "Назад к Пульту" }} />
      <FamilyPultDecision lang={L} item={item} canStepUp={step_up.available && step_up.keys > 0} keyHref={keyHref} />
    </div>
  );
}
