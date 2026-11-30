"use client";

import type { Lang } from "./useLang";
import { noDashLineStart } from "../lib/typography";
import { H1, H2, PROSE, EYEBROW } from "../lib/typeScale";
import RegistryTabs from "./RegistryTabs";
import { typographDict } from "../lib/typograph.mjs";
import { sectionName } from "../lib/family-os-shell.mjs";
import FadeInSection from "./FadeInSection";
import { coreAboutContent } from "../content/coreAbout";

// bus 181 F2: the RU copy is typographed (no hanging prepositions, NBSP), as on every other cabinet page.
const coreAboutContentRU = typographDict(coreAboutContent.RU);

export default function CoreAbout({ lang }: { lang: Lang }) {
  const c = lang === "RU" ? coreAboutContentRU : coreAboutContent.EN;

  return (
    <>
      {/* bus 181 F2 (audit 180 H2): the cabinet shell around this page carries the menu, the language and «Выйти». */}
      <div className="w-full min-w-0 max-w-3xl">
        <RegistryTabs lang={lang} />
        <FadeInSection>
          <header>
            <p className={EYEBROW}>{sectionName(lang, "registry")}</p>
            <h1 className={`mt-3 ${H1}`}>{sectionName(lang, "core")}</h1>
            {/* bus 181 F2 (M1): the H1 is the tab's name; the one-line summary follows it. */}
            <p className="mt-4 font-serif text-[22px] leading-[1.25] text-[var(--foreground)] lg:text-[26px]">{c.title}</p>
            <p className={`mt-6 max-w-[68ch] ${PROSE}`}>{noDashLineStart(c.lede)}</p>
          </header>
        </FadeInSection>

        <div className="mt-14 space-y-12">
          {c.sections.map((s) => (
            <FadeInSection key={s.h}>
              <section>
                <h2 className={H2}>{s.h}</h2>
                <p className={`mt-4 max-w-[68ch] ${PROSE}`}>{noDashLineStart(s.p)}</p>
              </section>
            </FadeInSection>
          ))}
        </div>

        <FadeInSection>
          <section className="mt-14 border-t border-[var(--border)] pt-8 print:hidden">
            <h2 className={H2}>{c.ctaTitle}</h2>
            <div className="mt-4 flex flex-wrap gap-3">
              {c.cta.map((b) => (
                <a
                  key={b.href}
                  href={b.href}
                  className="inline-flex min-h-11 items-center rounded-md border border-[var(--accent)] px-5 text-[15px] text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--on-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  {b.label}
                </a>
              ))}
            </div>
          </section>
        </FadeInSection>
      </div>

    </>
  );
}
