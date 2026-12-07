---
title: '2.5 Архивация и возврат обязательства'
type: 'feature'
created: '2026-12-07'
status: 'ready-for-dev'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Закрытые обязательства остаются в рабочем списке, а архивный план создаёт будущие платежи.

**Approach:** Добавить безопасную архивацию обязательства с нулевым остатком и возврат из архива с переякориванием графика; календарь, прогноз и обзор должны сразу отражать архивный статус.

## Boundaries & Constraints

**Always:**
- Архивировать можно только при `remainingAsOf(...) === 0`. После confirm один commit ставит оба флага и удаляет stored-вхождения позже today; записи на/до today остаются.
- Возврат тоже подтверждается; один commit снимает флаги и ставит `startDate` на первую clamped дату платежа после `max(today, latestStoredPaidOrSkippedDate)`. `anchorDay` сохраняется, backfill нет; при нулевом долге проекция пуста.
- Guard проверяет id/статус внутри команды; отказ не меняет `rev`. Generic-команды плана обязательства запрещены.
- Archived-план не создаёт новых строк календаря/прогноза/«Ближайших»; stored-история видна. В обзоре строка приглушена и помечена «в архиве».
- Схема и деньги не меняются; `CACHE` v14→v15. Обновить `AGENTS.md`, QA checklist, roadmap. Решение пользователя: действия архива/возврата и будущего удаления — в строке обзора.

**Never:** удалять обязательства/корректировки, менять stored-вхождения, добавлять оплаты/автоархивацию, ослаблять `assertOrdinaryPlan`, вводить второй статус, использовать `innerHTML`, добавлять сборку/зависимости.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
|Архив|долг > 0 / 0|отказ / оба флага и очистка будущих stored-вхождений|`rev` цел / cancel без изменений|
|Проекция|план archived|новых строк нет, история видна|—|
|Возврат|today 07.12; день 3 / 15 с историей|start 03.01 / 15.12; anchor цел, без backfill|confirm|
|Прямой вызов|неверный id/статус|invalid/not-found; `rev` цел|тост|

</frozen-after-approval>

## Code Map

- `js/obligations.js`, `js/app.js` — pure helpers и атомарные guarded-команды; переиспользовать `remainingAsOf` и `assertOrdinaryPlan`.
- `js/payments.js:91-137,239-260` — фильтровать архив при генерации, сохранив stored-историю.
- `js/screens/dashboard.js:58-109,234-264` — inline-контролы, метка архива, восстановление фокуса после rerender.
- `sw.js` — v14→v15; обновить `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md`; тесты в `/home/user123/finance-tests`.

## Tasks & Acceptance

**Execution:**
- [ ] `js/obligations.js`, `js/app.js` — чистые guard/helper и атомарные команды архива/возврата.
- [ ] `js/payments.js`, `js/screens/dashboard.js` — фильтр генерации, inline-контролы, confirm, подпись, фокус.
- [ ] `sw.js`, `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — cache v15 и описание неполного объёма 2-5.
- [ ] `/home/user123/finance-tests` — тесты матрицы, команд и UI; прогон регрессии.

**Acceptance Criteria:**
- Given долг > 0, when архив подтверждён, then отказ без мутации; при нуле — оба флага и очистка будущих stored-вхождений одним commit.
- Given archived-план, when строятся платежные выборки, then новых строк нет, история видна, строка обзора помечена.
- Given архив, when подтверждён возврат, then `startDate > max(today, latestStoredDate)`, anchor прежний, backfill нет.
- Given неверный id/статус, when вызвана команда, then invalid/not-found без изменения `rev`.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Verification

**Commands:**
- `node scripts/check-precache.mjs` -- expected: PASS, `CACHE finance-shell-v15`, состав PRECACHE без новых файлов.
- `cd /home/user123/finance-tests && for t in logic storage dom nav direct imports safe-mode; do ./node-v22.11.0-linux-x64/bin/node "$t.mjs" || exit; done` -- expected: все тесты проходят.

**Manual checks:**
- На 360/1024 px проверить confirm/cancel, отказ, фокус, тёмную тему и отсутствие новых архивных строк.
