---
title: '2.2 Ежемесячный график по проекции'
type: 'feature'
created: '2026-12-03'
status: 'done'
baseline_commit: '5f93aaffbd9df5c8dec7d8ed051bcbb1b8991a99'
route: 'dispatch'
review_loop_iteration: 1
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
- `js/obligations.js` — NEW-функция в существующем модуле: `projectObligationSchedule(state, id, from, to)` рядом с `remainingAsOf`/`firstMonthInterest` (чистые, без DOM). **Месячный процент — один общий helper (одна формула `floor(остаток × bp / 120000)` для предупреждения листа создания и проекции; два независимых экземпляра формулы недопустимы — R8).**
- `js/payments.js:33-41` — `buildEntry`: `amount: transaction?.amount ?? plan.amount` — для плана с `obligationId`: элемент проекции на дату (`amount`, `principal/interest` в entry), **а если элемента проекции на дату нет — запись не создаётся вовсе (никакого fallback на `plan.amount`)**; :100-153 сводка месяца, :156-167 ближайшие, :170-218 прогноз — читают `entry.amount`, менять не нужно, только источник суммы. **Канонический старт цепочки (loopback R1/R2): потребители строят `projectObligationSchedule` с `from` = старт серии плана (`seriesStartDate(plan)`, он же месяц создания) и фильтруют элементы в своё окно [from, to]; один и тот же день obligation-плана обязан давать одну сумму в календаре, прогнозе и «Ближайших» (строка «Сумма из проекции», AC2). Границы окна и 12-месячный горизонт — как раньше.**
- `js/app.js:115-158` — `addPlannedPayment`/`updatePlannedPayment`/`deletePlannedPayment`: guard `plan.obligationId → throw` внутри commit (паттерн `deleteCategory` :307-314); :60-70 `createObligation` — расширить до агрегата (обязательство + план, один commit); :160-228 pay/skip/restore — бэкенд-guard: те же действия на плане с `obligationId` бросают (UI их и так скрывает). **Правка обычного плана (loopback R13/R17/R18): слияние `updatePlannedPayment` обязано переставить `anchorDay = anchorDayFor(input.startDate)`, когда `input.startDate` передан, — лист не присылает якорь, а AC1 требует «правка планов пользователя не затронута»: серия следует за edited датой, как до 2.2. (Планы обязательств сюда не доходят — guard.)**
- `js/storage.js:360-380` — migrate планов; секция обязательств — после :393: backfill плана + выравнивание `archived` с warning; :637-664 `validateState` планов — добавить инварианты «ровно один план», `plan.archived === obligation.archived`; ссылка `plan.obligationId` на существующее обязательство (:98-102 модели — не проверяет) — проверить здесь.
- `js/components/paymentRow.js:67-73` — ссылка правки плана; `js/screens/calendar.js:263-314` — `handlePaymentAction` — для вхождений плана с `obligationId` скрыты действия и ссылка правки (решение (a)).
- `js/components/plannedPaymentSheet.js:244-253` — payload формы без `obligationId` — слияние правки не должен терять поле (already `{...current,...next}` в `updatePlannedPayment:139`).
- `sw.js:6` — `CACHE` v9→v10 (правка запрекэченных файлов, состав тот же); `scripts/check-precache.mjs` должен проходить.
- `~/finance-tests` (вне репо) — `logic.mjs` (проекция: границы сумм/дат/12 мес/нулевой долг), `storage.mjs` (backfill миграции, инварианты validateState), `dom.mjs`/`nav.mjs` (календарь с обязательством, отказ generic-команд; тесты 2-1 не трогать). **Loopback-обязательства: правка `startDate` обычного плана на другой день через команду/list → `anchorDay` переставлен, следующие вхождения — на новом дне (фикстура `keep-plan` нетождественная: `anchorDay !== startDate.day`); консистентность потребителей — одна дата обязательства даёт равные суммы в `buildMonthCalendar`, `buildPaymentForecast` и «Ближайших» (в т.ч. малый долг: после погашающего вхождения строк нет нигде, forecast не считает `plan.amount`); synthetic-assert на `restore-payment` плана с `obligationId`.**

## Tasks & Acceptance

**Execution:**
- [x] `js/obligations.js` — `projectObligationSchedule()` — чистая проекция по датам и долгу, горизонт 12 мес; процент — общий helper с `firstMonthInterest`.
- [x] `js/recurrence.js` — якорь авторитетен (`anchorDay ?? startDate.day`) — одна система дат для клампа.
- [x] `js/payments.js` — сумма/разбивка вхождений обязательства из проекции — AD-12. **Канонический старт цепочки от `seriesStartDate` + фильтрация в окно; дата без элемента проекции → записи нет (без `plan.amount`-fallback).**
- [x] `js/app.js` — агрегат `createObligation` (+план, один commit); guard'ы generic-команд; действия вхождений по OQ — AD-18. **`updatePlannedPayment`: перестановка `anchorDay` при смене `startDate`.**
- [x] `js/storage.js` — migrate-backfill планов + выравнивание `archived` с warnings; инварианты `validateState` — AD-17.
- [x] `js/components/paymentRow.js` + `js/screens/calendar.js` — вхождения обязательства без действий и без ссылки правки (решение (a)).
- [x] `sw.js` — `CACHE` v10 — оболочка без новых файлов.
- [x] `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — график в поведении и чек-листе — AD-13.
- [x] `~/finance-tests` — тесты каждой строки матрицы — закрывают audit в step-03 + loopback-обязательства из Code Map (правка даты, консистентность потребителей, restore-guard, нетождественная фикстура).
- [x] Тест/чек-лист: обычная правка плана сменой даты двигает серию (AC1) — зафиксировать строкой в `docs/qa-checklist.md`.

**Acceptance Criteria:**
- Given созданное обязательство, when открыт календарь на месяце в горизонте, then вхождение обязательства видно на клампованном дне платежа с суммой проекции, и обычное создание/правка планов пользователя не затронуты.
- Given прогноз обзора и календаря, when есть вхождения обязательства, then суммы в обоих считаются из одной `projectObligationSchedule` и совпадают на одну дату.
- Given копия из 2.1 (обязательство без плана), when старт, then `migrate()` добавляет план с warning, приложение в `ok`, «Данные обновлены» показано.
- Given операция не создана ни одна, when график построен, then `state.transactions`, P&L, ДДС и баланс не изменились (обязательство деньги не двигает до эпика 3).
- Given план с `obligationId`, when `updatePlannedPayment`/`deletePlannedPayment`, then отказ без мутаций (`rev` тот же).

## Implementation Notes

- `projectObligationSchedule(state, id, from, to)` — чистая проекция: старт от `remainingAsOf(state, id, from)`, даты из того же `plannedDatesInRange` плана-проекции (одна система дат; кламп `anchorDay`), стоп при проектируемом долге ≤ 0, горизонт `today + 12 месяцев`. Проценты считает общим helper'ом с `firstMonthInterest` (одна формула — предупреждение листа и календарь не разъедутся).
- **Потребительский контракт (loopback 1, R1/R2):** каждый потребитель (месячная сетка/сводка, «Требует внимания», «Ближайшие», прогноз) строит цепочку с канонического `from` = старт серии плана-проекции и берёт из неё элементы в своём окне; одна дата obligations-плана даёт одну сумму везде. Даты вне проекции не рендерятся и не суммируются — `plan.amount` для планов с `obligationId` не используется как fallback. Оплаченные вхождения (эпик 3+) показывают данные операции.
- **Правка обычного плана (loopback 1, R13/R17):** в `updatePlannedPayment` при переданном `startDate` переставлять `anchorDay = anchorDayFor(startDate)` — якорь пользовательского плана всегда выводится из даты; смена дня 15→20 двигает серию (довольно 2.2 поведение).
- `js/screens/calendar.js` не меняется: `handlePaymentAction` реагирует на `data-action`-кнопки, которые `paymentRow` для планов с `obligationId` не рендерит; синтетические действия отсекают backend-guard'ы (`ValidationError` внутри commit → `{ok:false, reason:'invalid'}` → тост).
- Guard'ы в `js/app.js`: `updatePlannedPayment`/`deletePlannedPayment`/`payPlannedPayment`/`skipPlannedPayment`/`restorePlannedPayment` на плане с `obligationId`; порядок причин `deleteAccount` — «обязательство» раньше «плановые платежи» (то же в настройках).
- `migrate()`: backfill плана-проекции у неархивного обязательства без плана (идемпотентен) + выравнивание `plan.archived` с warning; `validateState`: ссылка `plan.obligationId`, равенство флагов, «ровно один активный план» для неархивного обязательства с долгом.
- `sw.js`: `CACHE` v9 → v10 (правка запрекэченных файлов, состав тот же).

## Spec Change Log

- 2026-12-03: тесты 2-1, противоречащие новым инвариантам, адаптированы минимально
  (спека — источник истины): фикстура «обязательство без плана» в `storage.mjs`
  получает план-проекцию; блок `dom.mjs` «правка плана с системной категорией»
  переписан на новую легальную связку «обязательство + план» и ожидает отказ
  generic-правки (старое поведение «сохранить правку плана обязательства» историей
  2.2 запрещено). Остальные тесты 2-1 не тронуты.
- 2026-12-03: guard удаления счёта переупорядочен (обязательство раньше плана) —
  следствие агрегатного создания плана, см. Implementation Notes.
- 2026-12-03 (loopback 1, review): триггер — R1/R2/R11/R12/R15/R16 (bad_spec) и
  R13/R17/R18 (patch, переживают петлю). **Что amended (non-frozen):** Code Map
  `js/payments.js` — канонический старт цепочки проекции от `seriesStartDate` +
  запрет `plan.amount`-fallback для планов с `obligationId` (дата без элемента
  проекции → записи нет); Code Map/Notes `js/app.js` — перестановка `anchorDay`
  при правке `startDate` обычного плана; Code Map `js/obligations.js` — общий
  helper формулы процентов; Code Map/Задачи `~/finance-tests` и `docs/qa-checklist.md`
  — тесты правки даты, консистентности потребителей, restore-guard, нетождественной
  фикстуры. Frozen-секция не менялась.
  **Избегаемый known-bad:** фантомные строки договорного платежа после погашения
  проектного долга (прогноз −65 050 ₽ при долге 5 000 ₽); разные суммы одной даты в
  календаре/прогнозе/«Ближайших»; молчаливая потеря смены дня при правке обычного
  плана (старый якорь побеждает авторитетный `anchorDay`).
  **KEEP (должно пережить переодин):** агрегат `createObligation` — обязательство +
  план в одном commit, форма плана строго по frozen-границам, `startDate =
  firstPaymentDate(paymentDay, локальная дата создания)` (общий кламп-хелпер для
  агрегата и миграции; месяц создания — локальный через `toISO`, не UTC); пять
  guard'ов generic-команд через `ValidationError` → `{ok:false, reason:'invalid'}`
  без мутаций; порядок причин `deleteAccount` (обязательство раньше плана, в app.js и
  settings.js); `migrate()` — идемпотентный backfill + выравнивание `archived` с
  warnings; `validateState` — ссылка/флаги/«ровно один активный план»; якорь в
  `recurrence.js` с фолбэком `anchorDay ?? startDate.day`; горизонт `scheduleHorizon`
  = today + 12 мес (`addMonthsISO` в `format.js` с клампом дня) и `datesTopFor` у
  потребителей; `paymentRow` — скрытие действий/ссылки для `obligationId`; `CACHE`
  v10; строки AGENTS/ROADMAP/qa-checklist про 2.2; адаптации тестов 2-1 (фикстура
  «обязательство с планом», отказ generic-правки).

- 2026-12-03 (review round 2, патчи P3–P6, влиты amend в story-коммит `feat(2-2)`):
  R21/R33 — во втором (stored) цикле `collectOccurrences` план с `obligationId`
  печатает запись только при paid с существующей операцией; обычный фантом
  `plan.amount` на skipped/без-операции импорта закрыт, обычные планы не
  затронуты; R22 — backfill `migrate()` строит план через
  `PlannedPayment.create().toJSON()` (конвенция AGENTS), невалидные данные
  обязательства → warning без падения миграции, идемпотентность сохранена
  (`storage.mjs` второй проход без warnings); R37 — `logic.mjs` закрепил
  изъятие горизонта: обычный monthly-план за `today + 12 мес` сохраняет
  вхождение `plan.amount` в календаре и «Ближайших» (мутация `datesTopFor`
  роняет ровно эти ассерты); R30 — токен «(AC1)» убран из
  `docs/qa-checklist.md`.

## Review Triage Log

| # | Находка (слой) | Место | Вердикт | Маршрут | Обоснование |
|---|---|---|---|---|---|
| R1 | Даты вне проекции падают на `plan.amount`: строки-фантомы после погашения долга (blind-hunter) | `js/payments.js:41` (`buildEntry`) | high | bad_spec (B1) | Подтверждено разбором: даты берёт `plannedDatesInRange`, а проекция обрывается при долге ≤ 0 → `?? plan.amount`. Для долга 5 000 ₽ и платежа 20 000 ₽ прогноз марта = −65 050 ₽ при count 4. Матрица «Последний платёж… дальше вхождений нет» нарушена у потребителя. |
| R2 | Проекция цепляется от потребительского `from`: месячная сетка, прогноз и «Ближайшие» дают разные суммы на одну дату (blind-hunter) | `js/payments.js:71-93,210-231` | high | bad_spec (B1) | Подтверждено: `remainingAsOf(state,id,from)` и цепочка вхождений зависят от выбора `from`, который потребители не канонизировали. Тот же корень, что R1: Code Map предписал «менять не нужно, только источник суммы». |
| R3 | Справочные вхождения нельзя оплачивать/пропускать → просрочка копится и глушит прогноз (blind-hunter) | `js/payments.js:210+`, frozen-boundaries | low (rejected) | — | Поведение — буквальный frozen-интент («прогноз … включая просрочку», «оплаты — эпик 3»); фикс = ренegotiation замороженной секции спеки этой сборки. Эпик-3-аспект зафиксирован в D2. |
| R4 | Архивные планы обязательства не фильтрованы; `find` в проекции берёт первый план независимо от `archived` (blind-hunter) | `js/obligations.js` (`projectObligationSchedule`) | low (rejected) | — | Пути создания нет до 2.5 (UI архивации обязательств отсутствует); `validateState` запрещает расхождение флагов, зеркальная пара идентична по полям; нефильтрация `plan.archived` — существующая потребительская конвенция («архивные счета входят в итоги»). Семантика видимости — контракт 2.5. |
| R5 | Тексты ValidationError — мёртвые строки: пользователю показывается общий отказ (blind-hunter) | `js/app.js` (guard'ы ×5) | low (rejected) | | Спецификация обещает паттерн 1.4: `{ok:false, reason:'invalid'}` + «ошибка в форме»/«тост» — выполнено (тесты dom.mjs). Протяжка текста через слой — новая поверхность без заявки. |
| R6 | `sprint-status` отстаёт от статуса спеки; ROADMAP засчитал 2.2 без приёмки на телефоне (blind-hunter) | `sprint-status.yaml`, `ROADMAP.md` | false | | Синхронизация в `review` — обязанность step-05; «реализовано» в ROADMAP описывает состояние кода — та же конвенция, что строка 2.1, лежавшая в статусе `review`. |
| R7 | Формула прогноза в AGENTS не обновлена; расхождение сводки календаря и отчётов не описано (blind-hunter) | `AGENTS.md` | false | | Буллет 2.2 в AGENTS прямо говорит: календарь/прогноз/«Ближайшие» берут сумму проекции; формула «неоплаченные вхождения до конца месяца» обязательства уже включает; исключение из P&L/ДДС/баланса описано там же и в ROADMAP. |
| R8 | Новые грабли не в AGENTS: дубль формулы процентов, fallback `plan.amount` (blind-hunter) | `js/obligations.js:14` + проекция, `AGENTS.md` | low | defer (D1) + учтено в B1 | Дублирование формулы реально: `firstMonthInterest` и `projectObligationSchedule` считают `floor(остаток×бп/120000)` независимо — правка предупреждения листа разъедется с календарём. Устранение через общий helper включено в amended Code Map; строка граблей — agent-context, D1. |
| R9 | `createObligation` игнорирует `string | null` контракт `firstPaymentDate` (blind-hunter) | `js/app.js` (`createObligation`) | false | | Модель валидирует `paymentDay` 1..31 (`js/models/obligation.js:100`) и генерирует `createdAt` — `null` на create-пути недостижим; try/catch в migrate прикрывает битые импорты, где данные нечитаемы. |
| R10 | ROADMAP 2.3 «без вторжения в оплаченные» вакуумно при заблокированных оплатах (blind-hunter) | `ROADMAP.md` | low (rejected) | | Проэктная формулировка плана; спецификация 2.3 будет выведена заново из epic-2-контекста, кода не касается. |
| R11 | Проекция пуста на дату → полный договорной платёж после погашения (edge-case-hunter) | `js/payments.js:41,84-93,219-231` | high | bad_spec (B1) | Дублирует R1 с тем же корнем; guard-предложение (skip записи без элемента проекции) принято в amended-спеку. |
| R12 | Разные `from` у потребителей → неконсистентные суммы на одну дату (edge-case-hunter) | `js/obligations.js` (`remainingAsOf(…, from)`), потребители | high | bad_spec (B1) | Дублирует R2; канон «цепочка от старта серии, окно фильтрует» принят в amended-спеку. |
| R13 | Правка `startDate` обычного плана сохраняет старый `anchorDay` → серия молча остаётся на старом дне (edge-case-hunter) | `js/app.js` (`updatePlannedPayment`), `js/recurrence.js:57,87` | high | patch (P1) | Проверено: payload листа (`plannedPaymentSheet.js:244-253`) несёт `startDate` без `anchorDay`; слияние `{...current, ...input}` сохраняет якорь; модель предпочитает переданный `anchorDay` (`plannedPayment.js:68`). Правка 15→20 оставляет 15-е — прямое нарушение AC1. Фикс — перестановка якоря в команде; переживает loopback, внесён в amended-спеку. |
| R14 | Импорт архивного плана обязательства продолжает рендерить график (edge-case-hunter) | `js/payments.js:76` | low (rejected) | | То же, что R4. |
| R15 | Заявлено «дальше вхождений нет» — доказано: прогноз −65 000 ₽, count 4 (edge-case-hunter, claim) | `js/payments.js:219-231` | high | bad_spec (B1) | То же нарушение, что R1; группа одна. |
| R16 | Заявлено «совпадают на одну дату» — доказано расхождение календарь/прогноз (edge-case-hunter, claim) | `js/payments.js:210` vs `buildMonthCalendar` | high | bad_spec (B1) | То же нарушение, что R2. |
| R17 | AC «обычная правка планов не затронута» нарушена на правке даты (edge-case-hunter, claim) | `js/recurrence.js:85-87` + `app.js` слияние | high | patch (P1) | Дублирует R13. |
| R18 | Ни один тест не прогоняет смену даты через команду; фикстура `keep-plan` дегенератна (`anchorDay === startDate.day`) (verification-gap) | `~/finance-tests/dom.mjs:528,483-495` | high | patch (P1) | Подтверждено чтением: вызовов `updatePlannedPayment` с новой датой нет; assertion «keeps anchorDay» всегда истинен. Требование теста внесено в amended-спеку. |
| R19 | Инвариант `validateState` привязан к `todayISO()` — валидность состояния зависит от системных часов (verification-gap) | `js/storage.js` (инвариант плана-проекции) | maybe-false | defer (D2) | До эпика 3 долг не двигается — вердикт одинаков в любой день; риск станет medium/high с оплатами. Settles: спека эпика 3 (канонизация `from`, пересмотр инварианта). |
| R20 | Guard `restorePlannedPayment` не покрыт synthetic-действиями (verification-gap) | `~/finance-tests/dom.mjs` (блок guard'ов) | low | patch (P2) | UI-путь недостижим до эпика 3, но строка synthetic-asserta дёшева и в том же блоке — добавляется вместе с P1-тестами. |

**Группы:** B1 (bad_spec, loopback) — R1, R2, R11, R12, R15, R16: потребительский контракт проекции (канонический старт цепочки + отсутствие fallback-строк) не был зафиксирован в Code Map. P1 (patch) — R13, R17, R18 (+P2/R20): перестановка `anchorDay` при правке даты + тесты; переживают loopback и внесены в amended-спеку. D1 — строка «Известных грабель» про дубль формулы/падения; D2 — epic-3 revisit (wall-clock инвариант, накопление просрочки справочных вхождений).

### Раунд 2 (после loopback 1, дифф 5f93aaf…4e67608)

| # | Находка (слой) | Место | Вердикт | Маршрут | Обоснование |
|---|---|---|---|---|---|
| R21 | Второй цикл `collectOccurrences` (stored-вхождения) строит entry без проекции и без горизонта: skipped/без-операции вхождения плана обязательства дают фантом `plan.amount` (blind-hunter) | `js/payments.js:119-128` | medium | patch (P3) | Подтверждено чтением: `buildEntry(..., today)` без 6-го аргумента; `transaction?.amount ?? projection?.amount ?? plan.amount` → план-amount. Достижимо импортом копии (в т.ч. легитимной epic-3 с skipped) — amended-спека недвусмысленна: «дата без элемента проекции → записи нет». Тот же корень, что B1, пропущенная ветка. |
| R22 | `migrate()` собирает план-проекцию литералом в обход `PlannedPayment.create().toJSON()` (blind-hunter) | `js/storage.js` (backfill) | medium | patch (P4) | Подтверждено: `{ id, ...projectionPlanInput, createdAt, updatedAt }` без нормализации/валидации модели — против конвенции AGENTS («только `Entity.create(...).toJSON()`») и KEEP-формулировки прогона 1; будущие поля модели теряются молча. |
| R23 | `status: in-progress` при всех `[x]` — фронтоматер противоречит задачнику (blind-hunter) | спека (frontmatter) | false | | Промежуточный снимок: чекбоксы проставлены по завершении шага-03, статус переведён в `in-review` перед этим ревью — штатные переходы workflow. |
| R24 | Три трекинга по-разному рассказывают про готовность 2.2; конвенция «реализовано ≠ принято» нигде не записана (blind-hunter) | `ROADMAP.md`, спека, sprint-status | carried (R6) | — | Та же находка и тот же код, что R6: синхронизация статуса — шаг step-05; строка ROADMAP про приёмку на устройстве присутствует. Повторно не патчится. |
| R25 | D1 устарел: правила проекции уже в AGENTS-буллете этого же коммита (blind-hunter) | `deferred-work.md` (D1) | low | учтено (снято) | Проверено: буллет содержит и «общий helper `monthlyInterest`», и «дата без элемента проекции не даёт записи». D1 удалён из листа как выполненный по существу; перенос в «Грабли» отдельной задачи не требует. |
| R26 | «Где что лежит» не перечисляет новые экспорты (blind-hunter) | `AGENTS.md` | false | | Карта перечисляет модули, не функции; `js/obligations.js`/`js/recurrence.js`/`js/format.js` уже в списке, ключевые хелперы названы в поведенческом буллете 2.2. |
| R27 | Чек-лист: нет строк про stored-вхождения × горизонт, `addMonthsISO` Feb-29, импорт с битым `paymentDay` (blind-hunter) | `docs/qa-checklist.md` | low | учтено (в P3/существующих тестах) | (a) закрывается тестом из P3; (b) кламп горизонта покрыт `logic.mjs` (`scheduleHorizon('2028-02-29')`); (c) недостижимо: `applyV4Fields` нормализует `paymentDay`, а план с якорем вне 1..31 отвергает `validateState` → честный corrupt. |
| R28 | Разный not-found контракт в пяти guard'ах: pay/skip бросают, delete/restore no-op (blind-hunter) | `js/app.js` | low (rejected) | | Контракт «нет id → no-op» у delete/restore существовал до 2.2; guard'ы его не меняли (2.2 добавила только `assertOrdinaryPlan`). Унификация — отдельная правка вне интента. |
| R29 | `addMonthsISO` ломается на отрицательных/не-целых `months` (blind-hunter) | `js/format.js` | low (rejected) | | Единственный вызов — `+12`; отрицательный индекс требует года до 1970. Валидация — сложность без достигаемого вреда. |
| R30 | Внутренние токены («loopback 1, R13/R17», «AC1», «D2», «B1») в перманентных документах (blind-hunter) | `docs/qa-checklist.md:45` | low | patch (P5) | Частично: в AGENTS/ROADMAP loopback-токенов нет (проверено grep), но «(AC1)» в чек-листе — реальная утечка идентификатора. Удаление токена — прямая правка. |
| R31 | Не описано, что создание обязательства добавляет в календарь регулярную списываемую сумму (blind-hunter) | `AGENTS.md`, `obligationSheet.js` | low (rejected) | | Виденный эффект — сами строки графика; текст-предупреждение в листе интентом не заказан (frozen описывает агрегат молча). Приёмка на телефоне (ROADMAP п.2) — штатное место проверки. |
| R32 | Импорт обязательства с невалидным `paymentDay` даёт план с расходящимися `startDate`/`anchorDay` без warning (blind-hunter) | `js/obligations.js` (`projectionPlanInput`) | false | | `applyV4Fields` нормализует `paymentDay` до целого 1..31 с warning до backfill; fallback-ветка `?? createdDate` на валидируемом пути не срабатывает; гипотетический якорь вне диапазона отвергает `validateState` плана. |
| R33 | Stored-вхождения плана обязательства из импорта рендерят фантомы `plan.amount` — заявка «нигде нет строк после погашения» нарушена (edge-case-hunter, claim) | `js/payments.js:119-127` | medium | patch (P3) | То же, что R21: вторая ветка цикла подтверждена, guard из предложения (paid+транзакция) принят в P3. |
| R34 | `addPlannedPayment` — шестой незащищённый путь: crafted `input.obligationId` создаёт второй план на сессию (edge-case-hunter) | `js/app.js` (`addPlannedPayment`) | low (rejected) | | Frozen-перечень guard'ых действий исчерпывающий (update/delete/pay/skip/restore); лист `obligationId` не шлёт (grep подтверждён), путь только консоль; итог — честный safe mode после перезагрузки по конвенции битых данных. |
| R35 | Миграция: не-строковый `obligationId` плана обнуляется, backfill добавляет второй план — обязательство суммируется дважды (edge-case-hunter) | `js/storage.js` (applyV4Fields + backfill) | false | | Нормализация поля не той формы — документированный repair с warning («Данные обновлены»); восстановленный план становится обычным видимым планом пользователя, инвариант «ровно один» соблюдён; двойной графики в смысле повреждения нет. |
| R36 | `monthlyInterest`: произведение `principal × rateBp` превышает `MAX_SAFE_INTEGER` — тихая потеря точности (edge-case-hunter) | `js/obligations.js:17-21` | low (rejected) | | Класс ранее уже отвергнут для этого модуля (spec 2-1, R17): порог ~9 млрд ₽ долга, погрешность коппеечная, BigInt-усложнение неоправданно. |
| R37 | Изъятие горизонта для обычных планов не тестировано: удаление строки `if (!plan.obligationId) return to;` оставляет все 7 наборов зелёными (verification-gap, мутационная проверка) | `js/payments.js:25-35,92,232-233` | medium | patch (P6) | Подтверждено эмпирикой ревьюера на scratch-копии; AC1 («обычные планы не затронуты») без закрепки — горизонт может молча начать резать пользовательские серии дальше года. Фикс — тест-кейс в `logic.mjs`, кода не касается. |

**Группы раунда 2:** P3 — R21/R33 (stored-цикл без проектного guard); P4 — R22 (модельный factory в migrate); P5 — R30 (токен «AC1»); P6 — R37 (тест изъятия горизонта). Intent_gap/bad_spec нет → loopback не требуется; патчи — re-engagement implementation-субагента. R24 — carried R6; R36 — тот же класс, что 2-1/R17.


## Verification

**Commands:**
- `node scripts/check-precache.mjs` -- expected: PASS после подъёма `CACHE` до v10. **Результат 2026-12-03: PASS (45 файлов, CACHE finance-shell-v10).**
- `cd ~/finance-tests && ./node-v22.11.0-linux-x64/bin/node logic.mjs` (и `dom.mjs`, `nav.mjs`, `storage.mjs`, `direct.mjs`, `imports.mjs`, `safe-mode.mjs`) -- expected: все exit=0. **Результат 2026-12-03 (после патчей P3–P6): все 7 наборов exit=0.**
- `python3 -m http.server 8080` → ручная сверка календаря/прогноза по матрице.

**Manual checks (if no CLI):**
- Календарь: вхождение обязательства на месте, сумма = проекция, действий (оплатить/пропустить/удалить) и ссылки правки нет; прогноз обзора совпадает.
- Импорт копии 2.1 → блок «Данные обновлены» с созданным планом; повторный старт — без повторных warnings.
- **Loopback 1: правка даты обычного плана (15→20) двигает серию; малый долг (5 000 ₽ при платеже 20 000 ₽) — после погашающего вхождения строк в календаре/прогнозе/«Ближайших» нет, суммы одной даты совпадают между панелями.**

### Review Findings

- [x] [Review][Patch] Добавить проверку локальной даты создания на границе UTC/локального месяца — `js/app.js:273-286`.
- [x] [Review][Patch] Не рендерить сохранённый пропуск как `plan.amount`, когда дата уже вне проекции — `js/payments.js:123-140`.
- [x] [Review][Patch] Проверять контракт плана-проекции при миграции и валидации (включая `recurrence`, якорь, сумму и счёт) — `js/storage.js:462-545,870-906`.
- [x] [Review][Patch] Отклонять несколько активных планов обязательства и при нулевом остатке — `js/storage.js:909-920`.
- [x] [Review][Defer] Учитывать реальные оплаты и пропуски при пересчёте остатка проекции — deferred: эпик 3 добавит оплату/пропуск; закрепить поведение в его контракте.

#### Rejected

- `false` — «фантомное» вхождение до даты старта серии не возникает: `plannedDatesInRange()` ограничивает диапазон через `seriesStartDate()`.
- `false` — пропуск архивного графика уже не создаёт новые вхождения: текущие `collectOccurrences()` и `buildPaymentForecast()` пропускают архивные планы.
- `false` — корректировки после `from` уже применяются к проекции в текущем коде (`js/obligations.js:304-317`).
- `false` — сохранённая оплаченная операция вне горизонта остаётся исторической записью; горизонт ограничивает генерируемую проекцию.
- `false` — некалендарная строка даты недостижима из приложения: дата создания обязательства валидируется моделью, а внутренние вызовы используют `toISO()` или `todayISO()`.
- `low` — потеря точности в `monthlyInterest()` требует экстремального остатка порядка десятков триллионов рублей; переход на `BigInt` добавляет сложность без ожидаемого бытового эффекта.
