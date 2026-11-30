// Types and pure helpers only. The family's names are not in the repo: the gated pages read them from the server env
// FAMILY_PRIVATE_JSON (app/lib/family-private.ts, bus 181 F4) and pass them down as props, so they never ship in public JS.
export type Generation = "root" | "founder" | "ancestor" | "grandparent" | "elder" | "current" | "next";

export interface TreeNode {
  id: string;
  nameEN: string;
  nameRU: string;
  roleEN: string;
  roleRU: string;
  generation: "root" | "founder" | "ancestor" | "grandparent" | "elder" | "current" | "next";
}

export interface TimelineEvent {
  id: string;
  yearEN: string;
  yearRU: string;
  titleEN: string;
  titleRU: string;
  descEN: string;
  descRU: string;
  /** A memorial for someone who has died, shown as its own block under the entry (cycle 12). */
  memorial?: { en: Memorial; ru: Memorial };
}

/** Rendered as "<name>: <born date>, <place> — <died date>, <place>." then burial, then words. */
export interface Memorial {
  name: string;
  born: [date: string, place: string];
  died: [date: string, place: string];
  burial: string;
  words: string;
}

/** The heritage page's titles and footer, one per language (from FAMILY_PRIVATE_JSON). */
export interface FamilyContent {
  title: string;
  intro: string;
  homeLabel: string;
  familyLabel: string;
  footerMotto: string;
  footerCopy: string;
}
