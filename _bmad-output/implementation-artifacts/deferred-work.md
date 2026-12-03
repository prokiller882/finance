- source_spec: `_bmad-output/implementation-artifacts/spec-1-1-сохранение-честно-сообщает-результат.md`
  summary: Импорт и сброс (`store.replace(…, { persist: true })`) не сверяют сохранённый `rev`, поэтому устаревшая вкладка может заменить более свежий журнал.
  evidence: Замороженный Approach этой сторис задаёт для `replace` только save-before-publish, а сверку `rev` — только для `commit`; импорт и сброс и раньше были разрушительными действиями с confirm. Проблема предсуществующая, вне объёма 1.1.

- source_spec: `_bmad-output/implementation-artifacts/spec-1-1-сохранение-честно-сообщает-результат.md`
  summary: `loadState()` игнорирует результат `saveState()` при миграции и сиде, поэтому сбой записи на старте (например, квота) остаётся невидимым.
  evidence: Старый `saveState()` возвращал boolean, который `loadState()` тоже не проверял; поведение не изменилось этой сторис и не входит в контракт `commit`/`replace`.

- source_spec: `_bmad-output/implementation-artifacts/spec-1-2-безопасный-режим-вместо-пустого-приложения.md`
  summary: Storage-событие с `status: empty` (ключ удалён в другой вкладке) игнорируется, и устаревшая вкладка может вернуть удалённые данные следующим `commit`.
  evidence: Поведение предсуществующее: до правки `readState()` возвращал `null`, и обработчик тоже выходил без действий; сторис 1.2 меняет только ветки `forward`/`corrupt`/`ok`.

- source_spec: `_bmad-output/implementation-artifacts/spec-1-2-безопасный-режим-вместо-пустого-приложения.md`
  summary: `AGENTS.md` описывает только баннер safe mode, но не тост «перезагрузите страницу» для `forward`/`corrupt` в обычном режиме.
  evidence: Поведение реализовано и покрыто `safe-mode.mjs` (`normal-storage`), но его описание требует правки agent-context файла, что по правилам шага выносится в отдельную задачу.


- source_spec: `_bmad-output/implementation-artifacts/spec-1-3-схема-v4-без-потери-полей.md`
  summary: `validateState()` не проверяет ссылки `transaction.obligationId`, `plannedPayment.obligationId`, `sourceTransactionId` и уникальность `obligations[].id`.
  evidence: Поля v4 добавлены в 1.3, но семантика обязательств отложена на эпики 2–5; до появления сущности `obligations` любой импорт с непустым `obligationId` проходит проверку и оставляет висячую ссылку.

- source_spec: `_bmad-output/implementation-artifacts/spec-1-4-системные-категории-не-выбираются-вручную.md`
  summary: План с `sys-interest` и `obligationId` нельзя оплатить: `payPlannedPayment()` создаёт операцию без `obligationId`, и `store.commit()` возвращает `{ ok: false, reason: 'invalid' }` с общим тостом.
  evidence: План с системной категорией появляется только импортом (UI её не предлагает); перенос `obligationId` при оплате и разбивка на тело/проценты — эпик 3, спека 1.4 их явно исключает. Данные при отказе не меняются.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-создание-обязательства-и-его-блок-на-обзоре.md`
  summary: `remainingAsOf()` вычитает только `principal > 0`, поэтому возвраты тела обязательства (отрицательный `principal`) не поднимут долг — остаток будет занижен.
  evidence: В 2.1 приложение не создаёт операций оплаты обязательства — достижимо только данными эпика 3; модель уже допускает знаковый `principal` (тест storage «signed principal accepted»). Settles: спека эпика 3 задаст семантику возвратов и фильтр в `remainingAsOf` с тестом.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-создание-обязательства-и-его-блок-на-обзоре.md`
  summary: Архивное обязательство (например, из импорта) показывается в блоке обзора как обычное — без пометки «в архиве».
  evidence: UI-архивации обязательств нет до 2.5 (там же контракт «помечается в списке» по эпику); `validateState` разрешает `archived: true`, dashboard рендерит такую запись общей строкой.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-создание-обязательства-и-его-блок-на-обзоре.md`
  summary: В перечне overlay `AGENTS.md` не добавлен `#/obligation/add` (строка про `#/add`, `#/edit/{id}`, `#/calendar/add`, `#/calendar/edit/{id}`).
  evidence: Поведение реализовано и покрыто тестами nav/direct; фикс требует правки agent-context файла, что по правилам шага выносится отдельной задачей.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-2-ежемесячный-график-по-проекции.md`
  summary: С появления оплат (эпик 3) пересмотреть: wall-clock-зависимость инварианта `validateState` (`remainingAsOf(…, todayISO())`) и накопление неоплачиваемой просрочки справочных вхождений в прогнозе/«Ближайших» до закрытия истории оплат.
  evidence: Review loopback 2.2 (R19, аспект R3): до эпика 3 долг не двигается и вердикт инварианта день от дня одинаков; с оплатами дата-зависимость станет значимой, а справочные вхождения будут давить прогноз непроверяемым образом. Settles: спека эпика 3 (3-1/3-2) с канонизацией `from` и семантикой просрочки.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-3-правка-условий-обязательства.md`
  summary: Запинить отказ guard'а на уровне команды `updateObligation` (прямой вызов без листа) — тест + строка qa-checklist — когда появится второй call site или отладочный шов (2.4 / эпик 3).
  evidence: Review 2.3 (verification-gap + blind-hunter): листpref-check'ит тот же helper до submit, ветку throw в commit недобрось ни из UI, ни из тестов — `actions` модуль-приватны, data-action-делегата для правки обязательства нет; удаление `app.js:298-305` проходит все наборы. Settles: второй вызывающий (2.4) либо сознательный тестовый шов к actions.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-3-правка-условий-обязательства.md`
  summary: В AGENTS.md (блок истории 2.3) зафиксировать условие шлюза предупреждения о росте долга при правке — оно срабатывает только когда реально изменились платёж или ставка.
  evidence: Review 2.3 (blind-hunter): гейт `contractPayment !== editing.contractPayment || annualRateBp !== editing.annualRateBp` (решение OQ-2026-12-03/A1) есть в листе, но в контекстном блоке не описан — правщик листа в 2.4 может восстановить предупреждение на «пустое» сохранение. Фикс правит агентский контекст-файл, поэтому вынесен отдельно.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-3-правка-условий-обязательства.md`
  summary: С появлением оплат/пропусков вхождений (эпик 3) пересмотреть guard смены дня: просрочка прошлого месяца при закрытом текущем позволяет смену дня, и прежнее просроченное вхождение исчезает из проекции без backfill.
  evidence: Review 2.3 (edge-case hunter): сегодня недостижимо в UI — pay/skip планов обязательств скрыты (2.2), любое просроченное вхождение ⇒ есть неоплаченное текущего месяца ⇒ смена дня заблокирована. Settles: эпик 3 (3-1/3-3) — открыть правку дня на фикстуре «просрочено в прошлом месяце, текущее закрыто» и решить, блокировать ли день при любой просрочке.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-4-корректировка-остатка-отдельным-действием.md`
  summary: С появление оплат обязательства пересмотреть постоянную проверку `validateState` «дата корректировки не раньше последней оплаты».
  evidence: Review 2.4 (blind-hunter + verification-gap): для текущего 2.4 оплат нет, но после эпика 3 обычная оплата с датой позже уже сохранённой корректировки сделает корректный архив невалидным. Settles: спецификации 3.1/3.2 — заменить инвариант на сравнение с оплатой, действовавшей на момент создания корректировки, или снять ветку.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-4-корректировка-остатка-отдельным-действием.md`
  summary: Пересмотреть стоимость `validateState` при большом количестве корректировок одного обязательства.
  evidence: Review 2.4 (blind-hunter): текущая реализация вызывает guard для каждой записи и перебирает транзакции/даты повторно (O(A²T)). Settles: fixture с сотнями корректировок и замер времени commit; если деградация подтвердится, группировать даты и платежи по обязательству.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-4-корректировка-остатка-отдельным-действием.md`
  summary: В AGENTS.md разместить границу истории 2.4 внутри управляемого bmad-блока и добавить `#/obligation/correct/{id}` в перечисление overlay.
  evidence: Review 2.4 (blind-hunter): правка 2.4 оказалась после `<!-- /bmad:context -->`, а общий overlay-абзац по-прежнему перечисляет только старые маршруты. Фикс правит агентский контекст-файл, поэтому вынесен отдельно.
