/**
 * The Family OS app shell (bus 171, mockup v5): which sections the sidebar, the phone tab bar and the ⌘K palette show,
 * under which name, and which one is current. Pure; tested in tests/family-os-shell.test.mjs.
 *
 * The addresses stay as they were; only the names changed (no Kodeks, Council, Board, Week or Access on screen).
 * A section appears only when its page exists for this viewer — the same rules as the old sub-nav (family-nav.mjs):
 * Задачи, Календарь and Решения are for family members; «Доступ и безопасность» for the owner; the heritage editor
 * for the owner and an editor. No dead links.
 *
 * bus 172 P6: «Обзор недели» (members; built from the week's task boards) joins the main group, after «Решения»; the
 * phone tab bar keeps the first four. «Компании и проекты» (the registry's projects, no Family OS data) sits in its own
 * «Бизнес» group, for everyone in Family OS (a member, or the owner).
 *
 * bus 176 P1: KARTEL Core and the registry (/{lang}/core, /{lang}/registry/*) are family-only now (the edge gate in
 * proxy.ts); they join «Бизнес» as «Реестр и KARTEL Core», after «Компании и проекты». Their address is outside
 * /family, so the item carries its own (REGISTRY_PATH).
 *
 * A child (bus 172 P3) gets two sections only: «Мой день» (the /os address) and «Календарь». The other Family OS pages
 * send a child back to «Мой день» on the server (childHome in app/lib/family-child.ts), so this menu is the whole map.
 *
 * bus 182 G1 (cabinet readability, R0 01.12): two groups instead of four. «main» holds Сегодня · Задачи · Календарь ·
 * Решения; everything else sits in «more», drawn as a collapsible «Ещё» (open when the current page lives in it). The
 * order inside «more» is the old order of the four groups, so the flat list (⌘K, the tests) is unchanged.
 */
const L = {
  RU: {
    pult: "Пульт", today: "Сегодня", myDay: "Мой день", ustav: "Устав дня", board: "Задачи", calendar: "Календарь", council: "Решения", review: "Обзор недели",
    companies: "Компании и проекты", registry: "Реестр и KARTEL Core", business: "Бизнес",
    people: "Люди", kodeks: "Документы и правила", heritage: "Наследие",
    access: "Доступ и безопасность", admin: "Редактор наследия",
    family: "Семья", settings: "Управление", more: "Ещё", nav: "Разделы семьи", tabs: "Главные разделы",
    cabinet: "Семейный кабинет", registryTabs: "Разделы реестра",
    core: "Ядро KARTEL", overview: "Обзор", layers: "Слои", organisations: "Организации", campuses: "Кампусы", federation: "Карта федерации", projects: "Проекты",
  },
  EN: {
    pult: "Control panel", today: "Today", myDay: "My day", ustav: "Daily charter", board: "Tasks", calendar: "Calendar", council: "Decisions", review: "Weekly review",
    companies: "Companies and projects", registry: "Registry and KARTEL Core", business: "Business",
    people: "People", kodeks: "Documents and rules", heritage: "Heritage",
    access: "Access and security", admin: "Heritage editor",
    family: "Family", settings: "Management", more: "More", nav: "Family sections", tabs: "Main sections",
    cabinet: "Family area", registryTabs: "Registry sections",
    core: "KARTEL Core", overview: "Overview", layers: "Layers", organisations: "Organisations", campuses: "Campuses", federation: "Federation map", projects: "Projects",
  },
};

/**
 * bus 181 F2 (audit 180 M1, L2): the one source of every section's name — the sidebar, the phone tab bar, ⌘K, the
 * page's H1, its <title>, the 404's links and the role names all read it, so a section has one name everywhere, the one
 * in the page map (sitemap mockup, R0 27.11). `id`: a section id, or `myDay`, or a registry tab (REGISTRY_TABS).
 * @param {"EN" | "RU"} lang @param {string} id
 */
export function sectionName(lang, id) {
  const t = L[lang === "EN" ? "EN" : "RU"];
  if (!(id in t)) throw new Error(`no section name for ${id}`);
  return t[id];
}

/**
 * The <title> of a cabinet page: «<раздел> · Семейный кабинет» (the root layout adds « | KARTEL»). A page inside a
 * section (a registry tab, a person) puts its own name first: «Слои · Реестр и KARTEL Core · Семейный кабинет».
 * @param {"EN" | "RU"} lang @param {string} id @param {string} [page]
 */
export function sectionTitle(lang, id, page) {
  const t = L[lang === "EN" ? "EN" : "RU"];
  return [page, sectionName(lang, id), t.cabinet].filter(Boolean).join(" · ");
}

/** The role names of the page map: «Глава семьи», «Взрослый член семьи», «Редактор наследия», «Ребёнок», «Гость». */
export const ROLE_NAMES = {
  RU: { owner: "Глава семьи", editor: "Редактор наследия", member: "Взрослый член семьи", child: "Ребёнок", guest: "Гость · только чтение" },
  EN: { owner: "Head of the family", editor: "Heritage editor", member: "Adult family member", child: "Child", guest: "Guest · read only" },
};

/**
 * «Реестр и KARTEL Core» is one menu item over seven pages (bus 176 P1): its own tab row, in this order. The overview's
 * H1 is the menu name; each other tab's H1 is the tab's name. Addresses are under /{lang}, not /family.
 */
export const REGISTRY_TABS = [
  { id: "overview", path: "/registry" },
  { id: "layers", path: "/registry/layers" },
  { id: "organisations", path: "/registry/organisations" },
  { id: "campuses", path: "/registry/campuses" },
  { id: "federation", path: "/registry/federation" },
  { id: "projects", path: "/registry/projects" },
  { id: "core", path: "/core" },
];

/** @param {"EN" | "RU"} lang @returns {{ id: string, href: string, label: string }[]} */
export function registryTabs(lang) {
  const l = lang === "EN" ? "en" : "ru";
  return REGISTRY_TABS.map((x) => ({ id: x.id, href: `/${l}${x.path}`, label: sectionName(lang, x.id) }));
}

/** Section id → address under /[lang]/family. `week` has no menu item of its own: it is reached from Календарь. */
export const OS_PATHS = {
  pult: "/os/pult", today: "/os", ustav: "/os/ustav", board: "/os/board", calendar: "/os/calendar", council: "/os/council", review: "/os/review", people: "/os/people",
  companies: "/os/companies",
  kodeks: "/os/kodeks", access: "/os/access", heritage: "", admin: "/admin",
};

/** «Реестр и KARTEL Core»: the registry overview, under /{lang} (not /family); KARTEL Core is one click from it. */
export const REGISTRY_PATH = "/registry";

/**
 * @param {{ lang: "EN" | "RU", admin: boolean, os: boolean, editor?: boolean, member?: boolean, child?: boolean, badges?: { board?: number }, guest?: string[] | null, pult?: boolean }} o
 *   `pult` (bus 184): «Пульт R0» is on and the viewer is the owner — it heads the main group (mockup v2: «Пульт · Семья · …»).
 *   `os`: the viewer is in Family OS (a member, or the owner); `member`: a family member (false for the owner who is not
 *   one — no Задачи, Календарь, Решения); `admin`: the owner; `editor`: a heritage editor; `child`: a child member —
 *   «Мой день» and «Календарь», nothing else; `guest` (bus 176 P4): a read-only guest's sections, and nothing else.
 * @returns {{ groups: { id: "main" | "more", label: string | null, items: ShellItem[] }[], tabs: ShellItem[], label: string, tabsLabel: string }}
 *   A viewer with no main section (an editor outside Family OS, a guest without «Календарь») gets their sections as
 *   one flat «main» group: a collapsible «Ещё» with nothing above it would only hide the menu.
 * @typedef {{ id: keyof typeof OS_PATHS | "registry", href: string, label: string, badge?: number }} ShellItem
 */
export function osShellNav({ lang, admin, os, editor = false, member = true, child = false, badges = {}, guest = null, pult = false }) {
  const t = L[lang], base = `/${lang === "EN" ? "en" : "ru"}/family`;
  const shape = (main, more) => {
    const groups = main.length === 0 ? [{ id: "main", label: null, items: more }]
      : [{ id: "main", label: null, items: main }, { id: "more", label: t.more, items: more }];
    return { groups: groups.filter((g) => g.items.length > 0), tabs: main.slice(0, 4), label: t.nav, tabsLabel: t.tabs };
  };
  // bus 176 P4: a read-only guest gets exactly the sections the owner opened — no «Сегодня», people, heritage, registry
  // or settings.
  if (Array.isArray(guest)) {
    const has = (id) => guest.includes(id), it = (id) => ({ id, href: `${base}${OS_PATHS[id]}`, label: t[id] });
    const all = ["calendar", "review", "kodeks", "companies"].filter(has).map(it);
    // Four sections at most: all of them are in the menu and on the phone tab bar, no «Ещё».
    return { groups: all.length ? [{ id: "main", label: null, items: all }] : [], tabs: all.slice(0, 4), label: t.nav, tabsLabel: t.tabs };
  }
  if (child && os && member) {
    const tabs = [{ id: "today", href: `${base}${OS_PATHS.today}`, label: t.myDay }, { id: "calendar", href: `${base}${OS_PATHS.calendar}`, label: t.calendar }];
    return { groups: [{ id: "main", label: null, items: tabs }], tabs, label: t.nav, tabsLabel: t.tabs };
  }
  /** @param {keyof typeof OS_PATHS} id */
  const item = (id) => {
    const x = { id, href: `${base}${OS_PATHS[id]}`, label: t[id] };
    const n = badges[id];
    return Number.isInteger(n) && n > 0 ? { ...x, badge: n } : x;
  };
  const main = [], more = [];
  if (os) {
    if (pult && admin) main.push(item("pult"));
    main.push(item("today"));
    // bus 183 U2: «Устав дня» («Контроль дня» for the parents, «Распорядок недели» for every adult) heads «Ещё».
    if (member) { main.push(item("board"), item("calendar"), item("council")); more.push(item("ustav"), item("review")); }
    more.push(item("people"));
    if (member) more.push(item("kodeks"));
  }
  more.push(item("heritage"));
  if (os) more.push(item("companies"));
  // bus 181 F2 acceptor: KARTEL Core and the registry open for every approved viewer but a child (proxy.ts, area
  // "business"), Family OS record or not — and since this shell is the cabinet's only menu, an editor who is not in
  // Family OS reaches them from here too.
  more.push({ id: "registry", href: `/${lang === "EN" ? "en" : "ru"}${REGISTRY_PATH}`, label: t.registry });
  if (admin && os) more.push(item("access"));
  if (admin || editor) more.push(item("admin"));
  return shape(main, more);
}

/**
 * The current section for an address. /os/week belongs to Календарь, a person's page to Люди, /core and /registry/* to
 * «Реестр и KARTEL Core».
 * @param {string} pathname @returns {keyof typeof OS_PATHS | "registry" | null}
 */
export function activeOsSection(pathname) {
  const p = String(pathname ?? "").replace(/\/+$/, "");
  // bus 181 F2: KARTEL Core and the registry render in this shell too, under «Реестр и KARTEL Core».
  if (/^\/(?:en|ru)\/(?:core|registry)(?:\/|$)/.test(p)) return "registry";
  const m = /^\/(?:en|ru)\/family(\/.*)?$/.exec(p);
  if (!m) return null;
  const rest = m[1] ?? "";
  if (rest === "") return "heritage";
  if (rest === "/admin" || rest.startsWith("/admin/")) return "admin";
  if (rest === "/os") return "today";
  const seg = /^\/os\/([a-z]+)/.exec(rest)?.[1];
  if (seg === "week") return "calendar";
  return seg && seg in OS_PATHS && seg !== "heritage" && seg !== "admin" && seg !== "today" ? /** @type {keyof typeof OS_PATHS} */ (seg) : null;
}

/** ⌘K: navigation and search over the sections only (phase 1). Case- and ё-insensitive, matches any word start or substring. */
export function searchSections(items, query) {
  const norm = (s) => String(s ?? "").toLocaleLowerCase("ru").replace(/ё/g, "е").trim();
  const q = norm(query);
  return q ? items.filter((x) => norm(x.label).includes(q)) : items;
}

/**
 * bus 172 P3: may a child open this family address? Their Family OS is «Мой день» (/os), «Календарь» (/os/calendar)
 * and their own person page; every other /os page is closed to them, and so is the heritage page (bus 173). Other
 * addresses outside Family OS (sign-in, pending, the 404) are not decided here. Used by the edge gate (proxy.ts) for a real redirect, before any page renders.
 * @param {string} pathname @param {string | null} ownId
 */
export function childMayOpenPath(pathname, ownId) {
  const p = String(pathname ?? "").replace(/\/+$/, "");
  // bus 173: the heritage page (/{lang}/family) is not in a child's menu, and its address is closed to them too.
  if (/^\/(?:en|ru)\/family$/.test(p)) return false;
  // bus 181 F2 (audit 180 L12): nor the heritage editor — the page map sends a child home from any other address.
  if (/^\/(?:en|ru)\/family\/admin(?:\/|$)/.test(p)) return false;
  const m = /^\/(?:en|ru)\/family\/os(\/.*)?$/.exec(p);
  if (!m) return true;
  const rest = m[1] ?? "";
  if (rest === "" || rest === "/calendar") return true;
  return Boolean(ownId) && rest === `/people/${ownId}`;
}

/**
 * Open tasks for the «Задачи» badge and «Открытых задач» on «Сегодня»: new (waiting for me to accept) + accepted + in
 * progress. Done and declined do not count. bus 181 F3 (audit 180 M12): the board shows every one of them — today's in
 * its columns, the rest under «Решения совета на тебе» (laterOpenTasks) — so the badge never opens an empty board.
 */
export function openTaskCount(myBoard) {
  if (!myBoard) return 0;
  const open = (myBoard.mine ?? []).filter((x) => x.state === "accepted" || x.state === "in_progress").length;
  return (myBoard.new ?? []).length + open;
}

/** The open tasks openTaskCount counts that are dated another day than today (open council decisions), by date. */
export function laterOpenTasks(myBoard) {
  if (!myBoard) return [];
  const open = [...(myBoard.new ?? []), ...(myBoard.mine ?? []).filter((x) => x.state === "accepted" || x.state === "in_progress")];
  return open.filter((x) => x.plan_date && x.plan_date !== myBoard.today).sort((a, b) => a.plan_date.localeCompare(b.plan_date));
}
