import { newId } from '../util.js';
import {
  assert,
  isISODate,
  isISODateTime,
  isNonEmptyString,
  isPlainObject,
} from './validation.js';

/** Неизменяемая запись расхождения остатка обязательства. */
export class ObligationAdjustment {
  constructor(data = {}) {
    assert(isPlainObject(data), 'obligationAdjustment', '', 'Корректировка должна быть объектом.');
    this.id = data.id;
    this.obligationId = data.obligationId;
    this.delta = data.delta;
    this.date = data.date;
    this.note = typeof data.note === 'string' ? data.note.trim() : data.note;
    this.createdAt = data.createdAt;
    this.validate();
  }

  static create(input = {}, { id = newId(), now = new Date().toISOString() } = {}) {
    return new ObligationAdjustment({ ...input, id, createdAt: input.createdAt || now });
  }

  static fromJSON(raw) { return new ObligationAdjustment(raw); }

  validate() {
    assert(isNonEmptyString(this.id), 'obligationAdjustment', 'id', 'У корректировки должен быть id.');
    assert(isNonEmptyString(this.obligationId), 'obligationAdjustment', 'obligationId', 'Не указано обязательство.');
    assert(Number.isSafeInteger(this.delta) && this.delta !== 0, 'obligationAdjustment', 'delta', 'Корректировка должна быть ненулевым целым числом копеек.');
    assert(isISODate(this.date), 'obligationAdjustment', 'date', 'Некорректная дата корректировки.');
    assert(typeof this.note === 'string', 'obligationAdjustment', 'note', 'Пояснение должно быть строкой.');
    assert(isISODateTime(this.createdAt), 'obligationAdjustment', 'createdAt', 'Некорректная дата создания корректировки.');
  }

  toJSON() {
    return {
      id: this.id, obligationId: this.obligationId, delta: this.delta,
      date: this.date, note: this.note, createdAt: this.createdAt,
    };
  }
}
