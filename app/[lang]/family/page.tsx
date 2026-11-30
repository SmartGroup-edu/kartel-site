import type { Metadata } from "next";
import { ogAlt, ogImagePath } from "@/app/lib/ogCard";
import { notFound } from "next/navigation";
import FamilyClient from "../../components/FamilyClient";
import { familyContent, FAMILY_TREE_NODES, FAMILY_TIMELINE_EVENTS } from "@/app/content/family-private";
import { familyEnv } from "@/app/lib/family-env";
import { familyGateDecision, isFamilyAdmin, familyRole } from "@/app/lib/family-gate";
import { getOsNav } from "@/app/lib/family-os";
import { childHome } from "@/app/lib/family-child";
import { getPublishedMedia } from "@/app/lib/family-media";
import { heritageNames } from "@/app/lib/family-heritage";
import FamilyHeritageNames from "../../components/FamilyHeritageNames";
import { FamilyGateNotice } from "../../components/FamilyGateNotice";
import { typographDict, typographRuFields } from "@/app/lib/typograph.mjs";

const HERITAGE_NODES = typographRuFields(FAMILY_TREE_NODES), HERITAGE_EVENTS = typographRuFields(FAMILY_TIMELINE_EVENTS);

// Gated area: must render per-request (auth), never statically prerender.
export const dynamic = "force-dynamic";

const LOCALES = ["en", "ru"] as const;
type Locale = (typeof LOCALES)[number];

const pageMeta: Record<Locale, { title: string; description: string; ogDescription: string; keywords: string[] }> = {
  // No personal names here (R0 2026-11-14): metadata is emitted before the page guard runs.
  en: {
    title: "Heritage · Family area",
    description: "Members of the Kartel family. A living line of continuity joined by name, memory, and legacy.",
    ogDescription: "Members of the Kartel family. A living line of continuity joined by name, memory, and legacy.",
    keywords: ["Kartel family", "Kartel family London"],
  },
  ru: {
    title: "Наследие · Семейный кабинет",
    description: "Члены семьи Картель. Живая нить преемственности, связанная именем, памятью и наследием.",
    ogDescription: "Члены семьи Картель. Живая нить преемственности, связанная именем, памятью и наследием.",
    keywords: ["семья Картель", "семья Картель Лондон"],
  },
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!LOCALES.includes(lang as Locale)) notFound();
  const m = pageMeta[lang as Locale];
  const url = `https://kartel.org.uk/${lang}/family`;
  return {
    title: m.title,
    description: m.description,
    keywords: m.keywords,
    robots: { index: false, follow: false },
    alternates: {
      canonical: `/${lang}/family`,
      languages: {
        en: "https://kartel.org.uk/en/family",
        ru: "https://kartel.org.uk/ru/family",
        "x-default": "https://kartel.org.uk/en/family",
      },
    },
    openGraph: {
      type: "website",
      locale: lang === "en" ? "en_GB" : "ru_RU",
      alternateLocale: lang === "en" ? "ru_RU" : "en_GB",
      siteName: "KARTEL",
      title: m.title,
      description: m.ogDescription,
      url,
      images: [{ url: ogImagePath(lang), width: 1200, height: 630, alt: ogAlt(lang === "ru" ? "ru" : "en"), type: "image/png" }],
    },
    twitter: {
      card: "summary_large_image",
      title: m.title,
      description: m.ogDescription,
      images: [{ url: ogImagePath(lang), alt: ogAlt(lang === "ru" ? "ru" : "en") }],
    },
  };
}

function buildStructuredData(lang: Locale) {
  const url = `https://kartel.org.uk/${lang}/family`;
  const home = `https://kartel.org.uk/${lang}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          {
            "@type": "ListItem",
            "position": 1,
            "name": lang === "en" ? "Home" : "Главная",
            "item": home,
          },
          {
            "@type": "ListItem",
            "position": 2,
            "name": lang === "en" ? "Family" : "Семья",
            "item": url,
          },
        ],
      },
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        "name": pageMeta[lang].title,
        "alternateName":
          lang === "en" ? "Члены семьи Картель" : "Kartel Family Members",
        "description":
          lang === "en"
            ? "Members of the Kartel family spanning three generations, based in London. A living line of continuity joined by name, memory, and legacy."
            : "Члены семьи Картель, охватывающие три поколения, проживающие в Лондоне. Живая нить преемственности, связанная именем, памятью и наследием.",
        "url": url,
        "inLanguage": lang,
        "isPartOf": { "@id": "https://kartel.org.uk/#website" },
        "mainEntity": {
          "@type": "ItemList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Piotr Kartel" },
            { "@type": "ListItem", "position": 2, "name": "Valentina Kartel" },
            { "@type": "ListItem", "position": 3, "name": "Igor Gor Kartel" },
            { "@type": "ListItem", "position": 4, "name": "Diana Kartel" },
            { "@type": "ListItem", "position": 5, "name": "Dominika Kartel" },
            { "@type": "ListItem", "position": 6, "name": "Arina Kartel" },
            { "@type": "ListItem", "position": 7, "name": "Igor Kaid Kartel" },
            { "@type": "ListItem", "position": 8, "name": "Feliks Kartel" },
          ],
        },
      },
      {
        "@type": "Person",
        "name": "Igor Gor Kartel",
        "alternateName": "Игорь Гор Картель",
        "description":
          lang === "en"
            ? "Family representative in London. Present generation of the Kartel family."
            : "Представитель семьи в Лондоне. Настоящее поколение семьи Картель.",
        "url": url,
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
      {
        "@type": "Person",
        "name": "Diana Kartel",
        "alternateName": "Диана Картель",
        "description":
          lang === "en"
            ? "Present generation of the Kartel family."
            : "Настоящее поколение семьи Картель.",
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
      {
        "@type": "Person",
        "name": "Dominika Kartel",
        "alternateName": "Доминика Картель",
        "description":
          lang === "en"
            ? "Next generation of the Kartel family."
            : "Следующее поколение семьи Картель.",
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
      {
        "@type": "Person",
        "name": "Arina Kartel",
        "alternateName": "Арина Картель",
        "description":
          lang === "en"
            ? "Next generation of the Kartel family."
            : "Следующее поколение семьи Картель.",
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
      {
        "@type": "Person",
        "name": "Igor Kaid Kartel",
        "alternateName": "Игорь Каид Картель",
        "description":
          lang === "en"
            ? "Next generation of the Kartel family."
            : "Следующее поколение семьи Картель.",
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
      {
        "@type": "Person",
        "name": "Feliks Kartel",
        "alternateName": "Феликс Картель",
        "description":
          lang === "en"
            ? "Next generation of the Kartel family."
            : "Следующее поколение семьи Картель.",
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
      {
        "@type": "Person",
        "name": "Piotr Kartel",
        "alternateName": "Пётр Картель",
        "birthDate": "1955-02-08",
        "deathDate": "2026-01-03",
        "birthPlace": {
          "@type": "Place",
          "name": lang === "en" ? "Belarus" : "Беларусь",
        },
        "description":
          lang === "en"
            ? "Elder generation of the Kartel family. 1955–2026. In memoriam."
            : "Старшее поколение семьи Картель. 1955–2026. Светлая память.",
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
      {
        "@type": "Person",
        "name": "Valentina Kartel",
        "alternateName": "Валентина Картель",
        "description":
          lang === "en"
            ? "Elder generation of the Kartel family."
            : "Старшее поколение семьи Картель.",
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      },
    ],
  };
}

export default async function FamilyPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!LOCALES.includes(lang as Locale)) notFound();
  const locale = lang as Locale;

  // FAMILY-GATE page guard (fail-closed). The edge proxy only checks the FAMILY_GATE flag and
  // lets /family through when it is "on"; THIS is where access is actually enforced. When the
  // gate is off the proxy hard-redirects to home and this never runs.
  // Fail-closed page guard (defense in depth). The edge (proxy.ts) already redirects
  // unapproved requests; this guarantees the page NEVER renders PII without an approved
  // session even if the edge is bypassed. Return-based (not redirect()) because a
  // Server-Component redirect() does not reliably abort a force-dynamic render here.
  let nav = { admin: false, editor: false, os: false, member: false };
  if (familyEnv.gateOn()) {
    const { decision, session } = await familyGateDecision();
    if (decision !== "allow") return <FamilyGateNotice lang={locale} returnTo={`/${lang}/family`} ttlMinutes={familyEnv.linkTtlMinutes()} />;
    // The family sub-nav and the "Today in the family" entry need to know who this is (bus 63).
    if (session) {
      const { me, ...os } = await getOsNav(session);
      // bus 173: a child's family area is «Мой день» and «Календарь» (bus 172 P3) — the heritage page is not in their
      // menu, and its address sends them home too, on the server, before anything of it renders.
      childHome(lang, me);
      nav = { admin: isFamilyAdmin(session.cpifSubjectId), editor: familyRole(session.cpifSubjectId) === "editor", ...os };
    }
  }

  const upperLang: "EN" | "RU" = locale === "en" ? "EN" : "RU";
  // bus 179 B: the names, from the server env, only past the guard (and never for a child: childHome above sends them home).
  const names = heritageNames();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildStructuredData(locale)) }}
      />
      <FamilyClient
        lang={upperLang}
        nav={nav}
        heritageNames={names ? <FamilyHeritageNames lang={upperLang} names={names} /> : undefined}
        // QA-158 N5: the written-down RU text is typographed at render; the editor's published media is what people typed, left as is.
        data={{ content: upperLang === "RU" ? typographDict(familyContent.RU) : familyContent.EN, nodes: HERITAGE_NODES, events: HERITAGE_EVENTS, media: await getPublishedMedia() }}
      />
    </>
  );
}
