import "server-only";
/**
 * bus 184 B3 «Пульт R0» — the page reads (GET /pult, GET /pult/items/:id), signed as the viewer like every Family OS
 * call. The service answers R0 only (403 for anyone else, 404 while it is off); these return a tagged state, never throw.
 */
import { osCall, osEnabled, osActor, withSat, type OsViewer } from "@/app/lib/family-os";

export type PultTile = { state: "ok" | "warn" | "bad" | "unknown"; detail?: string; verdict?: string | null; at?: string; pending?: number; rejected?: number };
export type PultItem = {
  id: string; topic: string; priority: "urgent" | "digest" | "info"; title: string; ask: string; risk: string | null; ifLater: string | null;
  status: "open" | "later" | "approved" | "rejected" | "resolved"; received_at: string; decided_at: string | null;
  decisions: { decision: "approve" | "reject" | "later"; at: string; step_up: boolean }[];
};
export type PultEvent = { kind: "item" | "decision"; topic?: string; decision?: string; title: string; at: string; step_up?: boolean };
export type PultView = { date: string; items: PultItem[]; tiles: { check: PultTile; site: PultTile; agents: PultTile; pilot: PultTile }; today: PultEvent[] };
export type PultRead<T> = { status: "ok"; data: T } | { status: "off" | "forbidden" | "missing" | "error" };

async function read<T>(session: OsViewer, path: string): Promise<PultRead<T>> {
  if (!osEnabled()) return { status: "off" };
  try {
    const r = await osCall("GET", withSat(path, session), osActor(session));
    if (r.ok) return { status: "ok", data: (await r.json()) as T };
    return { status: r.status === 403 ? "forbidden" : r.status === 404 ? (path === "/pult" ? "off" : "missing") : "error" };
  } catch { return { status: "error" }; }
}

export const getPult = (session: OsViewer) => read<PultView>(session, "/pult");
export const getPultItem = (session: OsViewer, id: string) =>
  read<{ item: PultItem; step_up: { available: boolean; keys: number } }>(session, `/pult/items/${encodeURIComponent(id)}`);
