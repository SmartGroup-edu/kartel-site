import "server-only";
import type { FamilyContent, TreeNode, TimelineEvent } from "@/app/content/family";
import { parseFamilyPrivate } from "./family-private-data.mjs";

export interface FamilyPrivate {
  content: { EN: FamilyContent; RU: FamilyContent };
  nodes: TreeNode[];
  events: TimelineEvent[];
}

/** The family titles, tree and chronicle, read per request from the server env (bus 181 F4, audit 180 C1). Only the
 *  gated heritage page, the family editor and its API call this, after their guards; null when FAMILY_PRIVATE_JSON is
 *  unset (preview, local) or malformed, and then nothing of it is rendered. */
export function familyPrivate(): FamilyPrivate | null {
  return parseFamilyPrivate(process.env.FAMILY_PRIVATE_JSON) as FamilyPrivate | null;
}
