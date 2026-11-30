import { notFound } from "next/navigation";
import FamilyOsShell from "@/app/components/FamilyOsShell";
import { cabinetShellProps } from "@/app/components/CabinetShell";

/**
 * The Family OS shell around every /[lang]/family/os/* page (bus 171). Same gate as each page (the page still guards
 * itself); which sections exist is decided on the server, from the same rules as before (owner, editor, member) — in
 * cabinetShellProps, which every other cabinet page uses too (bus 181 F2: one shell for the whole cabinet).
 * bus 176 P2: the theme cookie is read there too, so the shell is rendered in the chosen theme (no flash, no script).
 */
export const dynamic = "force-dynamic";

export default async function FamilyOsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (lang !== "en" && lang !== "ru") notFound();
  const L = lang === "ru" ? "RU" : "EN";
  const p = await cabinetShellProps(L);
  if (!p) notFound();
  return <FamilyOsShell lang={L} nav={p.nav} badges={p.badges} me={p.me} theme={p.theme}>{children}</FamilyOsShell>;
}
