---
title: '2.2 Ежемесячный график по проекции'
type: 'feature'
created: '2026-12-03'
status: 'ready-for-dev'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Обязательство (2.1) — справочная запись: долг не попадает в план, резерв и календарь. Нужен ежемесячный график обязательных списаний, но без «второй системы дат»: вхождения обязательства должны жить на том же механизме плановых платежей.

**Approach:** У обязательства появляется ровно один план-проекция (`obligationId`, `anchorDay = paymentDay`, `categoryId: 'sys-interest'`). Суммы для календаря, прогноза и ближайших платежей берёт чистая `projectObligationSchedule()` — она идёт по датам и проектируемому долгу, а не по сырому `plan.amount`. Оплаты, возвраты и «первый платёж при создании» — эпик 3.

## Boundaries & Constraints

**Always:**
- План-проекция: `type 'expense'`, `recurrence 'monthly'`, `endDate: null`, `anchorDay: paymentDay`, `amount: contractPayment`, `accountId` = счёт обязательства, `categoryId: 'sys-interest'`, `note: name`, `obligationId: id`, `archived: false`; `startDate` — первый день платежа не раньше даты создания обязательства; `id`/`createdAt` плана неизменяемы.
- Создание обязательства — одна агрегатная команда (обязательство + план в одном `commit`); правка плана — только in-place слиянием; generic `updatePlannedPayment`/`deletePlannedPayment` отказывают плану с `obligationId` (throw внутри commit, `{ ok:false, reason:'invalid' }` наружу — паттерн 1.4).
- `projectObligationSchedule(state, id, from, to)` → `[{ date, amount, principal, interest }]`: старт от `remainingAsOf(state, id, from)`; на каждой дате `interest = floor(остаток × annualRateBp / 120000)`, `amount = min(contractPayment, остаток + interest)`, `principal = amount − interest`; стоп, когда проектируемый долг ≤ 0; горизонт — не дальше `today + 12 месяцев` и не раньше месяца создания серии; даты — кламп `anchorDay` (31 → последний день месяца, 29.02 → 28).
- Потребители (календарь, прогноз, ближайшие платежи) берут сумму/тело/проценты из проекции; для обычных планов — как раньше, `plan.amount`.
- `migrate()`: у неархивного обязательства без валидного плана-проекции — создать план и записать `{ path, message }` в `warnings`; при `plan.archived !== obligation.archived` — выровнять флаг; «ровно один план» — инвариант, который проверяет `validateState` (неархивное обязательство с остатком > 0 → ровно один активный план).
- Статусы вхождений (`ожидает/просрочено/оплачено/пропущено`) остаются производными; в `state` — только оплаченные и пропущенные `PaymentOccurrence`.
- Вхождения обязательства до эпика 3 справочные: в `paymentRow` скрыты pay/skip/restore/delete и ссылка правки для вхождений плана с `obligationId` (решение checkpoint 2-2 от 2026-12-03).
- `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — в той же правке; правка файлов оболочки → подъём `CACHE` без смены `PRECACHE` (новых файлов нет).

**Never:** оплаты/возвраты обязательств и разбивка операции (эпик 3); правка условий и переякоривание (2.3), корректировки (2.4), архив UI (2.5); бюджеты и дневной лимит (эпик 4); `SCHEMA_VERSION` и миграции v1–v3; вторая система дат/своё расписание в `state`; `innerHTML`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
|Создание|обязательство, день 15, сегодня 3 декабря|в одном commit план `anchorDay:15`, `obligationId`, `sys-interest`; вхождения 15.12, 15.01… с суммой проекции|—|
|31 в коротком месяце|`paymentDay:31`, февраль|вхождение 28/29.02, `anchorDay` остаётся 31|—|
|Последний платёж|остаток 5 000 ₽, платёж 20 000 ₽|`amount = остаток + проценты`, дальше вхождений нет|—|
|Сумма из проекции|plan.amount 25 000, проекция 24 800 ₽|календарь, прогноз и «Ближайшие» показывают 24 800|—|
|Generic-команды|`updatePlannedPayment`/`deletePlannedPayment` на плане обязательства|отказ, состояние и `rev` не меняются|`{ ok:false, reason:'invalid' }`, тост|
|Старые данные|копия 2.1: обязательство без плана|`migrate()` создаёт план, блок «Данные обновлены» с warning; `validateState` проходит|битая ссылка → repair-умолчания с warnings|
|Двойной план|импорт: у обязательства два плана|`validateState` отвергает → safe mode|честный `corrupt`|
|12 месяцев|долг на 5 лет, сегодня декабрь|вхождения ≤ сегодня+12 мес; beyond — пусто|—|

</frozen-after-approval>

## Code Map

- `js/models/plannedPayment.js:31-46,51-70` — поля плана, `create()`: `anchorDay ?? anchorDayFor(startDate)`; ссылка `obligationId` в модели не проверяется — это уровень `validateState`.
- `js/recurrence.js:16-65` — `daysInMonth`, `clampDay`, `seriesStartDate` (месяц создания серии из `plan.createdAt`), `occursOn`, `plannedDatesInRange`; monthly клампит день из `startDate.day` (:52-53) — `anchorDay` не участвует; сделать якорь авторитетным: `plan.anchorDay ?? start.day` (для обычных планов `anchorDay === startDate.day`, поведение не меняется).
- `js/obligations.js` — NEW-функция в существующем модуле: `projectObligationSchedule(state, id, from, to)` рядом с `remainingAsOf`/`firstMonthInterest` (чистые, без DOM).
- `js/payments.js:33-41` — `buildEntry`: `amount: transaction?.amount ?? plan.amount` — для плана с `obligationId` брать элемент проекции на дату (`amount`, и держать `principal/interest` в entry); :100-153 сводка месяца, :156-167 ближайшие, :170-218 прогноз — читают `entry.amount`, менять не нужно, только источник суммы.
- `js/app.js:115-158` — `addPlannedPayment`/`updatePlannedPayment`/`deletePlannedPayment`: guard `plan.obligationId → throw` внутри commit (паттерн `deleteCategory` :307-314); :60-70 `createObligation` — расширить до агрегата (обязательство + план, один commit); :160-228 pay/skip/restore — бэкенд-guard: те же действия на плане с `obligationId` бросают (UI их и так скрывает).
- `js/storage.js:360-380` — migrate планов; секция обязательств — после :393: backfill плана + выравнивание `archived` с warning; :637-664 `validateState` планов — добавить инварианты «ровно один план», `plan.archived === obligation.archived`; ссылка `plan.obligationId` на существующее обязательство (:98-102 модели — не проверяет) — проверить здесь.
- `js/components/paymentRow.js:67-73` — ссылка правки плана; `js/screens/calendar.js:263-314` — `handlePaymentAction` — для вхождений плана с `obligationId` скрыты действия и ссылка правки (решение (a)).
- `js/components/plannedPaymentSheet.js:244-253` — payload формы без `obligationId` — слияние правки не должен терять поле (already `{...current,...next}` в `updatePlannedPayment:139`).
- `sw.js:6` — `CACHE` v9→v10 (правка запрекэченных файлов, состав тот же); `scripts/check-precache.mjs` должен проходить.
- `~/finance-tests` (вне репо) — `logic.mjs` (проекция: границы сумм/дат/12 мес/нулевой долг), `storage.mjs` (backfill миграции, инварианты validateState), `dom.mjs`/`nav.mjs` (календарь с обязательством, отказ generic-команд; тесты 2-1 не трогать).

## Tasks & Acceptance

**Execution:**
- [ ] `js/obligations.js` — `projectObligationSchedule()` — чистая проекция по датам и долгу, горизонт 12 мес.
- [ ] `js/recurrence.js` — якорь авторитетен (`anchorDay ?? startDate.day`) — одна система дат для клампа.
- [ ] `js/payments.js` — сумма/разбивка вхождений обязательства из проекции — AD-12.
- [ ] `js/app.js` — агрегат `createObligation` (+план, один commit); guard'ы generic-команд; действия вхождений по OQ — AD-18.
- [ ] `js/storage.js` — migrate-backfill планов + выравнивание `archived` с warnings; инварианты `validateState` — AD-17.
- [ ] `js/components/paymentRow.js` + `js/screens/calendar.js` — вхождения обязательства без действий и без ссылки правки (решение (a)).
- [ ] `sw.js` — `CACHE` v10 — оболочка без новых файлов.
- [ ] `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — график в поведении и чек-листе — AD-13.
- [ ] `~/finance-tests` — тесты каждой строки матрицы — закрывают audit в step-03.

**Acceptance Criteria:**
- Given созданное обязательство, when открыт календарь на месяце в горизонте, then вхождение обязательства видно на клампованном дне платежа с суммой проекции, и обычное создание/правка планов пользователя не затронуты.
- Given прогноз обзора и календаря, when есть вхождения обязательства, then суммы в обоих считаются из одной `projectObligationSchedule` и совпадают на одну дату.
- Given копия из 2.1 (обязательство без плана), when старт, then `migrate()` добавляет план с warning, приложение в `ok`, «Данные обновлены» показано.
- Given операция не создана ни одна, when график построен, then `state.transactions`, P&L, ДДС и баланс не изменились (обязательство деньги не двигает до эпика 3).
- Given план с `obligationId`, when `updatePlannedPayment`/`deletePlannedPayment`, then отказ без мутаций (`rev` тот же).

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Verification

**Commands:**
- `node scripts/check-precache.mjs` -- expected: PASS после подъёма `CACHE`.
- `cd ~/finance-tests && ./node-v22.11.0-linux-x64/bin/node logic.mjs` (и `dom.mjs`, `nav.mjs`, `storage.mjs`, `direct.mjs`, `imports.mjs`, `safe-mode.mjs`) -- expected: все exit=0.
- `python3 -m http.server 8080` → ручная сверка календаря/прогноза по матрице.

**Manual checks (if no CLI):**
- Календарь: вхождение обязательства на месте, сумма = проекция, действий (оплатить/пропустить/удалить) и ссылки правки нет; прогноз обзора совпадает.
- Импорт копии 2.1 → блок «Данные обновлены» с созданным планом; повторный старт — без повторных warnings.
