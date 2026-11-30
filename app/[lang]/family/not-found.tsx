import { headers } from "next/headers";
import NotFoundView from "@/app/components/NotFoundView";
import type { FamilyNotFoundNav } from "@/app/components/NotFoundView";
import CabinetShell from "@/app/components/CabinetShell";
import { newRef, refLogLine } from "@/app/lib/family-ref.mjs";
import { familyEnv } from "@/app/lib/family-env";
import { familyGateDecision } from "@/app/lib/family-gate";
import { getOsNav } from "@/app/lib/family-os";

// Family not-found (bus 97 item 6). A Server Component: it gets no params, so the edge gate forwards the
// language and a route class (no ids). The code is made here and written to the server log once, so the
// page and the log line always agree.
// bus 157b D11, bus 181 F2: a signed-in family viewer gets the 404 inside the cabinet shell — the same menu, ⌘K and
// «Выйти» as on every other cabinet page. Anyone else gets the plain site 404 body.
export default async function FamilyNotFound() {
  const h = await headers();
  const lang = h.get("x-kartel-locale") === "ru" ? "ru" : "en";
  const ref = newRef();
  console.warn(refLogLine("not-found", ref, h.get("x-family-route") ?? ""));
  let family: FamilyNotFoundNav | null = null;
  if (familyEnv.gateOn()) {
    const { decision, session } = await familyGateDecision();
    if (decision === "allow" && session) {
      // bus 173: a child gets no «Наследие» button — the heritage address is closed to them.
      const { me } = await getOsNav(session);
      family = { child: me?.kind === "child" };
    } else if (decision === "guest" && session?.guest) {
      // A read-only guest: the shell with their sections; the one button leads to their first section.
      family = { child: false, guest: session.guest.sections };
    }
  }
  if (!family) return <NotFoundView lang={lang} refCode={ref} family={null} />;
  return <CabinetShell lang={lang === "ru" ? "RU" : "EN"}><NotFoundView lang={lang} refCode={ref} family={family} /></CabinetShell>;
}
