import { newId } from '../util.js';
import {
  assert,
  isISODateTime,
  isNonEmptyString,
  isPlainObject,
  isSafeMinor,
} from './validation.js';

export const OBLIGATION_TYPES = ['mortgage', 'consumer'];
export const OBLIGATION_NAME_MAX_LENGTH = 40;
export const OBLIGATION_RATE_BP_MAX = 10000;

const TYPE_SET = new Set(OBLIGATION_TYPES);

/**
 * Доменная модель обязательства: хранятся только договорные величины.
 * Остаток долга — производный, его считает чистая функция remainingAsOf()
 * из js/obligations.js; в состоянии его нет. В state и localStorage —
 * результат toJSON(), то есть обычный объект: store.commit() использует structuredClone.
 */
export class Obligation {
  constructor(data = {}) {
    assert(isPlainObject(data), 'obligation', '', 'Обязательство должно быть объектом.');

    this.id = data.id;
    this.type = data.type;
    this.name = typeof data.name === 'string' ? data.name.trim() : data.name;
    this.loanAmount = data.loanAmount;
    this.initialPrincipal = data.initialPrincipal;
    this.annualRateBp = data.annualRateBp;
    this.contractPayment = data.contractPayment;
    this.paymentDay = data.paymentDay;
    this.accountId = data.accountId;
    this.archived = data.archived ?? false;
    this.createdAt = data.createdAt;
    this.updatedAt = data.updatedAt;

    this.validate();
  }

  static create(input = {}, { id = newId(), now = new Date().toISOString() } = {}) {
    return new Obligation({
      ...input,
      id,
      archived: input.archived ?? false,
      createdAt: input.createdAt || now,
      updatedAt: input.updatedAt || now,
    });
  }

  static fromJSON(raw) {
    return new Obligation(raw);
  }

  validate() {
    assert(isNonEmptyString(this.id), 'obligation', 'id', 'У обязательства должен быть id.');
    assert(TYPE_SET.has(this.type), 'obligation', 'type', 'Неизвестный тип обязательства.');
    assert(
      typeof this.name === 'string'
        && this.name.length >= 1
        && this.name.length <= OBLIGATION_NAME_MAX_LENGTH,
      'obligation',
      'name',
      `Название обязательства должно быть от 1 до ${OBLIGATION_NAME_MAX_LENGTH} символов.`,
    );
    assert(
      isSafeMinor(this.loanAmount),
      'obligation',
      'loanAmount',
      'Сумма кредита должна быть целым числом копеек больше нуля.',
    );
    assert(
      isSafeMinor(this.initialPrincipal),
      'obligation',
      'initialPrincipal',
      'Остаток основного долга должен быть целым числом копеек больше нуля.',
    );
    assert(
      this.initialPrincipal <= this.loanAmount,
      'obligation',
      'initialPrincipal',
      'Остаток основного долга не может быть больше суммы кредита.',
    );
    assert(
      Number.isSafeInteger(this.annualRateBp)
        && this.annualRateBp >= 0
        && this.annualRateBp <= OBLIGATION_RATE_BP_MAX,
      'obligation',
      'annualRateBp',
      'Годовая ставка должна быть целым числом базисных пунктов от 0 до 10000.',
    );
    assert(
      isSafeMinor(this.contractPayment),
      'obligation',
      'contractPayment',
      'Договорный платёж должен быть целым числом копеек больше нуля.',
    );
    assert(
      Number.isInteger(this.paymentDay) && this.paymentDay >= 1 && this.paymentDay <= 31,
      'obligation',
      'paymentDay',
      'День платежа должен быть числом от 1 до 31.',
    );
    assert(
      isNonEmptyString(this.accountId),
      'obligation',
      'accountId',
      'Не выбран счёт списания.',
    );
    assert(
      typeof this.archived === 'boolean',
      'obligation',
      'archived',
      'Признак архива обязательства должен быть boolean.',
    );
    assert(
      isISODateTime(this.createdAt),
      'obligation',
      'createdAt',
      'Некорректная дата создания обязательства.',
    );
    assert(
      isISODateTime(this.updatedAt),
      'obligation',
      'updatedAt',
      'Некорректная дата изменения обязательства.',
    );
  }

  toJSON() {
    return {
      id: this.id,
      type: this.type,
      name: this.name,
      loanAmount: this.loanAmount,
      initialPrincipal: this.initialPrincipal,
      annualRateBp: this.annualRateBp,
      contractPayment: this.contractPayment,
      paymentDay: this.paymentDay,
      accountId: this.accountId,
      archived: this.archived,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
