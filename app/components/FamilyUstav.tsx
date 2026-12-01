"use client";

/**
 * bus 183 U2 «Устав дня» in the cabinet (approved mockup bus/assets/2026-12-01-ustav-dnya-APPROVED.html, R0 01.12), in
 * the compact style of bus 182 (weights 400/500/600, text-fos-* sizes, card padding 14, gaps 11, one primary per screen):
 *  - PillarTiles / PillarLegend / pillar marks — shared with «Сегодня» and a child's «Мой день» (FamilyToday);
 *  - «Контроль дня» (parents): people × pillars in percent, «Пропущено сегодня», «Напомнить», «Утвердить план на завтра»;
 *  - «Распорядок недели»: a grid of times × people, weekday or weekend, edited in place (the routines routes);
 *  - UstavWeek: «Обзор недели» → totals per pillar per person, plus streaks (adults; a child gets a count, bus 86).
 * Every number comes from the service (U1: /ustav/day, /ustav/plan, /people/:id/schedule); the shaping is in
 * app/lib/family-ustav.mjs. Names come from the person records — none is written here.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { PILLARS, PILLAR_NAMES, PILLAR_SHORT, pillarVar, controlRows, missedToday, scheduleGrid, someDays, ruleFor, daysOf } from "../lib/family-ustav.mjs";
import { avatars as avatarsOf } from "../lib/family-avatars.mjs";
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, DANGER_ROW, HEAD, HEAD_ACT, HEAD_H1, HEAD_LINE, HEAD_TEXT } from "../lib/family-ui";
import { osSend } from "./FamilyBoard";
import { tx, typograph } from "../lib/typograph.mjs";
import { ruPlural } from "../lib/family-routines.mjs";
import type { OsPillar, OsRemind, OsSchedule, OsScheduleItem, OsUstavDay, OsUstavPlan, OsUstavStamp } from "../lib/family-os";

type Lang = "EN" | "RU";
type Progress = Record<string, { done: number; total: number }>;
type Who = { id: string; name: string; kind: "adult" | "child" };

const T = {
  RU: {
    progress: "Прогресс по столпам", legend: "Столпы устава",
    control: "Контроль дня", schedule: "Распорядок недели", tabs: "Разделы устава", seenBy: "видят родители",
    week: "Неделя", approve: "Утвердить план на завтра", approving: "Утверждаю…",
    who: "Кто", day: "День", noData: "—",
    missed: "Пропущено сегодня", remind: "Напомнить всем", reminding: "Отправляю…",
    // bus 183 U3: «Напомнить» sends each person their own overdue items to their screens (the service counts the outcome).
    remindNote: (r: OsRemind) => [r.reached ? `Напоминание ушло: ${r.reached}.` : "", r.no_device ? `Без уведомлений на экране: ${r.no_device} — напомни лично.` : "",
      r.quiet ? `Тихие часы у ${r.quiet} — не беспокоим.` : "", r.limited ? `Уже напоминали за последние 15 минут: ${r.limited}.` : "",
      !r.reached && !r.no_device && !r.quiet && !r.limited ? "Напоминать некому: всё отмечено." : ""].filter(Boolean).join(" "),
    remindOff: "Уведомления на экран ещё не подключены — напомни лично.",
    notMarked: "не отмечено", byEvening: "до вечера",
    plan: "План на завтра", built: (at: string) => `Собран в ${at}`, notBuilt: "Ещё не собран",
    builtSub: "Из распорядка недели, домашних заданий и тренировок", notBuiltSub: "Соберётся в 20:30 — или сразу, когда его утвердят",
    approveBy: (t: string) => `Утвердить до ${t}`, approveSub: "Утверждает мама или папа. После этого план виден каждому в «Мой день»",
    waiting: "ждёт", approved: "утверждён", counts: (n: number, h: number) => `Задач: ${n}${h ? ` · открытых домашних: ${h}` : ""}`,
    health: "Здоровье — открыто всей семье", healthSub: "Сон, зарядка, тренировки видны всем (решение главы семьи, 01.12)", on: "вкл",
    stamp: (s: OsUstavStamp, name: string | null) => s.auto ? `Утверждён автоматически${s.at ? ` в ${s.at}` : ""}` : `${s.title === "mother" ? "Мама утвердила" : s.title === "father" ? "Папа утвердил" : name ? `${name}: утверждён` : "Утверждён"}${s.at ? ` в ${s.at}` : ""}`,
    already: "План уже утверждён.", error: "Не получилось — попробуй ещё раз.",
    emptyDay: "На сегодня в распорядке ничего нет.", emptyAll: "Распорядок ещё не заполнен — откройте «Распорядок недели».",
    weekday: "Будни", weekend: "Выходные", partAria: "Дни недели",
    schedSub: "Задаётся один раз и повторяется. Синим — время со слов главы семьи, «пример» — поправьте.",
    time: "Время", add: "+ Пункт", example: "пример", readOnly: "только просмотр",
    role: { father: "папа", mother: "мама", parent: "родитель", adult: "взрослый", child: "ребёнок" } as Record<string, string>,
    seedTitle: "Распорядок ещё не заполнен", seedText: "Заполнить по умолчанию: подъём (папа 05:00, мама 05:30, дети 06:00), отбой 22:00, школа и работа до 15:00 — со слов главы семьи; еда, математика и Дэвид Ллойд — примеры. Всё можно поправить.",
    seedTitleWarn: "Сначала глава семьи отмечает, кто из родителей папа, а кто мама: без этого обоим родителям поставится подъём 05:30 как пример.",
    seed: "Заполнить по умолчанию", seeded: (n: number) => `Добавлено пунктов: ${n}.`,
    edit: "Изменить пункт", addTitle: "Новый пункт", forWho: "Чей распорядок", title: "Что", pillar: "Столп", at: "Время", until: "До (необязательно)",
    days: "Дни", dayOpts: { all: "каждый день", weekday: "будни", weekend: "выходные", custom: "как есть" } as Record<string, string>,
    visible: "Пункт со столпом виден маме и папе.", save: "Сохранить", cancel: "Отмена", remove: "Убрать из распорядка", removeSure: "Убрать этот пункт? Отметки прошлых дней останутся.", removeYes: "Да, убрать",
    saved: "Сохранено.",
    weekTitle: "Устав недели", weekSub: "Сделано из запланированного, по столпам", streak: "Подряд", streakDays: (n: number) => `${n} ${ruPlural(n, ["день", "дня", "дней"])}`,
    fullDays: (f: number, of: number) => `полных дней: ${f} из ${of}`, weekPartial: (n: number) => `За ${n} ${ruPlural(n, ["день", "дня", "дней"])} данные не пришли — итоги неполные.`,
  },
  EN: {
    progress: "Progress by pillar", legend: "The charter's pillars",
    control: "Day overview", schedule: "Weekly routine", tabs: "Charter sections", seenBy: "seen by the parents",
    week: "Week", approve: "Approve tomorrow's plan", approving: "Approving…",
    who: "Who", day: "Day", noData: "—",
    missed: "Missed today", remind: "Remind everyone", reminding: "Sending…",
    remindNote: (r: OsRemind) => [r.reached ? `Reminder sent: ${r.reached}.` : "", r.no_device ? `No on-screen notifications: ${r.no_device} — remind them in person.` : "",
      r.quiet ? `Quiet hours for ${r.quiet} — not disturbed.` : "", r.limited ? `Already reminded in the last 15 minutes: ${r.limited}.` : "",
      !r.reached && !r.no_device && !r.quiet && !r.limited ? "Nobody to remind: everything is ticked." : ""].filter(Boolean).join(" "),
    remindOff: "On-screen notifications are not connected yet — remind them in person.",
    notMarked: "not ticked", byEvening: "by the evening",
    plan: "Tomorrow's plan", built: (at: string) => `Built at ${at}`, notBuilt: "Not built yet",
    builtSub: "From the weekly routine, open homework and training", notBuiltSub: "It is built at 20:30 — or at once when it is approved",
    approveBy: (t: string) => `Approve by ${t}`, approveSub: "Mum or Dad approves it. Then everyone sees it in “My day”",
    waiting: "waiting", approved: "approved", counts: (n: number, h: number) => `Tasks: ${n}${h ? ` · open homework: ${h}` : ""}`,
    health: "Health — open to the whole family", healthSub: "Sleep, exercise and training are visible to everyone (head of the family's decision, 1 Dec)", on: "on",
    stamp: (s: OsUstavStamp, name: string | null) => s.auto ? `Approved automatically${s.at ? ` at ${s.at}` : ""}` : `${s.title === "mother" ? "Mum approved it" : s.title === "father" ? "Dad approved it" : name ? `${name}: approved` : "Approved"}${s.at ? ` at ${s.at}` : ""}`,
    already: "The plan is already approved.", error: "That did not work — please try again.",
    emptyDay: "Nothing in the routine today.", emptyAll: "The routine is not filled in yet — open “Weekly routine”.",
    weekday: "Weekdays", weekend: "Weekend", partAria: "Days of the week",
    schedSub: "Set once, it repeats. Blue — times in the head of the family's words; “example” — adjust it.",
    time: "Time", add: "+ Item", example: "example", readOnly: "view only",
    role: { father: "dad", mother: "mum", parent: "parent", adult: "adult", child: "child" } as Record<string, string>,
    seedTitle: "The routine is not filled in yet", seedText: "Fill in the defaults: wake-up (Dad 05:00, Mum 05:30, children 06:00), lights out 22:00, school and work until 15:00 — in the head of the family's words; meals, maths and David Lloyd are examples. Everything can be changed.",
    seedTitleWarn: "First the head of the family marks which parent is Dad and which is Mum: otherwise both parents get a 05:30 wake-up as an example.",
    seed: "Fill in the defaults", seeded: (n: number) => `Items added: ${n}.`,
    edit: "Change the item", addTitle: "New item", forWho: "Whose routine", title: "What", pillar: "Pillar", at: "Time", until: "Until (optional)",
    days: "Days", dayOpts: { all: "every day", weekday: "weekdays", weekend: "weekend", custom: "as it is" } as Record<string, string>,
    visible: "An item with a pillar is visible to Mum and Dad.", save: "Save", cancel: "Cancel", remove: "Remove from the routine", removeSure: "Remove this item? Past ticks stay.", removeYes: "Yes, remove",
    saved: "Saved.",
    weekTitle: "The charter this week", weekSub: "Done out of planned, by pillar", streak: "In a row", streakDays: (n: number) => `${n} ${n === 1 ? "day" : "days"}`,
    fullDays: (f: number, of: number) => `full days: ${f} of ${of}`, weekPartial: (n: number) => `No data for ${n} day${n === 1 ? "" : "s"} — the totals are incomplete.`,
  },
};
type Dict = (typeof T)[Lang];

const CARD = "rounded-[var(--fos-radius)] border border-[var(--border)] bg-[var(--fos-panel)] px-4 py-3.5 shadow-[var(--fos-shadow)]";
const CARD_H = "flex min-w-0 items-baseline gap-2 text-fos-h2 font-semibold text-[var(--foreground)]";
const MORE = "ml-auto inline-flex min-h-11 flex-none items-center gap-1 rounded-md text-fos-sm font-medium text-[var(--accent)] hover:underline hover:underline-offset-4";
const ROW = "flex items-center gap-[11px] border-t border-[var(--border)] py-2 first:border-t-0";
const SUB = "text-fos-cap text-[var(--text-secondary)]";
const PILL = { ok: "bg-[var(--ok-soft)] text-[var(--ok)]", warn: "bg-[var(--warn-soft)] text-[var(--fos-amber)]", bad: "bg-[var(--fos-red-soft)] text-[var(--destructive)]", info: "bg-[var(--fos-blue-soft)] text-[var(--fos-blue)]" };
const pill = (tone: keyof typeof PILL) => `whitespace-nowrap rounded-full px-2.5 py-0.5 text-fos-cap font-medium ${PILL[tone]}`;
// 16 px (1rem) in a field: iOS zooms the page on focus below that. Written as 1rem so the G1 size map leaves it alone.
const field = "block min-h-11 w-full rounded-md border border-[var(--fos-control)] bg-[var(--background)] px-3 text-[1rem] text-[var(--foreground)]";
const ty = (s: string, lang: Lang) => (lang === "RU" ? typograph(s) : s);

/** The colour mark of a pillar: a 3 px line (a timeline row, a schedule cell's edge). Decorative — the name is written. */
export function PillarLine({ pillar, className = "" }: { pillar: string | null; className?: string }) {
  return <span aria-hidden="true" data-pillar-line={pillar ?? "none"} className={`w-[3px] flex-none self-stretch rounded-[3px] ${className}`} style={{ background: pillarVar(pillar) }} />;
}

/** The mockup's legend: four squares and the names. */
export function PillarLegend({ lang, className = "" }: { lang: Lang; className?: string }) {
  return (
    <ul aria-label={T[lang].legend} data-ustav-legend="" className={`flex flex-wrap gap-x-3.5 gap-y-1 text-fos-cap text-[var(--text-secondary)] ${className}`}>
      {PILLARS.map((p) => <li key={p} className="flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-[9px] w-[9px] rounded-[3px]" style={{ background: pillarVar(p) }} />{PILLAR_NAMES[lang][p]}</li>)}
    </ul>
  );
}

/** The mockup's four tiles (.prog): the pillar, done/total, a thin bar in the pillar's colour. */
export function PillarTiles({ lang, progress, className = "" }: { lang: Lang; progress: Progress; className?: string }) {
  return (
    <ul aria-label={T[lang].progress} data-ustav-progress="" className={`grid grid-cols-4 gap-1.5 ${className}`}>
      {PILLARS.map((p) => {
        const c = progress[p] ?? { done: 0, total: 0 }, w = c.total ? Math.round((c.done * 100) / c.total) : 0;
        return (
          <li key={p} data-pillar={p} className="min-w-0 rounded-[10px] border border-[var(--border)] bg-[var(--fos-panel)] px-2 py-1.5 text-fos-cap text-[var(--text-secondary)]">
            {/* the full name from 640 px; on a phone the tile is narrow, so «Добро» stands in (the full name is still read out) */}
            <span aria-hidden="true" className="block truncate min-[640px]:hidden">{PILLAR_SHORT[lang][p]}</span><span className="block truncate max-[639px]:sr-only">{PILLAR_NAMES[lang][p]}</span>
            <b className="block text-fos-h2 font-semibold tabular-nums leading-tight text-[var(--foreground)]">{c.total ? `${c.done}/${c.total}` : "—"}</b>
            <span aria-hidden="true" className="mt-1 block h-1 overflow-hidden rounded bg-[var(--border)]"><i className="block h-full" style={{ width: `${w}%`, background: pillarVar(p) }} /></span>
          </li>
        );
      })}
    </ul>
  );
}

function Avatar({ text, bg }: { text?: string; bg?: string }) {
  return <span aria-hidden="true" style={{ background: bg }} className="grid h-[26px] w-[26px] flex-none place-items-center rounded-full text-fos-cap font-semibold text-white">{text}</span>;
}

/**
 * The «Устав дня» page: two tabs over one address (?tab=control | schedule). «Контроль дня» is for the parents only —
 * the server page does not even fetch it for anyone else.
 */
export default function FamilyUstav({ lang, tab, parent, dateLine, people, day, plan, columns, part, tomorrow }: {
  lang: Lang; tab: "control" | "schedule"; parent: boolean; dateLine: string; people: Who[];
  day: OsUstavDay | null; plan: OsUstavPlan | null; columns: { who: Who; schedule: OsSchedule | null }[]; part: "weekday" | "weekend"; tomorrow: string;
}) {
  const t = tx(T, lang);
  const base = `/${lang === "EN" ? "en" : "ru"}/family/os`;
  const names = new Map(people.map((p) => [p.id, p.name]));
  const av = avatarsOf(people.map((p) => ({ id: p.id, name: p.name }))) as Map<string, { text: string; bg: string }>;
  const tabs = parent ? (["control", "schedule"] as const) : (["schedule"] as const);
  const href = (k: string, extra = "") => `${base}/ustav?tab=${k}${extra}`;
  return (
    <div data-ustav="" data-ustav-tab={tab} className="pb-8">
      {tab === "control" && parent
        ? <Control t={t} lang={lang} base={base} dateLine={dateLine} day={day} plan={plan} names={names} av={av} tomorrow={tomorrow} scheduleHref={href("schedule")}
            nav={<Tabs t={t} tabs={tabs} tab={tab} href={href} />} />
        : <Schedule t={t} lang={lang} parent={parent} columns={columns} part={part} av={av} partHref={(p) => href("schedule", `&part=${p}`)}
            nav={tabs.length > 1 ? <Tabs t={t} tabs={tabs} tab={tab} href={href} /> : null} />}
    </div>
  );
}

function Tabs({ t, tabs, tab, href }: { t: Dict; tabs: readonly ("control" | "schedule")[]; tab: string; href: (k: string) => string }) {
  return (
    <nav aria-label={t.tabs} data-ustav-tabs="" className="mt-4 flex gap-1 border-b border-[var(--border)]">
      {tabs.map((k) => (
        <Link key={k} prefetch={false} scroll={false} href={href(k)} aria-current={k === tab ? "page" : undefined}
          className={`-mb-px inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3.5 text-fos-sm font-medium ${k === tab ? "border-[var(--fos-gold-line)] text-[var(--foreground)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--foreground)]"}`}>{k === "control" ? t.control : t.schedule}</Link>
      ))}
    </nav>
  );
}

function Control({ t, lang, base, dateLine, day, plan, names, av, tomorrow, scheduleHref, nav }: {
  t: Dict; lang: Lang; base: string; dateLine: string; day: OsUstavDay | null; plan: OsUstavPlan | null; names: Map<string, string>;
  av: Map<string, { text: string; bg: string }>; tomorrow: string; scheduleHref: string; nav: React.ReactNode;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [remindMsg, setRemindMsg] = useState("");
  const [reminding, setReminding] = useState(false);
  const rows = controlRows(day, names);
  const missed = missedToday(day, names);
  const remind = async () => {
    setReminding(true); setRemindMsg("");
    const r = await osSend("POST", "ustav/remind", { person_ids: [...new Set(missed.map((m) => m.person_id))] });
    setReminding(false);
    const j = r ? ((await r.json().catch(() => null)) as OsRemind | null) : null;
    setRemindMsg(r?.status === 503 ? t.remindOff : r?.ok && j ? t.remindNote(j) : t.error);
  };
  const approval = plan?.approval ?? null;
  const allEmpty = rows.length > 0 && rows.every((r) => r.empty);
  const taskCount = (plan?.people ?? []).reduce((a, p) => a + p.tasks.length, 0), homework = (plan?.people ?? []).reduce((a, p) => a + p.homework.length, 0);
  const stampName = approval?.by ? names.get(approval.by) ?? null : null;
  const approve = async () => {
    setBusy(true); setMsg("");
    const r = await osSend("POST", `ustav/plan/${tomorrow}/approve`);
    setBusy(false);
    if (r?.status === 409) setMsg(t.already); else if (!r?.ok) { setMsg(t.error); return; }
    router.refresh();
  };
  return (
    <>
      <header className={HEAD}>
        <div className={HEAD_TEXT}>
          <h1 id="ustav-h" className={`font-serif text-fos-h1 ${HEAD_H1}`}>{t.control}</h1>
          <p className={`mt-1 text-fos-sm text-[var(--text-secondary)] ${HEAD_LINE}`} suppressHydrationWarning>{dateLine} · {t.seenBy}</p>
        </div>
        <div className={`flex flex-wrap items-center justify-end gap-2 ${HEAD_ACT}`}>
          <Link prefetch={false} href={`${base}/review`} className={`${BTN_SECONDARY} max-[639px]:hidden`}>{t.week}</Link>
          {plan && !approval && <button type="button" data-ustav-approve="" onClick={approve} disabled={busy} className={BTN_PRIMARY}>{busy ? t.approving : t.approve}</button>}
        </div>
      </header>
      {nav}
      <p role="status" aria-live="polite" className="mt-2 text-fos-sm text-[var(--destructive)] empty:hidden">{msg}</p>
      <PillarLegend lang={lang} className="mb-3 mt-3" />

      {!day ? <p role="status" className="text-fos-sm text-[var(--text-secondary)]">{t.error}</p>
        : allEmpty ? <p data-ustav-empty="" className="text-[var(--text-secondary)]">{t.emptyAll} <Link prefetch={false} href={scheduleHref} className="font-medium text-[var(--accent)] underline underline-offset-4">{t.schedule}</Link></p> : (
        <div className={`${CARD} overflow-x-auto px-2 py-1.5 min-[640px]:px-3`}>
          <table data-ustav-control="" className="w-full border-separate border-spacing-0 text-fos-sm">
            <thead>
              <tr>
                <th scope="col" className="border-b border-[var(--border)] px-2 py-2 text-left max-[639px]:px-1.5 text-fos-cap font-semibold text-[var(--text-secondary)]">{t.who}</th>
                {PILLARS.map((p) => (
                  <th key={p} scope="col" className="border-b border-[var(--border)] px-2 py-2 text-left text-fos-cap font-semibold text-[var(--text-secondary)]">
                    <span aria-hidden="true" className="min-[640px]:hidden">{PILLAR_SHORT[lang][p]}</span><span className="max-[639px]:sr-only">{PILLAR_NAMES[lang][p]}</span>
                  </th>
                ))}
                <th scope="col" className="border-b border-[var(--border)] px-2 py-2 text-left max-[639px]:px-1.5 text-fos-cap font-semibold text-[var(--text-secondary)]">{t.day}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} data-ustav-person={r.kind}>
                  <th scope="row" className={`px-2 py-2.5 max-[639px]:px-1.5 text-left font-medium text-[var(--foreground)] ${i ? "border-t border-[var(--border)]" : ""}`}>
                    <span className="flex min-w-0 items-center gap-2"><span className="contents max-[639px]:hidden"><Avatar {...av.get(r.id)} /></span><span className="truncate">{r.name}</span></span>
                  </th>
                  {r.cells.map((c) => (
                    <td key={c.pillar} data-pillar={c.pillar} className={`px-2 py-2.5 max-[639px]:px-1.5 ${i ? "border-t border-[var(--border)]" : ""}`}>
                      {c.pct === null ? <span className="text-[var(--text-secondary)]">{t.noData}</span> : (
                        <span className="flex items-center gap-2">
                          <span aria-hidden="true" className="h-1.5 max-w-[90px] flex-1 overflow-hidden rounded-md bg-[var(--border)] max-[639px]:hidden"><i className="block h-full" style={{ width: `${c.pct}%`, background: pillarVar(c.pillar) }} /></span>
                          <span className="min-w-8 text-fos-cap tabular-nums text-[var(--text-secondary)]">{c.pct}%</span>
                        </span>
                      )}
                    </td>
                  ))}
                  <td className={`px-2 py-2.5 max-[639px]:px-1.5 ${i ? "border-t border-[var(--border)]" : ""}`}>
                    {r.day === null ? <span className="text-[var(--text-secondary)]">{t.noData}</span> : <span className={pill(r.tone as "ok" | "warn" | "bad")}>{r.day}%</span>}
                    {r.missed.length > 0 && <span className="ml-1 text-fos-cap text-[var(--destructive)] max-[639px]:hidden">· {r.missed.map((x) => ty(x.charAt(0).toLocaleLowerCase("ru") + x.slice(1), lang)).join(", ")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className={`mt-[11px] grid items-start gap-[11px] ${missed.length ? "min-[900px]:grid-cols-[1.5fr_1fr]" : ""}`}>
        {missed.length > 0 && (
          <section aria-labelledby="missed-h" data-ustav-missed="" className={CARD}>
            <div className="flex items-center gap-2">
              <h2 id="missed-h" className={CARD_H}>{t.missed}</h2>
              <button type="button" aria-describedby="remind-note" disabled={reminding} onClick={remind} className={MORE}>{reminding ? t.reminding : t.remind}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></button>
            </div>
            <p id="remind-note" role="status" aria-live="polite" className="text-fos-cap text-[var(--text-secondary)] empty:hidden">{remindMsg}</p>
            <ul className="mt-1">
              {missed.map((m) => (
                <li key={m.key} data-missed="" className={ROW}>
                  <Avatar {...av.get(m.person_id)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-[var(--foreground)]">{ty(m.title, lang)}</p>
                    <p className={SUB}>{[m.name, m.pillar ? PILLAR_NAMES[lang][m.pillar as OsPillar] : "", m.time].filter(Boolean).join(" · ")}</p>
                  </div>
                  <span className={pill("bad")}>{t.notMarked}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="plan-h" data-ustav-plan="" className={`${CARD} ${missed.length ? "" : "max-w-[640px]"}`}>
          <h2 id="plan-h" className={CARD_H}>{t.plan}</h2>
          {/* without an answer from the service, say so — never a made-up «ещё не собран» */}
          {!plan ? <p role="status" className="mt-1 text-fos-sm text-[var(--text-secondary)]">{t.error}</p> : null}
          <ul className={`mt-1 ${plan ? "" : "hidden"}`}>
            <li className={ROW}>
              <div className="min-w-0 flex-1"><p className="font-medium text-[var(--foreground)]">{plan?.built?.at ? t.built(plan.built.at) : t.notBuilt}</p><p className={SUB}>{plan?.built ? t.builtSub : t.notBuiltSub}</p></div>
            </li>
            <li className={ROW} data-ustav-approval={approval ? "approved" : "waiting"}>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[var(--foreground)]">{approval ? t.stamp(approval, stampName) : t.approveBy(plan?.approve_by ?? "21:00")}</p>
                <p className={SUB}>{plan ? `${t.counts(taskCount, homework)} · ` : ""}{t.approveSub}</p>
              </div>
              <span className={pill(approval ? "ok" : "warn")}>{approval ? t.approved : t.waiting}</span>
            </li>
            <li className={ROW}>
              <div className="min-w-0 flex-1"><p className="font-medium text-[var(--foreground)]">{t.health}</p><p className={SUB}>{t.healthSub}</p></div>
              <span className={pill("ok")}>{t.on}</span>
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}

type Edit = { mode: "edit"; who: Who; item: OsScheduleItem } | { mode: "add"; who: Who | null };

function Schedule({ t, lang, parent, columns, part, av, partHref, nav }: {
  t: Dict; lang: Lang; parent: boolean; columns: { who: Who; schedule: OsSchedule | null }[]; part: "weekday" | "weekend";
  av: Map<string, { text: string; bg: string }>; partHref: (p: string) => string; nav: React.ReactNode;
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // On a phone one column at a time: the first person whose routine has anything in it.
  const [sel, setSel] = useState((columns.find((c) => (c.schedule?.weekday.length ?? 0) + (c.schedule?.weekend.length ?? 0) > 0) ?? columns[0])?.who.id ?? "");
  const shown = columns.filter((c) => c.schedule);
  const cols = shown.map((c) => ({ id: c.who.id, items: (c.schedule?.[part] ?? []) as OsScheduleItem[] }));
  const grid = scheduleGrid(cols);
  const manageable = shown.filter((c) => c.schedule?.can_manage).map((c) => c.who);
  const empty = shown.filter((c) => (c.schedule?.weekday.length ?? 0) + (c.schedule?.weekend.length ?? 0) + (c.schedule?.other.length ?? 0) === 0);
  const untitled = shown.some((c) => c.schedule?.role === "parent");
  const r0 = new Set(grid.filter((row) => row.cells.flat().some((x: OsScheduleItem) => x.seed_default === "r0")).map((row) => row.time));
  const current = shown.some((c) => c.who.id === sel) ? sel : shown[0]?.who.id;

  const seed = async () => {
    setBusy(true); setMsg("");
    const r = await osSend("POST", "ustav/seed", { person_ids: empty.map((c) => c.who.id) });
    setBusy(false);
    if (!r?.ok) { setMsg(t.error); return; }
    const j = (await r.json().catch(() => null)) as { created?: number } | null;
    setMsg(t.seeded(j?.created ?? 0)); router.refresh();
  };

  return (
    <>
      <header className={HEAD}>
        <div className={HEAD_TEXT}>
          <h1 id="ustav-h" className={`font-serif text-fos-h1 ${HEAD_H1}`}>{t.schedule} — {part === "weekend" ? t.weekend.toLocaleLowerCase(lang === "EN" ? "en" : "ru") : t.weekday.toLocaleLowerCase(lang === "EN" ? "en" : "ru")}</h1>
          <p className={`mt-1 text-fos-sm text-[var(--text-secondary)] ${HEAD_LINE}`}>{t.schedSub}</p>
        </div>
        {manageable.length > 0 && <button type="button" data-ustav-add="" onClick={() => { setMsg(""); setEdit({ mode: "add", who: manageable.find((w) => w.id === current) ?? manageable[0] }); }} className={`${BTN_PRIMARY} ${HEAD_ACT}`}>{t.add}</button>}
      </header>
      {nav}
      <div className="mb-3 mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav aria-label={t.partAria} data-ustav-part="" className="inline-flex rounded-[10px] border border-[var(--fos-line-2)] bg-[var(--fos-panel)] p-[3px]">
          {(["weekday", "weekend"] as const).map((p) => (
            <Link key={p} prefetch={false} scroll={false} href={partHref(p)} aria-current={p === part ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-[8px] px-3.5 text-fos-sm font-medium min-[640px]:min-h-9 ${p === part ? "bg-[var(--foreground)] text-[var(--background)]" : "text-[var(--text-secondary)] hover:text-[var(--foreground)]"}`}>{p === "weekday" ? t.weekday : t.weekend}</Link>
          ))}
        </nav>
        <PillarLegend lang={lang} />
      </div>
      <p role="status" aria-live="polite" className="mb-2 text-fos-sm text-[var(--text-secondary)] empty:hidden">{msg}</p>

      {parent && empty.length > 0 && (
        <section aria-labelledby="seed-h" data-ustav-seed="" className={`${CARD} mb-[11px] max-w-[760px] border-dashed`}>
          <h2 id="seed-h" className={CARD_H}>{t.seedTitle}</h2>
          <p className="mt-1 text-fos-sm text-[var(--text-secondary)]">{empty.map((c) => c.who.name).join(", ")}. {t.seedText}</p>
          {untitled && <p data-ustav-untitled="" className="mt-1.5 text-fos-sm text-[var(--fos-amber)]">{t.seedTitleWarn}</p>}
          <button type="button" onClick={seed} disabled={busy} className={`${BTN_SECONDARY} mt-2.5`}>{t.seed}</button>
        </section>
      )}

      {edit && <Editor key={edit.mode === "edit" ? edit.item.id : `add:${edit.who?.id}`} t={t} lang={lang} edit={edit} manageable={manageable} part={part}
        done={(m) => { setEdit(null); setMsg(m); router.refresh(); }} cancel={() => setEdit(null)} />}

      {/* On a phone one person at a time (chips); from 640 px every column side by side. */}
      {shown.length > 1 && (
        <div role="group" aria-label={t.forWho} className="mb-2 flex flex-wrap gap-1.5 min-[640px]:hidden">
          {shown.map((c) => (
            <button key={c.who.id} type="button" aria-pressed={c.who.id === current} onClick={() => setSel(c.who.id)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-fos-sm font-medium ${c.who.id === current ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]" : "border-[var(--fos-line-2)] bg-[var(--fos-panel)] text-[var(--foreground)]"}`}>{c.who.name}</button>
          ))}
        </div>
      )}
      {grid.length > 0 && (
        <div data-ustav-grid="" role="table" aria-label={`${t.schedule} — ${part === "weekend" ? t.weekend : t.weekday}`} style={{ ["--cols" as string]: shown.length }}
          className="grid grid-cols-[64px_minmax(0,1fr)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--fos-panel)] text-fos-sm min-[640px]:grid-cols-[76px_repeat(var(--cols),minmax(0,1fr))]">
          <div role="row" className="contents">
            <div role="columnheader" className="border-r border-[var(--border)] bg-[var(--fos-panel-2)] px-2.5 py-2 text-fos-cap font-semibold text-[var(--foreground)]">{t.time}</div>
            {shown.map((c) => (
              <div key={c.who.id} role="columnheader" className={`min-w-0 border-r border-[var(--border)] bg-[var(--fos-panel-2)] px-2.5 py-2 last:border-r-0 ${c.who.id === current ? "" : "max-[639px]:hidden"}`}>
                <span className="flex min-w-0 items-center gap-2 font-semibold text-[var(--foreground)]"><Avatar {...av.get(c.who.id)} /><span className="truncate">{c.who.name}</span></span>
                <span className="block text-fos-cap font-normal text-[var(--text-secondary)]">{[t.role[c.schedule?.role ?? ""] ?? "", c.schedule?.can_manage ? "" : t.readOnly].filter(Boolean).join(" · ")}</span>
              </div>
            ))}
          </div>
          {grid.map((row) => {
            // on a phone, a time with nothing for the chosen person is left out
            const off = row.cells[shown.findIndex((c) => c.who.id === current)]?.length ? "" : "max-[639px]:hidden";
            return (
            <div key={row.time} role="row" data-ustav-row={row.time} className={`contents ${off}`}>
              <div role="rowheader" className={`border-r border-t border-[var(--border)] px-2.5 py-2 tabular-nums ${off} ${r0.has(row.time) ? "font-semibold text-[var(--fos-blue)]" : "font-medium text-[var(--text-secondary)]"}`}>{row.time}</div>
              {row.cells.map((items: OsScheduleItem[], i: number) => {
                const c = shown[i];
                return (
                  <div key={c.who.id} role="cell" className={`min-w-0 border-r border-t border-[var(--border)] px-1.5 py-1 last:border-r-0 ${c.who.id === current ? off : "max-[639px]:hidden"}`}>
                    {items.map((x) => {
                      const days = someDays(x.mask, part, lang), sub = [PILLAR_NAMES[lang][x.pillar], days, x.seed_default === "example" ? t.example : ""].filter(Boolean).join(" · ");
                      const body = <><span className="block font-medium text-[var(--foreground)]">{ty(x.title, lang)}</span><span className="block text-fos-cap text-[var(--text-secondary)]">{sub}</span></>;
                      // the accessible name keeps the visible text (WCAG 2.5.3) and adds what the button does and whose item it is
                      return c.schedule?.can_manage
                        ? <button key={x.id} type="button" data-ustav-item={x.pillar} onClick={() => { setMsg(""); setEdit({ mode: "edit", who: c.who, item: x }); }}
                            className="my-0.5 block min-h-11 w-full rounded-md border-l-[3px] py-1 pl-2 pr-1 text-left hover:bg-[var(--fos-panel-2)]" style={{ borderLeftColor: pillarVar(x.pillar) }}><span className="sr-only">{t.edit}: </span>{body}<span className="sr-only"> — {c.who.name}</span></button>
                        : <div key={x.id} data-ustav-item={x.pillar} className="my-0.5 border-l-[3px] py-1 pl-2 pr-1" style={{ borderLeftColor: pillarVar(x.pillar) }}>{body}</div>;
                    })}
                  </div>
                );
              })}
            </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/** Edit or add one schedule item: the routines routes of the service (PATCH /routines/:id · POST /people/:id/routines). */
function Editor({ t, lang, edit, manageable, part, done, cancel }: {
  t: Dict; lang: Lang; edit: Edit; manageable: Who[]; part: "weekday" | "weekend"; done: (msg: string) => void; cancel: () => void;
}) {
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  const item = edit.mode === "edit" ? edit.item : null;
  const startDays = item ? daysOf(item.mask) : part;
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get("title") ?? "").trim(), pillar = String(f.get("pillar") ?? ""), at = String(f.get("at_time") ?? ""), until = String(f.get("until_time") ?? ""), days = String(f.get("days") ?? "");
    if (!title) { setErr(lang === "EN" ? "Say what the item is." : "Напишите, что это за пункт."); return; }
    if (until && (!at || until <= at)) { setErr(lang === "EN" ? "“Until” must be after the start time." : "«До» должно быть позже начала."); return; }
    setErr("");
    const rrule = ruleFor(days);
    let r: Response | null;
    if (item) {
      const patch: Record<string, unknown> = {};
      if (title !== item.title) patch.title = title;
      if (pillar !== item.pillar) patch.pillar = pillar;
      if ((at || null) !== item.at_time) patch.at_time = at || null;
      if ((until || null) !== item.until_time) patch.until_time = until || null;
      if (rrule && days !== daysOf(item.mask)) patch.rrule = rrule;
      if (!Object.keys(patch).length) { cancel(); return; }
      r = await osSend("PATCH", `routines/${item.id}`, patch);
    } else {
      const who = String(f.get("person") ?? "");
      r = await osSend("POST", `people/${who}/routines`, { kind: "routine", title, pillar, rrule: rrule ?? ruleFor("all"), ...(at ? { at_time: at } : {}), ...(until ? { until_time: until } : {}) });
    }
    if (!r?.ok) { setErr(t.error); return; }
    done(t.saved);
  };
  const remove = async () => {
    if (!item) return;
    const r = await osSend("PATCH", `routines/${item.id}`, { archived: true });
    if (!r?.ok) { setErr(t.error); return; }
    done(t.saved);
  };
  const L = (label: string, child: React.ReactNode) => <label className="block text-fos-cap text-[var(--text-secondary)]">{label}{child}</label>;
  return (
    <section aria-labelledby="ustav-edit-h" data-ustav-editor="" className={`${CARD} mb-[11px] max-w-[760px] border-[var(--fos-gold-line)]`}>
      <h2 id="ustav-edit-h" className={CARD_H}>{item ? t.edit : t.addTitle}{edit.who && item && <span className="text-fos-sm font-normal text-[var(--text-secondary)]">{edit.who.name}</span>}</h2>
      {/* noValidate (acceptor, bus 183 U2): WebKit keeps an emptied <input type=time> invalid with no message, so clearing
          «До» blocked the save silently; the checks the form needs (a title, «До» after the start) are made in submit. */}
      <form noValidate onSubmit={submit} className="mt-2 grid gap-2.5 min-[640px]:grid-cols-2">
        {!item && L(t.forWho, <select name="person" defaultValue={edit.who?.id} className={`${field} mt-1`}>{manageable.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>)}
        <div className={item ? "min-[640px]:col-span-2" : ""}>{L(t.title, <input autoFocus name="title" required maxLength={120} defaultValue={item?.title ?? ""} className={`${field} mt-1`} />)}</div>
        {L(t.pillar, <select name="pillar" defaultValue={item?.pillar ?? "regime"} className={`${field} mt-1`}>{PILLARS.map((p) => <option key={p} value={p}>{PILLAR_NAMES[lang][p]}</option>)}</select>)}
        {L(t.days, <select name="days" defaultValue={startDays} className={`${field} mt-1`}>{(["all", "weekday", "weekend", ...(startDays === "custom" ? ["custom"] : [])]).map((d) => <option key={d} value={d}>{t.dayOpts[d]}</option>)}</select>)}
        {L(t.at, <input name="at_time" type="time" defaultValue={item?.at_time ?? ""} className={`${field} mt-1`} />)}
        {L(t.until, <input name="until_time" type="time" defaultValue={item?.until_time ?? ""} className={`${field} mt-1`} />)}
        {/* bus 183 U1 acceptor O1: a pillar is what puts an adult's routine in front of the parents — say so where it is chosen */}
        <p data-ustav-visible="" className="text-fos-cap text-[var(--text-secondary)] min-[640px]:col-span-2">{t.visible}</p>
        <p role="status" aria-live="polite" className="text-fos-sm text-[var(--destructive)] empty:hidden min-[640px]:col-span-2">{err}</p>
        <div className="flex flex-wrap gap-2 min-[640px]:col-span-2">
          <button type="submit" className={BTN_PRIMARY}>{t.save}</button>
          <button type="button" onClick={cancel} className={BTN_SECONDARY}>{t.cancel}</button>
        </div>
      </form>
      {item && (
        <div className={`${DANGER_ROW} flex flex-wrap items-center gap-2`}>
          {sure ? <><span className="text-fos-sm text-[var(--text-secondary)]">{t.removeSure}</span><button type="button" onClick={remove} className={BTN_DANGER}>{t.removeYes}</button><button type="button" onClick={() => setSure(false)} className={BTN_SECONDARY}>{t.cancel}</button></>
            : <button type="button" onClick={() => setSure(true)} className={BTN_DANGER}>{t.remove}</button>}
        </div>
      )}
    </section>
  );
}

export type UstavWeekRow = { id: string; name: string; kind: "adult" | "child"; totals: Progress; pct: number | null; full: number; of: number; streak: number | null };

/** «Обзор недели» → «Устав недели»: done/planned per pillar per person, plus the streak (adults) or a count (children). */
export function UstavWeek({ lang, rows, missing }: { lang: Lang; rows: UstavWeekRow[]; missing: number }) {
  const t = tx(T, lang);
  if (!rows.length) return null;
  const av = avatarsOf(rows.map((r) => ({ id: r.id, name: r.name }))) as Map<string, { text: string; bg: string }>;
  return (
    <section aria-labelledby="ustav-week-h" data-ustav-week="" className={`${CARD} mt-[11px] overflow-x-auto`}>
      <h2 id="ustav-week-h" className={CARD_H}>{t.weekTitle}<span className="text-fos-sm font-normal text-[var(--text-secondary)] max-[639px]:hidden">{t.weekSub}</span></h2>
      {missing > 0 && <p role="status" className="mt-1 text-fos-sm text-[var(--fos-amber)]">{t.weekPartial(missing)}</p>}
      <table className="mt-1 w-full border-separate border-spacing-0 text-fos-sm">
        <thead>
          <tr>
            <th scope="col" className="border-b border-[var(--border)] px-2 py-2 text-left max-[639px]:px-1.5 text-fos-cap font-semibold text-[var(--text-secondary)]">{t.who}</th>
            {PILLARS.map((p) => <th key={p} scope="col" className="border-b border-[var(--border)] px-2 py-2 text-left text-fos-cap font-semibold text-[var(--text-secondary)]"><span aria-hidden="true" className="min-[640px]:hidden">{PILLAR_SHORT[lang][p]}</span><span className="max-[639px]:sr-only">{PILLAR_NAMES[lang][p]}</span></th>)}
            <th scope="col" className="border-b border-[var(--border)] px-2 py-2 text-left max-[639px]:px-1.5 text-fos-cap font-semibold text-[var(--text-secondary)]">{t.streak}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} data-ustav-week-person={r.kind}>
              <th scope="row" className={`px-2 py-2 text-left font-medium text-[var(--foreground)] max-[639px]:px-1.5 ${i ? "border-t border-[var(--border)]" : ""}`}><span className="flex min-w-0 items-center gap-2"><span className="contents max-[639px]:hidden"><Avatar {...av.get(r.id)} /></span><span className="truncate">{r.name}</span></span></th>
              {PILLARS.map((p) => {
                const c = r.totals[p];
                return <td key={p} data-pillar={p} className={`px-2 py-2 tabular-nums max-[639px]:px-1.5 ${i ? "border-t border-[var(--border)]" : ""}`}>{c.total ? <span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-[9px] w-[9px] rounded-[3px]" style={{ background: pillarVar(p) }} />{c.done}/{c.total}</span> : <span className="text-[var(--text-secondary)]">—</span>}</td>;
              })}
              <td data-ustav-streak={r.streak === null ? "count" : r.streak} className={`px-2 py-2 text-[var(--text-secondary)] max-[639px]:px-1.5 ${i ? "border-t border-[var(--border)]" : ""}`}>{r.streak === null ? t.fullDays(r.full, r.of) : t.streakDays(r.streak)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
