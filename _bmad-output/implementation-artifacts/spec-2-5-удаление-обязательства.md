---
title: '2.5 Удаление обязательства без истории'
type: 'feature'
created: '2026-12-07'
status: 'ready-for-dev'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-2-5-архив-разархивация-и-удаление.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-2-4-корректировка-остатка-отдельным-действием.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Ошибочно созданное обязательство нельзя убрать из списка, не оставив его план и корректировки в данных.

**Approach:** Добавить подтверждаемое удаление обязательства из строки обзора. Удалять только запись без истории оплат или пропусков, одним агрегатным действием вместе с её планом-проекцией, сохранёнными вхождениями и корректировками.

## Boundaries & Constraints

**Always:**
- Команда `deleteObligationAggregate(id)` проверяет id и историю внутри одного `store.commit`. Отказ и отмена подтверждения не меняют state или `rev`.
- Удаление разрешено только без stored-вхождений `paid`/`skipped` и без операций с `transaction.obligationId === id`; связанная операция не удаляется и не может стать сиротой.
- После подтверждения один commit удаляет обязательство, все его планы-проекции, сохранённые вхождения этих планов и все его `obligationAdjustments`. Остаток долга не является отдельным запретом: удаление исправляет ошибочно заведённую запись без истории.
- История оплаты/пропуска блокирует удаление; показывается объяснение, что при нулевом остатке доступен архив. Архив и возврат из предыдущей поставки остаются без изменений.
- Кнопка удаления находится в строке обязательства. Отмена ничего не меняет; после успеха фокус переводится на действие соседней строки или «Создать обязательство» в пустом состоянии.
- Операции, счета и их балансы не меняются. Generic-команды планов обязательств и `assertOrdinaryPlan` не ослабляются. Схема не меняется.
- Обновить AGENTS, QA checklist и roadmap; из shell-кода поднять `CACHE` с v15 до v16. Без новых зависимостей, сборки и `innerHTML`.

**Never:** удалять обязательство с историей оплаты/пропуска; удалять связанные операции, счета или деньги; добавлять второй статус, отдельный экран либо маршрут; менять предыдущую спецификацию архивации/возврата.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Без истории | Обязательство, план и корректировки; долг может быть ненулевым | После confirm одним commit удалены только связанные записи; операции и балансы неизменны | Cancel оставляет всё без изменений |
| Есть история | Stored `paid` или `skipped` для плана | Удаление отклонено, данные и `rev` целы; объяснён доступный архив | Отказ до confirm |
| Операция-ссылка | Операция с `obligationId`, даже без stored occurrence | Удаление отклонено; операция остаётся связанной с существующей записью | State и `rev` целы |
| Неизвестный id | Прямой вызов команды | Отказ без мутации | `{ok:false, reason:'invalid'}` |
| Несколько записей | Несколько обязательств и их планы/корректировки | Удаляется только выбранный агрегат; остальные данные идентичны | — |

</frozen-after-approval>

## Code Map

- `js/obligations.js` — чистые guard'ы `obligationArchiveRefusal`/`obligationRestoreRefusal` и `obligationPlan`; добавить переиспользуемый отказ удаления по id и ссылкам на историю, без DOM.
- `js/app.js` — `actions` и `store.commit`; добавить агрегат удаления рядом с archive/restore. Использовать фильтрацию связанных планов, вхождений и корректировок в одной мутации. Не вызывать `deletePlannedPayment`: он обязан отказать для плана обязательства через `assertOrdinaryPlan`.
- `js/screens/dashboard.js` — рендер полного списка и делегирование действий `obligationsEl`; добавить inline-кнопку, preflight тем же helper, confirm, тост и возврат фокуса после удаления.
- `js/models/paymentOccurrence.js`, `js/models/obligationAdjustment.js` — статусы и ключи связанных записей; хранить можно только `paid`/`skipped`, корректировки immutable.
- `js/storage.js` — проверить существующие plan/occurrence/adjustment-ссылки и инварианты `validateState`; схема и миграции не меняются. Команда не должна оставлять ссылок на удалённое обязательство.
- `js/screens/dashboard.js`, `docs/qa-checklist.md`, `AGENTS.md`, `ROADMAP.md`, `sw.js` — доступное действие строки, документация и CACHE v16; файлов оболочки не добавлять.
- `~/finance-tests` — покрыть pure guard, прямую команду и UI: cancel, блок по history/transaction, каскад корректировок и фокус.

## Tasks & Acceptance

**Execution:**
- [ ] `js/obligations.js` — чистый guard удаления проверяет существование обязательства, stored-историю и связанные операции; единая причина отказа для UI и команды.
- [ ] `js/app.js` — `deleteObligationAggregate`: один guarded commit удаляет ровно выбранный агрегат и отказывает без изменения `rev` при истории или неизвестном id.
- [ ] `js/screens/dashboard.js` — inline-действие с понятной подписью, confirm/cancel, отказ с объяснением и восстановление фокуса после rerender.
- [ ] `/home/user123/finance-tests` — тесты I/O matrix в logic/direct/dom; полная регрессия наборами logic, storage, dom, nav, direct, imports, safe-mode.
- [ ] `sw.js`, `AGENTS.md`, `docs/qa-checklist.md`, `ROADMAP.md`, `deferred-work.md` — CACHE v16, описать границы удаления и убрать разрешённую deferred-запись после реализации.

**Acceptance Criteria:**
- Given обязательство без stored-оплат/пропусков и без связанных операций, when удаление подтверждено, then одним commit удалены обязательство, его план, вхождения и корректировки, а операции и остатки счетов не изменились.
- Given обязательство со stored-оплатой, пропуском или связанной операцией, when удаление вызвано, then команда и UI отказывают без изменения state или `rev`.
- Given confirm отменён или передан неизвестный id, when действие завершено, then данные остаются неизменными; успешное удаление переводит фокус на оставшийся доступный control.
- Given удаление завершилось успешно, when `validateState` проверяет состояние, then ссылки на удалённое обязательство отсутствуют, а unrelated entities сохранены.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Verification

**Commands:**
- `node scripts/check-precache.mjs` — ожидается PASS с `CACHE finance-shell-v16`.
- `cd ~/finance-tests && for t in logic storage dom nav direct imports safe-mode; do ./node-v22.11.0-linux-x64/bin/node "$t.mjs" || exit; done` — ожидается PASS.

**Manual checks:**
- На 360/1024 px проверить confirm/cancel, отказ при истории, успешное удаление и перемещение фокуса; также проверить светлую и тёмную темы.
