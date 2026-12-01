"use client";

/**
 * bus 184 B3 «Решение» (mockup v2, view «Решение»): the question, then «Что / Риск / Если позже» in aligned columns, then
 * «Одобрить» · «Отклонить» · «Позже». Approve and reject ask for Face ID (a passkey assertion for THIS item and THIS
 * decision, verified by the service before anything is written); «Позже» needs none and puts the item into the next
 * digest. Without a passkey on this account the two buttons wait and point to «Моя страница» → «Добавить Face ID».
 */
import { useState } from "react";
import { startAuthentication, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import type { PultItem } from "@/app/lib/family-pult";

type Lang = "EN" | "RU";
const T = {
  RU: {
    urgent: "Срочно", digest: "Не срочно", info: "Для сведения",
    what: "Что", risk: "Риск", later: "Если позже", none: "—",
    approve: "Одобрить", reject: "Отклонить", postpone: "Позже", confirming: "Подтвердите Face ID…",
    done: { approve: "Одобрено", reject: "Отклонено" }, at: (d: string, t: string) => `${d} в ${t}. Ответ записан в журнал решений и уйдёт агенту.`,
    laterDone: "Отложено. Напомню в ближайшей сводке.",
    decided: { approved: "Одобрено", rejected: "Отклонено", resolved: "Закрыто" } as Record<string, string>, viaFace: "подтверждено Face ID",
    noKey: "Чтобы одобрять и отклонять, добавьте Face ID на «Моей странице» — раздел «Вход».", addKey: "Добавить Face ID",
    noWebauthn: "Этот браузер не умеет подтверждать Face ID. Откройте Пульт на iPhone со значка KARTEL.",
    cancelled: "Подтверждение отменено — ничего не записано.", failed: "Подтверждение не прошло — ничего не записано.",
    error: "Не получилось — попробуйте ещё раз.", already: "Решение уже принято.", rate: "Слишком часто — попробуйте через несколько минут.",
    note: "Полный отчёт агента остаётся на Mac и в уведомление не попадает.",
  },
  EN: {
    urgent: "Urgent", digest: "Not urgent", info: "For information",
    what: "What", risk: "Risk", later: "If later", none: "—",
    approve: "Approve", reject: "Reject", postpone: "Later", confirming: "Confirm with Face ID…",
    done: { approve: "Approved", reject: "Rejected" }, at: (d: string, t: string) => `${d} at ${t}. The answer is in the decision log and goes to the agent.`,
    laterDone: "Postponed. It comes back in the next digest.",
    decided: { approved: "Approved", rejected: "Rejected", resolved: "Closed" } as Record<string, string>, viaFace: "confirmed with Face ID",
    noKey: "To approve or reject, add Face ID on «My page» — the «Sign-in» section.", addKey: "Add Face ID",
    noWebauthn: "This browser cannot confirm with Face ID. Open the control panel on the iPhone from the KARTEL icon.",
    cancelled: "Confirmation cancelled — nothing was recorded.", failed: "Confirmation failed — nothing was recorded.",
    error: "Could not do that — please try again.", already: "The decision has already been made.", rate: "Too often — try again in a few minutes.",
    note: "The agent's full report stays on the Mac and never goes into a notification.",
  },
} as const;

const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/London" });
const post = (path: string, body: unknown) => fetch(`/api/family-os/pult/items/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", cache: "no-store" }).catch(() => null);
const BTN = "inline-flex min-h-11 items-center justify-center rounded-[10px] px-4 text-[14px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export default function FamilyPultDecision({ lang, item, canStepUp, keyHref }: { lang: Lang; item: PultItem; canStepUp: boolean; keyHref: string }) {
  const t = T[lang];
  const [busy, setBusy] = useState<null | "approve" | "reject" | "later">(null);
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const open = item.status === "open" || item.status === "later";
  const stamp = item.decisions.filter((d) => d.decision !== "later").at(-1);

  const decide = async (decision: "approve" | "reject") => {
    setBusy(decision); setMsg("");
    try {
      if (!browserSupportsWebAuthn()) { setMsg(t.noWebauthn); return; }
      const o = await post(`${encodeURIComponent(item.id)}/stepup`, { decision });
      if (!o?.ok) { setMsg(o?.status === 409 ? t.already : o?.status === 429 ? t.rate : t.error); return; }
      const { options } = (await o.json()) as { options: Parameters<typeof startAuthentication>[0]["optionsJSON"] };
      setMsg(t.confirming);
      let response;
      try { response = await startAuthentication({ optionsJSON: options }); } catch { setMsg(t.cancelled); return; }
      const v = await post(`${encodeURIComponent(item.id)}/decide`, { decision, response });
      const j = (await v?.json().catch(() => null)) as { decided_at?: string } | null;
      if (v?.ok && j?.decided_at) { setDone(t.at(t.done[decision], hm(j.decided_at))); setMsg(""); return; }
      setMsg(v?.status === 409 ? t.already : v?.status === 401 ? t.failed : t.error);
    } finally { setBusy(null); }
  };
  const later = async () => {
    setBusy("later"); setMsg("");
    const r = await post(`${encodeURIComponent(item.id)}/later`, {});
    setBusy(null);
    if (r?.ok) setDone(t.laterDone); else setMsg(r?.status === 409 ? t.already : r?.status === 429 ? t.rate : t.error);
  };

  return (
    <div className="mt-4">
      <div data-pult-decision={item.id} className="rounded-[12px] border border-[var(--border)] bg-[var(--fos-panel)] p-4">
        <p className={`text-fos-cap ${item.priority === "urgent" ? "text-[var(--destructive)]" : "text-[var(--fos-accent-2)]"}`}>{t[item.priority]}</p>
        <h2 data-pult-serif="q" className="mb-3.5 mt-1 text-[var(--foreground)]">{item.ask}</h2>
        <dl className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-[7px] border-t border-[var(--border)] pt-3 text-fos-sm">
          <dt className="text-[var(--muted)]">{t.what}</dt><dd className="text-[var(--text-secondary)]">{item.title}</dd>
          <dt className="text-[var(--muted)]">{t.risk}</dt><dd className="text-[var(--text-secondary)]">{item.risk ?? t.none}</dd>
          <dt className="text-[var(--muted)]">{t.later}</dt><dd className="text-[var(--text-secondary)]">{item.ifLater ?? t.none}</dd>
        </dl>
        {!open || done ? (
          <p role="status" className="mt-3.5 border-t border-[var(--border)] pt-3 text-fos-sm text-[var(--ok)]">
            {done ?? `${t.decided[item.status] ?? item.status}${stamp ? ` · ${hm(stamp.at)}${stamp.step_up ? ` · ${t.viaFace}` : ""}` : ""}`}
          </p>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" data-pult-act="approve" disabled={Boolean(busy) || !canStepUp} onClick={() => decide("approve")}
                className={`${BTN} bg-[#2f3a22] text-[#f3efe6] hover:bg-[#3a4a2a]`}>{t.approve}</button>
              <button type="button" data-pult-act="reject" disabled={Boolean(busy) || !canStepUp} onClick={() => decide("reject")}
                className={`${BTN} border border-[var(--border)] bg-transparent text-[var(--destructive)] hover:border-[var(--destructive)]`}>{t.reject}</button>
              <button type="button" data-pult-act="later" disabled={Boolean(busy)} onClick={later}
                className={`${BTN} col-span-2 bg-transparent text-[var(--text-secondary)] underline decoration-[var(--border)] underline-offset-[3px]`}>{t.postpone}</button>
            </div>
            {!canStepUp && <p className="mt-3 text-fos-sm text-[var(--text-secondary)]">{t.noKey} <a href={keyHref} className="text-[var(--accent)] underline underline-offset-2">{t.addKey}</a></p>}
            <p role="status" aria-live="polite" className="mt-2 min-h-[1.2em] text-fos-sm text-[var(--text-secondary)]">{msg}</p>
          </>
        )}
      </div>
      <p className="mt-2.5 text-fos-sm text-[var(--muted)]">{t.note}</p>
    </div>
  );
}
