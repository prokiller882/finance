---
title: '2.3 Правка условий обязательства'
type: 'feature'
created: '2026-12-03'
status: 'done'
route: 'dispatch'
baseline_commit: '42ebdc68b1da7ba47ca2fa8d12515744f51643be'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** У обязательства (2.1–2.2) нет способа поправить условия: после рефинансирования или опечатки в ставке, платеже, дне или счёте график остаётся старым — единственный обход пересозданием теряет ссылку и историю.

**Approach:** Overlay `#/obligation/edit/{id}` над обзором на том же листе создания, в edit-режиме. Агрегатная команда `updateObligation` в одном `commit` сливает поля обязательства и синхронизирует план-проекцию in-place (`amount`, `anchorDay`, `accountId`, `note`; при смене дня — `startDate`). Будущие неоплаченные вхождения пересчитываются сами — проекция читает условия из state; оплаченные и пропущенные не трогаются.

## Boundaries & Constraints

**Always:**
- Правятся: `name` (1–40), `contractPayment`, `annualRateBp`, `paymentDay` (1–31), `accountId`. `loanAmount`, `initialPrincipal`, `type`, `archived` — неизменяемы в этой истории.
- Guard'ы: смена платежа/ставки/счёта отклоняется при просроченном неоплаченном вхождении обязательства (объяснение: сначала оплатить или пропустить); смена дня отклоняется при неоплаченном вхождении в текущем месяце. Основа — производный статус (дата прошла / вхождение в этом месяце, нет stored-записи paid/skipped), строго по AC; до эпика 3 это означает: при наступившем сроке правится только название (решение OQ-2026-12-03/A2).
- Если новый договорный платёж меньше процентов за месяц на текущий остаток (`monthlyInterest(remainingAsOf(...))`) — предупреждение о росте долга, повторное «Сохранить» подтверждает; тот же паттерн, что при создании (решение OQ-2026-12-03/A1).
- Смена дня: план переякоривается на ближайший новый день, `anchorDay` обновлён, backfill прошлых дат нет. Смена счёта действует только на будущие платежи.
- Правка — одна мутация `commit`; `id`/`createdAt` плана неизменяемы; слияние `{...current, ...next}` сохраняет неизвестные поля.
- Счёт списания в выборе: активные `cash|card|bank` плюс архивный счёт, на который ссылается обязательство. Деньги/ставки — только `parseAmount()`/`parseRateBp()`.
- Отказ: понятное объяснение, форма остаётся открытой, введённое не теряется; возврат фокуса на открывшую ссылку.

**Never:**
- Не трогать схему, `SCHEMA_VERSION`, `migrate()`, `validateState` — новых полей и инвариантов нет.
- Не ослаблять `assertOrdinaryPlan`: generic-правка/удаление плана обязательства остаётся запрещённой; ссылка правки плана в календаре — скрыта (править только через обязательство).
- Не менять оплаченные операции и `paymentOccurrences`; не делать оплат (эпик 3), корректировок остатка (2.4) и архива (2.5).
- Никакой новой логики P&L/ДДС/баланса.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Счастливый путь | без просрочки; правка названия/платежа/ставки | один commit; план `amount`/`note` синхронны; будущие вхождения — новая проекция | валидация полей — inline в форме |
| Просрочка + платёж/ставка/счёт | в серии есть неоплаченная дата < сегодня | отказ с объяснением «сначала оплатите или пропустите»; `rev` тот же | форма открыта, данные целы |
| День + текущий месяц | в текущем месяце есть неоплаченное вхождение | смена дня отклонена | — |
| День без такого вхождения | создано 18.12 (день 15), сегодня 22.12 → день 5 | `anchorDay:5`, `startDate` — ближайшие 5-e после сегодня; прошлых дат нет | — |
| Смена счёта | план-проекция + будущие unpaid | будущие — новый счёт; оплаченные остаются на `transaction.accountId` | — |
| Рост долга | новый платёж < проценты за месяц на текущий остаток | предупреждение; повторное «Сохранить» подтверждает и правит | первое «Сохранить» — состояние не меняется |
| Остаток и сумма кредита | — | в форме их нет; остаток меняется только от корректных условий (`remainingAsOf` не тронут) | — |
| Прямой роут | `#/obligation/edit/{id}` | overlay над dashboard, форма заполнена текущими значениями | неизвестный id — overlay не открывается, возврат на dashboard |

</frozen-after-approval>

## Code Map

- `js/models/obligation.js:22-50,56-129,131-146` — поля, `validate()`, `toJSON()`; update-метода нет — слияние по образцу `updateTransaction`.
- `js/app.js:100-131` — паттерн слияния `{...current, ...next}` с сохранением `createdAt`; `:267-280` — `createObligation` как образец агрегата; сюда новая `updateObligation(id, input)`: один commit, обязательство + план in-place; guard-бросок `ValidationError` внутри commit (паттерн `assertOrdinaryPlan` :72-80).
- `js/obligations.js:20,34,83,146` — `monthlyInterest`, `firstPaymentDate(day, from)`, `remainingAsOf`, `projectObligationSchedule` переиспользовать как есть; новый чистый helper guard'ов правки (просроченное/текущем-месяце неоплаченное вхождение; строится от цепи `seriesStartDate(plan)` + `state.paymentOccurrences`). Сумма/ставка читаются из state при каждом вызове — дубликата нет; задублированы в плане только `anchorDay`/`startDate`/`accountId`/`amount`/`note` (`:59-75 projectionPlanInput`).
- `js/payments.js:19,52-80,118-137` — статусы: stored-запись или производный `statusForDate`; оплаченные печатаются вне новой серии (2-й цикл `collectOccurrences`), skipped под старой датой исчезает из выдачи, оставаясь в state — это приемлемо; потребителей сумм не менять.
- `js/components/obligationSheet.js` — расширить до edit-режима по образцу `js/components/plannedPaymentSheet.js:131-194,255-291,320-342`: `open({mode, obligationId})`, `fillForm`, заголовок, выбор счёта с архивным-референсным (паттерн формы операции), ветка команды, отказ до submit через helper guard'а с текстом в форму, возврат фокуса на ссылку «Править». Разметка `index.html:494-556` — поля остаются, часть скрывается/отключается в edit.
- `js/router.js:1-8,83-92,213-218,234-239` — добавить `OBLIGATION_EDIT_PATH_RE` `/^\/obligation\/edit\/([^/]+)$/`, `mode:'edit'`, `obligationId` в контекст `handleOverlay → openOverlay`, заголовок правки.
- `js/screens/dashboard.js:79-91,217-221` — в строку блока добавить ссылку `#/obligation/edit/{id}` (образец `js/components/paymentRow.js:73`; тач-цель ≥44 px); клик-делегат add не трогать.
- `js/labels.js:57-61` — `saveFailureMessage` знает только generic-причины; конкретное объяснение отказа формирует лист через helper до вызова команды, guard в команде остаётся защитой прямого вызова.
- `js/storage.js:811-844` — инварианты план↔обязательство; равенство полей не проверяется — синхронизация ответственность команды. Не менять.
- `sw.js` — `CACHE` v10→v11 (правка запрекэченных файлов, состав тот же); `scripts/check-precache.mjs` проходит.
- `~/finance-tests` (вне репо) — `logic.mjs` (guard'ы, переякоривание, пересчёт проекции, синхрон плана), `dom.mjs` (форма правки, сохранение, отказ с объяснением, фокус), `nav.mjs` (прямой `#/obligation/edit/{id}`, неизвестный id), `storage.mjs` не нужен (схема не менялась). Тесты 2.1/2.2 не трогать.

## Tasks & Acceptance

**Execution:**
- [x] `js/obligations.js` — чистые helper'ы guard'ов правки (производный статус) и предупреждения «платёж против процентов на текущий остаток» на базе `monthlyInterest`/`projectObligationSchedule`/`paymentOccurrences`
- [x] `js/app.js` — агрегат `updateObligation`: слияние обязательства, in-place синхрон плана (`amount`, `anchorDay`, `accountId`, `note`, `startDate` при смене дня), guard'ы внутри commit; `id`/`createdAt` плана целы
- [x] `js/components/obligationSheet.js` (+ разметка `index.html` при необходимости) — edit-режим: заполнение, только правые поля, отказные объяснения inline, ветка команды, фокус-возврат
- [x] `js/router.js` — overlay-маршрут `#/obligation/edit/{id}`, контекст с `obligationId`, заголовок
- [x] `js/screens/dashboard.js` — ссылка «Править» в строке блока
- [x] `sw.js` — `CACHE` v11
- [x] `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — поведение правки в контексте и чек-листе
- [x] `~/finance-tests` — блоки matrix-по-строкам в `logic.mjs`/`dom.mjs`/`nav.mjs`

**Acceptance Criteria:**
- Given обязательство без просрочки, when сохранены платёж/ставка, then будущие вхождения в календаре, прогнозе и «Ближайших» — новая проекция, оплаченные (фикстура импорта) не тронуты, состояние изменено одним `commit`.
- Given правка дня без неоплаченного вхождения текущего месяца, then серия продолжается с нового якоря, прошлых дат не появилось, `plan.id`/`plan.createdAt` прежние.
- Given прямой заход `#/obligation/edit/{valid-id}`, then под ним обзор; закрытие — `router.back()`, фокус на «Править».

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Design Notes

- Объяснение отказа до команды: `commit` наружу даёт только `reason:'invalid'` (`js/store.js:20-35`), поэтому лист перед submit вызывает чистый helper guard'а и показывает текст в форму; тот же helper — в `updateObligation` для прямого вызова (тост generic).
- Механика «не трогать оплаченные» не требует копий: paid — операции + `paymentOccurrences` со своими датами; проекция перечитывает условия из state при каждом вызове.

## Verification

**Commands:**
- `cd ~/finance-tests && ./node-v22.11.0-linux-x64/bin/node logic.mjs` (аналогично `dom.mjs`, `nav.mjs`) -- expected: новые блоки 2.3 проходят, тесты 2.1/2.2 без изменений
- `node scripts/check-precache.mjs` -- expected: состав файлов тот же, `CACHE` поднят

**Manual checks:**
- `python3 -m http.server 8080`: правка платежа → суммы графика в календаре/прогнозе изменились; правка при просрочке → форма открыта с объяснением; «Отмена» → возврат фокуса на «Править».
