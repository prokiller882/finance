---
title: '2.4 Корректировка остатка отдельным действием'
type: 'feature'
created: '2026-12-03'
status: 'done'
baseline_commit: '2e0a35b7ff792d68097dbbd1c796b3ad408b601e'
route: 'dispatch'
review_loop_iteration: 1
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Остаток обязательства производный (`initialPrincipal − тело оплат + корректировки`), но у `obligationAdjustments` нет ни одного писателя: расхождение с цифрой банка исправить нечем — правка поля в форме запрещена осознанно (FR-20), а пересоздание теряет ссылку, план и историю.

**Approach:** Overlay `#/obligation/correct/{id}` над обзором — отдельный лист корректировки: направление (уменьшить/увеличить) + сумма, дата (по умолчанию сегодня), пояснение и обязательное подтверждение. Команда `createObligationAdjustment` добавляет запись одним `commit`. `remainingAsOf` учитывает delta для остатка в блоке; `projectObligationSchedule` дорабатывается точечно, чтобы применять корректировки по датам внутри цепочки — график, прогноз и «Ближайшие» пересчитываются существующими потребителями. Бухгалтерский вид (строка «Корректировка» в P&L, liabilities баланса) — эпик 3: решение OQ-2026-12-03/C3 — строка P&L в истории 3.5, баланс в 3.7.

## Boundaries & Constraints

**Always:**
- Поля записи: `id`, `obligationId` → существующее обязательство, знаковой `delta` (целые копейки, `≠ 0`), ISO-дата, `note` (string, trim, лимита нет — как у операции), `createdAt`. Модель `ObligationAdjustment` — по образцу `Obligation`; запись immutable: команд правки/удаления нет, ни одна форма её не меняет (AC «помечена и не редактируется»).
- Guard — чистый helper `obligationAdjustmentRefusal(state, obligationId, {delta, date}, today)`, общий для листа (объяснение в форму до submit) и команды (`ValidationError` внутри commit — прямой вызов отказывает без изменения rev), паттерн 2.3: дата раньше последней оплаты обязательства (максимум дат операций с `obligationId` и `principal > 0`) — отказ; «сырой» остаток (без клампа `Math.max(0,…)`) отрицателен на сегодня, на любой дате оплаты или на любой дате корректировки (включая новую) — отказ, состояние не меняется.
- Дата в листе редактируема (иначе AC «раньше последней оплаты» недостижим); направление — сегмент «Уменьшить/Увеличить», сумма > 0, знак задаёт команда. Разбор — только `parseAmount()`.
- Обязательное подтверждение до записи — два шага в листе: первое «Сохранить» показывает остаток «было → станет», повторное подтверждает (решение OQ-2026-12-03/C1; тот же паттерн, что предупреждение о росте долга в 2.1/2.3: правка любого поля сбрасывает подтверждение).
- Схема v4 поля уже содержит: `SCHEMA_VERSION` не меняется. `migrate()` дополняется починкой раздела: не-объект и запись, не проходящую модель, — удалить с warning `obligationAdjustments[i]` (в том числе пустые `{}`-остатки прошлых миграций — иначе отвергнутый state угнал бы пользователя в safe mode). `validateState` держит AD-17: запись через модель, `obligationId → obligations`, уникальность id, дата ≥ последней оплаты, сырой остаток ≥ 0 (тот же helper, что у guard'а).
- Корректировка не трогает деньги: операций нет, остаток счёта цел, ДДС не знает. План-проекция не синхронизируется: `projectObligationSchedule` перечитывает `remainingAsOf` на старте серии и применяет накопленные корректировки по датам внутри цепочки; при гашении долга до нуля будущие вхождения исчезают, а более поздняя положительная корректировка может возобновить их до горизонта. План остаётся — инвариант «ровно один план» проверен на `remaining > 0`.
- Архивное обязательство (`obligation.archived === true`) корректировке не подлежит: ссылка в блоке не создаётся, прямой overlay и команда отказывают через тот же helper с причиной `archived` без изменения состояния.
- UI: новый `<dialog class="sheet">` по образцу листа обязательства; внутри — read-only список прошлых корректировок обязательства (дата, сумма со знаком, пояснение; решение OQ-2026-12-03/C2 — «помечена в истории» закрывается здесь, путей правки у записей нет); ссылка-иконка «Корректировать» в строку блока (`.icon-btn`, `aria-label` с названием, тач-цель ≥ 44 px); отказ — форма открыта, введённое цело; возврат фокуса на открывшую ссылку; токены `DESIGN.md`, `textContent`.

**Never:**
- Не трогать `js/reports/*` и `js/screens/reports.js` (заглушка «Пока не ведётся» остаётся): строка «Корректировка» — история 3.5, liabilities/equity — 3.7 (ROADMAP: кредитная логика в отчётах не появляется до эпика 3; подтверждено решением OQ-2026-12-03/C3).
- Не трогать `Obligation`/`PlannedPayment` модели, `createObligation`, `updateObligation` и `remainingAsOf`; `projectObligationSchedule` меняется только ради применения корректировок по датам и сохраняет поведение при их отсутствии. Не трогать архив/удаление обязательства (2.5), оплаты и разбивку (эпик 3). Каскад корректировок при удалении обязательства — задача 2.5 (`deleteObligationAggregate`).
- Не делать лист корректировки редактором прошлых корректировок; не писать корректировки в `transactions`.
- Новые runtime-зависимости и сборка запрещены.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Уменьшение | остаток 2 500 000,00; −50 000,00 сегодня | первое «Сохранить» — превью «было → станет», повторное — один commit; остаток в блоке, график и прогноз — новые; запись в списке листа | — |
| Увеличение | +100 000,00 | остаток вырос; последняя строка графика сдвинулась | — |
| Гашение в ноль | delta = −весь остаток | будущие вхождения исчезают; план цел; `validateState` проходит (инвариант плана при `remaining > 0`) | — |
| delta = 0 / не разбирается | «0» или мусор | inline в форму, команда не зовётся, `rev` тот | данные целы |
| Дата раньше последней оплаты | фикстура импорта: оплата 10.11, корректировка 01.11 | отказ с объяснением до команды | форма открыта |
| Сырой остаток < 0 | delta меньше остатка (сегодня или на своей дате) | отказ, `rev` тот | состояние не меняется |
| Будущая дата | date > today, сырой остаток ≥ 0 на всех датах | разрешена; превью показывает остаток именно на эту дату; на сегодня не влияет, с date — влияет | — |
| Несколько корректировок | две записи разных знаков/дат | применяются с датой ≤ asOf (уже в `remainingAsOf`); итог — сумма эффектов | — |
| Прямой роут неизвестного id | `#/obligation/correct/{нет}` | overlay не открыт, тост, возврат на обзор | — |
| Архивное обязательство | `obligation.archived: true` | ссылка в блоке отсутствует; прямой заход не открывает overlay, даёт тост и возвращается; команда отказывает `archived`, rev цел | состояние не меняется |
| Прямой вызов команды | guard сработал | `ValidationError` → `{ok:false, reason:'invalid'}`, rev цел | тост generic |
| Битые записи при загрузке | `[42]`, `{}`, `delta:"42"` | migrate: запись удалена, warning пути; валидные целы | «Данные обновлены» |
| Сирота при импорте | `obligationId` на несуществующее | `validateState` INVALID_STATE → safe mode | копия `:corrupt` |

</frozen-after-approval>

## Code Map

- `js/obligations.js:85-113` — `remainingAsOf` уже суммирует `delta` и клампит в 0: guard'у нужен неклампнутый сырой расчёт — новый чистый helper здесь же (`rawRemainingAsOf` + `obligationAdjustmentRefusal`, по образцу `obligationEditRefusal:222-257`); `projectObligationSchedule` становится adjustment-aware, применяя корректировки по датам без изменения поведения при их отсутствии.
- `js/models/obligation.js` — образец модели (create/validate/toJSON, `isSafeMinor`/`isISODate` из `validation.js`); новый `js/models/obligationAdjustment.js` + экспорт в `js/models/index.js`.
- `js/app.js:292-343` — `updateObligation` как образец команды с throw-guard внутри `commit` (паттерн `assertOrdinaryPlan:72-80`); сюда `createObligationAdjustment(obligationId, {delta, date, note})`; `actions` экспортируются только для внешнего тестового шва AC4, без window/UI-поверхности.
- `js/router.js:6-9` — regex-константы; `:100-111` — образец overlay `obligation/edit`; `:233-237` — заголовок; `:253-264` — `openOverlay`/fallback; новый `OBLIGATION_CORRECT_PATH_RE = /^\/obligation\/correct\/([^/]+)$/`, overlay `obligationCorrect`, `basePath: DEFAULT_PATH`.
- `js/components/obligationSheet.js:163-187,270-291,394-448` — образец листа: `open()` с проверкой id, отказ до submit через helper, возврат фокуса на ссылку строки; новый `js/components/obligationCorrectSheet.js` (меньше: направление, сумма, дата, пояснение, список history).
- `js/screens/dashboard.js:80-101` — `row__actions` строки блока: добавить ссылку-иконку `#/obligation/correct/{id}` (тач-цель ≥ 44 px, `aria-label` с названием).
- `index.html:494-560` — разметка dialog листа обязательства — образец нового `<dialog id="obligation-correct-sheet">`; сегменты — `segmented` (как `obligation-type:504-509`).
- `js/storage.js:421-433` — migrate раздела (сейчас только «объект»): починка через модель, drop + warning; `:846-854` — validateState раздела: расширить AD-17 (ссылка, уникальность id, дата, сырой ≥ 0); `:811-844` — существующие инварианты план↔обязательство не ослаблять.
- `js/format.js` — `parseAmount`, `todayISO`, `formatMoney`/`formatDateShort` для списка истории; `js/labels.js:57-61` — `saveFailureMessage` generic, конкретные тексты — через helper в лист.
- `sw.js:6,10` — `CACHE` v12→v14 + новые файлы в `PRECACHE`; правка существующей оболочки после ревью требует v14; `scripts/check-precache.mjs` обязан проходить.
- `js/reports/*` — НЕ трогать (см. Never).
- `/home/user123/finance-tests` (вне репо) — `logic.mjs:166-189` фикстуры delta уже есть (дописать guard'ы/refusal/сырой ≥0); `storage.mjs:242-245` — ожидаемое migrate для `[42]` меняется с `{}`+warning на drop+warning (обновить assertion), дописать сироту/дату/остаток; `dom.mjs`/`nav.mjs`/`direct.mjs` — блоки листа, роута, подтверждения; существующие блоки 2.1–2.3 не трогать.

## Tasks & Acceptance

**Execution:**
- [x] `js/models/obligationAdjustment.js` (+`js/models/index.js`) — модель записи: знаковой `delta ≠ 0`, ISO-дата, `obligationId`, `note`, `createdAt` — шесть точек: модель → migrate → validateState (seed уже пустой)
- [x] `js/obligations.js` — чистые `rawRemainingAsOf`/`obligationAdjustmentRefusal` (дата ≥ последней оплаты, сырой ≥ 0 на сегодня/датах оплат/корректировок) — общий код для листа, команды и validateState
- [x] `js/app.js` — команда `createObligationAdjustment`: один commit, append записи, throw `ValidationError` внутри на guard'е
- [x] `js/storage.js` — migrate: drop невалидных записей с warning; validateState: AD-17 для раздела — импорт не принимает сирот и отрицательный долг
- [x] `js/components/obligationCorrectSheet.js` + `index.html` — лист: направление, сумма, дата, пояснение, двухшаговое подтверждение «было → станет», read-only история корректировок, отказ inline, фокус-возврат
- [x] `js/router.js` — overlay-роут `#/obligation/correct/{id}`, заголовок, fallback неизвестного id
- [x] `js/screens/dashboard.js` — ссылка «Корректировать» в строку блока
- [x] `sw.js` — `PRECACHE` + `CACHE` v14
- [x] `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — поведение 2.4 в контексте и чек-листе (в блок bmad-markers — как истории 2.1–2.3)
- [x] `/home/user123/finance-tests` — строки matrix в `logic.mjs` (+ правка ожидания `storage.mjs` про `[42]`), блоки `dom.mjs`/`nav.mjs`/`direct.mjs` — Given/When/Then AC проверяемы

**Acceptance Criteria:**
- Given расхождение с банком, when сохранена подтверждённая корректировка, then остаток в блоке, строки графика, прогноз и «Ближайшие» пересчитаны одним commit; ни одной новой операции, остаток счёта не изменился.
- Given корректировки в истории обязательства, when открыт лист снова, then прошлые записи видены с датой и знаком и не имеют пути правки.
- Given импорт с битыми записями корректировок, when приложение загружается, then migrate чинит раздел warning'ом, валидные записи и остальные данные целы (без safe mode).
- Given прямо вызванная команда с датой раньше последней оплаты или уводящей остаток в минус, then `{ok:false, reason:'invalid'}` и `rev` не изменился.

## Implementation Notes

- `projectObligationSchedule` сохраняет прежний результат при пустом массиве корректировок; для старой серии deltas применяются перед расчетом каждого вхождения, нулевой остаток не создает строку, а последующий плюс может возобновить серию до горизонта.
- Лист корректировки использует отдельный polite-`hint` для превью, сбрасывает подтверждение при изменении состояния/полей и пере-находит открывшую ссылку после перерисовки Dashboard.
- `actions` экспортируются только как шов внешнего харнесса; UI и runtime-поверхность браузера остаются прежними.

## Spec Change Log

- Review loop 1: подтверждено, что проекция игнорировала корректировки позже старта серии, а замораживающее запрещение правки `projectObligationSchedule` делало пересчет недостижимым. По решению человека разрешена точечная adjustment-aware правка проекции; поведение без корректировок и запись плана остаются прежними.
- Review loop 1: по решению человека корректировки архивного обязательства запрещены; добавлены границы в Intent/Boundaries и матрицу.
- Сохранить: неизменяемую модель записи, один `commit`, отсутствие операций и движения по счёту, overlay-паттерн с двухшаговым подтверждением и историей, AD-17 для ссылки/уникальности/сырого остатка.

## Review Triage Log

| ID | Source | Finding | Verdict | Evidence & disposition |
|---|---|---|---|---|
| BH-1 | Blind hunter | Проекция игнорирует корректировки с датой позже старта серии. | high | Исправлено по решению человека: `projectObligationSchedule` применяет deltas по датам; поведение без корректировок сохранено. |
| BH-2 | Blind hunter | `validateState` постоянно проверяет «дата корректировки ≥ последней оплаты». | medium | Проверка корректна для текущего 2.4, где оплат нет; станет ложным safe-mode блокированием после эпика 3. Устраняется спекой 3.1/3.2. |
| BH-3 | Blind hunter | `deferred-work.md` не обновлен. | medium | Запись 2.3 про command seam осталась открытой, новые границы не зафиксированы. Внести процессные записи. |
| BH-4 | Blind hunter | Правка `AGENTS.md` попала вне bmad-блока, перечисление overlay не обновлено. | medium | Файл подтвержден вне `<!-- /bmad:context -->`; overlay-абзац не содержит `#/obligation/correct/{id}`. Правка агентского контекста по правилам ревью отложена. |
| BH-5 | Blind hunter | `ROADMAP.md` объявляет 2.4 реализованной без release-строки, тогда как статус еще не finalized. | medium | Исправлено после приёмки: история добавлена в релизный список и в «Ближайшую задачу» без преждевременного закрытия остальных epic-границ. |
| BH-6 | Blind hunter | Пустые `Implementation Notes`, `Spec Change Log`, `Review Triage Log`. | low | Empty sections are template scaffolding; the review log is now populated and loop decisions recorded. Не дефект кода. |
| BH-7 | Blind hunter | QA-чеклист покрывает только 1 из 12 строк матрицы. | medium | Исправлено: добавлены ручные проверки archived, old-series projection, stale confirmation, preview/date, focus/history/no-money. |
| BH-8 | Blind hunter | `section-title` не имеет CSS; история рендерится не внутри `.list`, поэтому разделители отсутствуют. | medium | Исправлено: добавлен `.section-title`, история использует `.list.list--compact`. |
| BH-9 | Blind hunter | Нормальное превью подтверждения показывается в `form__error` с `role="alert"`. | medium | Исправлено: превью отдельный `.hint role="status" aria-live="polite"`. |
| BH-10 | Blind hunter | Возврат фокуса теряется после перерисовки строк блока. | medium | Исправлено: ссылка re-query по href с fallback на заголовок. |
| BH-11 | Blind hunter | Тексты guard'ов печатают ISO-даты. | low | Исправлено: даты проходят через `formatDateShort`. |
| BH-12 | Blind hunter | Архивные обязательства получают действие корректировки без решения. | medium | Исправлено по решению человека: ссылка скрыта, overlay/helper/validateState отказывают. |
| BH-13 | Blind hunter | Строка матрицы про оплату 10.11 и stored-корректировку 01.11 внутренне противоречива. | maybe-false | Строка достижима как fixture «оплата + попытка новой корректировки»; reading «stored adjustment» неоднозначно. Фикс был бы только правкой спеки — отклонен правилом. |
| BH-14 | Blind hunter | Форме не хватает принятых атрибутов полей. | low | Исправлено: добавлены `name`, `autocomplete` и `enterkeyhint`. |
| BH-15a | Blind hunter | `direction` молча считает decrement при отсутствии активной сегментной кнопки. | low | Не достижимо при нормальном HTML: `setDirection('decrease')` вызывается при reset. |
| BH-15b | Blind hunter | Прямой вызов команды без `note` падает на модели вместо корректной валидации guard'а. | low | `ObligationAdjustment.create({...input, obligationId})` получает `note: undefined`. Исправлено: команда подставляет пустую строку до модели. |
| BH-15c | Blind hunter | Непоследовательный отступ `obligationCorrect` в app overlays. | low | Исправлено: ключ выровнен по соседним overlay-полям. |
| BH-15d | Blind hunter | `close()` не очищает `obligationId`. | low | Исправлено: id сохраняется только для локального возврата фокуса и затем очищается. |
| BH-15e | Blind hunter | History сортируется только по дате. | low | Исправлено: добавлены tie-break по `createdAt` и `id`. |
| BH-15f | Blind hunter | `validateState` вызывает guard для каждой записи, перебирая транзакции/даты — O(A²T). | maybe-false | Алгоритм quadratic по числу корректировок, но реальная деградация на типовом объеме не доказана. Settles: замер на большой fixture при появлении массовых корректировок. |
| VG-1 | Verification gap | Успешные корректировки в DOM-тестах не доказывают отсутствие операций/движения денег. | high | Исправлено: `dom.mjs` сверяет `transactions.length` и балансы до/после подтвержденного commit. |
| VG-2 | Verification gap | Правка поля после первого подтверждения не покрыта. | high | Исправлено: `dom.mjs` меняет поле после preview, повторное сохранение сначала снова просит подтверждение. |
| VG-3 | Verification gap | Ветки `validateState` для beforePayment/negative не исполняются тестами. | medium | Исправлено: `storage.mjs` покрывает pre-payment corrupt, negative corrupt и exact-zero valid. |
| VG-4 | Verification gap | История проверяется только по суммам. | medium | Исправлено: `dom.mjs` проверяет дату, знак, пояснение и отсутствие путей правки. |
| VG-5 | Verification gap | Значение даты по умолчанию не проверено. | low | Исправлено: `dom.mjs` читает `date.value` сразу после открытия листа. |
| VG-6 | Verification gap | Миграция неизвестных полей valid adjustment не проверена. | low | Исправлено: `storage.mjs` сохраняет `externalField` в валидной записи. |
| VG-7 | Verification gap | Прямой вызов команды не имеет тестового шва. | high | Изначально `actions` не экспортировались. Исправлено минимальным модульным экспортом `actions` и direct-тестом AC4 без создания window/UI-поверхности. |
| VG-8 | Verification gap | `validateState` historical beforePayment станет ошибочным после эпика 3. | medium | Тот же root cause, что BH-2; отложить до спеки оплат. |
| VG-9 | Verification gap | Превью future date не объясняет, что остаток показан на будущую дату. | low | Исправлено: текст начинается с «Остаток на <дата>: было → станет». |
| EH-1 | Edge-case hunter | Guard позволяет корректировку позже старта серии, хотя проекция ее не видит. | high | Исправлено adjustment-aware проекцией (BH-1); поведение без корректировок не изменилось. |
| EH-2 | Edge-case hunter | Утверждение о пересчете AC ложно для старых серий. | high | Исправлено; `logic.mjs` покрывает паузу и возобновление старой серии. |
| EH-3 | Edge-case hunter | `render()` при смене состояния не сбрасывает `confirmed`. | high | Исправлено: `render()` сбрасывает confirmation/preview; stale DOM-сценарий закрыт. |
| EH-4 | Edge-case hunter | Возврат фокуса не пере-находит ссылку после re-render. | medium | Исправлено re-query correct href. |
| EH-5 | Edge-case hunter | Архивное обязательство принимает корректировку. | medium | Исправлено по решению человека. |

## Design Notes

- Сырой остаток считается на конечных множествах дат (сегодня, даты оплат-операций, даты корректировок): между событиями функция постоянна, проверка по всем календарным дням не нужна. Тот же перебор держит `validateState` — одна реализация инварианта.
- Проекция применяет корректировки по датам: пока цепочный остаток `≤ 0`, новых строк нет, но более поздняя положительная delta может возобновить серии до горизонта; план при этом не меняется. Оплаченные/пропущенные stored-записи не существуют до эпика 3 — пересечений нет.
- 2.5 при удалении обязательства обязан включить `obligationAdjustments` в каскад `deleteObligationAggregate` — иначе сироты начнут валить `validateState`; зафиксировать в AGENTS-блоке 2.4 как границу следующей истории.

## Verification

**Commands:**
- `cd /home/user123/finance-tests && ./node-v22.11.0-linux-x64/bin/node logic.mjs` (аналогично `storage.mjs`, `dom.mjs`, `nav.mjs`, `direct.mjs`) -- expected: новые блоки 2.4 проходят, прошлые истории без изменений (кроме обновлённого ожидания `[42]` в `storage.mjs`)
- `node scripts/check-precache.mjs` -- expected: два новых файла в PRECACHE, CACHE поднят

**Manual checks:**
- `python3 -m http.server 8080`: корректировка −весь остаток → график пуст, прогноз не сломан; дата раньше оплаты на импортированной фикстуре → объяснение в форме; закрытие листа → фокус на «Корректировать»; тёмная тема листа.

**Результат проверки (loop 1):** `logic`, `storage`, `dom`, `nav`, `direct`, `imports` и `safe-mode` прошли; `scripts/check-precache.mjs` подтвердил `CACHE finance-shell-v14`.
