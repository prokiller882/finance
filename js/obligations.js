/**
 * Чистые расчёты обязательств, без DOM. Обязательство хранит только
 * договорные величины; остаток долга — производный и никогда не пишется
 * в состояние. История 2.1 знает только начальный остаток: оплат и
 * корректировок ещё нет, но формула готова к эпикам 3–4.
 */

/** Проценты за первый месяц: floor(остаток × ставка_бп / 120000). */
export function firstMonthInterest(obligation) {
  const principal = Number.isSafeInteger(obligation?.initialPrincipal)
    ? obligation.initialPrincipal
    : 0;
  const rateBp = Number.isSafeInteger(obligation?.annualRateBp) ? obligation.annualRateBp : 0;
  return Math.floor((principal * rateBp) / 120000);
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
