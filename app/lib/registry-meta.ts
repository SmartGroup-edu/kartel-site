import type { Metadata } from "next";
import { sectionName, sectionTitle } from "./family-os-shell.mjs";

export type RegistryTab = "overview" | "layers" | "organisations" | "campuses" | "federation" | "projects" | "core";

/**
 * bus 181 F2 (audit 180 M1): the <title> of a page under «Реестр и KARTEL Core», from the one naming source — the
 * overview is the menu name, a tab puts its own name first. noindex, and no canonical or hreflang (members only).
 */
export function registryMetadata(lang: string, tab: RegistryTab, description: string): Metadata {
  const L = lang === "ru" ? "RU" : "EN";
  return {
    title: tab === "overview" ? sectionTitle(L, "registry") : sectionTitle(L, "registry", sectionName(L, tab)),
    description,
    robots: { index: false, follow: false },
  };
}
