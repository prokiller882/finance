import { $, $$, el } from '../dom.js';
import { formatDateShort, formatMoney, parseAmount, todayISO } from '../format.js';
import { obligationAdjustmentRefusal, rawRemainingAsOf } from '../obligations.js';
import { saveFailureMessage } from '../labels.js';

export function createObligationCorrectSheet(app) {
  const dialog = document.getElementById('obligation-correct-sheet');
  if (!dialog) throw new Error('Не найден контейнер формы: obligation-correct-sheet');
  const refs = {
    form: $('#obligation-correct-form', dialog),
    title: $('#obligation-correct-title', dialog),
    direction: $('#obligation-correct-direction', dialog),
    amount: $('#obligation-correct-amount', dialog),
    date: $('#obligation-correct-date', dialog),
    note: $('#obligation-correct-note', dialog),
    history: $('#obligation-correct-history', dialog),
    preview: $('#obligation-correct-preview', dialog),
    error: $('#obligation-correct-error', dialog),
    close: $('#obligation-correct-close', dialog),
  };
  let obligationId = null;
  let lastTrigger = null;
  let confirmed = false;

  const showError = (text) => {
    refs.error.textContent = text;
    refs.error.hidden = !text;
  };

  function renderHistory() {
    refs.history.replaceChildren();
    const list = (app.state.obligationAdjustments || [])
      .filter((item) => item.obligationId === obligationId)
      .sort((a, b) => a.date.localeCompare(b.date)
        || String(a.createdAt).localeCompare(String(b.createdAt))
        || String(a.id).localeCompare(String(b.id)));
    if (!list.length) {
      refs.history.append(el('p', { class: 'empty', text: 'Корректировок пока нет.' }));
      return;
    }
    for (const item of list) {
      refs.history.append(el('div', { class: 'row' }, [
        el('div', { class: 'row__main' }, [
          el('span', { class: 'row__title', text: formatDateShort(item.date) }),
          el('span', { class: 'row__sub', text: item.note || 'Без пояснения' }),
        ]),
        el('span', {
          class: 'row__amount',
          text: `${item.delta > 0 ? '+' : '−'}${formatMoney(Math.abs(item.delta), app.state.settings.currency)}`,
        }),
      ]));
    }
  }

  function setDirection(value) {
    for (const button of $$('.segmented__btn', refs.direction)) {
      const active = button.dataset.direction === value;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function reset() {
    refs.form.reset();
    refs.date.value = todayISO();
    setDirection('decrease');
    render();
  }

  function render() {
    confirmed = false;
    showError('');
    refs.preview.textContent = '';
    refs.preview.hidden = true;
    renderHistory();
  }

  function open({ obligationId: id } = {}) {
    lastTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const obligation = (app.state.obligations || []).find((item) => item.id === id);
    if (!obligation || obligation.archived === true) {
      app.toast(obligation?.archived ? 'Архивное обязательство нельзя корректировать' : 'Обязательство не найдено');
      return false;
    }
    obligationId = id;
    refs.title.textContent = `Корректировка: ${obligation.name}`;
    reset();
    document.body.classList.add('is-sheet-open');
    if (!dialog.open) dialog.showModal();
    requestAnimationFrame(() => refs.amount.focus({ preventScroll: true }));
    return true;
  }

  function close() {
    document.body.classList.remove('is-sheet-open');
    if (dialog.open) dialog.close();
  }

  function submit(event) {
    event.preventDefault();
    showError('');
    const amount = parseAmount(refs.amount.value);
    if (!amount) {
      showError('Введите сумму больше нуля.');
      refs.amount.focus();
      return;
    }
    const direction = dialog.querySelector('.segmented__btn.is-active')?.dataset.direction;
    const delta = direction === 'increase' ? amount : -amount;
    const date = refs.date.value;
    const note = refs.note.value.trim();
    const refusal = obligationAdjustmentRefusal(app.state, obligationId, { delta, date });
    if (refusal) {
      showError(refusal.message);
      return;
    }
    const before = rawRemainingAsOf(app.state, obligationId, date);
    const after = before + delta;
    if (!confirmed) {
      confirmed = true;
      refs.preview.textContent = `Остаток на ${formatDateShort(date)}: ${formatMoney(before, app.state.settings.currency)} → ${formatMoney(after, app.state.settings.currency)}. Нажмите «Сохранить» ещё раз для подтверждения.`;
      refs.preview.hidden = false;
      return;
    }
    let result;
    try {
      result = app.actions.createObligationAdjustment(obligationId, { delta, date, note });
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Не удалось сохранить корректировку.');
      return;
    }
    if (!result.ok) {
      showError(saveFailureMessage(result.reason));
      return;
    }
    app.toast('Остаток скорректирован');
    app.back();
  }

  refs.direction.addEventListener('click', (event) => {
    const button = event.target.closest('[data-direction]');
    if (button) {
      setDirection(button.dataset.direction);
      confirmed = false;
      refs.preview.textContent = '';
      refs.preview.hidden = true;
      showError('');
    }
  });
  for (const node of [refs.amount, refs.date, refs.note]) {
    node.addEventListener('input', () => {
      confirmed = false;
      refs.preview.textContent = '';
      refs.preview.hidden = true;
      showError('');
    });
  }
  refs.form.addEventListener('submit', submit);
  refs.close.addEventListener('click', () => app.back());
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); app.back(); });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) app.back(); });
  dialog.addEventListener('close', () => {
    document.body.classList.remove('is-sheet-open');
    const trigger = lastTrigger;
    const closedObligationId = obligationId;
    lastTrigger = null;
    obligationId = null;
    setTimeout(() => {
      if (trigger?.isConnected) {
        trigger.focus({ preventScroll: true });
        return;
      }
      if (closedObligationId) {
        const href = `#/obligation/correct/${encodeURIComponent(closedObligationId)}`;
        const link = Array.from(document.querySelectorAll('a[href^="#/obligation/correct/"]'))
          .find((item) => item.getAttribute('href') === href && !item.closest('[hidden]'));
        if (link) {
          link.focus({ preventScroll: true });
          return;
        }
      }
      document.getElementById('screen-title')?.focus({ preventScroll: true });
    }, 0);
  });

  return { open, close, render, isOpen: () => dialog.open };
}
