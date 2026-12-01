"use client";

/**
 * bus 184 § A 3 «Что присылать» (mockup v2, view «Настройки»): per topic group «Сразу / Сводка / Нет» — a radio group
 * drawn as a segmented control (arrow keys move inside it; one tab stop). Every member sees «Семья»; R0 also sees the
 * Пульт groups (the service decides who sees what). Below, «Тишина и подстраховка» in aligned label/value rows.
 * Saved at once; the service is the source of truth (the answer replaces the local state).
 */
import { useEffect, useState } from "react";

type Lang = "EN" | "RU";
type Group = { group: "decisions" | "alerts" | "reports" | "family"; mode: "now" | "digest" | "off"; chosen: boolean };
const T = {
  RU: {
    head: "Что присылать", lead: "Сразу — со звуком, в любое время, кроме тихих часов. Сводка — тихо, в 08:00, 13:00 и 19:00. Нет — не присылать.",
    groups: { decisions: ["Мои решения", "агенты ждут одобрения"], alerts: ["Аварии", "сайт, выпуск, «Система молчит»"], reports: ["Работа закончена", "отчёты, фазы, расхождения"], family: ["Семья", "подъём, дела, «план утверждён»"] },
    modes: { now: "Сразу", digest: "Сводка", off: "Нет" },
    safety: "Тишина и подстраховка", quiet: ["Тихие часы", "кроме аварий"], quietV: (to: string) => `22:00–${to}`,
    letter: ["Письмо, если срочное не открыто", "на вашу почту"], letterV: "через 2 часа", digests: ["Сводки без звука", "три раза в день"], digestsV: "08:00 · 13:00 · 19:00",
    saved: "Сохранено.", error: "Не получилось сохранить — попробуйте ещё раз.",
  },
  EN: {
    head: "What to send", lead: "Now — with sound, any time outside quiet hours. Digest — quietly, at 08:00, 13:00 and 19:00. Off — nothing.",
    groups: { decisions: ["My decisions", "agents waiting for approval"], alerts: ["Outages", "site, release, «System silent»"], reports: ["Work finished", "reports, phases, drift"], family: ["Family", "getting up, items, «plan approved»"] },
    modes: { now: "Now", digest: "Digest", off: "Off" },
    safety: "Quiet hours and backup", quiet: ["Quiet hours", "except outages"], quietV: (to: string) => `22:00–${to}`,
    letter: ["A letter if an urgent one is not opened", "to your email"], letterV: "after 2 hours", digests: ["Silent digests", "three times a day"], digestsV: "08:00 · 13:00 · 19:00",
    saved: "Saved.", error: "Could not save — please try again.",
  },
} as const;
const MODES = ["now", "digest", "off"] as const;
const ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3.5 py-[11px] [&+&]:border-t [&+&]:border-[var(--border)]";

export default function FamilyNotifyPrefs({ lang, quietTo }: { lang: Lang; quietTo: string }) {
  const t = T[lang];
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let live = true;
    fetch("/api/family-os/notify/prefs", { credentials: "same-origin", cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j?.groups) setGroups(j.groups as Group[]); }).catch(() => null);
    return () => { live = false; };
  }, []);
  if (!groups) return null;
  const r0 = groups.some((g) => g.group !== "family");
  const save = async (group: Group["group"], mode: Group["mode"]) => {
    setGroups((gs) => gs?.map((g) => (g.group === group ? { ...g, mode, chosen: true } : g)) ?? gs);
    const r = await fetch("/api/family-os/notify/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ group, mode }), credentials: "same-origin", cache: "no-store" }).catch(() => null);
    const j = r?.ok ? ((await r.json().catch(() => null)) as { groups?: Group[] } | null) : null;
    if (j?.groups) { setGroups(j.groups); setMsg(t.saved); } else setMsg(t.error);
  };
  return (
    <section id="notify-prefs" aria-labelledby="notify-prefs-h" data-notify-prefs="" className="mt-8 scroll-mt-24">
      <h3 id="notify-prefs-h" data-pult-serif="h3" className="text-[var(--foreground)]">{t.head}</h3>
      <p className="mt-1 max-w-[60ch] text-fos-sm text-[var(--text-secondary)]">{t.lead}</p>
      <div className="mt-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--fos-panel)]">
        {groups.map((g) => {
          const [name, sub] = t.groups[g.group];
          return (
            <div key={g.group} className={ROW}>
              <span id={`np-${g.group}`} className="min-w-0"><span className="block text-fos-body text-[var(--foreground)]">{name}</span><span className="block text-fos-cap text-[var(--muted)]">{sub}</span></span>
              <div role="radiogroup" aria-labelledby={`np-${g.group}`} data-np-group={g.group} className="grid w-[150px] grid-cols-3 overflow-hidden rounded-[8px] border border-[var(--fos-line-2,var(--border))]">
                {MODES.map((m, i) => {
                  const on = g.mode === m;
                  return (
                    <label key={m} className={`relative cursor-pointer py-[7px] text-center text-[11.5px] ${i ? "border-l border-[var(--fos-line-2,var(--border))]" : ""} ${on ? "bg-[var(--fos-panel-2)] text-[var(--accent)] shadow-[inset_0_-1.5px_0_var(--fos-accent-2)]" : "text-[var(--text-secondary)]"} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--fos-gold-line)]`}>
                      <input type="radio" name={`np-${g.group}`} value={m} checked={on} onChange={() => save(g.group, m)} className="sr-only" />{t.modes[m]}
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p role="status" aria-live="polite" className="mt-1.5 min-h-[1.2em] text-fos-cap text-[var(--text-secondary)]">{msg}</p>
      <h3 data-pult-serif="h3" className="mt-3 text-[var(--foreground)]">{t.safety}</h3>
      <dl className="mt-2 rounded-[12px] border border-[var(--border)] bg-[var(--fos-panel)]">
        {[[t.quiet, t.quietV(quietTo)], ...(r0 ? [[t.letter, t.letterV] as const] : []), [t.digests, t.digestsV]].map(([[name, sub], v]) => (
          <div key={name} className={ROW}>
            <dt className="min-w-0"><span className="block text-fos-body text-[var(--foreground)]">{name}</span><span className="block text-fos-cap text-[var(--muted)]">{sub}</span></dt>
            <dd className="text-right text-fos-sm tabular-nums text-[var(--text-secondary)]">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
