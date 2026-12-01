// Run: node --test relay/relay.test.mjs   (no network: Brevo is mocked locally)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

const SECRET = "relay-test-secret-at-least-32-characters";
const PREFIX = "https://kartel.org.uk/api/family-auth/verify?token=";
let brevoCalls = [];
let brevo, relay, base;

// The SITE's own signer — the exact module app/lib/family-mail.ts uses — so these tests prove the
// site and the relay agree, and break if either side changes alone.
import { signRelayRequest } from "../app/lib/relay-signature.mjs";

async function send(payload, { secret = SECRET, tsOffset = 0 } = {}) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000) + tsOffset);
  const sig = await signRelayRequest(secret, ts, body);
  return fetch(base + "/send", { method: "POST", headers: { "content-type": "application/json", "x-kartel-ts": ts, "x-kartel-sig": sig }, body });
}

before(async () => {
  brevo = createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c));
    req.on("end", () => { brevoCalls.push({ key: req.headers["api-key"], body: JSON.parse(b) }); res.writeHead(201); res.end("{}"); });
  }).listen(0);
  await new Promise((r) => brevo.once("listening", r));
  Object.assign(process.env, {
    RELAY_SECRET: SECRET, BREVO_API_KEY: "test-key", RELAY_NO_LISTEN: "1",
    BREVO_ENDPOINT: `http://127.0.0.1:${brevo.address().port}/`,
  });
  ({ server: relay } = await import("./server.mjs"));
  relay.listen(0);
  await new Promise((r) => relay.once("listening", r));
  base = `http://127.0.0.1:${relay.address().port}`;
});
after(() => { relay.close(); brevo.close(); });

test("valid signed request is sent through Brevo with the house sender", async () => {
  brevoCalls = [];
  const r = await send({ to: "Member@Example.com", link: PREFIX + "abc" });
  assert.equal(r.status, 202);
  assert.equal(brevoCalls.length, 1);
  assert.equal(brevoCalls[0].key, "test-key");
  assert.equal(brevoCalls[0].body.to[0].email, "member@example.com");
  assert.equal(brevoCalls[0].body.sender.email, "no-reply@mail.kartel.org.uk");
  assert.match(brevoCalls[0].body.htmlContent, /verify\?token=abc/);
  assert.match(brevoCalls[0].body.htmlContent, /display:none[^>]*>Your sign-in link — valid for 10 minutes\./, "preheader present");
  assert.match(brevoCalls[0].body.htmlContent, />KARTEL</, "wordmark present");
});
test("wrong secret → 401, nothing sent", async () => {
  brevoCalls = [];
  const r = await send({ to: "a@example.com", link: PREFIX + "x" }, { secret: "x".repeat(40) });
  assert.equal(r.status, 401); assert.equal(brevoCalls.length, 0);
});
test("stale timestamp → 401", async () => {
  const r = await send({ to: "a@example.com", link: PREFIX + "x" }, { tsOffset: -120 });
  assert.equal(r.status, 401);
});
test("foreign link → 400 (not a general relay)", async () => {
  brevoCalls = [];
  const r = await send({ to: "a@example.com", link: "https://evil.example/phish" });
  assert.equal(r.status, 400); assert.equal(brevoCalls.length, 0);
});
test("prefix-lookalike host → 400", async () => {
  const r = await send({ to: "a@example.com", link: "https://kartel.org.uk.evil.example/api/family-auth/verify?token=x" });
  assert.equal(r.status, 400);
});
test("bad recipient → 400", async () => {
  const r = await send({ to: "not-an-email", link: PREFIX + "x" });
  assert.equal(r.status, 400);
});
test("per-recipient limit: 4th within the hour → 429", async () => {
  const to = "limit@example.com";
  for (let i = 0; i < 3; i++) assert.equal((await send({ to, link: PREFIX + i })).status, 202);
  assert.equal((await send({ to, link: PREFIX + "4" })).status, 429);
});
test("per-recipient daily cap (QA-156 M1): 8 letters a day to one address, however the hours are spaced", async () => {
  const { _hits } = await import("./server.mjs");
  const to = "daily@example.com", hourAgo = (h) => Date.now() - h * 3600_000 - 1000;
  // Six letters already sent, two each in three earlier hours: the hourly window is clear, the daily one is not.
  _hits.set(`day:${to}`, [hourAgo(5), hourAgo(5), hourAgo(3), hourAgo(3), hourAgo(1), hourAgo(1)]);
  for (let i = 0; i < 2; i++) assert.equal((await send({ to, link: PREFIX + i })).status, 202);
  assert.equal((await send({ to, link: PREFIX + "9" })).status, 429, "the 9th within 24 h is refused");
  _hits.set(`day:${to}`, _hits.get(`day:${to}`).map(() => Date.now() - 25 * 3600_000));
  _hits.delete(`to:${to}`);
  assert.equal((await send({ to, link: PREFIX + "next-day" })).status, 202, "a day later it is allowed again");
});
test("site signer and relay signer agree byte for byte", async () => {
  const { sign } = await import("./server.mjs");
  assert.equal(await signRelayRequest(SECRET, "1794660000", '{"a":1}'), sign(SECRET, "1794660000", '{"a":1}'));
});
test("a refused per-recipient request does not use up the global budget", async () => {
  const { _hits } = await import("./server.mjs");
  const to = "blocked@example.com";
  for (let i = 0; i < 3; i++) await send({ to, link: PREFIX + i });
  const before = _hits.get("global").length;
  for (let i = 0; i < 5; i++) assert.equal((await send({ to, link: PREFIX + "x" })).status, 429);
  assert.equal(_hits.get("global").length, before);
});
test("unsigned request and other paths are refused", async () => {
  assert.equal((await fetch(base + "/send", { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(base + "/")).status, 404);
  assert.equal((await fetch(base + "/healthz")).status, 200);
});

// Cycle 7 #3 — the email states the site's link lifetime and speaks the requester's language.
test("ttlMinutes and lang from the site reach the email; bad values fall back", async () => {
  const link = PREFIX + "abc";
  brevoCalls = [];
  assert.equal((await send({ to: "ttl-a@example.com", link, ttlMinutes: 15, lang: "ru" })).status, 202);
  const ru = brevoCalls.at(-1).body;
  assert.equal(ru.subject, "Ссылка для входа на KARTEL");
  assert.match(ru.htmlContent, /Ссылка действует 15 минут и срабатывает один раз в том браузере, где вы запросили вход\./);
  assert.match(ru.htmlContent, /<html lang="ru">/);
  assert.equal((await send({ to: "ttl-b@example.com", link, ttlMinutes: 999, lang: "xx" })).status, 202);
  const en = brevoCalls.at(-1).body;
  assert.equal(en.subject, "Your KARTEL sign-in link");
  assert.match(en.htmlContent, /The link works once, in the browser where you asked to sign in, and expires in 10 minutes\./);
  assert.match(en.textContent, /expires in 10 minutes/);
});

test("email on the site's type system: serif accent heading, 16px body, ≥44px button, motto", async () => {
  const { renderSignInEmail } = await import("./server.mjs");
  const { html } = renderSignInEmail({ link: PREFIX + "x", ttlMinutes: 1, lang: "en" });
  assert.match(html, /<h1 style="[^"]*font-family:Georgia[^"]*color:#7b1e2d;">Sign in to KARTEL<\/h1>/);
  assert.match(html, /expires in 1 minute\./);
  assert.match(html, /font-size:16px;line-height:1\.6/);
  assert.match(html, /padding:14px 28px;line-height:20px/); // 14 + 20 + 14 = 48px tall
  assert.match(html, /font-style:italic;color:#7b1e2d;">Virtus et Potestas</);
  assert.doesNotMatch(html, /font-size:1[0-3]px/);
  const ru = renderSignInEmail({ link: PREFIX + "x", ttlMinutes: 21, lang: "ru" }).html;
  assert.match(ru, /действует 21 минуту и/);
});

// bus 165 — the one-time code beside the button.
test("a six-digit code reaches the letter, grouped 3+3, in text and HTML; malformed codes are refused", async () => {
  const link = PREFIX + "abc";
  brevoCalls = [];
  assert.equal((await send({ to: "code-a@example.com", link, ttlMinutes: 10, lang: "ru", code: "042917" })).status, 202);
  const ru = brevoCalls.at(-1).body;
  assert.match(ru.htmlContent, /<span data-code="" style="[^"]*monospace[^"]*color:#2b2824;">042 917<\/span>/);
  assert.match(ru.htmlContent, /Если кнопка открылась в другом браузере, введите на странице входа этот код:/);
  assert.match(ru.htmlContent, /Никому его не сообщайте\./);
  assert.match(ru.textContent, /Или введите на странице входа этот код: 042 917/);
  assert.ok(ru.htmlContent.indexOf(">Войти<") < ru.htmlContent.indexOf("042 917"), "the code sits after the button");
  assert.doesNotMatch(ru.htmlContent, /href="[^"]*042917/, "the code is never part of a link");
  for (const code of ["12345", "1234567", "12a456", 123456, ""]) {
    assert.equal((await send({ to: "code-b@example.com", link, code })).status, 400, `refused: ${JSON.stringify(code)}`);
  }
  brevoCalls = [];
  assert.equal((await send({ to: "code-c@example.com", link, lang: "en" })).status, 202);
  assert.doesNotMatch(brevoCalls.at(-1).body.htmlContent, /data-code=/, "no code field → the link-only letter");
  const { html } = (await import("./server.mjs")).renderSignInEmail({ link, lang: "en", code: "000123" });
  assert.match(html, />000 123</);
  assert.match(html, /type this code on the sign-in page instead:/);
});

// ── Family OS document reminders (bus 66) ──
async function remind(payload) {
  const body = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000));
  return fetch(base + "/send-reminder", { method: "POST", headers: { "content-type": "application/json", "x-kartel-ts": ts, "x-kartel-sig": await signRelayRequest(SECRET, ts, body) }, body });
}
const LINK = "https://kartel.org.uk/ru/family/os/people/11111111-1111-4111-8111-111111111111";
const GOOD = { to: "parent@example.test", kind: "passport", firstName: "Анна", expiry: "2027-12-01", milestone: 12, link: LINK, lang: "ru" };

test("reminder: fixed template — type, first name, date, milestone; no document number anywhere", async () => {
  brevoCalls = [];
  const r = await remind({ ...GOOD, number: "QA1234567", personal_code: "999999-99999" });
  assert.equal(r.status, 202);
  const mail = JSON.stringify(brevoCalls[0].body);
  assert.ok(mail.includes("Анна") && mail.includes("паспорт") && mail.includes("1 декабря 2027") && mail.includes("через 12 месяцев"));
  assert.ok(!mail.includes("QA1234567") && !mail.includes("999999"), "unknown fields never reach the email");
  assert.equal(brevoCalls[0].body.to[0].email, "parent@example.test");
});

test("reminder: only Family OS person links, known kinds, plain first names, valid milestones", async () => {
  for (const [patch, err] of [
    [{ link: "https://evil.example/x" }, "bad_link"],
    [{ link: "https://kartel.org.uk/api/family-auth/verify?token=x" }, "bad_link"],
    [{ kind: "visa" }, "bad_kind"],
    [{ firstName: "<b>x</b>" }, "bad_name"],
    [{ firstName: "a".repeat(41) }, "bad_name"],
    [{ expiry: "01.12.2027" }, "bad_date"],
    [{ milestone: 2 }, "bad_milestone"],
  ]) {
    const r = await remind({ ...GOOD, ...patch });
    assert.equal(r.status, 400); assert.equal((await r.json()).error, err);
  }
});

test("reminder kinds: RU Russian (Latin only in parentheses), EN without Cyrillic", async () => {
  const { KINDS } = await import("./server.mjs");
  for (const v of Object.values(KINDS.ru)) assert.doesNotMatch(v.replace(/\([^)]*\)/g, ""), /[A-Za-z]/, v);
  for (const v of Object.values(KINDS.en)) assert.doesNotMatch(v, /[А-Яа-яЁё]/, v);
});

// ── Family OS engine notifications (bus 77)
const famBody = (over = {}) => ({ to: "parent@example.test", kind: "digest", lang: "ru", firstName: "Анна", date: "2026-11-18", link: "https://kartel.org.uk/ru/family/os",
  settingsLink: "https://kartel.org.uk/ru/family/os/people/00000000-0000-4000-8000-000000000000#letters",
  items: [{ title: "Пробежка", time: "07:00" }, { title: "Полить <цветы>", time: null }], docs: [{ type: "passport", expiry: "2027-01-31", who: "Вера" }], notes: [{ child: "Вера", title: "Почистить зубы" }], ...over });

test("send-family: only the fixed shapes pass validation", async () => {
  const { checkFamily } = await import("./server.mjs");
  assert.equal(checkFamily(famBody()), null);
  assert.equal(checkFamily(famBody({ kind: "promo" })), "bad_kind");
  assert.equal(checkFamily(famBody({ link: "https://evil.example/ru/family/os" })), "bad_link");
  assert.equal(checkFamily(famBody({ settingsLink: "https://kartel.org.uk/ru/family/os/people/00000000-0000-4000-8000-000000000000" })), "bad_link", "settings link must point at #letters");
  assert.equal(checkFamily(famBody({ settingsLink: undefined })), "bad_link");
  assert.equal(checkFamily(famBody({ firstName: "Анна <b>" })), "bad_name");
  assert.equal(checkFamily(famBody({ items: [{ title: "x", time: "25:00" }] })), "bad_items");
  assert.equal(checkFamily(famBody({ items: [{ title: "x", number: "QA7654321" }] })), "bad_items", "no extra fields (e.g. a document number)");
  assert.equal(checkFamily(famBody({ docs: [{ type: "passport", expiry: "2027-01-31", who: "Вера", number: "123" }] })), "bad_docs");
  assert.equal(checkFamily(famBody({ items: Array.from({ length: 31 }, () => ({ title: "x" })) })), "bad_items");
  assert.equal(checkFamily(famBody({ items: [], docs: [], notes: [] })), "empty", "never an empty digest");
  assert.equal(checkFamily(famBody({ kind: "council", items: [], docs: [], notes: [] })), null, "council carries no items");
});

test("send-family: «ты», no shaming, HTML escaped, gentle parent note", async () => {
  const { renderFamilyEmail } = await import("./server.mjs");
  const d = renderFamilyEmail(famBody());
  assert.equal(d.subject, "Твой день — 18 ноября");
  assert.match(d.text, /^Доброе утро, Анна!\nСреда, 18 ноября\n/, "greeting + weekday date lead the email");
  assert.match(d.html, /<h1[^>]*>Доброе утро, Анна!<\/h1>/); assert.match(d.html, />Среда, 18 ноября</);
  assert.match(d.html, /href="https:\/\/kartel\.org\.uk\/ru\/family\/os\/people\/[0-9a-f-]{36}#letters"[^>]*>твоя страница → «Письма и паузы»/, "footer links to own settings");
  assert.ok(!/font-size:1[0-3]px/.test(d.html), "no text under 14 px");
  assert.match(d.html, /prefers-color-scheme: dark/); assert.match(d.html, /name="color-scheme" content="light dark"/);
  assert.match(d.text, /• 07:00 · Пробежка/); assert.match(d.text, /Паспорт \(Вера\) — до 31 января 2027/);
  assert.match(d.text, /Вера: «Почистить зубы» — три раза подряд без отметки\. Может, стоит спокойно поговорить\./);
  assert.match(renderFamilyEmail(famBody({ docs: [{ type: "passport", expiry: "2026-11-07", who: "Анна" }] })).text, /Паспорт \(Анна\) — истёк 7 ноября 2026/, "an expired document says «истёк»");
  assert.ok(d.html.includes("Полить &lt;цветы&gt;") && !d.html.includes("<цветы>"), "titles are escaped");
  const e = renderFamilyEmail(famBody({ kind: "evening", docs: [], notes: [] }));
  assert.match(e.text, /ничего страшного/);
  for (const m of [d, e]) {
    assert.doesNotMatch(m.text + m.subject, /(^|[^а-яё])(вы|вас|ваш[а-яё]*)([^а-яё]|$)/i, "«ты» only");
    assert.doesNotMatch(m.text, /пропущ|провал|не выполн|missed|failed/i, "no shaming words");
  }
  assert.equal(renderFamilyEmail(famBody({ lang: "en", kind: "council", items: [] })).subject, "Family council today at 19:00");
  assert.equal(renderFamilyEmail(famBody({ kind: "evening" })).subject, "Что ещё открыто — 18 ноября");
});

test("send-family (bus 82): plan / decision counts and the «Новые задачи» digest line; nothing else", async () => {
  const { checkFamily, renderFamilyEmail } = await import("./server.mjs");
  assert.equal(checkFamily(famBody({ kind: "plan", items: [], docs: [], notes: [], count: 5, link: "https://kartel.org.uk/ru/family/os/board" })), null);
  assert.equal(checkFamily(famBody({ kind: "plan", items: [], docs: [], notes: [] })), "bad_count", "a plan email needs a count");
  assert.equal(checkFamily(famBody({ kind: "decision", items: [], docs: [], notes: [], count: 0 })), "bad_count");
  assert.equal(checkFamily(famBody({ tasks_new: 2 })), null);
  assert.equal(checkFamily(famBody({ tasks_new: "2" })), "bad_count");
  assert.equal(checkFamily(famBody({ kind: "evening", tasks_new: 2 })), "bad_count", "the new-tasks line belongs to the digest");
  assert.equal(checkFamily(famBody({ items: [], docs: [], notes: [], tasks_new: 2 })), null, "a digest with only new tasks is not empty");
  assert.match(renderFamilyEmail(famBody({ tasks_new: 2 })).text, /Новые задачи: 2 — принять/);
  const p = renderFamilyEmail(famBody({ kind: "plan", count: 5, items: [], docs: [], notes: [] }));
  assert.equal(p.subject, "План на завтра готов — утвердить"); assert.match(p.text, /Задач в плане: 5/);
  assert.equal(renderFamilyEmail(famBody({ kind: "decision", count: 1, items: [], docs: [], notes: [] })).subject, "Нужно решение: 1");
});

// ── bus 87: review notices ──
async function review(payload, { secret = SECRET } = {}) {
  const body = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000));
  return fetch(base + "/send-review", { method: "POST", headers: { "content-type": "application/json", "x-kartel-ts": ts, "x-kartel-sig": await signRelayRequest(secret, ts, body) }, body });
}
test("review: owner «Новые изменения на утверждение: N» and editor decided — counts only, one editor link", async () => {
  brevoCalls = [];
  assert.equal((await review({ to: "owner@example.test", kind: "pending", count: 3, lang: "ru" })).status, 202);
  assert.equal((await review({ to: "editor@example.test", kind: "decided", approved: 2, rejected: 1 })).status, 202);
  const [a, b] = brevoCalls.map((c) => c.body);
  assert.equal(a.subject, "Новые изменения на утверждение: 3");
  assert.match(a.htmlContent, /https:\/\/kartel\.org\.uk\/ru\/family\/admin#review/);
  assert.equal(b.subject, "Твои изменения рассмотрены");
  assert.match(b.textContent, /Утверждено: 2\. Отклонено: 1\./);
  assert.doesNotMatch(a.textContent + b.textContent, /Вы |Ваш/, "«ты»");
});
test("review: rejects anything but fixed counts — no titles, names or extra fields", async () => {
  for (const [p, err] of [
    [{ to: "x@example.test", kind: "pending", count: 0 }, "bad_count"],
    [{ to: "x@example.test", kind: "pending", count: 2, title: "Story about someone" }, "bad_count"],
    [{ to: "x@example.test", kind: "decided", approved: 0, rejected: 0 }, "bad_count"],
    [{ to: "x@example.test", kind: "decided", approved: 1, rejected: 0, comment: "x" }, "bad_count"],
    [{ to: "x@example.test", kind: "publish", count: 1 }, "bad_kind"],
    [{ to: "not-an-email", kind: "pending", count: 1 }, "bad_recipient"],
  ]) { const r = await review(p); assert.equal(r.status, 400); assert.equal((await r.json()).error, err, JSON.stringify(p)); }
  assert.equal((await review({ to: "x@example.test", kind: "pending", count: 1 }, { secret: "wrong-secret-at-least-32-characters-long" })).status, 401);
});

test("send-family invite (bus 97 item 3): first name + the fixed Today link; nothing else accepted", async () => {
  const { checkFamily, renderFamilyEmail } = await import("./server.mjs");
  const inv = famBody({ kind: "invite", items: [], docs: [], notes: [] });
  assert.equal(checkFamily(inv), null);
  assert.equal(checkFamily({ ...inv, items: [{ title: "x" }] }), "bad_items");
  assert.equal(checkFamily({ ...inv, count: 2 }), "bad_count");
  assert.equal(checkFamily({ ...inv, link: "https://example.test/x" }), "bad_link");
  const m = renderFamilyEmail(inv);
  assert.equal(m.subject, "Тебя ждут в семейном разделе KARTEL");
  assert.match(m.text, /введи свой адрес почты/);
  assert.match(m.text, /https:\/\/kartel\.org\.uk\/ru\/family\/os/);
  assert.doesNotMatch(m.text, /token=|Вы |Ваш/);
});

// ── bus 100 C1: passkey security notices ──
async function security(payload, { secret = SECRET } = {}) {
  const body = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000));
  return fetch(base + "/send-security", { method: "POST", headers: { "content-type": "application/json", "x-kartel-ts": ts, "x-kartel-sig": await signRelayRequest(secret, ts, body) }, body });
}
const secBody = (over = {}) => ({ to: "parent@example.test", kind: "new_key", lang: "ru", firstName: "Анна", device: "iphone", date: "2026-11-18", link: "https://kartel.org.uk/ru/family/os", ...over });
test("security notices: three fixed kinds, device kind + date only; the parents' copy names the child", async () => {
  const { checkSecurity, renderSecurityEmail } = await import("./server.mjs");
  assert.equal(checkSecurity(secBody()), null);
  for (const [over, err] of [[{ kind: "deleted" }, "bad_kind"], [{ device: "nokia" }, "bad_device"], [{ credential_id: "abc" }, "bad_field"], [{ label: "Мой телефон" }, "bad_field"],
    [{ link: "https://kartel.org.uk/ru/family/os?x=1" }, "bad_link"], [{ about: "<b>" }, "bad_name"], [{ to: "nope" }, "bad_recipient"], [{ date: "18.11.2026" }, "bad_date"]])
    assert.equal(checkSecurity(secBody(over)), err, JSON.stringify(over));
  const own = renderSecurityEmail(secBody());
  assert.equal(own.subject, "Добавлен новый ключ входа");
  assert.match(own.text, /Анна, к твоему входу в семейный раздел добавлен новый ключ: iPhone, 18 ноября 2026\./);
  assert.match(own.text, /Если это не ты — войди по ссылке из письма и отзови его: твоя страница → «Вход»\./);
  const parent = renderSecurityEmail(secBody({ about: "Миша" }));
  assert.match(parent.text, /Анна, в семейный раздел добавлен новый ключ входа\. Чей: Миша\. Устройство: iPhone, 18 ноября 2026\./, "the name stays in the nominative");
  assert.doesNotMatch(parent.text, /к входу Миша/);
  assert.equal(renderSecurityEmail(secBody({ kind: "revoked" })).subject, "Ключ входа отозван");
  assert.match(renderSecurityEmail(secBody({ kind: "flagged" })).text, /Вход с ним приостановлен/);
  assert.match(renderSecurityEmail(secBody({ firstName: undefined })).text, /^Добавлен новый ключ входа\n\nК твоему входу/, "an owner with no person row gets no name");
  assert.doesNotMatch(own.text + own.html, /Вы |Ваш|token|credential/i);
});
test("security notices: the route sends one letter; a bad signature is 401; an extra field is 400", async () => {
  brevoCalls = [];
  assert.equal((await security(secBody())).status, 202);
  assert.equal(brevoCalls.length, 1);
  assert.equal(brevoCalls[0].body.subject, "Добавлен новый ключ входа");
  assert.equal((await security(secBody(), { secret: "wrong-secret-at-least-32-characters-long" })).status, 401);
  const r = await security(secBody({ credential_id: "x" })); assert.equal(r.status, 400); assert.equal((await r.json()).error, "bad_field");
});

// ── bus 105 M1: a two-word name keeps its single inner space in every family template ──
async function post(path, payload) {
  const body = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000));
  return fetch(base + path, { method: "POST", headers: { "content-type": "application/json", "x-kartel-ts": ts, "x-kartel-sig": await signRelayRequest(SECRET, ts, body) }, body });
}
test("two-word names keep one inner space across reminder, digest, invite and security letters (NBSP and runs collapse)", async () => {
  const messy = "QA  Ребёнок", clean = "QA Ребёнок", glued = /QAРебёнок|QA Ребёнок|QA {2,}Ребёнок/;
  const cases = [
    ["/send-reminder", { ...GOOD, to: "r1@example.test", firstName: messy }],
    ["/send-family", famBody({ to: "f1@example.test", firstName: messy, docs: [{ type: "passport", expiry: "2027-01-31", who: messy }], notes: [{ child: messy, title: "Почистить зубы" }] })],
    ["/send-family", famBody({ to: "f2@example.test", kind: "invite", firstName: messy, items: [], docs: [], notes: [] })],
    ["/send-security", secBody({ to: "s1@example.test", firstName: messy })],
    ["/send-security", secBody({ to: "s2@example.test", about: messy })],
    ["/send-security", secBody({ to: "s3@example.test", kind: "revoked", about: messy })],
    ["/send-security", secBody({ to: "s4@example.test", kind: "flagged", about: messy })],
  ];
  for (const [path, payload] of cases) {
    brevoCalls = [];
    const r = await post(path, payload);
    assert.equal(r.status, 202, `${path} ${payload.kind}: ${r.status === 400 ? (await r.json()).error : r.status}`);
    const { textContent, htmlContent } = brevoCalls[0].body;
    assert.ok(textContent.includes(clean), `${path} ${payload.kind}: text keeps «${clean}»`);
    assert.ok(htmlContent.includes(clean), `${path} ${payload.kind}: html keeps «${clean}»`);
    assert.doesNotMatch(textContent + htmlContent, glued, `${path} ${payload.kind}: no glued or doubled space`);
  }
  // The parents' copy names the child in both places — «Чей» and the «Люди» path.
  brevoCalls = [];
  await post("/send-security", secBody({ to: "s5@example.test", about: clean }));
  assert.match(brevoCalls[0].body.textContent, /Чей: QA Ребёнок\. .*«Люди» → QA Ребёнок → «Вход»/s);
  // Review notices carry no names at all: a name field is refused, not rendered.
  const r = await post("/send-review", { to: "x@example.test", kind: "pending", count: 1, firstName: clean });
  assert.equal(r.status, 400);
});

// bus 184 «Пульт R0»: the escalation letter and the 07:40 letter — titles and one Пульт link only.
test("send-pult: two fixed letters (urgent, morning); titles only, one Пульт link; no other field, link or kind; weights ≤ 500, no capitals-only label", async () => {
  const { checkPult, renderPultEmail } = await import("./server.mjs");
  const ok = { to: "r0@example.test", kind: "urgent", lang: "ru", date: "2026-12-01", count: 1, items: [{ title: "Выпуск ждёт одобрения" }], link: "https://kartel.org.uk/ru/family/os/pult" };
  assert.equal(checkPult(ok), null);
  for (const [bad, err] of [[{ ...ok, kind: "digest" }, "bad_kind"], [{ ...ok, link: "https://kartel.org.uk/ru/family/os" }, "bad_link"], [{ ...ok, link: "https://evil.example/ru/family/os/pult" }, "bad_link"],
    [{ ...ok, items: [{ title: "x", body: "секрет" }] }, "bad_items"], [{ ...ok, items: [] }, "bad_items"], [{ ...ok, items: [{ title: "x".repeat(81) }] }, "bad_items"],
    [{ ...ok, items: Array.from({ length: 11 }, () => ({ title: "x" })) }, "bad_items"], [{ ...ok, count: 0 }, "bad_count"], [{ ...ok, extra: 1 }, "bad_field"], [{ ...ok, date: "today" }, "bad_date"]])
    assert.equal(checkPult(bad), err, JSON.stringify(bad));
  const u = renderPultEmail({ ...ok, items: [{ title: "Выпуск <b>ждёт</b>" }], count: 3 });
  assert.equal(u.subject, "Срочное не открыто два часа: 3");
  assert.match(u.text, /— Выпуск <b>ждёт<\/b>\nИ ещё 2\./); assert.match(u.html, /Выпуск &lt;b&gt;ждёт&lt;\/b&gt;/);
  assert.doesNotMatch(u.html, /font-weight:\s*[6-9]00|text-transform:\s*uppercase/);
  const m = renderPultEmail({ ...ok, kind: "morning", lang: "en", items: [{ title: "Report ready" }], count: 1 });
  assert.equal(m.subject, "Morning summary — 1 December 2026");
  const r = await post("/send-pult", ok);
  assert.equal(r.status, 202);
  const last = brevoCalls.at(-1);
  assert.equal(last.body.to[0].email, "r0@example.test"); assert.match(last.body.htmlContent, /family\/os\/pult/);
  assert.equal((await post("/send-pult", { ...ok, link: "https://kartel.org.uk/ru/family/os" })).status, 400);
});
