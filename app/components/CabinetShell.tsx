import "server-only";
import { cookies } from "next/headers";
import { familyGateDecision, familyRole } from "@/app/lib/family-gate";
import { familyEnv } from "@/app/lib/family-env";
import { getOsState, getMyBoard } from "@/app/lib/family-os";
import { osDownNav } from "@/app/lib/family-os-down";
import { openTaskCount } from "@/app/lib/family-os-shell.mjs";
import FamilyOsShell, { type OsShellMe, type OsShellNav } from "@/app/components/FamilyOsShell";
import { THEME_COOKIE, parseTheme } from "@/app/lib/theme.mjs";
import type { Theme } from "@/app/components/useTheme";

type Lang = "EN" | "RU";
export type CabinetShellProps = { nav: OsShellNav; me: OsShellMe; badges: { board: number }; theme: Theme };

/**
 * bus 181 F2 (audit 180 H2): one cabinet shell. What the Family OS shell shows for this viewer — sections, name, role,
 * the «Задачи» badge, the theme — decided on the server, the same way for every cabinet page: Family OS
 * (app/[lang]/family/os/layout.tsx), «Наследие» and «Редактор наследия», KARTEL Core and the registry, and the cabinet
 * 404. The gate answer and every Family OS read are shared with the page through React `cache` for this one request,
 * so the shell adds at most one read (/my-tasks, for the badge) on pages that do not already ask it.
 * `null`: no approved session and no active guest — the caller decides (the Family OS layout answers 404; the edge gate
 * in proxy.ts has already sent such a request to «Вход» before any page renders).
 */
export async function cabinetShellProps(L: Lang): Promise<CabinetShellProps | null> {
  if (!familyEnv.gateOn()) return null;
  const { decision, session } = await familyGateDecision();
  // bus 176 P4: a read-only guest gets the shell too — their sections only, the «Только чтение» bar, no badge read.
  if ((decision !== "allow" && decision !== "guest") || !session) return null;
  const role = familyRole(session.cpifSubjectId);
  const state = await getOsState(session);
  let nav: OsShellNav, me: OsShellMe, board = 0;
  if (session.guest) {
    const g = state.status === "ok" && state.guest ? state.guest : session.guest;
    nav = { admin: false, editor: false, os: true, member: false, child: false, guest: { sections: g.sections, until: g.until } };
    me = { name: g.label || null, role: "guest" };
  } else if (state.status !== "ok") {
    // Family OS silent: the member sections all lead to the same calm «не отвечает» (QA-156 M7).
    const down = osDownNav(session.cpifSubjectId);
    nav = { admin: down.admin, editor: down.editor, os: true, member: true, child: false };
    me = { name: null, role: role === "owner" ? "owner" : role === "editor" ? "editor" : "member" };
  } else {
    // bus 172 P3: a child's menu is «Мой день» + «Календарь»; the other pages send a child home (family-child.ts).
    // bus 184: «Пульт R0» for the owner while it is on (the service still decides who R0 is).
    nav = { admin: state.admin, editor: role === "editor", os: Boolean(state.me) || state.admin, member: Boolean(state.me), child: state.me?.kind === "child", pult: state.admin && familyEnv.pultOn() };
    me = {
      name: state.me ? (L === "EN" ? state.me.name_en : state.me.name_ru) : null, id: state.me?.id ?? null,
      role: state.me?.kind === "child" ? "child" : role === "owner" ? "owner" : role === "editor" ? "editor" : "member",
    };
    if (state.me) board = openTaskCount(await getMyBoard(session));
  }
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return { nav, me, badges: { board }, theme };
}

/** The shell around a cabinet page; without a cabinet viewer (see cabinetShellProps) the page renders bare. */
export default async function CabinetShell({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  const p = await cabinetShellProps(lang);
  if (!p) return <>{children}</>;
  return <FamilyOsShell lang={lang} nav={p.nav} badges={p.badges} me={p.me} theme={p.theme}>{children}</FamilyOsShell>;
}
