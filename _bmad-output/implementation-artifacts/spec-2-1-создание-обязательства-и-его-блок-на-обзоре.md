---
title: '2.1 Создание обязательства и его блок на обзоре'
type: 'feature'
created: '2026-12-03'
status: 'ready-for-dev'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '215eab05e1883891eb1cbe2381c9a4b3c66d5c68'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Долг живёт «в голове и в таблице»: в приложении нельзя завести ипотеку или потребкредит, и долг не участвует в расчёте денег. Схема v4 уже зарезервировала `obligations`/`obligationAdjustments` и `sys-interest`, но модели, формы и отображения нет.

**Approach:** Чистая сущность `Obligation` (хранятся только договорные величины, остаток — функция `remainingAsOf`), форма создания `#/obligation/add` как overlay над обзором и блок обязательств рядом со счетами. Обязательство здесь — справочная запись: деньги не двигаются, график — следующая история.

## Boundaries & Constraints

**Always:**
- Поля: `type` (`'mortgage' | 'consumer'`), `name` (1–40 симв.), `loanAmount`, `initialPrincipal`, `annualRateBp` (целые 0–10000), `contractPayment`, `paymentDay` (1–31), `accountId`, `archived: false`, `createdAt`/`updatedAt`. Деньги — целые копейки только через `parseAmount()`; ставка — только `parseRateBp()` («12,5 %» → 1250; «12,555 %» отвергается без округления).
- Каждое поле проходит шесть точек AD-17: конструктор → `validate` → whitelist `toJSON` → `V4_OBLIGATION_FIELDS` → `validateState` → seed (массивы обязательств уже сидятся, `seed.js:29-30`).
- Ошибки — `ValidationError(entity, field, message)`, привязка к полю; состояние — один `store.commit`, plain-объекты через `Obligation.create(...).toJSON()`.
- Счёт списания — только `cash | card | bank`; счёт накоплений в выборе недоступен (AD-9).
- Если `contractPayment < floor(initialPrincipal × annualRateBp / 120000)` — предупреждение о росте долга до сохранения, сохранение не блокируется (FR-15).
- Overlay `#/obligation/add` с `basePath: '/dashboard'`; закрытие — `router.back()`; возврат фокуса на открывшую кнопку; при отказе форма остаётся открытой, введённое не теряется.
- Блок на обзоре виден сразу, в том числе при нуле обязательств — честное пустое состояние с прямым действием (UX-DR11, AD-13): название, остаток `remainingAsOf(state, id, today)`, договорный платёж, дата платежа. Решение: при нескольких обязательствах блок всегда показывает полный список строк + кнопка «Создать»; свёрнутого представления нет.
- Счёт, на который ссылается любое обязательство (включая архивное), не удаляется — только архивация (FR-4); обновление guard'а удаления в той же правке.
- Новый файл оболочки → в `PRECACHE` с подъёмом `CACHE`; `AGENTS.md` (в т.ч. снять оговорку «обязательства пустые (0)»), `docs/qa-checklist.md`, `ROADMAP.md` — в той же правке.
- Визуал — токены `DESIGN.md`: слои без теней, один акцент, sentence case, `tabular-nums` на суммах, поля 16 px, кнопки ≥ 44 px.

**Never:**
- Не создавать план-проекцию `plannedPayment`, вхождения и график — это история 2.2; не делать правку/корректировку/архив (2.3–2.5) и оплаты (эпик 3).
- Не хранить `remaining`/производные суммы в состоянии.
- Не трогать отчёты (`js/reports/*`), `payments.js`, `recurrence.js` — обязательство пока не двигает деньги.
- Не менять `SCHEMA_VERSION` и миграции v1–v3.
- Никакого `innerHTML` для пользовательского текста.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
|Happy path|Все поля валидны|Одно `commit`; строка в блоке: название, остаток = `initialPrincipal`, платёж, дата; фокус на кнопке|N/A|
|Точность ставки|«12,555 %»|Запись не создана, ошибка у поля ставки|`ValidationError` без округления|
|Остаток > суммы|`initialPrincipal > loanAmount`|Запись не создана, ошибка у поля остатка|Валидация модели|
|Платёж < процентов|`contractPayment < floor(initialPrincipal × annualRateBp / 120000)`|Предупреждение о росте долга; повторное нажатие создаёт запись|Не блокирует|
|Только расходные счета|В состоянии есть `savings`-счёт|В селекторе счёта его нет|—|
|Ноль обязательств|Свежий seed|Блок виден, пустое состояние + действие «Создать»|—|
|Прямой вход|`#/obligation/add` загрузкой|Под листом — обзор, лист открыт|Невалидный путь → откат `/dashboard`|
|Удаление счёта|Счёт связан с обязательством (в т.ч. архивным)|Удаление отклонено, архив доступен|Тост, confirm не доводит до удаления|

</frozen-after-approval>

## Code Map

- `js/schema.js:3` — `SCHEMA_VERSION = 4`, не трогать.
- `js/storage.js:121-127` — `V4_OBLIGATION_FIELDS` (сейчас только `archived`) → расширить договорными полями с умолчаниями; `:330-333` — миграция записей обязательств; `:629-640` — секция `obligations` в `validateState` (сейчас только `archived`) → поля, уникальность `id`, связь `accountId → accounts`, `kind ∈ cash|card|bank`; инвариант «ровно один план» НЕ добавлять — план появится в 2.2; `:31-37` — kinds счетов и границы ставки.
- `js/models/obligation.js` — NEW, по образцу `js/models/transaction.js:46-62,178-197` (create/validate/toJSON-whitelist, `ValidationError` из `models/validation.js`); регистрация в `js/models/index.js`.
- `js/obligations.js` — NEW чистый модуль: `remainingAsOf(state, id, asOf)` (`initialPrincipal − Σ principal оплат + Σ delta` ≥ 0; оплат и корректировок в 2.1 нет — формула готова к эпикам 3–4), `firstMonthInterest()`.
- `js/format.js:9-34` — `parseAmount`; сюда добавить `parseRateBp()`.
- `js/accounts.js` — добавить предикат `accountHasObligations(state, id)` (учитывая `archived`).
- `js/app.js:61-359` — actions: `createObligation` (один commit) рядом с плановыми платежами; `:263-281` — `deleteAccount`: guard на `accountHasObligations`; `:399-405` — регистрация overlay в `createRouter`.
- `js/router.js:2-7,34-83,186-231` — overlay-константы, `parseOverlay`, заголовок/откат — ветка `/obligation/add`.
- `index.html:60-71` — между блоками счетов и «Ближайшие платежи» вставить `section.block` обязательств с контейнером; `:356-484` — `<dialog class="sheet" id="obligation-sheet">` по образцу `tx-sheet`.
- `js/components/obligationSheet.js` — NEW по канону `transactionSheet.js:196-310`: `lastTrigger`, `is-sheet-open`, `showModal`, rAF-фокус, последовательная валидация с `form__error`, тост при `!result.ok`, `app.back()` при успехе; селектор счёта — только расходные; предупреждение о росте долга.
- `js/screens/dashboard.js:72-129,169-187` — `renderObligations()` по образцу `renderPayments`, refs в `init`, делегирование `data-action`.
- `css/style.css:332-441,533-600,732-810` — `.block/.row/.field/.sheet` — переиспользовать, новый BEM-префикс не раздувать.
- `sw.js:6,10-54` — новые файлы в `PRECACHE`, `CACHE` v8 → v9.
- `~/finance-tests` (вне репо) — `logic.mjs`/`dom.mjs`/`nav.mjs`: добавить проверки граничных случаев матрицы, если харнесс на машине.

## Tasks & Acceptance

**Execution:**
- [ ] `js/models/obligation.js` — create + `js/models/index.js` — экспорт — сущность по AD-17.
- [ ] `js/obligations.js` — create — `remainingAsOf`, интерес за первый месяц.
- [ ] `js/format.js` — add `parseRateBp` — точность 0,01 п.п. без округления.
- [ ] `js/storage.js` — `V4_OBLIGATION_FIELDS` + `validateState` — шесть точек и инварианты полей/ссылок.
- [ ] `js/accounts.js` + `js/app.js` — `accountHasObligations`, `createObligation`, guard `deleteAccount` — FR-4, атомарность.
- [ ] `js/router.js` + `js/app.js` — overlay-маршрут `#/obligation/add` — basePath, откат прямого входа.
- [ ] `index.html` + `js/components/obligationSheet.js` + `css/style.css` — форма-лист — все поля, warning роста долга, возврат фокуса.
- [ ] `js/screens/dashboard.js` — блок обязательств — строки/пустое состояние, делегирование.
- [ ] `sw.js` — PRECACHE/CACHE — `check-precache` проходит.
- [ ] `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — поведение и чек-лист — AD-13.

**Acceptance Criteria:**
- Given форма `#/obligation/add` (overlay, `basePath: '/dashboard'`), when заполнены тип, название, сумма, остаток, ставка, платёж, день и счёт, then обязательство создано с полным набором полей и `archived: false`, фокус вернулся на кнопку.
- Given ставка «12,555 %», when сохранение, then `ValidationError` у поля ставки, запись не создана.
- Given `contractPayment` меньше процентов за первый месяц, when сохранение, then предупреждение о росте долга, затем запись создаётся.
- Given созданное обязательство, when открыт обзор, then блок показывает название, `remainingAsOf(…, today)`, платёж и дату; при нуле — пустое состояние с действием.
- Given счёт с обязательством, when попытка удаления, then отказ, доступна только архивация.
- Given новый `js/components/obligationSheet.js`, when правка сдаётся, then файл в `PRECACHE`, `CACHE` поднят, `node scripts/check-precache.mjs` проходит.

## Implementation Notes

## Verification

**Commands:**
- `node scripts/check-precache.mjs` -- expected: PASS после подъёма `CACHE`.
- `python3 -m http.server 8080` → ручная проверка по матрице.
- `cd ~/finance-tests && ./node-v22.11.0-linux-x64/bin/node logic.mjs` (и `dom.mjs`, `nav.mjs`) -- expected: PASS, если харнесс на машине.

**Manual checks (if no CLI):**
- Прямой вход `#/obligation/add` открывает лист над обзором; закрытие — «Назад» без потери скролла.
- Обзор 360/1024 px без горизонтального скролла; суммы в `tabular-nums`; тёмная тема — только семантические токены.
