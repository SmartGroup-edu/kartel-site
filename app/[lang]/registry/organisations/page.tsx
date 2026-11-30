import type { Metadata } from "next";
import { notFound } from "next/navigation";
import OrganisationsRegistry from "../../../components/OrganisationsRegistry";
import { organisationsContent } from "../../../content/organisations";
import { registryMetadata } from "../../../lib/registry-meta";

const LOCALES = ["en", "ru"] as const;
type Locale = (typeof LOCALES)[number];

// bus 181 F2: a cabinet page (the layout renders it per request, inside the cabinet shell); the title comes from the
// one naming source.
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const key = (LOCALES.includes(lang as Locale) ? lang : "en") as Locale;
  return registryMetadata(key, "organisations", organisationsContent[key.toUpperCase() as "EN" | "RU"].metaDescription);
}

export default async function OrganisationsPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!LOCALES.includes(lang as Locale)) notFound();
  return <OrganisationsRegistry lang={lang.toUpperCase() as "EN" | "RU"} />;
}
