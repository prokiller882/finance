/**
 * Чистые расчёты обязательств, без DOM. Обязательство хранит только
 * договорные величины; остаток долга — производный и никогда не пишется
 * в состояние. История 2.2 добавила проекцию графика: план-проекция
 * обязательна ровно одна, а суммы для потребителей считает эта страница.
 */
import { addMonthsISO, toISO, todayISO } from './format.js';
import { plannedDatesInRange } from './recurrence.js';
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

/** План-проекция обязательства: тот самый «ровно один» из инварианта. */
export function obligationPlan(state, obligationId) {
  return (state.plannedPayments || []).find((plan) => plan.obligationId === obligationId) || null;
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
 * Ежемесячная проекция графика обязательства (чистая, без DOM): идёт по
 * датам плана-проекции и проектируемому долгу, а не по сырому plan.amount.
 * Старт — remainingAsOf(state, id, from); на каждой дате
 * interest = monthlyInterest(остаток), amount = min(contractPayment,
 * остаток + interest), principal = amount − interest; стоп, когда
 * проектируемый долг ≤ 0. Горизонт — scheduleHorizon(today); раньше
 * месяца создания серии вхождений нет (seriesStartDate плана).
 * Потребители зовут с from = старт серии и фильтруют элементы в своё
 * окно — одна дата обязана давать одну сумму везде.
 * @returns {Array<{date: string, amount: number, principal: number, interest: number}>}
 */
export function projectObligationSchedule(state, obligationId, from, to, today = todayISO()) {
  const obligation = (state.obligations || []).find((item) => item.id === obligationId);
  if (!obligation) return [];

  const horizon = scheduleHorizon(today);
  if (from > to || from > horizon) return [];
  const top = to > horizon ? horizon : to;

  const plan = obligationPlan(state, obligationId) || fallbackDatePlan(obligation);
  const dates = plannedDatesInRange(plan, from, top);
  if (!dates.length) return [];

  let remaining = remainingAsOf(state, obligationId, from);
  if (!(remaining > 0)) return [];

  const contractPayment = safeMinor(obligation.contractPayment);
  const entries = [];
  for (const date of dates) {
    const interest = monthlyInterest(remaining, obligation.annualRateBp);
    const amount = Math.min(contractPayment, remaining + interest);
    const principal = amount - interest;
    entries.push({ date, amount, principal, interest });
    remaining -= principal;
    if (remaining <= 0) break;
  }
  return entries;
}
