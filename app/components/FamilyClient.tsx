"use client";

import { CrestThumb } from "./FamilyKodeks";
import type { Lang } from "./useLang";
import { H1, EYEBROW } from "../lib/typeScale";
import { sectionName } from "../lib/family-os-shell.mjs";
import Link from "next/link";
import type { ReactNode } from "react";
import FadeInSection from "./FadeInSection";
import HeraldicDivider from "./HeraldicDivider";
import BackToTop from "./BackToTop";
import FamilyTree from "./FamilyTree";
import FamilyTimeline from "./FamilyTimeline";
import type { TreeNode, TimelineEvent } from "../content/family";
import type { FamilyMediaContent } from "../lib/family-media";
import type { familyContent } from "../content/family-private";

/** Everything personal arrives as props from the gated server page (app/[lang]/family/page.tsx),
 *  never from a client-side import — so no name is ever in the public JS bundle. */
export interface FamilyData {
  content: (typeof familyContent)[Lang];
  nodes: TreeNode[];
  events: TimelineEvent[];
  /** Published portraits, dates, places, professions, stories and photos from the family editor. */
  media: FamilyMediaContent;
}

/** `heritageNames`: bus 179 B — the names block, rendered on the server (FamilyHeritageNames) and passed in as a slot;
 *  absent when FAMILY_HERITAGE_NAMES is not set.
 *  bus 181 F2 (audit 180 H2): the page body only — the cabinet shell (CabinetShell) around it carries the menu, the
 *  language, the theme and «Выйти»; no site header, family tab row or site footer of its own. */
export default function FamilyClient({ lang, data, nav = { member: false }, heritageNames }: { lang: Lang; data: FamilyData; nav?: { member: boolean }; heritageNames?: ReactNode }) {
  const t = data.content;

  return (
    <div className="max-w-6xl">
        {/* Hero */}
        <FadeInSection>
          <header className="border-b border-[var(--border)] pb-8">
            {/* bus 181 F2 (M1): the H1 is the section's name, as in the menu and the <title>; the family's name leads in. */}
            <p className={EYEBROW}>{t.title}</p>
            <h1 className={`mt-2 ${H1}`}>{sectionName(lang, "heritage")}</h1>
            <p className="mt-6 max-w-[68ch] text-[17px] leading-[1.65] text-[var(--text-secondary)] lg:text-[19px] lg:leading-[1.7]">
              {t.intro}
            </p>
          </header>
        </FadeInSection>

        {nav.member && (
          <Link prefetch={false} href={`/${lang === "EN" ? "en" : "ru"}/family/os`} data-os-entry=""
            className="mt-8 flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-5 py-4 transition-colors hover:border-[var(--accent)]">
            <span>
              <span className="block font-serif text-[19px] text-[var(--foreground)]">{lang === "EN" ? "Today in the family" : "Сегодня в семье"}</span>
              <span className="mt-0.5 block text-[15px] text-[var(--text-secondary)]">{lang === "EN" ? "Your day, the people and the family council." : "Твой день, люди и семейный совет."}</span>
            </span>
            <span aria-hidden="true" className="text-[22px] text-[var(--accent)]">→</span>
          </Link>
        )}

        {/* bus 86 + kartel-agent 2026-11-18: the third way into the Кодекс — it grew out of the coat of arms */}
        {nav.member && (
          <Link prefetch={false} href={`/${lang === "EN" ? "en" : "ru"}/family/os/kodeks`} data-kodeks-entry=""
            className="mt-3 flex items-center gap-4 rounded-lg border border-[var(--border)] border-l-2 border-l-[var(--pillar-kodeks)] bg-[var(--surface)] px-5 py-4 transition-colors hover:border-[var(--accent)]">
            <CrestThumb element="mantling" size={52} />
            <span className="min-w-0 flex-1">
              <span className="block font-serif text-[19px] text-[var(--foreground)]">{lang === "EN" ? "The family code" : "Кодекс семьи"}</span>
              <span className="mt-0.5 block text-[15px] text-[var(--text-secondary)]">{lang === "EN" ? "Eight principles that grew out of the coat of arms." : "Восемь принципов, выросших из герба."}</span>
            </span>
            <span aria-hidden="true" className="text-[22px] text-[var(--accent)]">→</span>
          </Link>
        )}

        {/* Family Tree Visualization */}
        <FadeInSection>
          <section className="py-10 lg:py-14" aria-label={lang === "EN" ? "Family tree" : "Родословное древо"}>
            <FamilyTree lang={lang} nodes={data.nodes} persons={data.media.persons} />
          </section>
        </FadeInSection>

        {/* Family Chronicle Timeline */}
        <FadeInSection>
          <section className="py-10 lg:py-14" aria-label={lang === "EN" ? "Family chronicle" : "Семейная хроника"}>
            <FamilyTimeline lang={lang} events={data.events} details={data.media.events} dims={data.media.dims} />
          </section>
        </FadeInSection>

        {heritageNames && <FadeInSection>{heritageNames}</FadeInSection>}

        <HeraldicDivider />

        {/* Per-generation cards removed (gated UI/UX audit 2026-11-14 #4): the tree and the chronicle
            already show every level; unique details moved into the chronicle. */}
      <BackToTop />
    </div>
  );
}
