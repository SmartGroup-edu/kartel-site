// bus 176 P1b: the cabinet's stylesheet loads here, not in the root [lang] layout, so the public crest home does not
// wait for it (app/crest-base.css carries the reset every page needs).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "../../globals.css";
import CabinetShell from "@/app/components/CabinetShell";

// bus 181 F2 (audit 180 H2): KARTEL Core and the registry are cabinet pages (members only since bus 176 P1, behind the
// edge gate in proxy.ts), so they render inside the one cabinet shell — per request, for the signed-in viewer. Never
// prerendered (audit 180 M8: no shared-cache copy of a gated page) and never indexed: no canonical, no hreflang.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { alternates: null, robots: { index: false, follow: false } };

export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (lang !== "en" && lang !== "ru") notFound();
  return <CabinetShell lang={lang === "ru" ? "RU" : "EN"}>{children}</CabinetShell>;
}
