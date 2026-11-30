// bus 179 B: «Семья Картель — имена и наследие» on the heritage page — the names in both scripts, side by side, as the
// old home carried them (f596134), now in the cabinet only. The gated server page renders it with the names it reads
// from FAMILY_HERITAGE_NAMES (app/lib/family-heritage.ts); this file holds none.
// A server component (server-only): neither the names nor the heading are in any client chunk. Cabinet tokens only,
// so both themes hold.
import "server-only";
import { H2 } from "../lib/typeScale";
type Lang = "EN" | "RU";

const T = {
  EN: { title: "The Kartel family — names & legacy", ru: "In Russian", en: "In English" },
  RU: { title: "Семья Картель — имена и наследие", ru: "По-русски", en: "По-английски" },
};

export default function FamilyHeritageNames({ lang, names }: { lang: Lang; names: { ru: string[]; en: string[] } }) {
  const t = T[lang];
  const cols = [
    { key: "ru", label: t.ru, list: names.ru },
    { key: "en", label: t.en, list: names.en },
  ] as const;
  return (
    <section aria-labelledby="heritage-names-h" data-heritage-names="" className="py-10 lg:py-14">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-5 py-8 text-center min-[700px]:px-10 min-[700px]:py-10">
        <h2 id="heritage-names-h" className={`${H2} text-balance`}>{t.title}</h2>
        <div aria-hidden="true" className="mx-auto mt-5 h-px w-20 bg-[var(--accent)] opacity-60" />
        <div className="mt-7 grid grid-cols-1 gap-8 min-[700px]:grid-cols-2 min-[700px]:gap-6">
          {cols.map((c) => (
            <div key={c.key} className="min-w-0">
              <h3 className="text-[13px] uppercase tracking-[0.18em] text-[var(--muted)]">{c.label}</h3>
              <ul lang={c.key} className="mt-3 space-y-1.5 font-serif text-[19px] leading-[1.5] text-[var(--foreground)] lg:text-[21px]">
                {c.list.map((n, i) => <li key={i} className="break-words">{n}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <p lang="la" className="mt-8 font-serif text-[15px] italic tracking-[0.04em] text-[var(--muted)]">Virtus et Potestas</p>
      </div>
    </section>
  );
}
