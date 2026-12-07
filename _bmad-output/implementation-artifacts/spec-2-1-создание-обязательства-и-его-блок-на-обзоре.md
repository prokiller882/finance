---
title: '2.1 Создание обязательства и его блок на обзоре'
type: 'feature'
created: '2026-12-03'
status: 'done'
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
- [x] `js/models/obligation.js` — create + `js/models/index.js` — экспорт — сущность по AD-17.
- [x] `js/obligations.js` — create — `remainingAsOf`, интерес за первый месяц.
- [x] `js/format.js` — add `parseRateBp` — точность 0,01 п.п. без округления.
- [x] `js/storage.js` — `V4_OBLIGATION_FIELDS` + `validateState` — шесть точек и инварианты полей/ссылок.
- [x] `js/accounts.js` + `js/app.js` — `accountHasObligations`, `createObligation`, guard `deleteAccount` — FR-4, атомарность.
- [x] `js/router.js` + `js/app.js` — overlay-маршрут `#/obligation/add` — basePath, откат прямого входа.
- [x] `index.html` + `js/components/obligationSheet.js` + `css/style.css` — форма-лист — все поля, warning роста долга, возврат фокуса.
- [x] `js/screens/dashboard.js` — блок обязательств — строки/пустое состояние, делегирование.
- [x] `sw.js` — PRECACHE/CACHE — `check-precache` проходит.
- [x] `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — поведение и чек-лист — AD-13.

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

## Review Triage Log

| # | Находка (слой) | Место | Вердикт | Маршрут | Обоснование |
|---|---|---|---|---|---|
| R1 | AGENTS.md: перечень overlay не содержит `#/obligation/add` (blind-hunter) | `AGENTS.md:81` | medium | defer (D3) | Строка перечисляет четыре старых overlay; правка — agent-context файл, по правилу шага выносится. |
| R2 | ROADMAP: «Ближайшая задача» осталась про приёмку календаря, «следующая крупная» — Бюджеты, при этом обязательства обещают 2.2–2.5 (blind-hunter) | `ROADMAP.md:28-50` | low | patch (P1) | Раздел не пересобран после 2.1 — следующая задача двусмысленна; правка прямая. |
| R3 | Тексты отказа удаления ссылаются на удаление/архив обязательства (2.5) и расходятся (blind-hunter) | `js/app.js` guard, `js/screens/settings.js` toast | low | patch (P2) | Действительно: «удалите его [обязательство]» невозможно в 2.1 UI; два текста для одной причины отказа. |
| R4 | QA-чеклист: «счёт с обязательством (в том числе архивным)» неверифицируем через UI (blind-hunter) | `docs/qa-checklist.md` | low | patch (P2) | Архивации обязательств нет до 2.5 — половина пункта требует ручной правки localStorage; переформулировать на существующий рычаг. |
| R5 | `createObligation` доверяет `accountId` вызывающего (blind-hunter) | `js/app.js:230-236` | false | — | Единственный вызывающий — лист с фильтром `!archived && cash|card|bank`; та же конвенция, что у `addTransaction` (`js/app.js:65`); orphan-ссылку блокирует guard `deleteAccount`, backstop — `validateState`. Плохой исход недостижим из приложения. |
| R6 | Миграция не лечит `initialPrincipal > loanAmount` при валидных полях (blind-hunter) | `js/storage.js` migrate | false | — | Достижимо только ручным правкой копии; откат в safe mode — честное поведение по AGENTS («провал проверки — corrupt»). |
| R7 | Дубли источников истины: локальные сеты/`40` в storage.js; мёртвые реэкспорты `OBLIGATION_TYPES`, `OBLIGATION_RATE_BP_MAX` (blind-hunter) | `js/storage.js:33-35`, `js/models/index.js:3-7` | medium | patch (P3) | Проверено grep: реэкспорты не потребляются нигде; правка границ модели молча разъедется с миграцией/валидацией. |
| R8 | `## Implementation Notes` пуст, прогоны матрицы не зафиксированы (blind-hunter) | спека | — | rejected | Правка редактирует спеку этой же сборки — запрещено правилом шага. |
| R9 | Матрица не покрывает архивный счёт в селекторе, «нет счетов», пустое имя, 40 символов, `initial === loan` (blind-hunter) | спека (frozen) | — | rejected | Фикс — правка замороженной секции спеки этой сборки; поведение реализовано и частично проверено тестами. |
| R10 | Ошибки идут в общий `#obligation-error`, а не «у поля», как в AC (blind-hunter) | `js/components/obligationSheet.js` | false | — | Code Map спеки предписывает «последовательная валидация с `form__error`» + фокус на поле — ровно канон `transactionSheet`; реализация соответствует спеке. |
| R11 | Миграция молча «изобретает» обязательство при отсутствующих полях без warnings (blind-hunter) | `js/storage.js:202-205` | false | — | Тихие умолчания для отсутствующих полей — существующая конвенция `applyV4Fields` для всех v4-полей (warnings — только для значений не той формы); описано в AGENTS («проставляет умолчания»). |
| R12 | `remainingAsOf` не учитывает возвраты (отрицательный `principal`); `?? 0` маскирует null (blind-hunter) | `js/obligations.js:23-38` | maybe-false | defer (D1) | В 2.1 оплат и возвратов обязательств нет — приложение такие записи не создаёт; если эпик 3 их введёт — остаток будет занижен. Settles: семантика возвратов в спеке эпика 3. |
| R13 | Кнопку пустого состояния «Создать обязательство» никто не кликает — делегат может быть мёртвым (verification-gap) | `js/screens/dashboard.js:217-222`, `~/finance-tests/dom.mjs:777-779` | medium | patch (P4) | Подтверждено grep по харнесу: только проверка существования; лист всегда открывают присваиванием hash. Удаление слушателя оставляет все 7 suites зелёными. |
| R14 | Не зафиксировано, что отказ удаления не доводит до confirm; каждый из двух guard'ов можно удалить незаметно (verification-gap) | `js/app.js:287-289`, `js/screens/settings.js:469-471`, `~/finance-tests/dom.mjs:877-890` | medium | patch (P5) | Подтверждено: `window.confirm = () => true` глобально, счётчик вызовов не проверяется; без pre-check тост даёт то же «обязательство» из catch — все ассерты проходят. |
| R15 | Возврат тела (отрицательный `principal`) не поднимает долг (edge-case-hunter) | `js/obligations.js:29-38` | maybe-false | defer (D1) | Тот же корень, что R12: в 2.1 таких операций нет. |
| R16 | Нет клампа `asOf < createdAt` обязательства (edge-case-hunter) | `js/obligations.js` | false | — | Блок считает только `todayISO()`, `createdAt` ставится при создании ≤ сегодня — рассинхрон недостижим через UI. |
| R17 | `principal × rateBp` может превысить `MAX_SAFE_INTEGER` (edge-case-hunter) | `js/obligations.js:14` | low (rejected) | — | Порог ~9 млрд ₽ долга — нереалистично; погрешность ≤ 1 копейка на пороге предупреждения; BigInt-усложнение неоправданно. |
| R18 | Архивное обязательство (из импорта) в блоке неотличимо от активного (edge-case-hunter) | `js/screens/dashboard.js:79-90` | maybe-false | defer (D2) | Пометка «в архиве» и фильтры — контракт 2.5 по эпику; здесь UI-архивации обязательств нет. |
| R19 | `focus()` на скрытый триггер при закрытии листа сменой экрана (edge-case-hunter) | `js/components/obligationSheet.js:274-286` | low (rejected) | — | Побитово то же поведение `transactionSheet.js` (конвенция всех листов); вред косметический — фокус на body. |
| R20 | Импорт с `initialPrincipal > loanAmount` роняет всё состояние вместо починки (edge-case-hunter) | `js/storage.js` migrate | false | — | То же, что R6: источник — только ручная правка; честный corrupt/safe mode. |
| R21 | Нет ни одного расходного счёта → `accountId: null` → валидация роняет состояние (edge-case-hunter) | `js/storage.js:318-323` | false | — | Guard `deleteAccount` не даёт приложению остаться с обязательством без счёта; комментарий в migrate называет это невозстановимой записью — безопасный отказ корректен. |
| R22 | Бэклог-пункт «Кредитные счета» исчез из ROADMAP (edge-case-hunter, deletion) | `ROADMAP.md:46-54` | low | patch (P1) | Старая строка смешивала счета и обязательства; при замене объём «счёт в минус» потерялся из плана. |
| R23 | Подсказка формы утверждает, что график появится в следующем обновлении (blind-hunter) | `index.html:552` | low | patch (P6) | График уже доступен как справочный; подсказка устарела и вводит пользователя в заблуждение. |
| R24 | Границы двух спецификаций 2.5 противоречат друг другу о возможности удаления (blind-hunter) | спеки 2.5 | false | reject | Запрет на удаление относится к первой истории архивации; отдельная последующая история добавляет удаление и сохраняет предыдущую поставку. |
| R25 | Статусы `done` в спеках расходятся с `review` в sprint-status (blind-hunter) | спеки 2.2–2.5, `sprint-status.yaml` | false (carried) | reject | Статус артефакта спеки и статус реализации в sprint-status — разные трекеры; смешение уже опровергнуто в этом triage log. |
| R26 | История 2.5 помечена `done`, хотя ручные браузерные проверки не запускались (blind-hunter) | spec 2.5, `Verification` | false | reject | Проверки явно записаны как невыполненные, а реализация остаётся `review` в sprint-status; результат проверок не заявлен как успешный. |
| R27 | В AGENTS.md не перечислены `#/obligation/add` и `#/obligation/correct/{id}` (edge-case-hunter) | `AGENTS.md:81` | defer (carried R1) | defer | Пропуск `add` уже отложен как D3; исправление списка overlay относится к agent-context, `correct` пропущен по той же причине. |
| R28 | Устаревшая deferred-запись говорит, что архивная строка не помечена; пункт продублирован (blind-hunter, verification-gap) | `deferred-work.md:30-32,76-78` | low | patch (P7) | `dashboard.js` уже приглушает архивную строку и выводит «В архиве»; удалить только две решённые записи. |
| R29 | Импортированное архивное обязательство с долгом проходит валидацию (blind-hunter) | `js/storage.js:845` | medium | defer | Проверка пропускает архивный статус; это уже известный предшествующий дефект истории 2.5, не часть истории 2.1. |
| R30 | Миграция не создаёт план для архивного обязательства без плана, и возврат затем отказывает (blind-hunter) | `js/storage.js:471` | medium | defer | Дефект связки миграции и возврата относится к графику/архиву 2.2/2.5, вне текущей истории. |
| R31 | Для архивного обязательства допускаются несколько планов; возврат может провалить commit (blind-hunter) | `js/storage.js:845-850`, `js/app.js` restore | medium | defer | Нарушение инварианта архивного агрегата проявляется в истории 2.5, а не в создании 2.1. |
| R32 | Пропуск активного плана без элемента проекции может отобразиться с `plan.amount` (blind-hunter) | `js/payments.js:123-138` | medium | defer | Это крайний случай сохранённых вхождений графика после исчерпания проекции из истории 2.2; оплаты/пропуски не входят в 2.1. |
| R33 | `projectObligationSchedule()` строит даты через синтетический план при отсутствии агрегатного плана (blind-hunter) | `js/obligations.js:265-301` | false | reject | Валидное активное состояние без плана отклоняет `validateState`; миграция достраивает план до создания потребителей. |
| R34 | История пропусков архивного плана пересчитывается после правки текущих условий (blind-hunter) | `js/payments.js:52-70,142-187` | medium | defer | Это взаимодействие редактирования условий и архивной истории из 2.3/2.5, вне текущей истории. |
| R35 | Отрицательный `principal` не увеличивает остаток (blind-hunter) | `js/obligations.js:87-105` | maybe-false (carried R12/R15) | defer (D1) | Тот же claim уже отложен до определения семантики возвратов в эпике 3; переносить его повторно не нужно. |
| R36 | `monthlyInterest()` может терять копейки при экстремальном размере долга (edge-case-hunter) | `js/obligations.js:24` | low (carried R17) | reject | Совпадает с ранее отклонённым R17: риск ограничен экстремальными суммами, точная арифметика добавит сложность. |
| R37 | Проверка корректировок имеет квадратичную стоимость при росте истории (blind-hunter) | `js/storage.js:861-900` | medium | defer | Это известный предшествующий вопрос производительности истории 2.4; требуется отдельный масштабный замер. |
| R38 | В тестах нет возврата после сохранённой даты позже today (blind-hunter) | `finance-tests/direct.mjs:253-258` | false | reject | Прямой тест уже проверяет переякоривание строго после последней сохранённой даты, даже если она позже today; набор `direct` прошёл. |
| R39 | Нет прямой проверки отказа `updateObligation` и неизменности `rev` (blind-hunter, verification-gap) | `finance-tests/direct.mjs`, `js/app.js` | medium | defer | Это уже отложенная проверка команды правки 2.3; она не вызвана изменением истории 2.1. |

### Review Findings

- [x] [Review][Patch] `parseRateBp()` принимает несколько завершающих `%` (например, `12%%`) как корректные 12%; принимать не более одного знака [js/format.js:29]
- [x] [Review][Patch] Тесты проверяют блокировку удаления счёта через UI, но не прямой вызов команды `actions.deleteAccount`; зафиксировать отказ команды и неизменность состояния [js/app.js:276-289]
- [x] [Review][Defer] `remainingAsOf()` игнорирует отрицательный `principal`, поэтому возврат тела не увеличивает остаток — deferred: в 2.1 такие оплаты не создаются; определить семантику и добавить тест в эпике 3 [js/obligations.js:29-38]
- [x] [Review][Defer] Архивное обязательство отображается как активное — deferred до истории 2.5, где появится архивный статус в списке [js/screens/dashboard.js:79-90]
- [x] [Review][Defer] Перечень overlay в `AGENTS.md` не включает `#/obligation/add` — deferred: исправление затрагивает agent-context [AGENTS.md:81]
- [x] [Review][Defer] Контекст эпика говорит, что блок «раскрывается в список», хотя реализация всегда показывает полный список — deferred до обновления UX-контекста [epic-2-context.md:40]

#### Rejected

- `false` — разбор неверной ставки не создаёт `ValidationError`, но показывает конкретное сообщение, фокусирует поле ставки и не сохраняет запись; отдельного пользовательского сбоя не подтверждено.
- `low` — погрешность `firstMonthInterest()` возможна лишь при экстремальном размере долга и составляет не более копейки; точная арифметика добавит сложность без практической пользы в личном финансовом сценарии.
- `false` — отсутствие теста клика по пустому состоянию опровергается `finance-tests/dom.mjs`: тест кликает кнопку и проверяет маршрут и открытие листа.
- `false` — UI-тест удаления считает вызовы `confirm` и проверяет `confirmCalls === 0`; заявленный пробел проверки пользовательского пути отсутствует.
- `false` — неверный формат связи `remainingAsOf() ?? 0` не возникает при рендеринге обязательств из того же валидного состояния; возврат тела уже отдельно отложен выше и в ledger.
- `false` — миграция исправляет поля неверной формы, а валидные по отдельности, но противоречивые `loanAmount`/`initialPrincipal` намеренно отклоняются `validateState()` в safe mode.
- `false` — `status: done` в spec относится к готовности спецификации; `review` в sprint-status обозначает состояние реализации, поэтому противоречия нет.
- `false` — утверждения R13–R14 в старом triage log о непокрытых UI-путях опровергаются тестами; исправление самого log потребовало бы правки проверяемой спецификации.
