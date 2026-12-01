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
