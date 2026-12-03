---
title: '2.4 Корректировка остатка отдельным действием'
type: 'feature'
created: '2026-12-03'
status: 'in-progress'
baseline_commit: '2e0a35b7ff792d68097dbbd1c796b3ad408b601e'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Остаток обязательства производный (`initialPrincipal − тело оплат + корректировки`), но у `obligationAdjustments` нет ни одного писателя: расхождение с цифрой банка исправить нечем — правка поля в форме запрещена осознанно (FR-20), а пересоздание теряет ссылку, план и историю.

**Approach:** Overlay `#/obligation/correct/{id}` над обзором — отдельный лист корректировки: направление (уменьшить/увеличить) + сумма, дата (по умолчанию сегодня), пояснение и обязательное подтверждение. Команда `createObligationAdjustment` добавляет запись одним `commit`. `remainingAsOf` уже учитывает delta — остаток в блоке, график, прогноз и «Ближайшие» пересчитывает существующая проекция, правки потребителей не нужно. Бухгалтерский вид (строка «Корректировка» в P&L, liabilities баланса) — эпик 3: решение OQ-2026-12-03/C3 — строка P&L в истории 3.5, баланс в 3.7.

## Boundaries & Constraints

**Always:**
- Поля записи: `id`, `obligationId` → существующее обязательство, знаковой `delta` (целые копейки, `≠ 0`), ISO-дата, `note` (string, trim, лимита нет — как у операции), `createdAt`. Модель `ObligationAdjustment` — по образцу `Obligation`; запись immutable: команд правки/удаления нет, ни одна форма её не меняет (AC «помечена и не редактируется»).
- Guard — чистый helper `obligationAdjustmentRefusal(state, obligationId, {delta, date}, today)`, общий для листа (объяснение в форму до submit) и команды (`ValidationError` внутри commit — прямой вызов отказывает без изменения rev), паттерн 2.3: дата раньше последней оплаты обязательства (максимум дат операций с `obligationId` и `principal > 0`) — отказ; «сырой» остаток (без клампа `Math.max(0,…)`) отрицателен на сегодня, на любой дате оплаты или на любой дате корректировки (включая новую) — отказ, состояние не меняется.
- Дата в листе редактируема (иначе AC «раньше последней оплаты» недостижим); направление — сегмент «Уменьшить/Увеличить», сумма > 0, знак задаёт команда. Разбор — только `parseAmount()`.
- Обязательное подтверждение до записи — два шага в листе: первое «Сохранить» показывает остаток «было → станет», повторное подтверждает (решение OQ-2026-12-03/C1; тот же паттерн, что предупреждение о росте долга в 2.1/2.3: правка любого поля сбрасывает подтверждение).
- Схема v4 поля уже содержит: `SCHEMA_VERSION` не меняется. `migrate()` дополняется починкой раздела: не-объект и запись, не проходящую модель, — удалить с warning `obligationAdjustments[i]` (в том числе пустые `{}`-остатки прошлых миграций — иначе отвергнутый state угнал бы пользователя в safe mode). `validateState` держит AD-17: запись через модель, `obligationId → obligations`, уникальность id, дата ≥ последней оплаты, сырой остаток ≥ 0 (тот же helper, что у guard'а).
- Корректировка не трогает деньги: операций нет, остаток счёта цел, ДДС не знает. План-проекция не синхронизируется: проекция перечитывает `remainingAsOf` из state; при гашении долга до нуля будущие вхождения исчезают (проекция становится пустой), план остаётся — инвариант «ровно один план» проверен на `remaining > 0`.
- UI: новый `<dialog class="sheet">` по образцу листа обязательства; внутри — read-only список прошлых корректировок обязательства (дата, сумма со знаком, пояснение; решение OQ-2026-12-03/C2 — «помечена в истории» закрывается здесь, путей правки у записей нет); ссылка-иконка «Корректировать» в строку блока (`.icon-btn`, `aria-label` с названием, тач-цель ≥ 44 px); отказ — форма открыта, введённое цело; возврат фокуса на открывшую ссылку; токены `DESIGN.md`, `textContent`.

**Never:**
- Не трогать `js/reports/*` и `js/screens/reports.js` (заглушка «Пока не ведётся» остаётся): строка «Корректировка» — история 3.5, liabilities/equity — 3.7 (ROADMAP: кредитная логика в отчётах не появляется до эпика 3; подтверждено решением OQ-2026-12-03/C3).
- Не трогать `Obligation`/`PlannedPayment` модели, `createObligation`, `updateObligation`, `remainingAsOf`/`projectObligationSchedule` как есть; архив/удаление обязательства (2.5); оплаты и разбивку (эпик 3). Каскад корректировок при удалении обязательства — задача 2.5 (`deleteObligationAggregate`).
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
| Будущая дата | date > today, сырой остаток ≥ 0 на всех датах | разрешена; на сегодня не влияет, с date — влияет | — |
| Несколько корректировок | две записи разных знаков/дат | применяются с датой ≤ asOf (уже в `remainingAsOf`); итог — сумма эффектов | — |
| Прямой роут неизвестного id | `#/obligation/correct/{нет}` | overlay не открыт, тост, возврат на обзор | — |
| Прямой вызов команды | guard сработал | `ValidationError` → `{ok:false, reason:'invalid'}`, rev цел | тост generic |
| Битые записи при загрузке | `[42]`, `{}`, `delta:"42"` | migrate: запись удалена, warning пути; валидные целы | «Данные обновлены» |
| Сирота при импорте | `obligationId` на несуществующее | `validateState` INVALID_STATE → safe mode | копия `:corrupt` |

</frozen-after-approval>

## Code Map

- `js/obligations.js:85-113` — `remainingAsOf` уже суммирует `delta` и клампит в 0: guard'у нужен неклампнутый сырой расчёт — новый чистый helper здесь же (`rawRemainingAsOf` + `obligationAdjustmentRefusal`, по образцу `obligationEditRefusal:222-257`); `monthlyInterest`/`projectObligationSchedule` переиспользовать как есть.
- `js/models/obligation.js` — образец модели (create/validate/toJSON, `isSafeMinor`/`isISODate` из `validation.js`); новый `js/models/obligationAdjustment.js` + экспорт в `js/models/index.js`.
- `js/app.js:292-343` — `updateObligation` как образец команды с throw-guard внутри `commit` (паттерн `assertOrdinaryPlan:72-80`); сюда `createObligationAdjustment(obligationId, {delta, date, note})`; `actions` остаются модуль-приватными (тестовый шов — отложенная запись 2.3, не здесь).
- `js/router.js:6-9` — regex-константы; `:100-111` — образец overlay `obligation/edit`; `:233-237` — заголовок; `:253-264` — `openOverlay`/fallback; новый `OBLIGATION_CORRECT_PATH_RE = /^\/obligation\/correct\/([^/]+)$/`, overlay `obligationCorrect`, `basePath: DEFAULT_PATH`.
- `js/components/obligationSheet.js:163-187,270-291,394-448` — образец листа: `open()` с проверкой id, отказ до submit через helper, возврат фокуса на ссылку строки; новый `js/components/obligationCorrectSheet.js` (меньше: направление, сумма, дата, пояснение, список history).
- `js/screens/dashboard.js:80-101` — `row__actions` строки блока: добавить ссылку-иконку `#/obligation/correct/{id}` (тач-цель ≥ 44 px, `aria-label` с названием).
- `index.html:494-560` — разметка dialog листа обязательства — образец нового `<dialog id="obligation-correct-sheet">`; сегменты — `segmented` (как `obligation-type:504-509`).
- `js/storage.js:421-433` — migrate раздела (сейчас только «объект»): починка через модель, drop + warning; `:846-854` — validateState раздела: расширить AD-17 (ссылка, уникальность id, дата, сырой ≥ 0); `:811-844` — существующие инварианты план↔обязательство не ослаблять.
- `js/format.js` — `parseAmount`, `todayISO`, `formatMoney`/`formatDateShort` для списка истории; `js/labels.js:57-61` — `saveFailureMessage` generic, конкретные тексты — через helper в лист.
- `sw.js:6,10` — `CACHE` v12→v13 + новые файлы в `PRECACHE`; `scripts/check-precache.mjs` обязан проходить.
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
- [x] `sw.js` — `PRECACHE` + `CACHE` v13
- [x] `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — поведение 2.4 в контексте и чек-листе (в блок bmad-markers — как истории 2.1–2.3)
- [ ] `/home/user123/finance-tests` — строки matrix в `logic.mjs` (+ правка ожидания `storage.mjs` про `[42]`), блоки `dom.mjs`/`nav.mjs`/`direct.mjs` — Given/When/Then AC проверяемы

**Acceptance Criteria:**
- Given расхождение с банком, when сохранена подтверждённая корректировка, then остаток в блоке, строки графика, прогноз и «Ближайшие» пересчитаны одним commit; ни одной новой операции, остаток счёта не изменился.
- Given корректировки в истории обязательства, when открыт лист снова, then прошлые записи видены с датой и знаком и не имеют пути правки.
- Given импорт с битыми записями корректировок, when приложение загружается, then migrate чинит раздел warning'ом, валидные записи и остальные данные целы (без safe mode).
- Given прямо вызванная команда с датой раньше последней оплаты или уводящей остаток в минус, then `{ok:false, reason:'invalid'}` и `rev` не изменился.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Design Notes

- Сырой остаток считается на конечных множествах дат (сегодня, даты оплат-операций, даты корректировок): между событиями функция постоянна, проверка по всем календарным дням не нужна. Тот же перебор держит `validateState` — одна реализация инварианта.
- Проекция при нулевом остатке возвращает `[]` (`projectObligationSchedule:160-161`), поэтому гашение корректировкой не требует каскада в план; оплаченные/пропущенные stored-записи не существуют до эпика 3 — пересечений нет.
- 2.5 при удалении обязательства обязан включить `obligationAdjustments` в каскад `deleteObligationAggregate` — иначе сироты начнут валить `validateState`; зафиксировать в AGENTS-блоке 2.4 как границу следующей истории.

## Verification

**Commands:**
- `cd /home/user123/finance-tests && ./node-v22.11.0-linux-x64/bin/node logic.mjs` (аналогично `storage.mjs`, `dom.mjs`, `nav.mjs`, `direct.mjs`) -- expected: новые блоки 2.4 проходят, прошлые истории без изменений (кроме обновлённого ожидания `[42]` в `storage.mjs`)
- `node scripts/check-precache.mjs` -- expected: два новых файла в PRECACHE, CACHE поднят

**Manual checks:**
- `python3 -m http.server 8080`: корректировка −весь остаток → график пуст, прогноз не сломан; дата раньше оплаты на импортированной фикстуре → объяснение в форме; закрытие листа → фокус на «Корректировать»; тёмная тема листа.
