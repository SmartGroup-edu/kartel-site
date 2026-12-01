"use client";

/**
 * Person page blocks for Stage 3b (bus 79): goals, health and education notes, the calendar link (bus 183 U4: «Google Календарь»).
 * The service decides what is visible; these components only show what they were given.
 * - Goals: only the owner adds, checks in or shares (a child's goals are only what the child entered).
 * - Notes: encrypted and logged by the service; no AI touches them.
 * - Calendar link: the person's own; shown once when made; can be changed or switched off any time.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import Disclosure from "./Disclosure";
import { fmtFamilyDate } from "../lib/family-docs.mjs";
import type { OsGoals, OsGoal, OsNotes, OsIcs } from "../lib/family-os";
import { BTN_PRIMARY, BTN_SECONDARY, CARD_LABEL, OS_H2, OS_H3, RULE_GOALS } from "../lib/family-ui";
import { tx } from "../lib/typograph.mjs";
import { icsLinks } from "../lib/family-ics.mjs";

type Lang = "EN" | "RU";
const T = {
  RU: {
    goals: "Цели", noGoals: "Целей пока нет.", addGoal: "Добавить цель", goalTitle: "Цель", sphere: "Сфера", visibility: "Кто видит", add: "Добавить",
    spheres: { health: "Здоровье и спорт", learning: "Учёба и навыки", character: "Характер", finance: "Финансы", contribution: "Вклад в семью", joy: "Радость и хобби" } as Record<string, string>,
    vis: { owner: "Только я", guardians: "Я и родители", family: "Вся семья" } as Record<string, string>,
    week: "Как идёт на этой неделе?", confirmFamily: "Цель увидит вся семья?", yes: "Да, показать", no: "Отмена", moods: { on_track: "Иду по плану", slow: "Медленно", paused: "На паузе" } as Record<string, string>, note: "Пара слов (необязательно)", checkin: "Отметить неделю",
    checked: "На этой неделе отмечено", done: "Достигнуто", markDone: "Цель достигнута", reopen: "Вернуть в работу", archive: "Убрать", last: "Последние недели",
    notes: "Здоровье и учёба", noNotes: "Записей пока нет.", addNote: "Добавить запись", kind: "Раздел", kinds: { health: "Здоровье", education: "Учёба" } as Record<string, string>, title: "Заголовок", body: "Текст",
    notesHint: "Записи зашифрованы, каждое чтение записывается в журнал.",
    saved: "Сохранено.", error: "Не удалось сохранить — попробуй ещё раз.",
    woop: "План WOOP (необязательно)", woopHint: "Видишь только ты.", woopKeys: { wish: "Мечта", outcome: "Лучший результат", obstacle: "Главное препятствие", plan: "План «если — то»" } as Record<string, string>,
    woopPlaceholder: { wish: "Чего я хочу", outcome: "Как будет, когда получится", obstacle: "Что во мне может помешать", plan: "Если …, то я …" } as Record<string, string>, woopEdit: "Изменить план", woopSave: "Сохранить план",
  },
  EN: {
    goals: "Goals", noGoals: "No goals yet.", addGoal: "Add a goal", goalTitle: "Goal", sphere: "Area", visibility: "Who can see it", add: "Add",
    spheres: { health: "Health and sport", learning: "Learning and skills", character: "Character", finance: "Money", contribution: "Helping the family", joy: "Joy and hobbies" } as Record<string, string>,
    vis: { owner: "Only me", guardians: "Me and my parents", family: "The whole family" } as Record<string, string>,
    week: "How is it going this week?", confirmFamily: "The whole family will see this goal?", yes: "Yes, show it", no: "Cancel", moods: { on_track: "On track", slow: "Slowly", paused: "Paused" } as Record<string, string>, note: "A few words (optional)", checkin: "Check in this week",
    checked: "Checked in this week", done: "Reached", markDone: "Goal reached", reopen: "Back to in progress", archive: "Remove", last: "Recent weeks",
    notes: "Health and school", noNotes: "No notes yet.", addNote: "Add a note", kind: "Section", kinds: { health: "Health", education: "School" } as Record<string, string>, title: "Title", body: "Text",
    notesHint: "Notes are encrypted; every read is logged.",
    saved: "Saved.", error: "Could not save — please try again.",
    woop: "WOOP plan (optional)", woopHint: "Only you can see it.", woopKeys: { wish: "Wish", outcome: "Best outcome", obstacle: "Main obstacle", plan: "If–then plan" } as Record<string, string>,
    woopPlaceholder: { wish: "What I want", outcome: "How it will be when it works", obstacle: "What in me may get in the way", plan: "If …, then I …" } as Record<string, string>, woopEdit: "Change the plan", woopSave: "Save the plan",
  },
} as const;
type Dict = (typeof T)[Lang];

const field = "mt-1 block min-h-[46px] w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[16px] leading-6 text-[var(--foreground)]";
const label = "block text-[14px] font-medium text-[var(--text-secondary)]";
const btn = BTN_SECONDARY;
const primary = BTN_PRIMARY;
const send = (method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) =>
  fetch(`/api/family-os/${path}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin", cache: "no-store" }).catch(() => null);

export function FamilyGoals({ lang, personId, data }: { lang: Lang; personId: string; data: OsGoals }) {
  const t = tx(T, lang);
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const write = data.can.write;
  if (!write && data.goals.length === 0) return null; // nothing shared → nothing to show (or to reveal)
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const woop = Object.fromEntries(WOOP.map((k) => [k, String(f.get(`woop-${k}`) ?? "").trim()]).filter(([, v]) => v));
    const r = await send("POST", `people/${personId}/goals`, { title: String(f.get("title") ?? "").trim(), sphere: f.get("sphere"), visibility: f.get("visibility"), ...(Object.keys(woop).length ? { woop } : {}) });
    setMsg(r?.ok ? t.saved : t.error); if (r?.ok) { form.reset(); router.refresh(); }
  };
  return (
    <section id="goals" aria-labelledby="goals-h" data-goals="" className="mt-12 scroll-mt-24">
      <h2 id="goals-h" className={OS_H2}>{t.goals}</h2>
      {data.goals.length > 0 && (
        <ul className="mt-4 divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {data.goals.map((g) => <GoalRow key={g.id} t={t} lang={lang} g={g} write={write} visibilities={data.can.visibilities} />)}
        </ul>
      )}
      {write && (
        <Disclosure summary={t.addGoal} className="mt-4">
          <form onSubmit={add} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className={`${label} sm:col-span-2`}>{t.goalTitle}<input name="title" required maxLength={160} className={field} /></label>
            <label className={label}>{t.sphere}<select name="sphere" className={field}>{Object.entries(t.spheres).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className={label}>{t.visibility}<select name="visibility" className={field} defaultValue="owner">{data.can.visibilities.map((v) => <option key={v} value={v}>{t.vis[v]}</option>)}</select></label>
            <WoopFields t={t} prefix="woop" className="sm:col-span-2" />
            <div className="flex items-center gap-3 sm:col-span-2"><button type="submit" className={primary}>{t.add}</button><span role="status" aria-live="polite" className="text-[14px] text-[var(--muted)]">{msg}</span></div>
          </form>
        </Disclosure>
      )}
    </section>
  );
}

const WOOP = ["wish", "outcome", "obstacle", "plan"] as const;
/** WOOP (bus 86): four optional lines, owner-only (the service never returns them to anyone else). A plan, so gold
 *  (Рост, R0 25.11): its own rule in the «add a goal» form; inside a goal card the card's rule already says it. */
function WoopFields({ t, prefix, values = {}, className = "", ruled = true }: { t: Dict; prefix: string; values?: Record<string, string | undefined>; className?: string; ruled?: boolean }) {
  return (
    <fieldset data-woop-form="" className={`grid gap-3 sm:grid-cols-2 ${ruled ? RULE_GOALS : ""} ${className}`}>
      <legend className="text-[15px] font-medium text-[var(--foreground)]">{t.woop} <span className="font-normal text-[var(--muted)]">· {t.woopHint}</span></legend>
      {WOOP.map((k) => <label key={k} className={label}>{t.woopKeys[k]}<input name={`${prefix}-${k}`} maxLength={300} defaultValue={values[k] ?? ""} placeholder={t.woopPlaceholder[k]} className={field} /></label>)}
    </fieldset>
  );
}
function GoalWoop({ t, g, act }: { t: Dict; g: OsGoal; act: (p: Promise<Response | null>) => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const w = g.woop ?? {};
  const has = WOOP.some((k) => w[k]);
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const next = Object.fromEntries(WOOP.map((k) => [k, String(f.get(`w-${g.id}-${k}`) ?? "").trim()]).filter(([, v]) => v));
    setEdit(false); void act(send("PATCH", `goals/${g.id}`, { woop: Object.keys(next).length ? next : null }));
  };
  if (edit) return <form onSubmit={save} className="mt-3 grid gap-3"><WoopFields t={t} prefix={`w-${g.id}`} values={w} ruled={false} /><div><button type="submit" className={primary}>{t.woopSave}</button></div></form>;
  return (
    <div data-woop="" className="mt-3">
      {/* R0 25.11 (bus 159): small muted labels, the answers stay body text; one <dt>/<dd> pair per line */}
      {has && <dl className="grid gap-3">
        {WOOP.filter((k) => w[k]).map((k) => <div key={k} data-woop-pair={k}><dt className={CARD_LABEL}>{t.woopKeys[k]}</dt><dd className="mt-0.5 text-[16px] leading-snug text-[var(--foreground)]">{w[k]}</dd></div>)}
      </dl>}
      <button type="button" className={`${btn} ${has ? "mt-3" : ""}`} onClick={() => setEdit(true)}>{has ? t.woopEdit : t.woop}</button>
    </div>
  );
}

function GoalRow({ t, lang, g, write, visibilities }: { t: Dict; lang: Lang; g: OsGoal; write: boolean; visibilities: string[] }) {
  const router = useRouter();
  const [mood, setMood] = useState<string>(g.checkins[0]?.mood ?? "on_track");
  const [askFamily, setAskFamily] = useState(false);
  const setVisibility = (v: string) => (v === "family" ? setAskFamily(true) : void act(send("PATCH", `goals/${g.id}`, { visibility: v })));
  const [msg, setMsg] = useState("");
  const act = async (p: Promise<Response | null>) => { const r = await p; setMsg(r?.ok ? t.saved : t.error); if (r?.ok) router.refresh(); };
  const checkin = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(send("POST", `goals/${g.id}/checkins`, { mood, note: String(f.get("note") ?? "") })); };
  return (
    <li data-goal={g.status} className="py-4">
      <div className={RULE_GOALS}>
        <p className="text-[17px] text-[var(--foreground)]">{g.title}</p>
        <p className="mt-0.5 text-[14px] text-[var(--muted)]">{t.spheres[g.sphere]} · {t.vis[g.visibility]}{g.status === "done" ? ` · ${t.done}` : ""}{g.checked_this_week ? ` · ${t.checked}` : ""}</p>
        {write && g.woop !== undefined && <GoalWoop t={t} g={g} act={act} />}
        {g.checkins.length > 0 && (
          <p className="mt-1 text-[14px] text-[var(--text-secondary)]" suppressHydrationWarning>{t.last}: {g.checkins.slice(0, 3).map((c) => `${fmtFamilyDate(c.week_start, lang)} — ${t.moods[c.mood]}${c.note ? ` («${c.note}»)` : ""}`).join("; ")}</p>
        )}
        {write && g.status === "active" && (
          <form onSubmit={checkin} className="mt-3 grid gap-3">
            <fieldset>
              <legend className={label}>{t.week}</legend>
              <div className="mt-1 flex flex-wrap gap-2">
                {Object.entries(t.moods).map(([k, v]) => (
                  <label key={k} className={`inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-[15px] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--accent)] ${mood === k ? "border-[var(--accent)] text-[var(--foreground)]" : "border-[var(--border)] text-[var(--text-secondary)]"}`}>
                    <input type="radio" name={`mood-${g.id}`} className="sr-only" checked={mood === k} onChange={() => setMood(k)} />{v}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className={label}>{t.note}<input name="note" maxLength={500} className={field} /></label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className={primary}>{t.checkin}</button>
              <button type="button" className={btn} onClick={() => act(send("PATCH", `goals/${g.id}`, { status: "done" }))}>{t.markDone}</button>
            </div>
          </form>
        )}
        {/* bus 80 #4: «Кто видит» is a labelled setting of its own; showing to the whole family asks once */}
        {write && g.status === "active" && visibilities.length > 1 && (
          <div data-goal-settings="" className="mt-3 grid gap-2 sm:max-w-xs">
            <label className={label}>{t.visibility}
              <select className={field} value={g.visibility} disabled={askFamily} onChange={(e) => setVisibility(e.target.value)}>
                {visibilities.map((v) => <option key={v} value={v}>{t.vis[v]}</option>)}
              </select>
            </label>
            {askFamily && (
              <div data-confirm-family="" role="alertdialog" aria-label={t.confirmFamily} className="rounded-md border border-[var(--accent)] p-3">
                <p className="text-[15px] text-[var(--foreground)]">{t.confirmFamily}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className={primary} onClick={() => { setAskFamily(false); void act(send("PATCH", `goals/${g.id}`, { visibility: "family" })); }}>{t.yes}</button>
                  <button type="button" className={btn} onClick={() => setAskFamily(false)}>{t.no}</button>
                </div>
              </div>
            )}
          </div>
        )}
        {write && g.status === "done" && <div className="mt-2 flex gap-2"><button type="button" className={btn} onClick={() => act(send("PATCH", `goals/${g.id}`, { status: "active" }))}>{t.reopen}</button><button type="button" className={btn} onClick={() => act(send("PATCH", `goals/${g.id}`, { status: "archived" }))}>{t.archive}</button></div>}
        {msg && <p role="status" aria-live="polite" className="mt-1 text-[14px] text-[var(--muted)]">{msg}</p>}
      </div>
    </li>
  );
}

export function FamilyNotes({ lang, personId, data }: { lang: Lang; personId: string; data: OsNotes }) {
  const t = tx(T, lang);
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const r = await send("POST", `people/${personId}/notes`, { kind: f.get("kind"), title: String(f.get("title") ?? "").trim(), body: String(f.get("body") ?? "") });
    setMsg(r?.ok ? t.saved : t.error); if (r?.ok) { form.reset(); router.refresh(); }
  };
  return (
    <section id="notes" aria-labelledby="notes-h" data-notes="" className="mt-12 scroll-mt-24">
      <h2 id="notes-h" className={OS_H2}>{t.notes}</h2>
      <p className="mt-2 text-[14px] text-[var(--muted)]">{t.notesHint}</p>
      {data.notes.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {data.notes.map((n) => (
            <li key={n.id} data-note={n.kind} className="py-3">
              <p className="text-[16px] font-medium text-[var(--foreground)]">{n.title}</p>
              <p className="mt-0.5 text-[14px] text-[var(--muted)]" suppressHydrationWarning>{t.kinds[n.kind]} · {fmtFamilyDate(String(n.updated_at).slice(0, 10), lang)}</p>
              {n.body && <p className="mt-1 whitespace-pre-line text-[16px] leading-[1.55] text-[var(--foreground)]">{n.body}</p>}
            </li>
          ))}
        </ul>
      )}
      <Disclosure summary={t.addNote} className="mt-4">
        <form onSubmit={add} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={label}>{t.kind}<select name="kind" className={field}>{data.kinds.map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}</select></label>
          <label className={label}>{t.title}<input name="title" required maxLength={200} className={field} /></label>
          <label className={`${label} sm:col-span-2`}>{t.body}<textarea name="body" maxLength={4000} rows={4} className={`${field} min-h-28`} /></label>
          <div className="flex items-center gap-3 sm:col-span-2"><button type="submit" className={primary}>{t.add}</button><span role="status" aria-live="polite" className="text-[14px] text-[var(--muted)]">{msg}</span></div>
        </form>
      </Disclosure>
    </section>
  );
}

/**
 * bus 183 U4 «Подключить Google Календарь» (mockup view «Уведомления и календарь», card 2): the person's own feed — the
 * weekly «Устав дня», trainings and classes, the approved plan — by subscribing to their personal link (no access to
 * anyone's Google account; direct Google sync is a later step). The link is shown once; Google gets it by
 * calendar.google.com/calendar/render?cid=webcal://…, Apple by the webcal:// link itself. Google refreshes subscribed
 * calendars every few hours, so the instant reminders stay the screen notifications (U3, the card above).
 */
const ICS_T = {
  RU: {
    head: "Google Календарь",
    phoneHint: "Распорядок, тренировки, занятия и утверждённый план — в твоём Google Календаре или Календаре Apple.",
    connect: "Подключить Google Календарь", connecting: "Готовлю ссылку…",
    ready: "Ссылка готова. Скопируй её сейчас — второй раз мы её не покажем.",
    google: "Открыть в Google Календаре", apple: "Добавить в Календарь Apple", copy: "Копировать ссылку", copied: "Скопировано.",
    account: "Календарь добавится в Google-аккаунт, открытый сейчас в браузере. У каждого в семье свой аккаунт — подключай в своём.",
    active: (d: string) => `Подключено: ссылка действует с ${d}.`,
    activeHint: "Ссылку показываем один раз. Для ещё одного устройства или если ссылка потерялась — сделай новую: старая перестанет работать везде.",
    remake: "Новая ссылка", off: "Отключить", offDone: "Ссылка отключена — календарь больше не обновляется.", error: "Не получилось — попробуй ещё раз.",
    privacy: "Ссылку не пересылай: по ней твой календарь видит любой.",
    refresh: "Google обновляет такой календарь раз в несколько часов; мгновенные напоминания — уведомления на экран.",
    what: "Что попадает в календарь",
    whatList: ["распорядок недели — подъём, школа или работа, еда, отбой (в дни «без ритма» его нет);", "тренировки и занятия — с началом и концом;", "утверждённый план дня — твои задачи за неделю назад и на неделю вперёд; завтрашний — когда его утвердит мама или папа;", "семейный совет, события семьи, дни рождения."],
    never: "Здоровье, заметки, документы и задачи других членов семьи в календарь не попадают.",
    how: "Как подключить",
    steps: [
      { head: "Google — на компьютере", items: ["Нажми «Подключить Google Календарь», затем «Открыть в Google Календаре» и подтверди «Добавить».", "Или вручную: calendar.google.com → слева «Другие календари» → «+» → «Добавить по URL» → вставь ссылку → «Добавить календарь»."] },
      { head: "Google — на телефоне (Android и iPhone)", items: ["В приложении Google Календарь добавить календарь по ссылке нельзя. Подключи его один раз на компьютере тем же Google-аккаунтом — или открой calendar.google.com в браузере телефона в режиме «Версия для ПК» и сделай шаги выше.", "Android: Google Календарь → меню → «Настройки» → «KARTEL · Семья» → включи «Синхронизация».", "iPhone: календарь появится в приложении Google Календарь сам."] },
      { head: "Календарь Apple — iPhone, iPad, Mac", items: ["На этом устройстве нажми «Добавить в Календарь Apple» и подтверди подписку.", "Или вручную на iPhone: «Настройки» → «Календарь» (в iOS 18 — «Приложения» → «Календарь») → «Учётные записи» → «Добавить учётную запись» → «Другое» → «Подписной календарь» → вставь ссылку.", "На Mac: программа «Календарь» → «Файл» → «Новая подписка на календарь» → вставь ссылку."] },
    ],
  },
  EN: {
    head: "Google Calendar",
    phoneHint: "Your routine, training, classes and the approved plan — in your Google Calendar or Apple Calendar.",
    connect: "Connect Google Calendar", connecting: "Making the link…",
    ready: "The link is ready. Copy it now — it will not be shown again.",
    google: "Open in Google Calendar", apple: "Add to Apple Calendar", copy: "Copy the link", copied: "Copied.",
    account: "The calendar is added to the Google account open in this browser now. Everyone in the family has their own — connect it in yours.",
    active: (d: string) => `Connected: the link is active since ${d}.`,
    activeHint: "The link is shown only once. For another device, or if it is lost, make a new one: the old one stops working everywhere.",
    remake: "New link", off: "Switch off", offDone: "The link is switched off — the calendar no longer updates.", error: "Could not do that — please try again.",
    privacy: "Do not forward the link: anyone with it can see your calendar.",
    refresh: "Google refreshes such a calendar every few hours; the instant reminders are the on-screen notifications.",
    what: "What goes into the calendar",
    whatList: ["your weekly routine — getting up, school or work, meals, lights out (not on «no rhythm» days);", "training and classes — with their start and end;", "the approved plan for the day — your tasks from a week back to a week ahead; tomorrow's once mum or dad approves it;", "the family council, family events, birthdays."],
    never: "Health, notes, documents and other family members' tasks never go into the calendar.",
    how: "How to connect",
    steps: [
      { head: "Google — on a computer", items: ["Press «Connect Google Calendar», then «Open in Google Calendar» and confirm «Add».", "Or by hand: calendar.google.com → «Other calendars» on the left → «+» → «From URL» → paste the link → «Add calendar»."] },
      { head: "Google — on a phone (Android and iPhone)", items: ["The Google Calendar app cannot add a calendar from a link. Connect it once on a computer with the same Google account — or open calendar.google.com in the phone's browser as «Desktop site» and follow the steps above.", "Android: Google Calendar → menu → «Settings» → «KARTEL · Семья» → turn on «Sync».", "iPhone: the calendar appears in the Google Calendar app by itself."] },
      { head: "Apple Calendar — iPhone, iPad, Mac", items: ["On this device press «Add to Apple Calendar» and confirm the subscription.", "Or by hand on iPhone: «Settings» → «Calendar» (on iOS 18: «Apps» → «Calendar») → «Accounts» → «Add Account» → «Other» → «Add Subscribed Calendar» → paste the link.", "On a Mac: «Calendar» → «File» → «New Calendar Subscription» → paste the link."] },
    ],
  },
} as const;
const ICS_TEXT = "text-fos-body text-[var(--foreground)]";
const ICS_SUB = "text-fos-sm text-[var(--text-secondary)]";

export function FamilyIcs({ lang, personId, data }: { lang: Lang; personId: string; data: OsIcs }) {
  const t = tx(ICS_T, lang);
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const make = async () => {
    if (busy) return;
    setBusy(true); setMsg("");
    const r = await send("POST", `people/${personId}/ics`);
    setBusy(false);
    if (!r?.ok) return setMsg(t.error);
    const { token } = (await r.json()) as { token: string };
    setUrl(`${location.origin}/api/family-ics/${token}.ics`); router.refresh();
  };
  const off = async () => { setBusy(true); const r = await send("DELETE", `people/${personId}/ics`); setBusy(false); setUrl(null); setMsg(r?.ok ? t.offDone : t.error); if (r?.ok) router.refresh(); };
  const links = url ? icsLinks(url) : null;
  // Actions are secondary buttons (family-ui D3: the filled primary is a form's submit only).
  return (
    <section id="phone-calendar" aria-labelledby="ics-h" data-ics="" className="mt-12 scroll-mt-24">
      <h2 id="ics-h" className={OS_H2}>{t.head}</h2>
      <p className={`${ICS_SUB} mt-2 max-w-[60ch]`}>{t.phoneHint}</p>

      {links ? (
        <div data-ics-url="" className="mt-3 rounded-md border border-[var(--accent)] p-3">
          <p className={ICS_TEXT}>{t.ready}</p>
          <p className="mt-1 break-all font-mono text-fos-sm text-[var(--foreground)]">{url}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <a data-ics-google="" href={links.google} target="_blank" rel="noopener noreferrer" className={btn}>{t.google}</a>
            <a data-ics-apple="" href={links.webcal} className={btn}>{t.apple}</a>
            <button type="button" className={btn} onClick={async () => { await navigator.clipboard.writeText(url!).catch(() => {}); setMsg(t.copied); }}>{t.copy}</button>
          </div>
          <p className={`${ICS_SUB} mt-2`}>{t.account}</p>
        </div>
      ) : data.active ? (
        <div data-ics-state="active" className="mt-3">
          {data.created_at && <p className={ICS_TEXT} suppressHydrationWarning>{t.active(fmtFamilyDate(String(data.created_at).slice(0, 10), lang))}</p>}
          <p className={`${ICS_SUB} mt-1 max-w-[60ch]`}>{t.activeHint}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={make}>{t.remake}</button>
            <button type="button" className={btn} disabled={busy} onClick={off}>{t.off}</button>
          </div>
        </div>
      ) : (
        <div data-ics-state="none" className="mt-3">
          <button type="button" className={btn} onClick={make}>{busy ? t.connecting : t.connect}</button>
        </div>
      )}
      {links && <div className="mt-2"><button type="button" className={btn} disabled={busy} onClick={off}>{t.off}</button></div>}
      {msg && <p role="status" aria-live="polite" className={`${ICS_SUB} mt-2`}>{msg}</p>}
      <p className={`${ICS_SUB} mt-3 max-w-[60ch]`}>{t.privacy}</p>
      <p data-ics-refresh="" className={`${ICS_SUB} mt-1 max-w-[60ch]`}>{t.refresh}</p>

      <Disclosure summary={t.how} className="mt-4">
        {t.steps.map((g) => (
          <div key={g.head} data-ics-steps="" className="mt-2">
            <h3 className={OS_H3}>{g.head}</h3>
            <ol className={`${ICS_TEXT} mt-1 list-decimal space-y-1 pl-5`}>{g.items.map((s) => <li key={s}>{s}</li>)}</ol>
          </div>
        ))}
      </Disclosure>
      <Disclosure summary={t.what} className="mt-3">
        <ul className={`${ICS_TEXT} mt-2 list-disc space-y-0.5 pl-5`}>{t.whatList.map((s) => <li key={s}>{s}</li>)}</ul>
        <p className={`${ICS_SUB} mt-1`}>{t.never}</p>
      </Disclosure>
    </section>
  );
}
