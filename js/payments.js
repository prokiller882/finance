import { addDaysISO, formatMoney, isInRange, monthRange, todayISO } from './format.js';
import { accountBalance, totalBalance } from './reports/balanceSheet.js';
import { categoryName } from './reports/incomeStatement.js';
import { projectObligationSchedule, scheduleHorizon } from './obligations.js';
import { occurrenceKey, plannedDatesInRange, seriesStartDate } from './recurrence.js';

function indexOccurrences(state) {
  const map = new Map();
  for (const occurrence of state.paymentOccurrences || []) {
    map.set(occurrenceKey(occurrence.planId, occurrence.date), occurrence);
  }
  return map;
}

function indexTransactions(state) {
  return new Map((state.transactions || []).map((transaction) => [transaction.id, transaction]));
}

export function statusForDate(date, today = todayISO()) {
  if (date < today) return 'overdue';
  if (date === today) return 'today';
  return 'upcoming';
}

/**
 * Верх окна дат: план-проекция обязательства видна не дальше
 * scheduleHorizon(today) — вхождения после погашения долга не рендерятся
 * и не суммируются нигде. Обычные планы — без изменений.
 */
function datesTopFor(plan, to, today) {
  if (!plan.obligationId) return to;
  const horizon = scheduleHorizon(today);
  return to > horizon ? horizon : to;
}

/**
 * Цепочка проекции строится с канонического старта серии плана, каким бы
 * ни было потребительское окно: иначе одна дата даёт разные суммы в
 * календаре, прогнозе и «Ближайших» (remaining зависит от from).
 */
function projectionByDate(state, plan, top, today) {
  const chain = projectObligationSchedule(
    state,
    plan.obligationId,
    seriesStartDate(plan),
    top,
    today,
  );
  return new Map(chain.map((item) => [item.date, item]));
}

function archivedHistoryProjectionByDate(state, plan, to, today) {
  const historicalPlan = { ...plan, archived: false };
  const historicalState = {
    ...state,
    obligations: (state.obligations || []).map((obligation) => (
      obligation.id === plan.obligationId ? { ...obligation, archived: false } : obligation
    )),
    plannedPayments: (state.plannedPayments || []).map((item) => (
      item.id === plan.id ? historicalPlan : item
    )),
  };
  const chain = projectObligationSchedule(
    historicalState,
    plan.obligationId,
    seriesStartDate(historicalPlan),
    to,
    today,
  );
  return new Map(chain.map((item) => [item.date, item]));
}

function buildEntry(plan, date, stored, transactionById, today, projection = null) {
  const transaction = stored?.status === 'paid'
    ? transactionById.get(stored.transactionId) || null
    : null;

  const entry = {
    planId: plan.id,
    plan,
    date,
    status: stored?.status || statusForDate(date, today),
    transactionId: stored?.transactionId || null,
    transaction,
    // Оплаченное вхождение показывает фактические данные операции.
    type: transaction?.type || plan.type,
    amount: transaction?.amount ?? projection?.amount ?? plan.amount,
    accountId: transaction?.accountId || plan.accountId,
    categoryId: transaction ? transaction.categoryId : plan.categoryId,
    note: transaction ? transaction.note : plan.note,
  };

  // Разбивка проекции — для строк обязательства до эпика 3 это справочные
  // тело/проценты; у оплаченных вхождений факты живут в операции.
  if (projection && !transaction) {
    entry.principal = projection.principal;
    entry.interest = projection.interest;
  }

  return entry;
}

/** Вхождения планов и сохранённые оплаты/пропуски в диапазоне дат. */
export function collectOccurrences(state, from, to, today = todayISO()) {
  if (from > to) return [];

  const storedByKey = indexOccurrences(state);
  const transactionById = indexTransactions(state);
  const planById = new Map((state.plannedPayments || []).map((plan) => [plan.id, plan]));
  const entries = new Map();

  for (const plan of state.plannedPayments || []) {
    // Archived obligation plans keep their stored history below, but no
    // longer generate calendar, forecast, or upcoming rows.
    if (plan.obligationId && plan.archived) continue;
    const top = datesTopFor(plan, to, today);
    if (from > top) continue;

    const projections = plan.obligationId
      ? projectionByDate(state, plan, top, today)
      : null;

    for (const date of plannedDatesInRange(plan, from, top)) {
      const key = occurrenceKey(plan.id, date);
      const stored = storedByKey.get(key);
      const projection = projections?.get(date) || null;
      // Дата без элемента проекции — записи нет вовсе: plan.amount для
      // плана с obligationId не fallback (последний платёж погашает долг).
      const hasPaidTransaction = stored?.status === 'paid'
        && transactionById.has(stored.transactionId);
      if (projections && !projection && !hasPaidTransaction) continue;

      entries.set(key, buildEntry(
        plan,
        date,
        stored,
        transactionById,
        today,
        projection,
      ));
    }
  }

  // Archived stored-вхождения не генерируются, но для пропусков восстанавливаем
  // сумму исторической проекции из условий и операций на дату срока.
  const archivedHistoryTop = new Map();
  for (const occurrence of state.paymentOccurrences || []) {
    if (!isInRange(occurrence.date, from, to)) continue;
    const plan = planById.get(occurrence.planId);
    if (!plan?.obligationId || !plan.archived) continue;
    const currentTop = archivedHistoryTop.get(plan.id);
    if (!currentTop || occurrence.date > currentTop) archivedHistoryTop.set(plan.id, occurrence.date);
  }
  const archivedHistoryProjections = new Map();
  for (const [planId, historyTop] of archivedHistoryTop) {
    const plan = planById.get(planId);
    archivedHistoryProjections.set(
      planId,
      archivedHistoryProjectionByDate(state, plan, historyTop, today),
    );
  }

  // Оплаченные вхождения остаются в истории даже после изменения графика серии.
  for (const occurrence of state.paymentOccurrences || []) {
    if (!isInRange(occurrence.date, from, to)) continue;
    const key = occurrenceKey(occurrence.planId, occurrence.date);
    if (entries.has(key)) continue;

    const plan = planById.get(occurrence.planId);
    if (!plan) continue;

    // Для плана-проекции правило то же: записи вне проекции нет.
    // Пропущенное или «оплаченное» без существующей операции вхождение
    // иначе напечатало бы фантом plan.amount; оплаченная операция
    // показывает свои фактические данные, как и раньше.
    const paidTransaction = occurrence.status === 'paid'
      ? transactionById.get(occurrence.transactionId)
      : null;
    if (plan.obligationId && !plan.archived && !paidTransaction) continue;

    const historicalProjection = archivedHistoryProjections.get(plan.id)?.get(occurrence.date) || null;
    entries.set(key, buildEntry(
      plan,
      occurrence.date,
      occurrence,
      transactionById,
      today,
      historicalProjection,
    ));
  }

  return [...entries.values()].sort((a, b) => (
    a.date.localeCompare(b.date)
    || String(a.plan.createdAt).localeCompare(String(b.plan.createdAt))
    || a.planId.localeCompare(b.planId)
  ));
}

function collectOverdue(state, today) {
  const plans = state.plannedPayments || [];
  if (!plans.length) return [];

  const starts = plans.map(seriesStartDate).sort();
  const from = starts[0];
  const to = addDaysISO(today, -1);
  if (from > to) return [];

  return collectOccurrences(state, from, to, today)
    .filter((occurrence) => occurrence.status === 'overdue');
}

/** Данные для экрана календаря: вхождения месяца, сводка и просрочка. */
export function buildMonthCalendar(state, { month, today = todayISO() } = {}) {
  const range = monthRange(month);
  const occurrences = collectOccurrences(state, range.from, range.to, today);
  const byDate = new Map();

  const summary = {
    expensePlanned: 0,
    incomePlanned: 0,
    unpaidExpense: 0,
    unpaidIncome: 0,
    paidExpense: 0,
    paidIncome: 0,
    skippedCount: 0,
    overdueCount: 0,
    overdueTotal: 0,
  };

  for (const occurrence of occurrences) {
    const list = byDate.get(occurrence.date) || [];
    list.push(occurrence);
    byDate.set(occurrence.date, list);

    if (occurrence.status === 'skipped') {
      summary.skippedCount += 1;
      continue;
    }

    if (occurrence.type === 'expense') {
      summary.expensePlanned += occurrence.amount;
      if (occurrence.status !== 'paid') summary.unpaidExpense += occurrence.amount;
    } else {
      summary.incomePlanned += occurrence.amount;
      if (occurrence.status !== 'paid') summary.unpaidIncome += occurrence.amount;
    }

    if (occurrence.status === 'paid') {
      if (occurrence.type === 'expense') summary.paidExpense += occurrence.amount;
      else summary.paidIncome += occurrence.amount;
    }
    if (occurrence.status === 'overdue') {
      summary.overdueCount += 1;
      summary.overdueTotal += occurrence.amount;
    }
  }

  return {
    month,
    range,
    occurrences,
    byDate,
    summary,
    overdue: collectOverdue(state, today),
  };
}

/** Ближайшие неоплаченные платежи: сначала просроченные, затем будущие. */
export function buildUpcomingPayments(state, {
  from = todayISO(),
  to = addDaysISO(from, 30),
  limit = 3,
  today = from,
} = {}) {
  const overdue = collectOverdue(state, today);
  const upcoming = collectOccurrences(state, from, to, today)
    .filter((occurrence) => occurrence.status !== 'paid' && occurrence.status !== 'skipped');

  return [...overdue, ...upcoming].slice(0, limit);
}

/** Прогноз остатков по счетам с учётом неоплаченных платежей до конца месяца. */
export function buildPaymentForecast(state, { month, today = todayISO() } = {}) {
  if (!month || month < today.slice(0, 7)) return { available: false };

  const range = monthRange(month);
  const storedByKey = indexOccurrences(state);
  const transactionById = indexTransactions(state);
  const deltas = new Map();
  let count = 0;

  for (const plan of state.plannedPayments || []) {
    if (plan.obligationId && plan.archived) continue;
    const from = seriesStartDate(plan);
    const top = datesTopFor(plan, range.to, today);
    if (from > top) continue;

    const projections = plan.obligationId
      ? projectionByDate(state, plan, top, today)
      : null;

    for (const date of plannedDatesInRange(plan, from, top)) {
      const stored = storedByKey.get(occurrenceKey(plan.id, date));
      if (stored) continue; // оплаченные и пропущенные уже не влияют на прогноз

      const projection = projections?.get(date) || null;
      // Погашенный проектный долг не оставляет договорных строк: без
      // элемента проекции вхождение в прогноз не входит.
      if (projections && !projection) continue;

      const entry = buildEntry(plan, date, null, transactionById, today, projection);
      const delta = entry.type === 'income' ? entry.amount : -entry.amount;
      deltas.set(entry.accountId, (deltas.get(entry.accountId) || 0) + delta);
      count += 1;
    }
  }

  const accounts = state.accounts.map((account) => {
    const current = accountBalance(state, account.id);
    const delta = deltas.get(account.id) || 0;
    return {
      id: account.id,
      name: account.name,
      kind: account.kind,
      archived: account.archived,
      current,
      delta,
      projected: current + delta,
    };
  });

  const current = totalBalance(state);
  const delta = accounts.reduce((sum, account) => sum + account.delta, 0);

  return {
    available: true,
    monthEnd: range.to,
    count,
    accounts,
    total: { current, delta, projected: current + delta },
  };
}

export function paymentAmount(occurrence, currency) {
  const money = formatMoney(occurrence.amount, currency);
  if (occurrence.type === 'income') return { text: `+${money}`, tone: 'income' };
  if (occurrence.type === 'expense') return { text: `−${money}`, tone: 'expense' };
  return { text: money, tone: null };
}

export function paymentTitle(state, occurrence) {
  return occurrence.note || categoryName(state, occurrence.categoryId);
}

export function paymentAccountName(state, occurrence) {
  return state.accounts.find((account) => account.id === occurrence.accountId)?.name || 'Счёт';
}
