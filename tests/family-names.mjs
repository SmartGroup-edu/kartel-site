// Bus 181 F4b (audit 180 C1): the family's names for the leak scans, built at runtime — never written in this repo.
// Source: FAMILY_PRIVATE_JSON when set, else the local copy at ~/.kartel-keys/family-private.json, else the synthetic
// set below (CI, other machines). Not a test file itself (no .test.mjs): tests import it.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { parseFamilyPrivate } from "../app/lib/family-private-data.mjs";

export const LOCAL_KEY_FILE = join(homedir(), ".kartel-keys", "family-private.json");

/** The real value from the local key file only (the guard test's source), or null. */
export function localFamilyPrivate() {
  return existsSync(LOCAL_KEY_FILE) ? parseFamilyPrivate(readFileSync(LOCAL_KEY_FILE, "utf8")) : null;
}

const SYNTH_NODES = [
  { id: "testina", nameEN: "Testina Syntheva", nameRU: "Тестина Синтетова" },
  { id: "probius_jr", nameEN: "Probius Vydumkin", nameRU: "Пробий Выдумкин" },
];

// The crest's name (public, allowed everywhere) and R0's own public given name are not private tokens.
const PUBLIC = /^(kartel|картел|igor$|игор)/i;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The private parts of the names on the tree and the memorials, sorted longest first: every word of four letters or
 *  more (double-barrelled names split; Cyrillic words of seven or more cut to a stem, so inflected RU forms match), and
 *  each two given names side by side (so a public given name followed by a private second name is caught as a pair). */
export function nameTokens(data) {
  const names = [...data.nodes.flatMap((n) => [n.nameEN, n.nameRU]),
    ...(data.events ?? []).flatMap((e) => (e.memorial ? [e.memorial.en.name, e.memorial.ru.name] : []))];
  const words = (n) => n.split(/[^\p{L}]+/u).filter(Boolean);
  const stem = (t) => (!/\p{Script=Cyrillic}/u.test(t) || t.length < 7 ? t : t.slice(0, -2));
  const tokens = new Set(names.flatMap(words).filter((t) => t.length >= 4 && !PUBLIC.test(t)).map(stem));
  for (const n of names) {
    const given = words(n).filter((t) => !/^(kartel|картел)/i.test(t));
    for (let i = 1; i < given.length; i++) tokens.add(`${given[i - 1]} ${given[i]}`);
  }
  return [...tokens].sort((a, b) => b.length - a.length);
}

/** The lowercase id stems ("probius" of "probius_jr") — the cycle-3 id-literal check. */
export function idStems(data) {
  return [...new Set(data.nodes.map((n) => n.id.split("_")[0].toLowerCase()))];
}

/** A name token at the start of a word (so inflected RU forms match too), any case. */
export const tokenRegex = (tokens) => new RegExp(`(?<!\\p{L})(?:${tokens.map((t) => escape(t).replace(/ /g, "\\s+")).join("|")})`, "iu");

const data = parseFamilyPrivate(process.env.FAMILY_PRIVATE_JSON) ?? localFamilyPrivate() ?? { nodes: SYNTH_NODES, events: [] };
export const FAMILY_NAMES = tokenRegex(nameTokens(data));
export const FAMILY_ID_LITERAL = new RegExp(`["'](${idStems(data).map(escape).join("|")})(_[a-z]+)?["']`, "i");
