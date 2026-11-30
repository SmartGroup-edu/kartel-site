// 404 copy, shared by app/global-not-found.tsx (unmatched URLs) and app/[lang]/not-found.tsx
// (notFound() inside a route), so both read the same words in each language (cycle 5 #1).
export const notFoundText = {
  en: {
    title: "Page not found",
    message: "This page does not exist.",
    hint: "The address may be mistyped, or the page has moved.",
    home: "Home page",
    signin: "Sign in",
  },
  ru: {
    title: "Страница не найдена",
    message: "Такой страницы нет.",
    hint: "Возможно, в адресе опечатка или страница переехала.",
    home: "На главную",
    signin: "Войти",
  },
} as const;

export type NotFoundLang = keyof typeof notFoundText;

/** Family OS (bus 97 item 6): the gate answers «not found» for pages a member may not see, so the copy
 *  says both; a reference code ties the report to one server log line. «Ты», as everywhere in Family OS.
 *  bus 181 F2 (L3): the message is the page's H1, so it ends without a full stop in both languages; the buttons take
 *  the section names from family-os-shell.mjs. */
export const familyRefText = {
  en: {
    message: "This page does not exist, or it is not open to you",
    hint: "If you think it should be, tell the head of the family and give this code:",
    error: "Something went wrong on this page. Please try again; if it happens again, give this code:",
    code: "Reference code",
  },
  ru: {
    message: "Такой страницы нет, или она тебе недоступна",
    hint: "Если она должна открываться, напиши главе семьи и назови код:",
    error: "На этой странице что-то пошло не так. Попробуй ещё раз; если повторится — назови код:",
    code: "Код обращения",
  },
} as const;
