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
