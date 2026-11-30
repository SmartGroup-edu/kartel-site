import "server-only";
import { parseHeritageNames } from "./family-heritage-names.mjs";

/** The heritage names, read per request from the server env (bus 179 B). Only the gated page /[lang]/family calls this,
 *  after its guard has allowed the visitor; null when FAMILY_HERITAGE_NAMES is unset (preview, local) or malformed. */
export function heritageNames(): { ru: string[]; en: string[] } | null {
  return parseHeritageNames(process.env.FAMILY_HERITAGE_NAMES);
}
