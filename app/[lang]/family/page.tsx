import type { Metadata } from "next";
import { ogAlt, ogImagePath } from "@/app/lib/ogCard";
import { notFound } from "next/navigation";
import FamilyClient from "../../components/FamilyClient";
import { familyPrivate } from "@/app/lib/family-private";
import type { TreeNode } from "@/app/content/family";
import { familyEnv } from "@/app/lib/family-env";
import { familyGateDecision } from "@/app/lib/family-gate";
import { getOsNav } from "@/app/lib/family-os";
import { childHome } from "@/app/lib/family-child";
import { getPublishedMedia } from "@/app/lib/family-media";
import { heritageNames } from "@/app/lib/family-heritage";
import FamilyHeritageNames from "../../components/FamilyHeritageNames";
import { FamilyGateNotice } from "../../components/FamilyGateNotice";
import { typographDict, typographRuFields } from "@/app/lib/typograph.mjs";
import { sectionName, sectionTitle } from "@/app/lib/family-os-shell.mjs";
import { H1 } from "@/app/lib/typeScale";
import CabinetShell from "@/app/components/CabinetShell";

// Gated area: must render per-request (auth), never statically prerender.
export const dynamic = "force-dynamic";

const LOCALES = ["en", "ru"] as const;
type Locale = (typeof LOCALES)[number];

const pageMeta: Record<Locale, { title: string; description: string; ogDescription: string; keywords: string[] }> = {
  // No personal names here (R0 2026-11-14): metadata is emitted before the page guard runs.
  en: {
    title: sectionTitle("EN", "heritage"),
    description: "Members of the Kartel family. A living line of continuity joined by name, memory, and legacy.",
    ogDescription: "Members of the Kartel family. A living line of continuity joined by name, memory, and legacy.",
    keywords: ["Kartel family", "Kartel family London"],
  },
  ru: {
    title: sectionTitle("RU", "heritage"),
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
    // noindex: no canonical, no hreflang (bus 181 L5; the family layout sets alternates: null).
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

// bus 181 F4b (audit 180 C1): the Person/ItemList entries come from FAMILY_PRIVATE_JSON (fp.nodes) at request time, past the
// guard — no family name is in the code. No env, no JSON-LD (the page returns before this is built).
function buildStructuredData(lang: Locale, nodes: TreeNode[]) {
  const url = `https://kartel.org.uk/${lang}/family`;
  const home = `https://kartel.org.uk/${lang}`;
  const en = lang === "en";
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": en ? "Home" : "Главная", "item": home },
          { "@type": "ListItem", "position": 2, "name": en ? "Family" : "Семья", "item": url },
        ],
      },
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        "name": pageMeta[lang].title,
        "alternateName": en ? "Члены семьи Картель" : "Kartel Family Members",
        "description": en
          ? "Members of the Kartel family spanning three generations, based in London. A living line of continuity joined by name, memory, and legacy."
          : "Члены семьи Картель, охватывающие три поколения, проживающие в Лондоне. Живая нить преемственности, связанная именем, памятью и наследием.",
        "url": url,
        "inLanguage": lang,
        "isPartOf": { "@id": "https://kartel.org.uk/#website" },
        "mainEntity": {
          "@type": "ItemList",
          "itemListElement": nodes.map((n, i) => ({ "@type": "ListItem", "position": i + 1, "name": en ? n.nameEN : n.nameRU })),
        },
      },
      ...nodes.map((n) => ({
        "@type": "Person",
        "name": en ? n.nameEN : n.nameRU,
        "alternateName": en ? n.nameRU : n.nameEN,
        "description": en ? n.roleEN : n.roleRU,
        "memberOf": { "@id": "https://kartel.org.uk/#organization" },
      })),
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
  let nav = { member: false };
  if (familyEnv.gateOn()) {
    const { decision, session } = await familyGateDecision();
    if (decision !== "allow") return <FamilyGateNotice lang={locale} returnTo={`/${lang}/family`} ttlMinutes={familyEnv.linkTtlMinutes()} />;
    // The "Today in the family" entry needs to know who this is (bus 63); the menu is the cabinet shell's.
    if (session) {
      const { me, member } = await getOsNav(session);
      // bus 173: a child's family area is «Мой день» and «Календарь» (bus 172 P3) — the heritage page is not in their
      // menu, and its address sends them home too, on the server, before anything of it renders.
      childHome(lang, me);
      nav = { member };
    }
  }

  const upperLang: "EN" | "RU" = locale === "en" ? "EN" : "RU";
  // bus 179 B: the names, from the server env, only past the guard (and never for a child: childHome above sends them home).
  const names = heritageNames();
  // bus 181 F4 (audit 180 C1): the titles, tree and chronicle come from FAMILY_PRIVATE_JSON, also only past the guard.
  // Unset or malformed → the shell renders with nothing of the family in it (no placeholder people), only the section's
  // name as the H1 (the menu name, not family data; bus 181 F2 M1 holds on this branch too).
  const fp = familyPrivate();
  if (!fp) return <CabinetShell lang={upperLang}><h1 className={H1}>{sectionName(upperLang, "heritage")}</h1></CabinetShell>;

  // bus 181 F2 (audit 180 H2): inside the one cabinet shell — the sidebar, ⌘K and «Выйти», as on every cabinet page.
  return (
    <CabinetShell lang={upperLang}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildStructuredData(locale, fp.nodes)).replace(/</g, "\\u003c") }}
      />
      <FamilyClient
        lang={upperLang}
        nav={nav}
        heritageNames={names ? <FamilyHeritageNames lang={upperLang} names={names} /> : undefined}
        // QA-158 N5: the written-down RU text is typographed at render; the editor's published media is what people typed, left as is.
        data={{ content: upperLang === "RU" ? typographDict(fp.content.RU) : fp.content.EN, nodes: typographRuFields(fp.nodes), events: typographRuFields(fp.events), media: await getPublishedMedia() }}
      />
    </CabinetShell>
  );
}
