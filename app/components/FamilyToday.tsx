"use client";

/**
 * «Сегодня» (bus 171; bus 182 G2, approved mockup «Компактнее»): the greeting with the date and one primary «+ Добавить»,
 * one dark summary strip (ring, what is left, the most urgent item, decisions waiting, events today, one link), then two
 * columns — «Мои дела» (a tick completes the item through the existing routes, optimistically; «+ Добавить дело»
 * inline) | «Расписание», «Ждёт решения», «Документы», «Семья» as one compact line — and «Принцип недели» as one line at
 * the bottom. A block without data is not shown at all; when everything is empty, one calm line. «Здоровье» and
 * «Вечерний вопрос» live on the person's own page now (FamilyOsPerson).
 * Everything comes from the server model (app/lib/family-today.mjs). A child's model has no adult blocks at all.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Cake } from "lucide-react";
import { mostUrgent, shortNames } from "../lib/family-today.mjs";
import { avatars as avatarsOf } from "../lib/family-avatars.mjs";
import { DOC_LABELS, fmtDocDate } from "../lib/family-docs.mjs";
import { tx, typograph } from "../lib/typograph.mjs";
import { BTN_PRIMARY, BTN_SECONDARY, HEAD, HEAD_ACT, HEAD_H1, HEAD_LINE, HEAD_TEXT } from "../lib/family-ui";
import { osSend, TodayBoard } from "./FamilyBoard";
import { TodayPrinciple, TodayRecognition } from "./FamilyKodeks";
import type { OsMyBoard, OsBoard, OsPerson, OsPrinciple, OsRecognition, OsKodeksPrinciple, OsReminder } from "../lib/family-os";
import { ruPlural } from "../lib/family-routines.mjs";
import { PILLAR_NAMES, progressOf } from "../lib/family-ustav.mjs";
import { PillarLine, PillarTiles } from "./FamilyUstav";

type Lang = "EN" | "RU";
type Item = { key: string; type: "task" | "routine"; id: string; title: string; state?: string; kind?: string; done: boolean; checkable: boolean; nudge: boolean; time: string | null; slot: string | null; inProgress: boolean; overdue?: boolean; pillar?: string | null; until?: string | null; now?: boolean };
type Sched = { key: string; kind: "council" | "event" | "birthday"; time: string | null; title: string; age: number | null };
type Decision = { key: string; type: "task" | "plan"; title: string | null; who: string; why: "declined" | "not_accepted" | "plan"; date?: string; count?: number };
type FamilyRow = { id: string; name: string; open: number; done: number; total: number; current: string | null; routines: { done: number; total: number } | null; me: boolean };
export type TodayModel = {
  child: boolean; adult: boolean; owner: boolean; today: string; greeting: string; name?: string | null;
  items: Item[]; newTasks: number; paused: boolean; summary: { decisions: number | null }; canAdd: boolean;
  /** bus 183 U2: the day carries the «Устав» — the list is its timeline, with the progress per pillar. */
  ustav?: boolean; progress?: Record<string, { done: number; total: number }> | null;
  schedule: Sched[] | null; decisions: Decision[] | null; family: FamilyRow[] | null;
};

const T = {
  RU: {
    brief: "Сводка дня", add: "+ Добавить", addThing: "+ Добавить дело", what: "Что сделать", at: "Время (необязательно)", save: "Добавить", cancel: "Отмена",
    added: "Добавлено.", addedPlan: "Добавлено в план на сегодня — появится после утверждения плана.",
    mine: "Мои дела", left: (n: number) => `осталось ${n}`, allTasks: "Все задачи", schedule: "Расписание", calendar: "Календарь", waiting: "Ждёт решения", open: "Открыть",
    family: "Семья", people: "Люди", docs: "Документы", decisions: "Решения",
    task: "задача", routine: "распорядок", chore: "дело", rotation: "по очереди", inProgress: "в работе", overdue: "просрочено", doneChip: "готово", parents: "решают родители",
    slot: { morning: "утром", after_school: "после школы", after_dinner: "после ужина", evening: "вечером" } as Record<string, string>, by: "до",
    check: (s: string) => `Отметить: ${s}`, error: "Не удалось сохранить — попробуй ещё раз.", stillDoing: "Ещё делаешь?", finish: "Готово", goOn: "Продолжаю",
    paused: "День без ритма — распорядок на сегодня на паузе.", allDay: "весь день",
    council: "Семейный совет", birthday: (age: number | null) => (age ? `день рождения · ${age}` : "день рождения"), event: "событие",
    declined: "не может взяться", notAccepted: "не принято вовремя", plan: (n: number) => `План на завтра · ${n} ${ruPlural(n, ["задача", "задачи", "задач"])}`,
    things: (n: number) => `${n} ${ruPlural(n, ["дело", "дела", "дел"])}`, now: "сейчас",
    leadLeft: (n: number) => `Осталось ${n} ${ruPlural(n, ["дело", "дела", "дел"])}.`, urgent: "Срочное —", leadDone: "Все дела на сегодня сделаны.", leadNone: "Дел на сегодня нет.",
    eventsToday: (n: number) => `${n} ${ruPlural(n, ["событие", "события", "событий"])} сегодня`, decisionsChip: (n: number) => `${n} ${ruPlural(n, ["решение ждёт", "решения ждут", "решений ждут"])}`,
    progress: (d: number, n: number) => `Сделано ${d} из ${n}`, calm: "Сегодня всё спокойно: дел, событий и решений нет.",
    expired: "истёк", until: (d: string) => `до ${d}`,
    hi: (n: string | null) => (n ? `Привет, ${n}!` : "Привет!"), kidLeft: (n: number) => `у тебя ${n} ${ruPlural(n, ["дело", "дела", "дел"])}`, allDone: "всё сделано", nothing: "дел на сегодня нет",
    heroLabel: "Сегодня", heroOf: (d: number, n: number) => `${d} из ${n}`, heroLeft: (n: number) => `Ещё ${n} — и день закрыт.`, heroDone: "Все дела на сегодня сделаны. Молодец!", heroEmpty: "На сегодня дел нет.",
    myTasks: "Мои дела", myDay: "Мой день", tapHint: "Нажми на дело, когда сделаешь.", waitParents: "ждёт решения родителей",
  },
  EN: {
    brief: "Today at a glance", add: "+ Add", addThing: "+ Add a thing to do", what: "What to do", at: "Time (optional)", save: "Add", cancel: "Cancel",
    added: "Added.", addedPlan: "Added to today's plan — it shows once the plan is approved.",
    mine: "My things", left: (n: number) => `${n} left`, allTasks: "All tasks", schedule: "Schedule", calendar: "Calendar", waiting: "Waiting for a decision", open: "Open",
    family: "Family", people: "People", docs: "Documents", decisions: "Decisions",
    task: "task", routine: "routine", chore: "chore", rotation: "in turns", inProgress: "in progress", overdue: "overdue", doneChip: "done", parents: "parents decide",
    slot: { morning: "in the morning", after_school: "after school", after_dinner: "after dinner", evening: "in the evening" } as Record<string, string>, by: "by",
    check: (s: string) => `Tick off: ${s}`, error: "Could not save — please try again.", stillDoing: "Still on it?", finish: "Done", goOn: "Still going",
    paused: "A day without rhythm — today's routine is paused.", allDay: "all day",
    council: "Family council", birthday: (age: number | null) => (age ? `birthday · ${age}` : "birthday"), event: "event",
    declined: "can't take it", notAccepted: "not accepted in time", plan: (n: number) => `Tomorrow's plan · ${n} ${n === 1 ? "task" : "tasks"}`,
    things: (n: number) => `${n} ${n === 1 ? "thing" : "things"}`, now: "now",
    leadLeft: (n: number) => `${n} ${n === 1 ? "thing" : "things"} left.`, urgent: "Most urgent:", leadDone: "Everything for today is done.", leadNone: "Nothing to do today.",
    eventsToday: (n: number) => `${n} ${n === 1 ? "event" : "events"} today`, decisionsChip: (n: number) => `${n} ${n === 1 ? "decision waits" : "decisions wait"}`,
    progress: (d: number, n: number) => `${d} of ${n} done`, calm: "A quiet day: no things to do, events or decisions.",
    expired: "expired", until: (d: string) => `until ${d}`,
    hi: (n: string | null) => (n ? `Hi, ${n}!` : "Hi!"), kidLeft: (n: number) => `${n} thing${n === 1 ? "" : "s"} to do`, allDone: "all done", nothing: "nothing to do today",
    heroLabel: "Today", heroOf: (d: number, n: number) => `${d} of ${n}`, heroLeft: (n: number) => `${n} more and the day is done.`, heroDone: "Everything for today is done. Well done!", heroEmpty: "Nothing to do today.",
    myTasks: "My things", myDay: "My day", tapHint: "Tap a thing when it is done.", waitParents: "waiting for your parents",
  },
};

// The compact scale (bus 182): text-fos-* sizes, card padding 14, gaps 11; weights 400 / 500 / 600 only.
const CARD = "rounded-[var(--fos-radius)] border border-[var(--border)] bg-[var(--fos-panel)] px-4 py-3.5 shadow-[var(--fos-shadow)]";
const CARD_H = "flex min-w-0 items-baseline gap-2 text-fos-h2 font-semibold text-[var(--foreground)]";
const MORE = "ml-auto inline-flex min-h-11 flex-none items-center gap-1 rounded-md text-fos-sm font-medium text-[var(--accent)] hover:underline hover:underline-offset-4";
const ROW = "flex items-center gap-[11px] border-t border-[var(--border)] py-1.5 first:border-t-0";
const SUB = "truncate text-fos-cap text-[var(--text-secondary)]";
const ADD = "mt-2 flex min-h-11 w-full items-center gap-2 rounded-[10px] border border-dashed border-[var(--fos-control)] px-2.5 text-fos-sm text-[var(--text-secondary)] hover:border-[var(--fos-accent-2)] hover:text-[var(--foreground)]";
const PILL = { r: "bg-[var(--fos-red-soft)] text-[var(--destructive)]", g: "bg-[var(--ok-soft)] text-[var(--ok)]", a: "bg-[var(--warn-soft)] text-[var(--fos-amber)]", b: "bg-[var(--fos-blue-soft)] text-[var(--fos-blue)]" };
const pill = (tone: keyof typeof PILL) => `whitespace-nowrap rounded-full px-2.5 py-0.5 text-fos-cap font-medium ${PILL[tone]}`;
// 16 px (1rem) in a field: iOS zooms the page on focus below that. Written as 1rem so the G1 size map leaves it alone.
const field = "block min-h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-[1rem] text-[var(--foreground)]";

function Ring({ done, total, label }: { done: number; total: number; label: string }) {
  const C = 100.5, off = C - C * (total ? done / total : 0);
  return (
    <span className="relative grid h-10 w-10 flex-none place-items-center" role="img" aria-label={label}>
      <svg width="40" height="40" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="20" cy="20" r="16" stroke="rgba(255,255,255,.18)" strokeWidth="4" fill="none" />
        <circle cx="20" cy="20" r="16" stroke="var(--fos-brief-ring)" strokeWidth="4" fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={off} style={{ transition: "stroke-dashoffset .5s" }} />
      </svg>
      <span aria-hidden="true" className="relative text-fos-cap font-semibold">{done}/{total}</span>
    </span>
  );
}

/** Expired documents and those ending within three months — own and (for the owner) the family's, each once. */
function urgentDocs(...lists: OsReminder[][]) {
  const seen = new Set<string>();
  return lists.flat().filter((r) => (r.tier === "expired" || r.tier === "lt3") && !seen.has(r.id) && Boolean(seen.add(r.id))).sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
}

function DocsCard({ t, lang, items, people }: { t: (typeof T)[Lang]; lang: Lang; items: OsReminder[]; people: OsPerson[] }) {
  const base = `/${lang === "EN" ? "en" : "ru"}/family/os`;
  return (
    // Documents are private: the card wears the private left rule (червлень, bus 157b D8).
    <section aria-labelledby="today-docs-h" data-today-docs="" className={`${CARD} border-l-2 border-l-[var(--pillar-health)]`}>
      <h2 id="today-docs-h" className={CARD_H}>{t.docs}</h2>
      <ul className="mt-1">
        {items.map((r) => {
          const who = people.find((x) => x.id === r.person_id);
          return (
            <li key={r.id} data-tier={r.tier ?? ""} className={ROW}>
              <div className="min-w-0 flex-1">
                <Link prefetch={false} href={`${base}/people/${r.person_id}#documents`} className="inline-flex min-h-6 max-w-full items-center truncate font-medium text-[var(--foreground)] underline decoration-transparent underline-offset-4 hover:decoration-[var(--accent)]">
                  {who ? `${lang === "EN" ? who.name_en : who.name_ru} — ` : ""}{DOC_LABELS[lang][r.type]}
                </Link>
                <p className={SUB} suppressHydrationWarning>{r.tier === "expired" ? t.expired : t.until(fmtDocDate(r.expiry_date, lang))}</p>
              </div>
              {r.tier === "expired" && <span className={pill("a")}>{t.expired}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function FamilyToday({ lang, model, dateLine, myBoard, board, people, meId, principle, recognitions, principles, reminders, familyReminders }: {
  lang: Lang; model: TodayModel; dateLine: string; myBoard: OsMyBoard | null; board: OsBoard | null; people: OsPerson[]; meId: string | null;
  principle: OsPrinciple | null; recognitions: OsRecognition[] | null; principles: OsKodeksPrinciple[] | null; reminders: OsReminder[]; familyReminders: OsReminder[];
}) {
  const t = tx(T, lang);
  const router = useRouter();
  const base = `/${lang === "EN" ? "en" : "ru"}/family/os`;
  const ty = (s: string) => (lang === "RU" ? typograph(s) : s);
  // Optimistic ticks: key → done. The server's answer replaces them on the next refresh.
  const [over, setOver] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const [addMsg, setAddMsg] = useState("");
  const items = model.items.map((x) => (x.key in over ? { ...x, done: over[x.key] } : x));
  const done = items.filter((x) => x.done).length;

  const tick = async (x: Item) => {
    const next = !x.done;
    setErr(""); setOver((o) => ({ ...o, [x.key]: next }));
    const r = x.type === "task"
      ? await osSend("POST", `tasks/${x.id}/done`)
      : await osSend("POST", `${x.kind === "rotation" ? "rotations" : "routines"}/${x.id}/check`, { date: model.today, done: next });
    if (!r?.ok) { setOver((o) => { const n = { ...o }; delete n[x.key]; return n; }); setErr(t.error); return; }
    if (x.type === "task") router.refresh();
  };
  const answer = async (x: Item, action: "done" | "continue") => {
    const r = await osSend("POST", `tasks/${x.id}/${action}`);
    if (r?.ok) router.refresh(); else setErr(t.error);
  };
  // A task has a deadline («до 18:00»); a routine has a time of day («07:30»).
  const when = (x: Item) => (x.time ? (x.type === "task" ? `${t.by} ${x.time}` : x.time) : x.slot ? t.slot[x.slot] ?? "" : "");
  const typeLabel = (x: Item) => (x.type === "task" ? t.task : x.kind === "rotation" ? t.rotation : x.kind === "chore" ? t.chore : t.routine);
  // bus 183 U2: on the timeline the time is in its own column; the line under the title names the pillar (the colour is
  // never the only carrier), the end time and, for a board task, that it is one.
  const ustavSub = (x: Item) => [x.pillar ? PILLAR_NAMES[lang][x.pillar] : x.type === "task" ? "" : typeLabel(x), x.until ? `${t.by} ${x.until}` : "", x.type === "task" ? (x.time ? `${t.task} · ${t.by} ${x.time}` : t.task) : x.time ? "" : when(x)];

  // bus 182 G2: a parent adds a task for themselves to today's plan (the board's own route) and takes it at once; anyone
  // else adds a routine or chore on their own page.
  // The form mounts only on this click, so its field takes the focus itself (autoFocus; WebKit too).
  const openAdd = () => { setAddMsg(""); setAdding(true); };
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form), at = String(f.get("due_time") ?? "");
    const r = await osSend("POST", `plan/${model.today}/tasks`, { title: String(f.get("title") ?? "").trim(), assignee_id: meId, ...(at ? { due_time: at } : {}) });
    if (!r?.ok) { setAddMsg(t.error); return; }
    const made = (await r.json().catch(() => null)) as { id?: string; state?: string } | null;
    if (made?.id && made.state === "approved") await osSend("POST", `tasks/${made.id}/accept`);
    form.reset(); setAdding(false); setAddMsg(made?.state === "approved" ? t.added : t.addedPlan); router.refresh();
  };

  // bus 172 P3: a child's «Мой день» (ChildDay, below). The model already holds no adult block for a child.
  if (model.child) return <ChildDay t={t} lang={lang} model={model} items={items} done={done} tick={tick} answer={answer} err={err} when={when} dateLine={dateLine}
    myBoard={myBoard} people={people} meId={meId} principle={principle} recognitions={recognitions} principles={principles} reminders={reminders} />;

  const left = items.length - done;
  const top = mostUrgent(items) as Item | null;
  const decisionsN = model.summary.decisions ?? 0;
  const schedule = model.schedule ?? [];
  const decisions = model.adult ? model.decisions ?? [] : [];
  const busy = model.adult ? (model.family ?? []).filter((f) => !f.me && (f.open > 0 || f.current)) : [];
  const av = busy.length ? avatarsOf(busy.map((f) => ({ id: f.id, name: f.name }))) as Map<string, { text: string; bg: string }> : null;
  const short = shortNames(model.family ?? []);
  const docs = urgentDocs(reminders, familyReminders);
  const newTasks = Boolean(myBoard && myBoard.new.length > 0);
  const ownPage = meId ? `${base}/people/${meId}#routines` : null;

  const showMine = items.length > 0 || model.paused || adding || newTasks || Boolean(addMsg);
  const showRight = schedule.length > 0 || decisions.length > 0 || docs.length > 0 || busy.length > 0;
  const showBrief = items.length > 0 || decisionsN > 0 || schedule.length > 0;
  // The strip's one link: to «Решения» while decisions wait («Все задачи» is already on «Мои дела»).
  const go = decisionsN > 0 ? { href: `${base}/council`, label: t.decisions } : null;
  const recognition = meId && principles && recognitions
    ? <TodayRecognition lang={lang} people={people} meId={meId} principles={principles} current={principle?.index ?? 0} items={recognitions} /> : null;

  return (
    <div data-today="" className="pb-8">
      <header className={`mb-[18px] ${HEAD}`}>
        <div className={HEAD_TEXT}>
          <h1 id="today-h" className={`font-serif text-fos-h1 ${HEAD_H1}`}>{model.greeting}</h1>
          <p className={`mt-1 text-fos-sm text-[var(--text-secondary)] ${HEAD_LINE}`} suppressHydrationWarning>{dateLine}</p>
        </div>
        {model.canAdd
          ? <button type="button" data-today-add="" onClick={openAdd} className={`${BTN_PRIMARY} ${HEAD_ACT}`}>{t.add}</button>
          : ownPage && model.adult ? <Link prefetch={false} href={ownPage} data-today-add="" className={`${BTN_PRIMARY} ${HEAD_ACT}`}>{t.add}</Link> : null}
      </header>

      {showBrief && (
        <section aria-labelledby="brief-h" data-brief="" className="mb-[11px] flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[var(--fos-radius)] bg-[linear-gradient(135deg,var(--fos-brief-from),var(--fos-brief-to))] px-[18px] py-3 text-fos-sm text-[var(--fos-brief-text)] shadow-[var(--fos-shadow)] [:root.hc_&]:border [:root.hc_&]:border-[var(--border)] [:root.hc_&]:text-[var(--foreground)]">
          <h2 id="brief-h" className="sr-only">{t.brief}</h2>
          {items.length > 0 && <Ring done={done} total={items.length} label={t.progress(done, items.length)} />}
          <p data-summary="" aria-live="polite" className="min-w-0 max-[559px]:flex-1 max-[559px]:basis-[200px]">
            <b className="font-medium text-white [:root.hc_&]:text-[var(--foreground)]">{items.length === 0 ? t.leadNone : left === 0 ? t.leadDone : t.leadLeft(left)}</b>
            {top && left > 0 && <> {t.urgent} {lang === "EN" ? `“${top.title}”` : `«${ty(top.title)}»`}</>}
          </p>
          {decisionsN > 0 && <><span aria-hidden="true" className="h-1 w-1 rounded-full bg-current opacity-50 max-[559px]:hidden" /><span data-brief-decisions="">{t.decisionsChip(decisionsN)}</span></>}
          {schedule.length > 0 && <><span aria-hidden="true" className="h-1 w-1 rounded-full bg-current opacity-50 max-[559px]:hidden" /><span data-brief-events="">{t.eventsToday(schedule.length)}</span></>}
          {go && <Link prefetch={false} href={go.href} className="ml-auto inline-flex min-h-11 items-center gap-1 font-medium text-[var(--fos-brief-ring)] hover:underline hover:underline-offset-4 [:root.hc_&]:text-[var(--accent)]">{go.label}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>}
        </section>
      )}

      {!showBrief && !showMine && !showRight && <p data-today-calm="" className="text-[var(--text-secondary)]">{t.calm}</p>}

      {(showMine || showRight) && (
        <div className={`grid items-start gap-[11px] ${showMine && showRight ? "min-[900px]:grid-cols-[1.55fr_1fr]" : ""}`}>
          {showMine && (
            <div className="grid min-w-0 gap-[11px]">
              <section aria-labelledby="mine-h" data-my-day="" className={CARD}>
                <div className="flex items-center gap-2">
                  <h2 id="mine-h" className={CARD_H}>{t.mine}{left > 0 && <span className="text-fos-sm font-normal text-[var(--muted)]">{t.left(left)}</span>}</h2>
                  <Link prefetch={false} href={`${base}/board`} className={MORE}>{t.allTasks}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>
                </div>
                {model.paused && <p className="mt-1 rounded-[10px] border border-dashed border-[var(--border)] px-3 py-2 text-fos-sm text-[var(--text-secondary)]">{t.paused}</p>}
                {/* the tiles follow the optimistic ticks like the list and the ring (a routine tick does not refresh the page) */}
                {model.ustav && <PillarTiles lang={lang} progress={progressOf(items)} className="mb-1 mt-2" />}
                {items.length > 0 && (
                  <ul className="mt-1" {...(model.ustav ? { "data-timeline": "" } : {})}>
                    {items.map((x) => (
                      <li key={x.key} data-item={x.type} data-done={x.done ? "1" : "0"} data-pillar={x.pillar ?? undefined} data-now={x.now ? "" : undefined}
                        className={`${ROW} ${x.now ? "-mx-2 rounded-[10px] border-t-transparent bg-[var(--accent-soft)] px-2 [&+li]:border-t-transparent" : ""}`}>
                        {model.ustav && <><span className="w-11 flex-none text-fos-sm font-medium tabular-nums text-[var(--foreground)]">{x.time ?? ""}</span><PillarLine pillar={x.pillar ?? null} className="my-0.5" /></>}
                        <button type="button" role="checkbox" aria-checked={x.done} aria-label={t.check(x.title)} disabled={!x.checkable || (x.type === "task" && x.done)} onClick={() => tick(x)}
                          className="-ml-3 grid h-11 w-11 flex-none place-items-center rounded-[10px] disabled:cursor-default">
                          <span aria-hidden="true" className={`grid h-5 w-5 place-items-center rounded-[6px] border-2 transition-colors ${x.done ? "border-[var(--ok)] bg-[var(--ok)] text-[var(--fos-on-ok)]" : "border-[var(--fos-control)]"}`}>
                            {x.done && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>}
                          </span>
                        </button>
                        <div className="-ml-1.5 min-w-0 flex-1">
                          <p className={`truncate font-medium ${x.done ? "font-normal text-[var(--muted)] line-through" : "text-[var(--foreground)]"}`}>{ty(x.title)}</p>
                          <p className={SUB}>{(model.ustav ? ustavSub(x) : [typeLabel(x), when(x)]).filter(Boolean).join(" · ")}</p>
                          {x.nudge && (
                            <div data-nudge="" className="mt-1.5 flex flex-wrap items-center gap-2 text-fos-sm">
                              <span className="text-[var(--text-secondary)]">{t.stillDoing}</span>
                              <button type="button" onClick={() => answer(x, "done")} className={BTN_PRIMARY}>{t.finish}</button>
                              <button type="button" onClick={() => answer(x, "continue")} className={BTN_SECONDARY}>{t.goOn}</button>
                            </div>
                          )}
                        </div>
                        {x.done ? <span className={pill("g")}>{t.doneChip}</span> : x.state === "declined" ? <span className={pill("a")}>{t.parents}</span> : x.overdue ? <span data-overdue="" className={pill("r")}>{t.overdue}</span> : x.inProgress ? <span className={pill("b")}>{t.inProgress}</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
                <p role="status" aria-live="polite" className="text-fos-sm text-[var(--destructive)] empty:hidden">{err}</p>
                {model.canAdd ? (adding ? (
                  <form data-quick-add="" onSubmit={add} className="mt-2 grid gap-2 min-[560px]:grid-cols-[1fr_9rem_auto_auto] min-[560px]:items-end">
                    <label className="text-fos-cap text-[var(--text-secondary)]">{t.what}<input autoFocus name="title" required maxLength={160} className={`${field} mt-1`} /></label>
                    <label className="text-fos-cap text-[var(--text-secondary)]">{t.at}<input name="due_time" type="time" className={`${field} mt-1`} /></label>
                    <button type="submit" className={BTN_PRIMARY}>{t.save}</button>
                    <button type="button" onClick={() => { setAdding(false); setAddMsg(""); }} className={BTN_SECONDARY}>{t.cancel}</button>
                  </form>
                ) : <button type="button" data-quick-add-open="" onClick={openAdd} className={ADD}>{t.addThing}</button>)
                  : ownPage ? <Link prefetch={false} href={ownPage} data-quick-add-open="" className={ADD}>{t.addThing}</Link> : null}
                <p role="status" aria-live="polite" className="mt-1 text-fos-sm text-[var(--text-secondary)] empty:hidden">{addMsg}</p>
              </section>
              {newTasks && myBoard && (
                <div className={`${CARD} [&_[data-new-tasks]]:mt-0`}>
                  <TodayBoard lang={lang} data={myBoard} board={board} people={people} me={meId ? { id: meId, kind: "adult" } : null} only="new" />
                </div>
              )}
            </div>
          )}

          {showRight && (
            <div className={`grid min-w-0 gap-[11px] ${showMine ? "" : "max-w-[640px]"}`}>
              {schedule.length > 0 && (
                <section aria-labelledby="sched-h" data-schedule="" className={CARD}>
                  <div className="flex items-center gap-2"><h2 id="sched-h" className={CARD_H}>{t.schedule}</h2><Link prefetch={false} href={`${base}/calendar`} className={MORE}>{t.calendar}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link></div>
                  <ul className="mt-1">
                    {schedule.map((e) => (
                      <li key={e.key} data-event={e.kind} className={ROW}>
                        <span className="w-12 flex-none whitespace-nowrap text-fos-sm font-medium text-[var(--foreground)]">{e.time ?? <span className="text-fos-cap font-normal text-[var(--text-secondary)]">{t.allDay}</span>}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[var(--foreground)]">{e.kind === "council" ? t.council : ty(e.title)}</p>
                          {e.kind !== "council" && <p className={SUB}>{e.kind === "birthday" ? t.birthday(e.age) : t.event}</p>}
                        </div>
                        {e.kind === "birthday" && <Cake aria-hidden="true" className="h-4 w-4 text-[var(--fos-plum)]" />}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {decisions.length > 0 && (
                <section aria-labelledby="dec-h" data-decisions="" className={CARD}>
                  <div className="flex items-center gap-2"><h2 id="dec-h" className={CARD_H}>{t.waiting}</h2><Link prefetch={false} href={`${base}/council`} className={MORE}>{t.open}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link></div>
                  <ul className="mt-1">
                    {decisions.slice(0, 3).map((d) => (
                      <li key={d.key} data-decision={d.why} className={ROW}>
                        <div className="min-w-0 flex-1 py-1">
                          <p className="truncate font-medium text-[var(--foreground)]">{d.type === "plan" ? t.plan(d.count ?? 0) : ty(d.title ?? "")}</p>
                          {d.type === "task" && <p className={SUB}>{[d.who, d.why === "declined" ? t.declined : t.notAccepted].filter(Boolean).join(" · ")}</p>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {docs.length > 0 && <DocsCard t={t} lang={lang} items={docs} people={people} />}
              {busy.length > 0 && (
                <section aria-labelledby="fam-h" data-family-today="" className={CARD}>
                  <div className="flex items-center gap-2"><h2 id="fam-h" className={CARD_H}>{t.family}</h2><Link prefetch={false} href={`${base}/people`} className={MORE}>{t.people}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link></div>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-fos-sm text-[var(--text-secondary)]">
                    {busy.map((f) => (
                      <li key={f.id} data-member="" className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true" style={{ background: av?.get(f.id)?.bg }} className="grid h-6 w-6 flex-none place-items-center rounded-full text-fos-cap font-semibold text-white">{av?.get(f.id)?.text}</span>
                        <span className="truncate"><span className="font-medium text-[var(--foreground)]">{short.get(f.id) ?? f.name}</span> {f.current ? `${t.now}: ${ty(f.current)}` : t.things(f.open)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {principle ? <TodayPrinciple lang={lang} principle={principle}>{recognition}</TodayPrinciple>
        : recognition && <div className="mt-[11px] flex flex-wrap items-center gap-x-2 text-fos-sm">{recognition}</div>}
    </div>
  );
}

/**
 * bus 172 P3: a child's «Мой день» — big task cards (the tick is the same «Готово» / routine check as «Сегодня»),
 * today's schedule and the day's progress. No star counter: Family OS keeps no stars or points for anyone, so none is
 * shown. New tasks are accepted (or «Не могу») here, as on «Сегодня». bus 182 G2: the same rules — no empty blocks
 * (the hero says when there is nothing to do), the principle as one line, «Здоровье» on the child's own page.
 */
function ChildDay({ t, lang, model, items, done, tick, answer, err, when, dateLine, myBoard, people, meId, principle, recognitions, principles, reminders }: {
  t: (typeof T)[Lang]; lang: Lang; model: TodayModel; items: Item[]; done: number; tick: (x: Item) => void; answer: (x: Item, a: "done" | "continue") => void; err: string;
  when: (x: Item) => string; dateLine: string; myBoard: OsMyBoard | null; people: OsPerson[]; meId: string | null;
  principle: OsPrinciple | null; recognitions: OsRecognition[] | null; principles: OsKodeksPrinciple[] | null; reminders: OsReminder[];
}) {
  const base = `/${lang === "EN" ? "en" : "ru"}/family/os`;
  const ty = (s: string) => (lang === "RU" ? typograph(s) : s);
  const left = items.length - done;
  const schedule = model.schedule ?? [];
  const docs = urgentDocs(reminders);
  const recognition = meId && principles && recognitions
    ? <TodayRecognition lang={lang} people={people} meId={meId} principles={principles} current={principle?.index ?? 0} items={recognitions} councilLink={false} /> : null;
  return (
    <div data-today="" data-child-day="" className="pb-8">
      <header className="mb-[18px]">
        <h1 id="today-h" className="font-serif text-fos-h1">{t.hi(model.name ?? null)}</h1>
        <p className="mt-1 text-fos-sm text-[var(--text-secondary)]" suppressHydrationWarning>{dateLine} · {items.length === 0 ? t.nothing : left ? t.kidLeft(left) : t.allDone}</p>
      </header>
      <section aria-labelledby="kid-hero-h" data-kid-hero="" className="rounded-[18px] bg-[linear-gradient(135deg,#3b5fc4,#6a42c9_60%,#a8467f)] px-5 py-4 text-white shadow-[0_12px_32px_rgba(90,70,200,.24)] [:root.hc_&]:border [:root.hc_&]:border-[var(--border)] [:root.hc_&]:bg-none [:root.hc_&]:text-[var(--foreground)]">
        <h2 id="kid-hero-h" className="text-fos-sm font-medium">{t.heroLabel}</h2>
        <p className="mt-0.5 text-[24px] font-semibold leading-tight">{t.heroOf(done, items.length)}</p>
        <div aria-hidden="true" className="mt-2 h-2 max-w-md overflow-hidden rounded-full bg-white/25"><i className="block h-full rounded-full bg-white" style={{ width: `${items.length ? Math.round((done / items.length) * 100) : 0}%` }} /></div>
        <p aria-live="polite" className="mt-2 text-fos-sm">{items.length === 0 ? t.heroEmpty : left ? t.heroLeft(left) : t.heroDone}</p>
      </section>

      {myBoard && myBoard.new.length > 0 && <div className={`${CARD} mt-[11px] [&_[data-new-tasks]]:mt-0`}><TodayBoard lang={lang} data={myBoard} board={null} people={people} me={meId ? { id: meId, kind: "child" } : null} only="new" /></div>}

      {(items.length > 0 || model.paused || schedule.length > 0 || docs.length > 0) && (
        <div className="mt-[11px] grid items-start gap-[11px] min-[900px]:grid-cols-2">
          {(items.length > 0 || model.paused) && (
            <section aria-labelledby="kid-tasks-h" data-my-day="" className={CARD}>
              <h2 id="kid-tasks-h" className={CARD_H}>{t.myTasks}</h2>
              {model.paused && <p className="mt-2 rounded-[10px] border border-dashed border-[var(--border)] px-3 py-2 text-fos-sm text-[var(--text-secondary)]">{t.paused}</p>}
              {items.length > 0 && (
                <>
                  <p className="mb-2.5 mt-0.5 text-fos-cap text-[var(--text-secondary)]">{t.tapHint}</p>
                  {model.ustav && <PillarTiles lang={lang} progress={progressOf(items)} className="mb-2.5" />}
                  <ul className="grid gap-2" {...(model.ustav ? { "data-timeline": "" } : {})}>
                    {items.map((x) => (
                      <li key={x.key} data-item={x.type} data-done={x.done ? "1" : "0"} data-pillar={x.pillar ?? undefined} data-now={x.now ? "" : undefined}>
                        <button type="button" role="checkbox" aria-checked={x.done} aria-label={t.check(x.title)} disabled={!x.checkable || (x.type === "task" && x.done)} onClick={() => tick(x)} data-kid-task=""
                          className={`flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 px-3.5 py-2.5 text-left font-medium transition-colors disabled:cursor-default ${x.done ? "border-[var(--ok)] bg-[var(--ok-soft)] text-[var(--muted)] line-through" : `${x.now ? "border-[var(--fos-gold-line)] bg-[var(--accent-soft)]" : "border-[var(--border)] bg-[var(--fos-panel)]"} text-[var(--foreground)] enabled:hover:border-[var(--fos-blue)]`}`}>
                          {/* bus 183 U2 (mockup «Мой день»): the time, the pillar's colour line, then the thing to do */}
                          {model.ustav && <><span className="w-11 flex-none text-fos-sm tabular-nums no-underline">{x.time ?? ""}</span><PillarLine pillar={x.pillar ?? null} /></>}
                          <span className="min-w-0 flex-1">
                            <span className="block">{ty(x.title)}</span>
                            {(model.ustav ? Boolean(x.pillar || x.until) || x.state === "declined" || x.inProgress : (when(x) || x.state === "declined" || x.inProgress)) && <span className="mt-0.5 block text-fos-cap font-normal text-[var(--text-secondary)] no-underline">{[model.ustav ? [x.pillar ? PILLAR_NAMES[lang][x.pillar] : "", x.until ? `${t.by} ${x.until}` : ""].filter(Boolean).join(" · ") : when(x), x.state === "declined" ? t.waitParents : x.inProgress ? t.inProgress : ""].filter(Boolean).join(" · ")}</span>}
                          </span>
                          <span aria-hidden="true" className={`grid h-8 w-8 flex-none place-items-center rounded-full border-2 ${x.done ? "border-[var(--ok)] bg-[var(--ok)] text-[var(--fos-on-ok)]" : "border-[var(--fos-control)]"}`}>
                            {x.done && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>}
                          </span>
                        </button>
                        {x.nudge && (
                          <div data-nudge="" className="mt-1.5 flex flex-wrap items-center gap-2 px-1 text-fos-sm">
                            <span className="text-[var(--text-secondary)]">{t.stillDoing}</span>
                            <button type="button" onClick={() => answer(x, "done")} className={BTN_PRIMARY}>{t.finish}</button>
                            <button type="button" onClick={() => answer(x, "continue")} className={BTN_SECONDARY}>{t.goOn}</button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p role="status" aria-live="polite" className="text-fos-sm text-[var(--destructive)] empty:hidden">{err}</p>
            </section>
          )}

          {(schedule.length > 0 || docs.length > 0) && (
            <div className="grid min-w-0 gap-[11px]">
              {schedule.length > 0 && (
                <section aria-labelledby="kid-day-h" data-schedule="" className={CARD}>
                  <div className="flex items-center gap-2"><h2 id="kid-day-h" className={CARD_H}>{t.myDay}</h2><Link prefetch={false} href={`${base}/calendar`} className={MORE}>{t.calendar}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link></div>
                  <ul className="mt-1">
                    {schedule.map((e) => (
                      <li key={e.key} data-event={e.kind} className={ROW}>
                        <span className="w-12 flex-none whitespace-nowrap text-fos-sm font-medium">{e.time ?? <span className="text-fos-cap font-normal text-[var(--text-secondary)]">{t.allDay}</span>}</span>
                        <p className="min-w-0 flex-1 truncate py-1 font-medium">{e.kind === "council" ? t.council : e.kind === "birthday" ? `${ty(e.title)} — ${t.birthday(e.age)}` : ty(e.title)}</p>
                        {e.kind === "birthday" && <Cake aria-hidden="true" className="h-4 w-4 text-[var(--fos-plum)]" />}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {docs.length > 0 && <DocsCard t={t} lang={lang} items={docs} people={people} />}
            </div>
          )}
        </div>
      )}

      {principle ? <TodayPrinciple lang={lang} principle={principle} link={false}>{recognition}</TodayPrinciple>
        : recognition && <div className="mt-[11px] flex flex-wrap items-center gap-x-2 text-fos-sm">{recognition}</div>}
    </div>
  );
}
