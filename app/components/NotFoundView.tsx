"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { sectionName } from "../lib/family-os-shell.mjs";
import { guestHome } from "../lib/family-guest.mjs";

/** The section a guest's home button opens: the last segment of guestHome (calendar, kodeks, review or companies). */
const guestFirst = (sections: string[]) => guestHome("en", sections).split("/").pop() as string;
import CrestNotFound from "./crest/CrestNotFound";
import { notFoundText, familyRefText, type NotFoundLang } from "../content/notFound";
import { typographDict } from "../lib/typograph.mjs";

const FAMILY_REF_RU = typographDict(familyRefText.ru); // QA-158 N5

// bus 176 P1 QA: the site header (it carries the registry menu) loads in its own chunk, only when the site 404 with a
// reference code renders — the public sign-in shares the /family segment's not-found and must not ship that menu.
const SiteHeader = dynamic(() => import("./SiteHeader"));

/** bus 181 F2: a signed-in viewer's 404 sits inside the cabinet shell (app/[lang]/family/not-found.tsx); the shell
 *  draws the menu, so only this says whether it is a child (no «Наследие» button for them). */
export type FamilyNotFoundNav = { child: boolean; guest?: string[] };

/** The 404 body + the site header (nav, theme toggle, language switch). The address itself does
 *  not exist in either language, so the language switch goes to the other language's home.
 *  `family` (bus 157b D11, bus 181 F2): a signed-in family viewer gets the body only — the cabinet shell is around it.
 *  bus 176 P1: the public 404 (no reference code) is the crest page — «На главную» and «Войти», no site menu. */
export default function NotFoundView({ lang, refCode, family = null }: { lang: NotFoundLang; refCode?: string; family?: FamilyNotFoundNav | null }) {
  const router = useRouter();
  const other = lang === "en" ? "ru" : "en";
  if (family) return <div className="max-w-4xl pb-8"><NotFoundBody lang={lang} refCode={refCode} child={family.child} guest={family.guest ?? null} left /></div>;
  if (!refCode) return <CrestNotFound lang={lang} />;
  return (
    <>
      <SiteHeader lang={lang === "en" ? "EN" : "RU"} toggleLang={() => router.push(`/${other}`)} />
      <main id="main" className="flex flex-1 flex-col">
        <NotFoundBody lang={lang} refCode={refCode} />
      </main>
    </>
  );
}

function NotFoundBody({ lang, refCode, child = false, guest = null, left = false }: { lang: NotFoundLang; refCode?: string; child?: boolean; guest?: string[] | null; left?: boolean }) {
  // Inside the family column it reads left-aligned like every family page; the site 404 stays centred.
  const className = left ? "items-start py-12 text-left" : "items-center px-4 py-24 text-center";
  const t = notFoundText[lang];
  const f = lang === "ru" ? FAMILY_REF_RU : familyRefText.en, L = lang === "ru" ? "RU" : "EN";
  const btn = "inline-flex min-h-11 items-center rounded-md px-5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";
  return (
    <div className={`flex flex-1 flex-col justify-center ${className}`}>
      <p className="font-serif text-7xl leading-none text-[var(--accent)] sm:text-8xl" aria-hidden="true">404</p>
      <h1 className="mt-6 font-serif text-[28px] leading-[1.15] text-[var(--foreground)] lg:text-[35px]">{refCode ? f.message : t.message}</h1>
      <p className="mt-3 max-w-md text-[17px] leading-[1.6] text-[var(--text-body)]">{refCode ? f.hint : t.hint}</p>
      {refCode && <RefCode label={f.code} code={refCode} />}
      <div className={`mt-8 flex flex-wrap gap-3 ${left ? "" : "justify-center"}`}>
        <Link prefetch={false} href={guest ? guestHome(lang, guest) : refCode ? `/${lang}/family/os` : `/${lang}`} className={`${btn} bg-[var(--fos-primary)] text-[var(--fos-on-primary)] hover:bg-[var(--fos-primary-hover)]`}>
          {guest ? sectionName(L, guestFirst(guest)) : refCode ? sectionName(L, child ? "myDay" : "today") : t.home}
        </Link>
        {/* bus 173: no «Наследие» for a child — that address sends them back to «Мой день»; nor for a guest. */}
        {refCode && !child && !guest && (
          <Link prefetch={false} href={`/${lang}/family`} className={`${btn} border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)]/5`}>
            {sectionName(L, "heritage")}
          </Link>
        )}
      </div>
    </div>
  );
}

/** «Код обращения: X7K2QD» — selectable, monospaced, read aloud easily (no I, L, O, U). */
export function RefCode({ label, code }: { label: string; code: string }) {
  return (
    <p data-ref-code={code} className="mt-4 text-[16px] text-[var(--text-secondary)]">
      {label}: <span className="select-all rounded border border-[var(--border)] px-2 py-0.5 font-mono text-[17px] tracking-[0.12em] text-[var(--foreground)]">{code}</span>
    </p>
  );
}
