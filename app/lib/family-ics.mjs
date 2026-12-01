/**
 * bus 183 U4: the subscribe links for a person's calendar feed (https://…/api/family-ics/<token>.ics).
 *  - Apple (iPhone, iPad, Mac) subscribes from the webcal:// link itself.
 *  - Google Calendar on the web opens «Add calendar» for calendar.google.com/calendar/render?cid=<webcal link>; its apps
 *    cannot add a feed by URL, so a phone gets it through the same Google account.
 * Direct Google OAuth sync is out of scope (a later step). Pure; unit-tested in tests/ustav-calendar-183.test.mjs.
 * @param {string} url
 * @returns {{ webcal: string, google: string }}
 */
export function icsLinks(url) {
  const webcal = url.replace(/^https?:/, "webcal:");
  return { webcal, google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}` };
}
