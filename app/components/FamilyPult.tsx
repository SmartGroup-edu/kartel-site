/**
 * bus 184 B3 «Пульт R0» (mockup v2, approved by R0 01.12, view «Пульт»): three sections on one page —
 * «Нужно ваше решение» (what waits for R0, urgent first), «Состояние системы» (four tiles: check, site, agents, pilot)
 * and «Сегодня». R0 style rules (binding): the crest as the mark; no bold (weights ≤ 500), no capitals-only labels; the
 * headings in the serif at regular weight; one left edge; labels and values in aligned columns; hairline dividers.
 * A tile says only what the service knows (pult.mjs tiles()): unknown is «нет данных», never «в порядке».
 * Server component: no client script; a row opens /…/pult/r/[id].
 */
import Link from "next/link";
import type { PultView, PultItem, PultTile, PultEvent } from "@/app/lib/family-pult";

type Lang = "EN" | "RU";
const T = {
  RU: {
    title: "Пульт", only: "видите только вы", need: "Нужно ваше решение", none: "Сейчас ничего не ждёт вашего решения.",
    system: "Состояние системы", today: "Сегодня", nothingToday: "Сегодня событий пока нет.",
    pri: { urgent: "срочно", digest: "не срочно", info: "для сведения" }, waits: (t: string) => `ждёт с ${t}`, later: "отложено",
    topic: { "r0.decision": "решение", "r0.info": "отчёт", "system.drift": "расхождение", "system.card-stale": "утренняя проверка", "system.outage": "авария", "system.silent": "система молчит" } as Record<string, string>,
    state: { ok: "в порядке", warn: "внимание", bad: "не в порядке", unknown: "нет данных" },
    tiles: { check: "Проверка 07:40", site: "Сайт", agents: "Агенты", pilot: "Пилот" },
    check: (t: PultTile) => t.state === "unknown" ? "помощник на Mac ещё не передавал" : t.detail === "missing" ? "карточки проверки нет" : t.detail === "stale" ? "сегодняшней карточки нет" : `вердикт ${t.verdict ?? "—"}, ${hm(t.at)}`,
    site: "страница и сервис ответили", agents: (t: PultTile) => t.state === "unknown" ? "ещё не выходили на связь" : `последний отчёт ${hm(t.at)}${t.pending ? ` · в очереди ${t.pending}` : ""}`,
    pilot: "помощник на Mac его пока не передаёт",
    dec: { approve: "одобрено", reject: "отклонено", later: "отложено" } as Record<string, string>, faceId: "Face ID",
    open: "Открыть",
  },
  EN: {
    title: "Control panel", only: "visible to you only", need: "Your decision is needed", none: "Nothing is waiting for your decision.",
    system: "System status", today: "Today", nothingToday: "No events yet today.",
    pri: { urgent: "urgent", digest: "not urgent", info: "for information" }, waits: (t: string) => `waiting since ${t}`, later: "postponed",
    topic: { "r0.decision": "decision", "r0.info": "report", "system.drift": "drift", "system.card-stale": "morning check", "system.outage": "outage", "system.silent": "system silent" } as Record<string, string>,
    state: { ok: "fine", warn: "attention", bad: "not fine", unknown: "no data" },
    tiles: { check: "Check 07:40", site: "Site", agents: "Agents", pilot: "Pilot" },
    check: (t: PultTile) => t.state === "unknown" ? "the Mac relay has not reported yet" : t.detail === "missing" ? "no check card" : t.detail === "stale" ? "no card today" : `verdict ${t.verdict ?? "—"}, ${hm(t.at)}`,
    site: "the page and the service answered", agents: (t: PultTile) => t.state === "unknown" ? "have not reported yet" : `last report ${hm(t.at)}${t.pending ? ` · ${t.pending} queued` : ""}`,
    pilot: "the Mac relay does not send it yet",
    dec: { approve: "approved", reject: "rejected", later: "postponed" } as Record<string, string>, faceId: "Face ID",
    open: "Open",
  },
} as const;

/** HH:MM in family time. */
export function hm(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/London" });
}
const DOT: Record<PultTile["state"], string> = { ok: "bg-[var(--ok)]", warn: "bg-[var(--fos-amber)]", bad: "bg-[var(--destructive)]", unknown: "bg-[var(--muted)]" };
const INK: Record<PultTile["state"], string> = { ok: "text-[var(--ok)]", warn: "text-[var(--fos-amber)]", bad: "text-[var(--destructive)]", unknown: "text-[var(--muted)]" };
const itemDot = (it: PultItem) => (it.priority === "urgent" ? DOT.bad : it.priority === "digest" ? DOT.warn : "bg-[var(--fos-blue)]");

/** The page heading: the crest mark, the serif title at regular weight, the date line. Shared with the decision page. */
export function PultHead({ title, sub, back }: { title: string; sub: string; back?: { href: string; label: string } }) {
  return (
    <header className="flex items-center gap-3 border-b border-[var(--border)] pb-3.5">
      {back
        ? <Link href={back.href} prefetch={false} aria-label={back.label} className="grid h-11 w-9 flex-none place-items-center text-[22px] text-[var(--fos-accent-2)]">‹</Link>
        // eslint-disable-next-line @next/next/no-img-element -- the 64 px crest mark (bus 184: never the letter K)
        : <img src="/crest-mark-64.png" alt="" aria-hidden="true" width={34} height={34} className="h-[34px] w-[34px] flex-none rounded-[9px] bg-[#121110] object-cover" />}
      <div className="min-w-0">
        <h1 data-pult-serif="h1" className="text-[var(--foreground)]">{title}</h1>
        <p className="text-fos-cap text-[var(--muted)]">{sub}</p>
      </div>
    </header>
  );
}

function Section({ id, title, count, children }: { id: string; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`} className="mt-5">
      <h2 id={`${id}-h`} data-pult-serif="h2" className="mb-2 flex items-baseline gap-2 text-[var(--foreground)]">
        {title}{count ? <span data-pult-sans="" className="text-fos-cap text-[var(--accent)]">{count}</span> : null}
      </h2>
      {children}
    </section>
  );
}
const LIST = "rounded-[12px] border border-[var(--border)] bg-[var(--fos-panel)]";
const ROW = "grid grid-cols-[10px_minmax(0,1fr)_14px] items-start gap-x-3 px-3.5 py-3 [&+&]:border-t [&+&]:border-[var(--border)]";

export default function FamilyPult({ lang, view, dateLine }: { lang: Lang; view: PultView; dateLine: string }) {
  const t = T[lang], base = `/${lang === "EN" ? "en" : "ru"}/family/os/pult`;
  const tile = (key: "check" | "site" | "agents" | "pilot", meta: string) => {
    const x = view.tiles[key];
    return (
      <div key={key} data-pult-tile={key} data-state={x.state} className="px-3.5 py-3 odd:border-r odd:border-[var(--border)] [&:nth-child(n+3)]:border-t [&:nth-child(n+3)]:border-[var(--border)]">
        <p className={`flex items-center gap-1.5 text-fos-cap ${INK[x.state]}`}><span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOT[x.state]}`} />{t.state[x.state]}</p>
        <p className="mt-0.5 text-fos-body text-[var(--foreground)]">{t.tiles[key]}</p>
        <p className="text-fos-sm text-[var(--muted)]">{meta}</p>
      </div>
    );
  };
  const event = (e: PultEvent, i: number) => (
    <li key={i} className={ROW}>
      <span aria-hidden="true" className={`mt-[7px] h-[7px] w-[7px] rounded-full ${e.kind === "decision" ? DOT.ok : e.topic?.startsWith("system.") ? DOT.warn : "bg-[var(--fos-blue)]"}`} />
      <span className="min-w-0">
        <span className="block text-fos-body text-[var(--foreground)]">{e.kind === "decision" ? `${e.title}: ${t.dec[e.decision ?? ""] ?? e.decision}` : e.title}</span>
        <span className="block text-fos-sm text-[var(--muted)]">{hm(e.at)}{e.kind === "decision" && e.step_up ? ` · ${t.faceId}` : e.topic ? ` · ${t.topic[e.topic] ?? e.topic}` : ""}</span>
      </span>
      <span />
    </li>
  );
  return (
    <div data-pult="" className="mx-auto max-w-[720px] pb-8">
      <PultHead title={t.title} sub={`${dateLine} · ${t.only}`} />
      <Section id="pult-need" title={t.need} count={view.items.length}>
        {view.items.length === 0 ? <p className="text-fos-body text-[var(--text-secondary)]">{t.none}</p> : (
          <ul className={LIST}>
            {view.items.map((it) => (
              <li key={it.id} className="[&+&]:border-t [&+&]:border-[var(--border)]">
                <Link href={`${base}/r/${encodeURIComponent(it.id)}`} prefetch={false} data-pult-item={it.id} className="grid grid-cols-[10px_minmax(0,1fr)_14px] items-start gap-x-3 px-3.5 py-3 hover:bg-[var(--fos-panel-2)]">
                  <span aria-hidden="true" className={`mt-[7px] h-[7px] w-[7px] rounded-full ${itemDot(it)}`} />
                  <span className="min-w-0">
                    <span className="block text-fos-body text-[var(--foreground)]">{it.title}</span>
                    <span className="block text-fos-sm text-[var(--muted)]">{t.topic[it.topic] ?? it.topic} · {it.status === "later" ? t.later : t.pri[it.priority]} · {t.waits(hm(it.received_at))}</span>
                  </span>
                  <span aria-hidden="true" className="self-center text-[16px] text-[var(--fos-accent-2)]">›</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="pult-system" title={t.system}>
        <div className={`grid grid-cols-2 ${LIST}`}>
          {tile("check", t.check(view.tiles.check))}
          {tile("site", t.site)}
          {tile("agents", t.agents(view.tiles.agents))}
          {tile("pilot", t.pilot)}
        </div>
      </Section>
      <Section id="pult-today" title={t.today}>
        {view.today.length === 0 ? <p className="text-fos-body text-[var(--text-secondary)]">{t.nothingToday}</p> : <ul className={LIST}>{view.today.map(event)}</ul>}
      </Section>
    </div>
  );
}
