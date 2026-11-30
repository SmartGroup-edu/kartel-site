/**
 * bus 181 F2 (audit 180 M3): the family's Кодекс in the English cabinet. The Кодекс is the family's own text in Family
 * OS (ratified by R0 on 18.11.2026 in Russian, version 1 = family-os/kodeks.mjs KODEKS_V1); the service keeps one
 * wording per version and has no English field. The site carries the English of version 1 here and shows it when the
 * Russian text is exactly version 1's. A later wording a parent writes has no English yet: it is shown as written.
 * Pure; no Node built-ins (client components import it). Tested in tests/cabinet-shell-181.test.mjs.
 */
import { typograph } from "./typograph.mjs";

/** Version 1, Russian → English: the principles, the practices, the crest meanings and the motto. */
const EN_V1 = new Map([
  ["Береги своих. Сильный защищает, а не обижает", "Look after your own. The strong protect, they do not hurt"],
  ["Помочь младшему или заступиться", "Help someone younger, or stand up for someone"],
  ["сила, защита, дальновидность, долг", "strength, protection, foresight, duty"],
  ["Служу, а не командую. Беру ответственность первым", "I serve, I do not command. I take responsibility first"],
  ["Сделать дело без напоминания", "Get a job done without being reminded"],
  ["служение, ответственность, ориентир для других", "service, responsibility, a guide for others"],
  ["Учусь каждый день. Двери открывает тот, кто готов", "I learn every day. Doors open for those who are ready"],
  ["Чтение, урок, новый навык", "Reading, a lesson, a new skill"],
  ["знание и вера; ключи от своей судьбы", "knowledge and faith; the keys to your own fate"],
  ["Ты не один. Прошу помощи и поддерживаю других", "You are not alone. I ask for help and I support others"],
  ["Спросить «как ты?» и выслушать", "Ask “how are you?” and listen"],
  ["покровительство, свобода духа, мужество", "protection, freedom of spirit, courage"],
  ["Держу слово. Обещал — сделал", "I keep my word. Promised, done"],
  ["Закрыть принятую задачу", "Finish a task you have accepted"],
  ["доблесть, стойкость, верность долгу", "valour, steadfastness, loyalty to duty"],
  ["Достоинство — в поступках. Справедлив и честен", "Dignity is in what you do. Fair and honest"],
  ["Признать ошибку и исправить", "Own up to a mistake and put it right"],
  ["власть по достоинству, мудрость, справедливость", "authority earned by merit, wisdom, justice"],
  ["Спрашиваю с себя первым", "I hold myself to account first"],
  ["Вечером один вопрос себе", "One question to yourself in the evening"],
  ["чистота помыслов, высокие требования к себе", "pure intentions, high standards for yourself"],
  ["Смелость поступить правильно", "The courage to do what is right"],
  ["Сделать правильное, даже если трудно", "Do the right thing, even when it is hard"],
  ["готовность защитить, право на действие", "readiness to defend, the right to act"],
  ["Virtus et Potestas. Сила — идти до конца, власть — зрелость, которую признают по поступкам.", "Virtus et Potestas. Strength is going all the way; authority is maturity that others recognise by your deeds."],
]);

/** The crest elements' names in English (the service has `element_ru` only). */
const ELEMENT_EN = { griffin: "Griffin", staff: "Staff", keys: "Keys", wings: "Wings", mantling: "Mantling", coronet: "Coronet", fleurdelis: "Fleurs-de-lis", swords: "Swords" };

/** A Кодекс text for display: typographed in RU; in EN, version 1's English, or the text as written. */
export function kodeksText(s, lang) {
  const v = String(s ?? "");
  if (lang === "RU") return typograph(v);
  return EN_V1.get(v.trim()) ?? v;
}

/** «Грифон» / "Griffin". */
export function kodeksElement(p, lang) {
  return lang === "RU" ? p.element_ru : ELEMENT_EN[p.element] ?? p.element_ru;
}

/** For the test: every version-1 text has its English. */
export const KODEKS_EN_V1 = EN_V1;
