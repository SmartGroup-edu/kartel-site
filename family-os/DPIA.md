# Family OS — DPIA notes

*Working notes, not legal advice. A qualified data-protection adviser should confirm before they are relied on.*

## 2026-12-01 — Health ticks open to the whole family (R0 decision, bus 183 U1)

| Item | Note |
|---|---|
| Decision | R0 (Igor Kartel), 2026-12-01, approving «Устав дня»: «Здоровье открыто всей семье — члены семьи не чужие люди, скрывать нечего». Recorded verbatim in `bus/to-cc/2026-12-01-183-ustav-dnya.md` § R0 decisions 2. |
| Replaces | The Stage 3e-1 private-by-design model (bus 86/109): nobody saw another person's ticks; the family saw one weekly total, and only once three people ticked. |
| Scope — open | Each member's «двигался(ась)» / «выспался(ась)» ticks per day, and each member's «Сила» schedule items (зарядка, тренировки) as done/total for the week. Served by `GET /health` to every family member, adults and children alike. Parents additionally see every member's «Устав дня» day (`GET /ustav/day`), which includes the same two ticks. |
| Scope — NOT changed | Care notes of kind `health` (encrypted, guardian scope only) · «Вес и питание» (adult's own, sealed, owner-only) · the evening answer (author only) · documents. None of these is opened by this decision. |
| Whose data | Every family member, including children. Health data is special-category data (UK GDPR Art. 9); a movement/sleep tick is low-detail but still about health. |
| Basis to consider | Within one household for family purposes the household exemption (Art. 2(2)(c)) is the likely position; the service is run by the family for the family. If the platform is ever offered beyond the household, this needs Art. 6 + Art. 9 conditions and a full DPIA. |
| Children | Children see adults' ticks and each other's. ICO Children's Code: no streaks or nudges are shown to a child (unchanged); no comparisons or rankings are computed by the service. Recommend telling the children in plain words what everyone can see. |
| Minimisation | Two booleans per person per day; no numbers of hours, no weight, no medical detail. The schedule items are the family's own routine titles. |
| Accountability | Every `GET /health` writes one `access_log` row (`health:family`) before data is returned; no row → 503. A parent's read of another member's day/schedule/plan is logged per person (`ustav:*`). |
| Choice | Everyone ticks by default (R0 decision 1, «все члены семьи»); a person may still switch their own ticking off (`PUT /health/prefs`). Switching off stops new ticks; past ticks stay visible for the week shown. |
| Guests | Never: guests have no health or «Устав дня» section (403 before any route runs). |
| Transfers | None new (Family OS on Hetzner, Germany; the site on Vercel). |
| Open for R0 | (1) Whether a person who switches ticking off should also hide their past ticks. (2) Whether «открыто всей семье» should later extend to anything beyond movement/sleep/«Сила» — it does not now. |

## 2026-12-01 — Screen notifications, Web Push (bus 183 U3)

| Item | Note |
|---|---|
| What | Reminders of «Устав дня» on each member's own phone or computer screen (R0-approved mockup, view «Уведомления и календарь»; bus 183 § U3). Opt-in per device: nothing is sent until the person presses «Разрешить уведомления» and the browser asks them. |
| Data kept | Per subscription: the person, the browser's push endpoint and its two public keys (sealed with the master key; only a SHA-256 of the endpoint in the clear), a coarse device label (ios/android/mac/windows/linux/other — never the user agent), created/last-delivered dates, a failure count. Ledger: person + message key (ids and dates, no text). |
| Content | Each message carries the recipient's OWN item titles and times (e.g. «Через 15 минут — Математика», «Не отмечено: Зарядка, Чтение 20 минут»). The only other person named is the approving parent, by role («Мама утвердила план»), never by name. The 20:30 parent reminder carries no other member's items. |
| Processors / transfers | The message passes through the browser vendor's push service: Google (FCM — Chrome, Edge on Android, Android), Apple (Safari, iOS), Mozilla (Firefox), Microsoft (Windows). The content is end-to-end encrypted (RFC 8291); they see the endpoint, the timing, the size and the TTL — metadata, possibly outside the UK. This is new compared with U1/U2. |
| Lock screen | A notification can appear on a locked screen, where anyone holding the device can read it. Titles are the family's own routine items. Recommend each person decides whether their phone shows previews on the lock screen (an OS setting). |
| Shared devices | «Выйти» turns notifications off on that browser before signing out; a browser re-subscribed by another member moves to them, so one browser never receives two people's reminders. A session that merely expires does NOT unsubscribe (a personal phone keeps its reminders). |
| Children | R0 decision 1: everyone, children included. ICO Children's Code (nudges, notifications): quiet hours 22:00 → the child's wake time, no streaks or rankings in any message, a child only ever receives their own items and the parents' approval. A child's notifications are switched on by the child on their own device (the browser's own permission prompt). Recommend explaining to the children what arrives and how to switch it off. |
| Volume | Roughly one message per timed item (about 10–12 a day for a seeded child's weekday). There is no per-trigger off switch yet — only per device (Open item). |
| Retention | Revoked subscriptions deleted 30 days after revocation; ledger rows after 14 days; delivery failures are counted, never logged with endpoints. |
| Security | The VAPID private key exists only on app-01 (a mode-400 file like the master key, read-only in the container); the site holds the public key. Subscription and test routes are members-only and per person; «Напомнить» is parent-only, logged per other person (`ustav:remind`, fail-closed); endpoints are fetched only on the four push services (no redirects followed). |
| Open for R0 | (1) Whether people need per-trigger switches (e.g. no «за 15 минут» pushes) beyond per-device on/off. (2) Whether children's devices should get the 21:00 «не отмечено» message, or only parents. |

## 2026-12-01 — «Пульт R0» and the shared notification layer (bus 184)

| Item | Note |
|---|---|
| What | (A) Every screen notification goes through one send function with a priority (urgent / digest / info), per-person choices per topic group («Сразу / Сводка / Нет») and a delivery log. (B) «Пульт R0»: R0's own page of what waits for his decision, the system's state and today's events; R0 approves or rejects with Face ID (passkey step-up); a Mac relay brings the items from the bus and takes the decisions back. Approved by R0 (mockup v2, 01.12: «Утверждаю. Действуй.»). |
| Whose data | Family members: unchanged content (their own «Устав дня» messages), now also logged per message. R0: decisions, the time of each decision and the passkey used. The relay's items describe KARTEL work (agents, releases, checks) — not people. |
| Data kept | `push_delivery`: person, topic, priority, route, status, sent/opened/escalated times; the text only while a message waits (held through quiet hours, queued for a digest or for the 07:40 letter) — sealed with a per-row data key under the master key, wiped once processed; rows deleted after 30 days. `notify_pref`: person × group × choice. `r0_items`: id, topic, priority, title (≤ 60), ask/risk/ifLater (≤ 200). `r0_decisions` (append-only by trigger and privilege): item, decision, time, step-up yes/no, passkey id. `relay_heartbeat`: counts and the status card's presence/time/verdict word, 30 days. `relay_nonce`: 1 hour. |
| Minimisation | The relay sends only `{id, topic, priority, title, ask, risk, ifLater}` — the report body never leaves the Mac. Both the relay and the service refuse an email address, a phone number or a run of 9+ digits in any field (heuristics — a personal name is NOT caught; the «no names» rule still rests on the authoring agent). A push carries at most 80 characters of title and body; for a decision the lock screen shows «Нужно ваше решение» and the item's title only. |
| Processors / transfers | Push: as U3 (Google / Apple / Mozilla / Microsoft push services see metadata; the content is end-to-end encrypted). New: the escalation letter and the 07:40 letter go through the existing mail relay to Brevo (titles only, one Пульт link) — Brevo is an existing processor (sign-in letters). The relay's calls pass Vercel and Cloudflare (existing). |
| Security | Relay: HMAC-SHA256 over ts + nonce + body hash, 5-minute window, each nonce once across all three endpoints (Postgres primary key); the key exists only in app-01 `secrets/relay.key` (mode 400, read-only mount) and the Mac's Keychain — never in the site, a log, the bus or git. Missing key → relay routes closed (503). Decisions: approve/reject only after a server-side passkey assertion bound to that item and that decision (single-use challenge, 5 minutes, R0's own keys only, user verification required); «Позже» has no step-up and is recorded as such (stepUp false). R0 only: the owner whose address is `PULT_R0_EMAIL`; anyone else 403 at the service, 404 at the site. Rate limits on every relay and Пульт route. |
| Children | Unchanged from U3: the same quiet hours (22:00 → their wake time); a child may set «Семья» to «Сводка» or «Нет» on their own page. Children never see the Пульт groups. |
| Escalation | One letter, once, to R0's address only, for an urgent Пульт message not opened within 2 h. Family messages are never escalated by letter. |
| Retention | Delivery log 30 days; heartbeats 30 days; nonces 1 hour; step-up challenges until they expire; items and decisions are kept (the decision log). |
| Open for R0 | (1) Retention of `r0_items` / `r0_decisions` (kept indefinitely now — they are the decision log). (2) Whether the info-only 07:40 letter should also exist for family members (only R0 topics use «info» today). |

## 2026-12-01 — «Устав дня» in the personal calendar feed (bus 183 U4)

| Item | Note |
|---|---|
| What | Each member may subscribe their OWN calendar (Google, Apple) to their personal feed link («Подключить Google Календарь» on «Моя страница»; R0-approved mockup, view «Уведомления и календарь», card 2; R0 decision 4: «у каждого свой Google-аккаунт»). Opt-in: nothing leaves until the person makes the link and adds it to their calendar. |
| Data in the feed | The person's own weekly schedule (titles, times, pillar), their trainings, and their own tasks of approved plans (titles, date/time, pillar, done), a week back to a week ahead. Plus what was already there since Stage 3b: their routines and turns, the council, family events, family birthdays without a year. |
| New compared with Stage 3b | **Task titles** — encrypted at rest in Family OS — are now sent in clear inside the feed to the calendar provider the person chose. Routine titles already were. |
| NOT in the feed | Health ticks (open to the family since U1, but not sent outside), notes, documents, goals, «Вес и питание», the evening answer, other members' tasks, birth years. |
| Processors / transfers | The calendar provider the person subscribes with: Google (fetches the feed from its servers and stores it in the person's Google account; possibly outside the UK) or Apple (iCloud, when the subscription syncs through iCloud). They hold the content, not just metadata — unlike Web Push (U3). This is the person's own choice per account. |
| The link | A capability: whoever holds it reads that person's feed. 32 random bytes, only the SHA-256 stored; shown once; «Новая ссылка» revokes the old; «Отключить» switches it off; ending sessions revokes it. The site never caches or indexes the feed. Family-wide budget 600 served feeds/hour; unknown tokens have their own bucket. |
| Children | R0 decisions 1 and 4: every child has their own phone and Google account; the child connects it in their own account. Their feed holds only their own items (no other child's tasks, no adult's). Google accounts for under-13s are supervised (Family Link) — the subscription then sits under that supervision. Recommend a parent helps the child connect it once and explains that the link must not be forwarded. |
| Freshness | Google refreshes subscribed feeds every few hours; the calendar can lag the cabinet. The cabinet and the screen notifications are the source of truth for «what now». |
| Open for R0 | (1) Whether task titles should go to Google at all, or the feed should carry the schedule only (titles of tasks can be more personal than routine titles). (2) Direct Google sync (OAuth) — a later step; it would add a per-person consent and a token store. |
