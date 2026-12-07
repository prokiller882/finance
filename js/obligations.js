/**
 * Чистые расчёты обязательств, без DOM. Обязательство хранит только
 * договорные величины; остаток долга — производный и никогда не пишется
 * в состояние. История 2.2 добавила проекцию графика: план-проекция
 * обязательна ровно одна, а суммы для потребителей считает эта страница.
 * История 2.3 добавила сюда же чистые guard'ы правки условий: тот же
 * helper читают лист (объяснение до submit) и команда updateObligation.
 */
import {
  addDaysISO, addMonthsISO, formatDateShort, monthRange, toISO, todayISO,
} from './format.js';
import { plannedDatesInRange, seriesStartDate } from './recurrence.js';
import { SYSTEM_INTEREST_CATEGORY_ID } from './models/category.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const safeMinor = (value) => (Number.isSafeInteger(value) ? value : 0);

/**
 * Месячные проценты — одна формула на лист создания (предупреждение о
 * росте долга) и на проекцию графика: floor(остаток × ставка_бп / 120000).
 * Два независимых экземпляра формулы недопустимы — правка разъедется.
 */
export function monthlyInterest(principal, rateBp) {
  return Math.floor((safeMinor(principal) * safeMinor(rateBp)) / 120000);
}

/** Проценты за первый месяц: floor(остаток × ставка_бп / 120000). */
export function firstMonthInterest(obligation) {
  return monthlyInterest(obligation?.initialPrincipal, obligation?.annualRateBp);
}

/**
 * Первый день платежа не раньше даты from: прошедший день в этом месяце
 * переносит на следующий, день больше длины месяца клампится (31 → 28/29).
 * @returns {string | null} YYYY-MM-DD либо null при невалидном входе
 */
export function firstPaymentDate(paymentDay, from = todayISO()) {
  if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) return null;
  if (typeof from !== 'string' || !ISO_DATE_RE.test(from)) return null;

  const [year, month, day] = from.split('-').map(Number);
  const target = paymentDay >= day ? { year, month } : (month === 12
    ? { year: year + 1, month: 1 }
    : { year, month: month + 1 });
  // paymentDay >= day и длина месяца >= day ⇒ кламп не уводит дату назад.
  const monthLength = new Date(target.year, target.month, 0).getDate();
  const clamped = Math.min(paymentDay, monthLength);
  return `${target.year}-${String(target.month).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

/** Горизонт проекции: не дальше today + 12 месяцев (день клампится). */
export function scheduleHorizon(today = todayISO()) {
  return addMonthsISO(today, 12);
}

/**
 * Форма плана-проекции по границам истории 2.2: ежемесячный, без конца,
 * якорь = день платежа, сумма = договорный платёж, категория процентов.
 * Поля id/createdAt/updatedAt добавляет вызывающая сторона. createdDate —
 * локальная дата создания обязательства, чтобы не сдвинуть границу UTC.
 */
export function projectionPlanInput(obligation, createdDate = todayISO()) {
  const startDate = firstPaymentDate(obligation.paymentDay, createdDate)
    ?? (ISO_DATE_RE.test(String(createdDate)) ? createdDate : todayISO());
  return {
    type: 'expense',
    amount: obligation.contractPayment,
    accountId: obligation.accountId,
    categoryId: SYSTEM_INTEREST_CATEGORY_ID,
    note: obligation.name,
    startDate,
    recurrence: 'monthly',
    endDate: null,
    anchorDay: obligation.paymentDay,
    obligationId: obligation.id,
    archived: obligation.archived === true,
  };
}

/**
 * Остаток долга на дату: начальный остаток − тело оплат + корректировки,
 * не ниже нуля. Учитываются только записи с датой не позже asOf;
 * даты — строки YYYY-MM-DD, сравнение строками.
 * @returns {number | null} копейки либо null, если обязательство не найдено
 */
export function remainingAsOf(state, obligationId, asOf) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) return null;

  let remaining = obligation.initialPrincipal;

  for (const transaction of state.transactions || []) {
    if (
      transaction.obligationId === obligationId
      && Number.isSafeInteger(transaction.principal)
      && transaction.principal > 0
      && transaction.date <= asOf
    ) {
      remaining -= transaction.principal;
    }
  }

  for (const adjustment of state.obligationAdjustments || []) {
    if (
      adjustment.obligationId === obligationId
      && Number.isSafeInteger(adjustment.delta)
      && adjustment.date <= asOf
    ) {
      remaining += adjustment.delta;
    }
  }

  return Math.max(0, remaining);
}

export function rawRemainingAsOf(state, obligationId, asOf) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) return null;
  let remaining = obligation.initialPrincipal;
  for (const transaction of state.transactions || []) {
    if (transaction.obligationId === obligationId
      && Number.isSafeInteger(transaction.principal) && transaction.principal > 0
      && transaction.date <= asOf) remaining -= transaction.principal;
  }
  for (const adjustment of state.obligationAdjustments || []) {
    if (adjustment.obligationId === obligationId
      && Number.isSafeInteger(adjustment.delta) && adjustment.date <= asOf) remaining += adjustment.delta;
  }
  return remaining;
}

export function obligationAdjustmentRefusal(state, obligationId, input = {}, today = todayISO()) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) return { reason: 'missing', message: 'Обязательство не найдено.' };
  if (obligation.archived === true) {
    return { reason: 'archived', message: 'Архивное обязательство нельзя корректировать.' };
  }
  const { delta, date } = input;
  if (!Number.isSafeInteger(delta) || delta === 0) {
    return { reason: 'delta', message: 'Введите ненулевую сумму корректировки.' };
  }
  if (typeof date !== 'string' || !ISO_DATE_RE.test(date)) {
    return { reason: 'date', message: 'Укажите дату корректировки.' };
  }
  const paymentDates = (state.transactions || [])
    .filter((transaction) => transaction.obligationId === obligationId
      && Number.isSafeInteger(transaction.principal) && transaction.principal > 0)
    .map((transaction) => transaction.date).filter(Boolean).sort();
  const lastPayment = paymentDates.at(-1);
  if (lastPayment && date < lastPayment) {
    return {
      reason: 'beforePayment',
      message: `Дата корректировки не может быть раньше последней оплаты (${formatDateShort(lastPayment)}).`,
    };
  }
  const dates = new Set([today, ...paymentDates, date]);
  for (const adjustment of state.obligationAdjustments || []) {
    if (adjustment.obligationId === obligationId && adjustment.date) dates.add(adjustment.date);
  }
  const withNext = {
    ...state,
    obligationAdjustments: [...(state.obligationAdjustments || []), { obligationId, delta, date }],
  };
  for (const checkDate of dates) {
    if (rawRemainingAsOf(withNext, obligationId, checkDate) < 0) {
      return {
        reason: 'negative',
        message: `Корректировка уводит остаток в минус на дату ${formatDateShort(checkDate)}.`,
      };
    }
  }
  return null;
}

/** План-проекция обязательства: тот самый «ровно один» из инварианта. */
export function obligationPlan(state, obligationId) {
  return (state.plannedPayments || []).find((plan) => plan.obligationId === obligationId) || null;
}

/** Guard удаления обязательства без сохранённой истории или операций. */
export function obligationDeleteRefusal(state, obligationId) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) {
    return { reason: 'missing', message: 'Обязательство не найдено.' };
  }

  const planIds = new Set(
    (state.plannedPayments || [])
      .filter((plan) => plan.obligationId === obligationId)
      .map((plan) => plan.id),
  );
  if ((state.paymentOccurrences || []).some((occurrence) => planIds.has(occurrence.planId))) {
    return {
      reason: 'history',
      message: 'Есть оплаченные или пропущенные вхождения. Удалить обязательство нельзя; при нулевом остатке его можно архивировать.',
    };
  }
  if ((state.transactions || []).some((transaction) => transaction.obligationId === obligationId)) {
    return {
      reason: 'transaction',
      message: 'Есть связанные операции. Удалить обязательство нельзя; при нулевом остатке его можно архивировать.',
    };
  }
  return null;
}

/** Guard архива: только найденное активное обязательство с погашенным долгом. */
export function obligationArchiveRefusal(state, obligationId, today = todayISO()) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) return { reason: 'missing', message: 'Обязательство не найдено.' };
  if (obligation.archived) {
    return { reason: 'archived', message: 'Обязательство уже находится в архиве.' };
  }

  const plan = obligationPlan(state, obligationId);
  if (!plan || plan.archived) {
    return { reason: 'plan', message: 'График обязательства не найден или уже архивирован.' };
  }
  if (remainingAsOf(state, obligationId, today) !== 0) {
    return { reason: 'balance', message: 'Архивировать можно только обязательство с нулевым остатком.' };
  }
  return null;
}

/** Guard возврата: обязательство и его план должны быть архивированы вместе. */
export function obligationRestoreRefusal(state, obligationId) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) return { reason: 'missing', message: 'Обязательство не найдено.' };
  if (!obligation.archived) {
    return { reason: 'active', message: 'Обязательство уже активно.' };
  }

  const plan = obligationPlan(state, obligationId);
  if (!plan || !plan.archived) {
    return { reason: 'plan', message: 'Архивный график обязательства не найден.' };
  }
  return null;
}

/**
 * Первая clamped-дата платежа строго после более поздней даты из today и
 * сохранённой истории оплат/пропусков. Старт серии не догоняет пропущенное.
 */
export function obligationResumeStartDate(state, obligationId, today = todayISO()) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  const plan = obligation && obligationPlan(state, obligationId);
  if (!obligation || !plan) return null;

  const latestStoredDate = (state.paymentOccurrences || [])
    .filter((occurrence) => occurrence.planId === plan.id
      && (occurrence.status === 'paid' || occurrence.status === 'skipped'))
    .map((occurrence) => occurrence.date)
    .filter((date) => typeof date === 'string' && ISO_DATE_RE.test(date))
    .sort()
    .at(-1);
  const after = latestStoredDate && latestStoredDate > today ? latestStoredDate : today;
  return firstPaymentDate(plan.anchorDay, addDaysISO(after, 1));
}

/**
 * Синтетический план для обхода дат, когда плана-проекции нет (битый
 * импорт): даты берутся из того же клампа якоря, что и у настоящего плана.
 */
function fallbackDatePlan(obligation) {
  const created = new Date(obligation.createdAt ?? '');
  const createdDate = Number.isNaN(created.getTime()) ? todayISO() : toISO(created);
  return {
    startDate: firstPaymentDate(obligation.paymentDay, createdDate) ?? createdDate,
    recurrence: 'monthly',
    endDate: null,
    anchorDay: Number.isInteger(obligation.paymentDay) ? obligation.paymentDay : null,
    createdAt: obligation.createdAt,
  };
}

/**
 * Ежемесячная проекция обязательства (чистая, без DOM): идёт по
 * датам плана-проекции и проектируемому долгу, а не по сырому plan.amount.
 * Старт — remainingAsOf(state, id, from); на каждой дате в цепочку
 * применяются корректировки, дата которых предшествует вхождению или совпадает
 * с ним. Затем interest = monthlyInterest(остаток), amount = min(contractPayment,
 * остаток + interest), principal = amount − interest. При остатке ≤ 0 строки
 * нет, но более поздняя положительная корректировка может возобновить серию.
 * Горизонт — scheduleHorizon(today); раньше месяца создания серии вхождений нет
 * (seriesStartDate плана).
 * Потребители зовут с from = старт серии и фильтруют элементы в своё
 * окно — одна дата обязана давать одну сумму везде.
 * @returns {Array<{date: string, amount: number, principal: number, interest: number}>}
 */
export function projectObligationSchedule(state, obligationId, from, to, today = todayISO()) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation || obligation.archived === true) return [];

  const horizon = scheduleHorizon(today);
  if (from > to || from > horizon) return [];
  const top = to > horizon ? horizon : to;

  const plan = obligationPlan(state, obligationId) || fallbackDatePlan(obligation);
  if (plan.archived === true) return [];
  const dates = plannedDatesInRange(plan, from, top);
  if (!dates.length) return [];

  let remaining = remainingAsOf(state, obligationId, from);
  const adjustments = (state.obligationAdjustments || [])
    .filter((adjustment) => adjustment.obligationId === obligationId
      && adjustment.date > from && adjustment.date <= top)
    .sort((a, b) => a.date.localeCompare(b.date));
  let adjustmentIndex = 0;

  const contractPayment = safeMinor(obligation.contractPayment);
  const entries = [];
  for (const date of dates) {
    while (adjustmentIndex < adjustments.length && adjustments[adjustmentIndex].date <= date) {
      remaining += adjustments[adjustmentIndex].delta;
      adjustmentIndex += 1;
    }
    if (!(remaining > 0)) continue;
    const interest = monthlyInterest(remaining, obligation.annualRateBp);
    const amount = Math.min(contractPayment, remaining + interest);
    const principal = amount - interest;
    entries.push({ date, amount, principal, interest });
    remaining -= principal;
  }
  return entries;
}

/**
 * Проценты за месяц на текущий остаток обязательства (предупреждение
 * правки 2.3): monthlyInterest(remainingAsOf(...)) с переданной ставкой —
 * новой после правки — либо с договорной. Та же формула, что у листа
 * создания и у проекции; дубликата нет.
 * @returns {number} копейки; 0, если обязательство не найдено
 */
export function monthInterestOnRemaining(state, obligationId, rateBp = null, asOf = todayISO()) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) return 0;
  const remaining = remainingAsOf(state, obligationId, asOf) ?? 0;
  const bp = Number.isSafeInteger(rateBp) ? rateBp : safeMinor(obligation.annualRateBp);
  return monthlyInterest(remaining, bp);
}

/**
 * Даты серии плана-проекции до to включительно, у которых нет stored-записи
 * paid/skipped. Основа статусов — производная: запись снимает блок, без неё
 * дата неоплачена (js/payments.js печатает те же статусы). Даты — цепочка от
 * канонического старта серии; оплаченные вне новой серии остаются историей
 * в операциях и на guard не влияют.
 */
function unresolvedDates(state, plan, from, to) {
  const resolved = new Set(
    (state.paymentOccurrences || [])
      .filter(
        (occurrence) =>
          occurrence.planId === plan.id
          && (occurrence.status === 'paid' || occurrence.status === 'skipped'),
      )
      .map((occurrence) => occurrence.date),
  );
  return plannedDatesInRange(plan, from, to).filter((date) => !resolved.has(date));
}

/**
 * Чистый guard правки условий (история 2.3). Относительно stored-обязательства
 * смотрит только реально меняемые поля входа:
 * - платёж/ставка/счёт под отказом при просроченном неоплаченном вхождении;
 * - смена дня под отказом при неоплаченном вхождении в текущем месяце.
 * До эпика 3 это означает: при наступившем сроке правится только название.
 * Возвращает причину, реально изменённое поле (его лист фокусит, команда
 * атрибутирует им ValidationError) и готовое объяснение (его печатает лист
 * в форму до submit) или null.
 * @returns {{ reason: 'overdue' | 'currentMonth', field: string, message: string } | null}
 */
export function obligationEditRefusal(state, obligationId, input = {}, today = todayISO()) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  const plan = obligation ? obligationPlan(state, obligationId) : null;
  if (!obligation || !plan) return null;

  const isChanged = (field) => input[field] !== undefined && input[field] !== obligation[field];
  // Приоритет атрибуции — по порядку полей в форме; берём первое реально
  // изменённое, а не всегда contractPayment.
  const changedField = (fields) => fields.find((field) => isChanged(field));
  const moneyField = changedField(['contractPayment', 'annualRateBp', 'accountId']);
  const dayChanged = isChanged('paymentDay');
  if (!moneyField && !dayChanged) return null;

  const seriesStart = seriesStartDate(plan);

  if (moneyField && unresolvedDates(state, plan, seriesStart, addDaysISO(today, -1)).length) {
    return {
      reason: 'overdue',
      field: moneyField,
      message: 'Есть просроченный неоплаченный платёж — сначала оплатите его или пропустите, затем правьте условия.',
    };
  }

  if (dayChanged) {
    const range = monthRange(today.slice(0, 7));
    if (unresolvedDates(state, plan, range.from, range.to).length) {
      return {
        reason: 'currentMonth',
        field: 'paymentDay',
        message: 'В этом месяце есть неоплаченный платёж — сначала оплатите его или пропустите, затем меняйте день.',
      };
    }
  }

  return null;
}
