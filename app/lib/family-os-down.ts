/**
 * Server side of the «не отвечает» state (QA-156 M7). With Family OS silent we cannot ask it who is a member,
 * so the cabinet menu shows the member sections (every one of them leads to the same calm state) plus what the local
 * allowlists say: «Доступ и безопасность» for the owner, «Редактор наследия» for the owner and an editor.
 * Server-only (family-gate).
 */
import { isFamilyAdmin, familyRole } from "./family-gate";
import { sectionName } from "./family-os-shell.mjs";

export function osDownNav(subject: string): { admin: boolean; editor: boolean; os: boolean } {
  return { admin: isFamilyAdmin(subject), editor: familyRole(subject) === "editor", os: true };
}

/** The H1 of each OS page in the «не отвечает» state — the section's name, from the one naming source (bus 181 F2). */
const both = (id: string) => ({ EN: sectionName("EN", id), RU: sectionName("RU", id) });
export const OS_DOWN_TITLE = {
  today: both("today"),
  people: both("people"),
  board: both("board"),
  council: both("council"),
  calendar: both("calendar"),
  kodeks: both("kodeks"),
  week: { EN: "Family week", RU: "Неделя семьи" },
  review: both("review"),
  ustav: both("ustav"),
  companies: both("companies"),
  person: both("people"),
  access: both("access"),
} as const;
