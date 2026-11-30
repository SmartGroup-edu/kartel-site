/**
 * bus 181 F3 (audit 180 M4): dates that render the same text on the server and in every browser.
 *
 * The cabinet renders on the server (Node's ICU) and hydrates in the browser (the browser's ICU). Safari's ICU differs
 * from Node's on the short forms: it capitalises the Russian short weekday («Сб, 5 дек.» against «сб, 5 дек.»), writes
 * some Russian short months in full («5 марта» against «5 мар.»), writes "Sep" for "Sept" and joins an English date
 * and time with " at ". React then finds different text, throws #418 and re-renders the page on the client. The long
 * forms (weekday, day and month) agree everywhere, so Intl still lays out the date; the short weekday and the short
 * month come from the fixed tables below (Node's wording), and a date and a time are joined here, not by Intl.
 */

const WEEKDAY_SHORT = {
  RU: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"],
  EN: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};
const MONTH_SHORT = {
  RU: ["янв.", "февр.", "мар.", "апр.", "мая", "июн.", "июл.", "авг.", "сент.", "окт.", "нояб.", "дек."],
  EN: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"],
};

/**
 * A calendar day ("YYYY-MM-DD") as text, in the page language.
 * @param {string} d
 * @param {"EN" | "RU"} lang
 * @param {Intl.DateTimeFormatOptions} opts
 * @returns {string}
 */
export function dayText(d, lang, opts) {
  const date = new Date(`${d}T12:00:00Z`);
  const L = lang === "EN" ? "EN" : "RU";
  return new Intl.DateTimeFormat(L === "EN" ? "en-GB" : "ru-RU", { ...opts, timeZone: "UTC" })
    .formatToParts(date)
    .map((p) => (p.type === "weekday" && opts.weekday === "short" ? WEEKDAY_SHORT[L][date.getUTCDay()]
      : p.type === "month" && opts.month === "short" ? MONTH_SHORT[L][date.getUTCMonth()]
      : p.value))
    .join("");
}

/**
 * A moment as «5 дек. 2026 г., 19:00» / "5 Dec 2026, 19:00", London time.
 * @param {string} iso
 * @param {"EN" | "RU"} lang
 * @returns {string}
 */
export function stampText(iso, lang) {
  const t = new Date(iso);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(t);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/London" }).format(t);
  return `${dayText(day, lang, { day: "numeric", month: "short", year: "numeric" })}, ${time}`;
}
