"use client";

import type { Lang } from "./useLang";
import { noDashLineStart } from "../lib/typography";
import { H1, H2, PROSE, EYEBROW, META, TH } from "../lib/typeScale";
import RegistryTabs from "./RegistryTabs";
import { typographDict } from "../lib/typograph.mjs";
import { sectionName } from "../lib/family-os-shell.mjs";
import FadeInSection from "./FadeInSection";
import { campusesContent } from "../content/campuses";
import registry from "../content/registry.public.json";

// bus 181 F2: the RU copy is typographed (no hanging prepositions, NBSP), as on every other cabinet page.
const campusesContentRU = typographDict(campusesContent.RU);

export default function CampusRegistry({ lang }: { lang: Lang }) {
  const c = lang === "RU" ? campusesContentRU : campusesContent.EN;
  const reg = registry.campusRegistry;
  const campuses = reg?.campuses ?? [];

  return (
    <>
      {/* bus 181 F2 (audit 180 H2): the cabinet shell around this page carries the menu, the language and «Выйти». */}
      <div className="w-full min-w-0 max-w-5xl">
        <RegistryTabs lang={lang} />
        <FadeInSection>
          <header className="border-b border-[var(--border)] pb-8">
            <p className={EYEBROW}>{sectionName(lang, "registry")}</p>
            <h1 className={`mt-2 ${H1}`}>{sectionName(lang, "campuses")}</h1>
            <p className={`mt-4 max-w-[68ch] ${PROSE}`}>{noDashLineStart(c.intro)}</p>
            <p className="mt-4 text-[14px] text-[var(--muted)]">
              <span className="font-mono text-[var(--accent)]">{reg?.key}</span>
            </p>
          </header>
        </FadeInSection>

        {/* Canonical campuses */}
        <FadeInSection>
          <div tabIndex={0} role="region" aria-label={c.title} className="mt-10 overflow-x-auto rounded-lg border border-[var(--border)]">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-left">
                  <th className={TH}>{c.fields.code}</th>
                  <th className={TH}>{c.fields.location}</th>
                  <th className={TH}>{c.fields.institution}</th>
                </tr>
              </thead>
              <tbody>
                {campuses.map((cp) => (
                  <tr key={cp.code} className="border-b border-[var(--border)] align-top last:border-0">
                    <td className="px-4 py-4">
                      <span className="font-mono text-[14px] text-[var(--accent)]">{cp.code}</span>
                    </td>
                    <td className="px-4 py-4 font-serif text-base text-[var(--foreground)]">{cp.location}</td>
                    <td className="px-4 py-4">
                      <span className="font-mono text-[14px] text-[var(--text-body)]">{cp.institution}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FadeInSection>

        {/* Orthogonality + Campus≠Venue notes */}
        <FadeInSection>
          <section className="mt-10 grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className={H2}>campusCode ⊥ canonicalOrgCode</h2>
              <p className="mt-2 text-[17px] leading-[1.6] text-[var(--text-body)]">{noDashLineStart(c.orthogonalNote)}</p>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className={H2}>Campus ≠ Venue</h2>
              <p className="mt-2 text-[17px] leading-[1.6] text-[var(--text-body)]">{noDashLineStart(c.venueNote)}</p>
            </div>
          </section>
        </FadeInSection>

        <FadeInSection>
          <p className={`mt-12 border-t border-[var(--border)] pt-6 ${META}`}>
            {noDashLineStart(c.publicNote)}
          </p>
        </FadeInSection>
      </div>

    </>
  );
}
