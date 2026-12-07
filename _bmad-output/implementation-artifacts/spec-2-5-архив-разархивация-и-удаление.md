---
title: '2.5 Архивация и возврат обязательства'
type: 'feature'
created: '2026-12-07'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'bb0f2a5c68b4f8a889c966cd757a10983d0de93f'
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
- [x] `js/obligations.js`, `js/app.js` — чистые guard/helper и атомарные команды архива/возврата.
- [x] `js/payments.js`, `js/screens/dashboard.js` — фильтр генерации, inline-контролы, confirm, подпись, фокус.
- [x] `sw.js`, `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md` — cache v15 и описание неполного объёма 2-5.
- [x] `/home/user123/finance-tests` — тесты матрицы, команд и UI; прогон регрессии.

**Acceptance Criteria:**
- Given долг > 0, when архив подтверждён, then отказ без мутации; при нуле — оба флага и очистка будущих stored-вхождений одним commit.
- Given archived-план, when строятся платежные выборки, then новых строк нет, история видна, строка обзора помечена.
- Given архив, when подтверждён возврат, then `startDate > max(today, latestStoredDate)`, anchor прежний, backfill нет.
- Given неверный id/статус, when вызвана команда, then invalid/not-found без изменения `rev`.

## Implementation Notes

- Добавлены guarded-команды `archiveObligation` / `restoreObligation`; каждая меняет обязательство и план в одном `commit`. Архив удаляет только stored-вхождения позже today; возврат переякоривает `startDate` строго после today и последней stored-оплаты/пропуска.
- Archived-план не генерирует график, календарь, прогноз или «Ближайшие», но stored-история остаётся в календаре. Обзор показывает приглушённую строку «В архиве», подтверждение и доступное действие возврата; фокус сохраняется после перерисовки.
- `validateState` оставляет существующие корректировки допустимой неизменяемой историей архивного обязательства, при этом команда добавления корректировки по-прежнему отказывает для архива.
- Удаление обязательства/корректировок не реализовано: frozen-ограничение `Never` запрещает его в этой истории.

## Spec Change Log

## Review Triage Log

- **patch (low)** — `sprint-status.yaml` оставался `in-progress` при статусе спеки `in-review`; синхронизировать story status на `review`.
- **false** — предложение переименовать sprint key отклонено: это канонический ключ из исходной истории, его смена нарушит идентичность трекера.
- **false** — execution-задачи относятся к реализации и автопроверкам; невыполненная ручная проверка явно отмечена отдельно в Verification, а не заявлена как пройденная.
- **patch (low)** — заменить привязанный к профилю путь тестов `/home/user123/finance-tests` на `~/finance-tests`.
- **patch (low)** — удалить лишние созданные review-handoff файлы: они помечены executable, хотя являются Markdown.
- **patch (low)** — удалить review-handoff файлы, содержащие полные дубли diff/spec и быстро устаревающий контекст.
- **defer (medium, pre-existing)** — `validateState` ранее уже пропускал проверку остатка архивного обязательства (`if archived continue`); archive-команда этой истории проверяет нулевой остаток. Нужна отдельная проверка/согласование импорта архивных записей.
- **false** — изменение условий архивной записи не запрещено intent; при нулевом долге оно не создаёт платежи и может быть полезно перед возвратом из архива.
- **patch (medium)** — stored-пропуск архивного графика виден, но без проекции `buildEntry` показывает `plan.amount`, а не сумму исторической проекции; сохранить корректную сумму истории.
- **false** — действие архива при ненулевом остатке показывает отказ до confirm и не мутирует state; требование делать кнопку недоступной в intent отсутствует.
- **patch (low)** — уточнить aria-label действия на прямое «Архивировать обязательство …».
- **patch (medium)** — добавить command-level тест возврата, где stored-дата позже today, и проверить переякоривание после неё.
- **patch (low)** — добавить command-level тест повторного возврата активного обязательства с неизменностью state и `rev`.

## Verification

**Commands:**
- `node scripts/check-precache.mjs` — PASS: `CACHE finance-shell-v15`, PRECACHE сверён.
- `cd ~/finance-tests && for t in logic storage dom nav direct imports safe-mode; do ./node-v22.11.0-linux-x64/bin/node "$t.mjs" || exit; done` — PASS: все семь наборов.

**Manual checks:**
- Не запускались в браузере: на 360/1024 px проверить confirm/cancel, отказ, фокус, тёмную тему и отсутствие новых архивных строк.
