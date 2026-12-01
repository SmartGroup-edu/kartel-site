# kartel-family-os — runbook (Stage 1)

**What it is.** The Family OS service behind `/family/os` (plan: `KARTEL/docs/family-crm-plan.md` v3).
Stage 1 holds:
- people and their role (adult or child);
- guardian grants with scopes (routines / health / education);
- encrypted care notes;
- an append-only read log.

The site (Vercel) is the only client. Every request is HMAC-signed, with the same scheme as
family-media (`app/lib/media-signature.mjs`). The signed actor is `admin:<email>` or `member:<email>`.

**Why a separate service, not an extension of family-media.**
- **Separate data (CGOS D03).** Project data is not merged into one database. Heritage photos and the
  family's live records have different owners, readers and retention.
- **Separate keys.** This service holds an encryption master key; family-media has none. A bug or
  compromise in one does not reach the other.
- **Same proven pattern.** The HMAC scheme, tunnel + Access, backup pipeline and runbook all carry over,
  so there is nothing new to learn operationally.

## Access rules (policy.mjs, tested)
| Who | Can |
|---|---|
| Admin (`FAMILY_ADMIN_EMAILS`) | Add people, give and revoke grants, see emails. **Not** an implicit reader of notes |
| Adult | Read and write their own care notes |
| Guardian (active grant on a child) | Read and write that child's notes **only** for kinds in the grant's scopes. Both parents get a `parent` grant; anyone else only by an explicit admin grant |
| Child | Today and the people list. No access to health or education notes (plan v3 §3) |
| Revocation | Applies on the next request (grants are read on every request) |

## Encryption (crypto.mjs)
- **Envelope encryption.** Each note has its own random 256-bit data key, used for AES-256-GCM on each
  field. The data key is wrapped with the master key (AES-256-GCM).
- **AAD binding.** Each ciphertext is bound to its note id and field name, so copying a ciphertext to
  another row or field fails.
- **Master key.** 32 bytes in `secrets/master.key`, mounted read-only into the container. Never in the
  image, the database, a backup or a log.
  - **Auto-unlock (R0 2026-11-16).** The service starts on its own after a restart.
  - **Host file permissions:** owner uid 1000 (the container's `node` user), mode 400.
    `install -o 1000 -g 1000 -m 400 /dev/stdin secrets/master.key`
- **R0's offline copy.** Generated on the host, age-encrypted to R0's recipient
  (`backup.recipient`), and streamed to `~/infra/keys/kartel-family-os-master.key.age` on R0's Mac.
  It is never displayed. **R0's step:** store that one file in 1Password (through the app) and on the
  offline drive, next to the backup identity.
- **Rotation.** `rewrap()` re-wraps the data keys under a new master key; the field ciphertexts stay.

## Documents (Stage 2a)
Each person has a «Документы» section: passports, national IDs and personal codes, NI numbers,
residence and settlement documents, and other documents.

**Stored data:**
- **Files:** PDF / JPEG / PNG / HEIC (Stage 2: Exif/XMP items zero-filled by `heif.mjs`; an unparseable HEIC is refused) up to 10 MB at the service, and 4 MB through the site (the Vercel
  body limit).
  - The type is checked by magic bytes; anything else gets 415.
  - JPEG and PNG are re-encoded, so no EXIF/GPS survives.
  - Every file has its own data key and is stored on the `docs` volume as AES-GCM ciphertext under a
    random id. The original name is encrypted too.
  - Files are served only through `GET /documents/:id/files/:fid` after an access check and a
    read-log row. The site serves them `private, no-store` with `CSP: sandbox`.
- **Fields:** the number and personal code are encrypted. Lists carry only the last 3 characters.
  - «Показать» (`/reveal`) and «Копировать» (`/copied`) each write a log row before anything is
    returned. The holder name, birth data, authority and nationality are an encrypted JSON blob.
  - Type, issuing country and dates stay plain: lists and expiry reminders need them.
  - Residence and settlement documents keep the type and file only.

**Access:**
- The holder (a minor too) and guardians whose grant includes `documents`.
- An adult's documents are hers alone.
- The admin may **add** documents but reads them only under those same rules.
- Heritage archive records (`/archive/documents`) are admin-only.

**Today** has a «Документы» block: documents expiring within 12 months, or already expired, for the
people you may read. They are sorted by date, and each status is given as text plus an icon: Истёк,
< 3 мес, < 6 мес, < 12 мес. The admin also sees «Сроки документов всей семьи» (type, person and date
only).

**Email reminders (bus 66)** are sent by `reminders-job.mjs` (cron, daily).
- **Milestones:** 12, 6, 3 and 1 month before expiry, and on the day.
- **Recipients:** an adult holder gets their own; for a minor, the guardians with `documents` get them.
- **No repeats:** one email per (document, milestone, recipient), recorded in `reminder_sent` before
  sending. A failed send removes the record, so the next run retries.
- **What is sent:** the job goes through the relay's fixed `/send-reminder` template — type, first
  name, date, milestone and a person-page link. There is no field for a document number.
- **Secret:** the relay secret is piped on stdin from `/opt/kartel-mail-relay/relay.env`.

**Backups and drill:**
- The backup archive holds the DB dump and the `docs` volume (ciphertext).
- The drill decrypts the canary, one care note and one document file using R0's offline master key.

## Routines and chores (Stage 2)
- **What:** per-person recurring items (`routine`) with ticks (`routine_check`). A tick or an untick is a
  new row; the latest row per day is the state, and the history is kept.
- **Schedule:** an RRULE subset (`recur.mjs`): daily / every n days, chosen weekdays every n weeks,
  day d of every n months. Dates are in Europe/London. Occurrences are computed; the Stage 3 planner will
  materialise them.
- **Access (`routineAccess`, tested for 7 roles):**
  - the person themselves reads and ticks; an adult also manages their own items;
  - parents (and anyone whose grant includes `routines`) read, tick and manage a child's items;
  - a child does not create or remove items;
  - an adult's items are that adult's own; the admin is not an implicit reader;
  - refusals carry a reason (`no_scope`, `no_relation`, `adult_private`, `child_cannot_manage`).
- **Ticks:** only for today and the two days before, and only on scheduled days.
- **Logging:** reading or writing someone else's routines is written to `access_log` first (fail-closed).
  Your own reads are not logged.
- **No shaming:** the screen shows runs of 2+ only («3 раза подряд»), never a miss.

## «Устав дня» (bus 183 U1, R0-approved 2026-12-01)
- **Pillars** (from the crest): `regime` Режим · `knowledge` Знание · `strength` Сила · `virtue` Добродетель. A nullable
  `pillar` on `routine`, `task_template` and `task` (DB CHECK). Everything that existed before keeps `NULL`.
- **Weekly schedule** = a person's routines that carry a pillar. Weekday/weekend come from the RRULE (`BYDAY=MO..FR`,
  `BYDAY=SA,SU`, `FREQ=DAILY`); `until_time` gives an end («Школа 08:30–15:00»).
- **Defaults** (`ustav.mjs` `defaultSchedule`): R0's times — wake 05:00 (father) / 05:30 (mother) / 06:00 (children),
  lights out 22:00, school and work until 15:00 — are marked `seed_default = 'r0'`; the bus defaults (meals, maths Tue/Thu
  16:00, David Lloyd Mon/Wed/Fri 17:30 and Sat 10:00, reading by age) are `'example'`. Any edit clears the mark.
  - Role comes from the record only: `kind`, an active `parent` grant, and `person.parent_title` (father/mother, set by
    the owner with `PATCH /people/:id`). A parent without a title gets 05:30 as an example. Age comes from `birth_date`.
  - **Seeding is explicit:** `POST /ustav/seed` (a parent), once per `(person, seed_key)` ever (unique index; an archived
    default does not come back). Set `parent_title` first. Nothing is seeded on deploy.
- **Plan for tomorrow:** the 20:30 runner build (and «Собрать план») stamps `ustav_plan`. The plan is the schedule, the
  day's tasks (templates now carry their pillar onto tasks) and the open homework (open `knowledge` tasks from earlier days).
  Either parent approves (`POST /ustav/plan/:date/approve` or the existing `PUT /plan/:date`; the first approval wins).
  **Approval publishes** the day to every member: one `plan_publication` row per (day, person) and a `plan.published`
  event. The 07:00 automatic approval publishes too (`approved_by = auto`). A non-parent sees tomorrow only once published.
- **Routes:** `GET /people/:id/schedule` (the person, any parent) · `POST /ustav/seed` · `GET /ustav/day?date=&person=`
  (a parent sees every member — «Контроль дня»; others themselves; «Пропущено» = not done 30 min after its time/end) ·
  `GET /ustav/plan?date=` · `POST /ustav/plan/:date/approve`. A parent's read of another member is logged first
  (`ustav:schedule|day|plan`), fail-closed. Guests: refused (no section).
- **Health open to the family — R0 decision 2, 2026-12-01** («члены семьи — не чужие люди, скрывать нечего»):
  `GET /health` serves every member's movement/sleep ticks and «Сила» schedule counts to every member, adults and children
  alike; one `health:family` log row per read, fail-closed. Everyone ticks by default; a person may switch their own off.
  **Not changed:** care notes (health/education), «Вес и питание», the evening answer. Recorded in `DPIA.md`.

## Screen notifications — Web Push (bus 183 U3)
- **What:** `push.mjs` (triggers, quiet hours, delivery) and `webpush.mjs` (RFC 8291 encryption + RFC 8292 VAPID on
  `node:crypto`; no new dependency; tested against the RFC 8291 Appendix A vector).
- **Triggers** (family-local time; the runner's 5-minute tick, a due time fires within 10 minutes): wake-up at the person's
  «Подъём» · 15 minutes before each of their timed items not yet done · «План на завтра утверждён» once the day is
  published to them (at once after a parent's approval; the runner is the fallback; `plan_publication.notified_at`) ·
  21:00 «Не отмечено» · 20:30 to parents while tomorrow waits · a parent's «Напомнить» (`POST /ustav/remind`, the person's
  own overdue items, once per 15 minutes per person, never to oneself) · the person's own «Прислать проверочное».
- **Quiet hours:** 22:00 until the person's wake time that day (07:00 without a «Подъём» item). Nothing is sent in them,
  «Напомнить» included; only the person's own test ignores them. «День без ритма» (pause) → nothing.
- **Privacy:** one message, one person, their own items only; the only other person named is the approving parent, by
  role («Мама» / «Папа»). Payloads are end-to-end encrypted for that browser; the push service sees ciphertext.
- **Subscriptions** (`push_subscription`): per person, sealed (endpoint + keys under a per-row data key wrapped by the
  master key); only the endpoint's SHA-256 is clear. The same browser re-subscribed by another member moves to them.
  Max 10 per person. 404/410 from the push service → revoked; 5 errors in a row → revoked. Revoked rows are deleted by the
  runner after 30 days; the runner's ledger `push_sent` (ids and dates only) after 14 days. kfo_app: no DELETE on
  subscriptions, nothing on the ledger. Endpoints are only ever fetched on the browsers' push services (SSRF guard).
- **Routes:** `GET /push/status?h=` (own devices; whether this browser — by endpoint hash — is the viewer's) ·
  `POST /push/subscribe { subscription, key, ua }` (key must be this host's public key → else 409 `key_mismatch`) ·
  `POST /push/unsubscribe { endpoint | id }` (own only) · `POST /push/test` · `POST /ustav/remind { person_ids? }` (parent).
  Members only; the owner without a person row and guests are refused.
- **The VAPID key** (private half on app-01 only, like the master key — never in the image, the DB, a backup, a log or the
  site). Create it BEFORE the first `up` with this compose file (a missing file makes Docker create a directory there):
  ```sh
  cd /opt/kartel-family-os
  sudo sh -c 'umask 077; openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt | install -o 1000 -g 1000 -m 400 /dev/stdin secrets/vapid.key'
  # the PUBLIC half (not secret: every subscribing browser receives it) → a file, 87 characters
  sudo openssl ec -in secrets/vapid.key -pubout -outform DER 2>/dev/null | tail -c 65 | base64 | tr '/+' '_-' | tr -d '=\n' | sudo install -m 644 /dev/stdin secrets/vapid.pub
  ```
  Vercel (Production): `FAMILY_OS_PUSH_PUBLIC_KEY` = the content of `secrets/vapid.pub`, then redeploy. The service logs
  `[os] push on (key <fingerprint>)` at start; the fingerprint is `printf %s "$(cat secrets/vapid.pub)" | sha256sum | cut -c1-12`.
  No key file → `[os] push off`: the rest of the service runs; the site shows «ещё не подключены». A new key invalidates
  every subscription (each person presses «Разрешить уведомления» again).

## «Пульт R0» and the shared notification layer (bus 184)
- **One send function** (`notify.mjs` `notify()`): `{ personId, topic, priority: urgent|digest|info, title, body, url,
  collapseKey }`. Topics: `family.*` (the U3 triggers — urgent, their bus 183 quiet hours), `r0.decision`, `r0.info`,
  `system.drift`, `system.card-stale`, `system.outage`, `system.silent`. Routing lives here, not in callers:
  urgent → at once · digest → queued, one notification per person at 08:00 / 13:00 / 19:00 · info → only the 07:40 letter.
  A person's «Сразу / Сводка / Нет» per group (`notify_pref`: decisions · alerts · reports — R0 only — and family)
  overrides the default. Quiet hours hold a message until the person's wake time; only `system.outage` and
  `system.silent` break them. Title/body ≤ 80 characters; the URL is a cabinet path.
- **Delivery log** (`push_delivery`): `{id, topic, priority, route, status, sent_at, opened_at, escalated_at}`; the text
  waits sealed and is wiped once processed. `opened_at` comes from the service worker's `notificationclick` beacon
  (`POST /push/opened { id }`, the viewer's own message or digest) or from opening the item on the Пульт.
- **Runner** (every 5 minutes): held messages after quiet hours · the digests · the 07:40 letter · «Система молчит»
  (no heartbeat for 24 h, or no 07:40 card by 09:00 → `system.silent`, urgent, once a day; a heartbeat / today's card
  resolves it) · the escalation letter (an urgent Пульт message not opened in 2 h → exactly one letter, through the mail
  relay's `/send-pult`; a failed letter is retried, never doubled). Purges: the log after 30 days, nonces after an hour,
  heartbeats after 30 days.
- **Relay endpoints** (contract answering `~/Sites/kartel-relay/CODEX-REPORT-B1.md` Q1–Q9): reached as
  `https://kartel.org.uk/api/relay/v1/{items,decisions,heartbeat}` — the site forwards (actor `relay:mac`, body byte for
  byte); here: `X-Relay-Sig = hex(HMAC-SHA256(key, ts \n nonce \n hex(sha256(body))))`, |now − ts| ≤ 300 s, each nonce
  once across all three endpoints (`relay_nonce`). Q1: one item per POST, the body is the item; `(id, sha256)` is the
  idempotency key (a resend → 200 `duplicate`). Q2: topics `r0.decision` / `r0.info` from `needs` are accepted as is;
  `system.silent` only from here. Q3: `{decisions:[{id, decision, decidedAt, stepUp}], next?}`, `since` inclusive, 100 per
  page; `stepUp: true` on every approve/reject. Q4: method/path are not signed, so nonces are shared by all endpoints.
  Q5: lowercase hex, seconds, the exact bytes. Q6: the heartbeat's `card.mtime` today is the «card ingested» signal.
  Q7: 422 for a refused item (the relay logs it once per version). Q8: caps 60/200/200/200 as in the relay. Q9: decisions
  exist only for `r0.decision` items; `system.*` items are shown, never decided.
- **Пульт routes** (R0 only — the admin actor whose address is `PULT_R0_EMAIL`; anyone else 403): `GET /pult` ·
  `GET /pult/items/:id` · `POST /pult/items/:id/stepup { decision }` · `POST /pult/items/:id/decide { decision,
  challenge_id, response }` (passkey assertion verified here, bound to item + decision; nothing written without it) ·
  `POST /pult/items/:id/later`. Settings: `GET|PUT /notify/prefs` (own).
- **Switch:** `PULT_ENABLED=1` + `PULT_R0_EMAIL=<R0's address>` in `os.env` (plain values) and `PULT_ENABLED=on` on Vercel.
  The relay key: `secrets/relay.key` → `/run/secrets/relay_key:ro` (compose). Missing → `[os] pult on, relay off`.

### Deploy runbook — bus 184 (for the acceptor; app-01 `operator@10.0.0.3`, `/opt/kartel-family-os`)
1. **Backup:** `pg_dump -Fc` → `kfo-pre184-<ts>.dump` + `pg_restore --list`; `docker tag kartel-family-os-os:latest
   kartel-family-os-os:pre-184`; tar the code incl. `compose.yaml` (no env, no secrets). The mail relay too:
   tar `/opt/kartel-mail-relay/server.mjs`.
2. **Relay key, BEFORE any `up`** (a missing file makes Docker create a directory there). Prints nothing:
   ```sh
   cd /opt/kartel-family-os
   sudo sh -c 'umask 077; openssl rand -hex 32 | tr -d "\n" | install -o 1000 -g 1000 -m 400 /dev/stdin secrets/relay.key'
   sudo stat -c '%u %a %s' secrets/relay.key    # → 1000 400 64
   ```
   Then the same value into the Mac's Keychain: `~/Sites/kartel-relay/INSTALL.md` § 2 (piped, never shown).
3. **Env** (`os.env`, plain values): `PULT_ENABLED=1`, `PULT_R0_EMAIL=<R0's address>` — the address R0 signs in with,
   which must also be on `FAMILY_ADMIN_EMAILS` on Vercel (R0's person row gets the pushes).
4. **Code:** `git archive <head>` of `server.mjs store.mjs push.mjs notify.mjs pult.mjs passkeys.mjs runner.mjs schema.sql
   roles.sql Dockerfile compose.yaml` → over ssh → `install -o root -m 644`; compare sha256 with the commit. Mail relay:
   `relay/server.mjs` → `/opt/kartel-mail-relay/server.mjs` the same way.
5. **Schema before the service:** `psql` as the owner, `ON_ERROR_STOP=1`, `schema.sql` (7 tables, 7 indexes, 2 triggers;
   additive). The service applies `roles.sql` at start.
6. **Start:** `docker compose … up -d --build os`; mail relay: `cd /opt/kartel-mail-relay && sudo docker compose up -d --build`.
7. **Health:** `/healthz` ok; the log shows «requests run as kfo_app», `[os] push on (key …)`, **`[os] pult on (relay key
   present)`**, «listening on 8789»; `curl -s https://mail-relay.kartel.org.uk/healthz`.
8. **Privileges on prod:** `has_table_privilege('kfo_app','r0_decisions','UPDATE')` = false, `…'DELETE'` = false on
   `r0_decisions`, `push_delivery`, `r0_items`, `relay_heartbeat`, `relay_nonce`; `UPDATE r0_decisions SET decision =
   decision` as the owner fails with «append-only».
9. **Vercel (Production):** `PULT_ENABLED=on` — before the merge, so the merge deployment carries it. Nothing secret.
10. **Merge, then smoke:** `/ru/family/os/pult` 404 unauthenticated → sign-in; as R0 200; as a member 404;
    `POST https://kartel.org.uk/api/relay/v1/heartbeat` without headers → 401 (the route is live, the key is required).
11. **The Mac relay:** `INSTALL.md` § 1–5 (`base = https://kartel.org.uk/api`), dry run, load; within a minute the Пульт's
    «Агенты» tile says «на связи».
12. **Rollback:** Vercel `PULT_ENABLED` unset (the Пульт and the relay routes answer 404) and `launchctl bootout` on the
    Mac; service: restore the code tar, `docker tag kartel-family-os-os:pre-184 kartel-family-os-os:latest`,
    `compose up -d --no-build os` (the old code ignores the new tables); `secrets/relay.key` may stay.

## Calendar feed — «Подключить Google Календарь» (bus 183 U4)
- **What:** the person's own ICS feed (`GET /ics/:token`, Stage 3b; the token is the credential, only its SHA-256 kept)
  now also carries «Устав дня» (`council.mjs` `buildIcs`, `server.mjs` `serveIcs`):
  - **the weekly schedule** — every routine as a recurring event (`RRULE`, Europe/London wall time). A schedule item
    (a routine with a pillar) has its end time as `DTEND` («Школа 08:30–15:00»), its pillar as `CATEGORIES`
    («Режим» / «Знание» / «Сила» / «Добродетель») and a short `DESCRIPTION` («Устав дня · Сила · тренировка»);
  - **the trainings** — the «Сила» items with an end time (David Lloyd), as in the plan's `trainings`;
  - **the approved plan** — the person's OWN tasks (assignee or together) in an approved state, from 7 days back to
    7 days ahead; a day after today only once its plan is approved (as «Мой день» shows it). A timed task has its
    estimate as the length (30 min default); a task without a time is a whole-day item with its slot («после школы»);
    a done task says «сделано». A row whose title cannot be opened is left out (the feed still serves);
  - **paused days** («День без ритма», next 92 days) as `EXDATE`s on the recurring items.
- `DTSTART` of a recurring item is its **first occurrence** (RFC 5545): a Mon/Wed/Fri training seeded on a Tuesday no
  longer shows on that Tuesday.
- **Never in the feed:** health ticks, notes, documents, goals, other members' tasks, birth years. A joint task carries its
  title only, no names.
- **Refresh:** the feed asks for an hourly refresh (`REFRESH-INTERVAL` / `X-PUBLISHED-TTL` PT1H; Apple and Outlook honour
  it). **Google Calendar refreshes subscribed feeds on its own schedule — every few hours, sometimes longer — and ignores
  the hint.** A change made now (an approved plan, an edited time) reaches Google later; the **instant** reminders are the
  screen notifications (U3). No `VALARM` in the feed, so a phone with both does not ring twice.
- **The site** («Моя страница» → «Google Календарь», own page only): «Подключить Google Календарь» makes the link and shows
  it once, with «Открыть в Google Календаре» (`calendar.google.com/calendar/render?cid=webcal://…`, the web «Add calendar»
  dialog), «Добавить в Календарь Apple» (`webcal://…`) and «Копировать ссылку», plus the steps: Google on a computer
  («Добавить по URL»), Google on a phone (the app cannot add by URL: once on a computer with the same account; Android
  «Синхронизация» on), Apple (iPhone settings, Mac «Новая подписка на календарь»). «Новая ссылка» replaces the link (the
  old one stops), «Отключить» switches it off; ending sessions revokes it (QA-156 H1).
- **Out of scope:** direct Google sync (OAuth, per-person consent) — a later step.

## Least-privilege DB role (Stage 2)
- `schema.sql` runs on the **owner** connection. `roles.sql` then grants the request role `kfo_app`:
  - `access_log`, `audit` and `routine_check`: SELECT and INSERT only;
  - no DELETE and no TRUNCATE on any table;
  - `drill_canary`: read-only;
  - a new table gets nothing until it is listed in `roles.sql`.
- Startup proves it: an `UPDATE access_log` as `kfo_app` must fail with 42501, or the service refuses
  to start.
- **Env:** `FAMILY_OS_APP_DB_PASSWORD` (≥ 24 chars) in `os.env`. Without it the service does not start.
  Generate it on the host: `openssl rand -hex 24`.
- The reminders job still connects as the owner (it runs `schema.sql`).
- **Restores:** the dump carries GRANTs to `kfo_app`. The restore drill uses `pg_restore --no-privileges`
  because the role does not exist there. On a real restore into a fresh server, start the service: it
  creates `kfo_app` and re-applies `roles.sql` before taking requests.

## Read log (fail-closed)
- Every read and write of care notes is written to `access_log` **before** any data is returned. If that
  write fails, the request fails with 503 (tested).
- `access_log` is append-only: triggers block UPDATE, DELETE and TRUNCATE (verified on Postgres).
- `access_log_action_check` is defined once, at the end of `schema.sql`, with the full list (`store.mjs`
  `LOG_ACTIONS`). `schema.sql` runs on every start and runner tick, so a second, narrower definition would stop
  the service once a wider action exists (QA-156 C1). `npm run test:pg` proves the re-apply on a populated table.
- «Вес и питание» (`/body`): reads, export, delete, every write and switching on/off are logged (QA-156 L11).

## Sessions ended by the owner (QA-156 H1, R0 25.11)
- «Завершить сеансы» / «Завершить все сеансы» refuse an older session (`sat` < cut-off) on **every** actor route.
  Outside it: `/healthz`, the ICS feed (its token is the credential), passkey sign-in and the site's sign-in note.
- Ending sessions also revokes the calendar links (that person's, or everyone's).
- The site checks the same cut-off on every family page (edge gate), family photos and the family editor API.

## «Вес и питание» (Stage 3e-2, QA-156 M2/M3)
- Open only to an adult whose birth date says 18+, or — with no birth date — after the owner's one-time
  «взрослый» confirmation (`PATCH /people/:id {adult_confirmed}`, owner only; `person.adult_confirmed_at`).
- Crypto-shredding: one key per person in `body_key` (wrapped by the master key); every row's data key is wrapped
  by it (`pk1:`). «Удалить все записи» deletes the key with the rows in one transaction. Legacy rows are re-wrapped
  on start (`body-keys.mjs`, idempotent; `rewrapBodyRows(…, "down")` reverses it).
- **Backup retention:** deleted `/body` data stays in the nightly backups until they expire — **30 days** (local
  `find -mtime +30 -delete` in `backup.sh`; the Storage Box copy mirrors it with `rsync --delete`). Restoring one
  needs R0's age identity and the master key. After 30 days nothing of it can be decrypted anywhere.

## Passkeys
- `FAMILY_PASSKEY_ORIGINS` must be https in production (QA-156 L5). A local QA stand that needs
  `http://localhost` sets `FAMILY_PASSKEY_ALLOW_LOCALHOST=1` — never on app-01.
- One client (the site's HMAC of the IP) gets at most 20 sign-in challenges per 10 minutes (QA-156 M5).

## Deploy (app-01; standing R0 permission for KARTEL infra, 2026-11-16) — NOT before kartel-qa passes
1. `/opt/kartel-family-os`: copy the files from `main` and compare sha256.
2. Generate the secrets on the host and never print them:
   - `db.env`, `os.env` (with `FAMILY_OS_SECRET = openssl rand -hex 32`), mode 600;
   - `secrets/master.key` (`openssl rand 32`, uid 1000, mode 400);
   - `backup.recipient` (copied from family-media).
3. Stream the age copy of the master key to R0's Mac (see above).
4. Set up a Cloudflare tunnel `kartel-family-os` and an Access app with a service token. Move the
   tokens with the one-time RSA-OAEP pipe (`family-media/README.md`).
5. Vercel (Production): set `FAMILY_OS_URL`, `FAMILY_OS_SECRET`, `FAMILY_OS_ACCESS_CLIENT_ID` and
   `FAMILY_OS_ACCESS_CLIENT_SECRET`, then redeploy.
6. Backups: cron at 02:50 runs `backup.sh` with the same Storage Box (`BACKUP_TARGET=…:kfo`).
7. Restore drill from the off-site copy on the Mac:
   `restore-drill.sh <archive> <age identity> <master.key.age>`. It must print
   `sample care note decrypts: yes`.

## Logs
- One line per request: method, route class, status, duration.
- Never emails, names, note text or ids.
