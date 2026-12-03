import { $, $$, fillSelect } from '../dom.js';
import { formatAmountInput, formatMoney, parseAmount, parseRateBp, todayISO } from '../format.js';
import { OBLIGATION_ACCOUNT_KINDS } from '../accounts.js';
import {
  firstMonthInterest,
  monthInterestOnRemaining,
  obligationEditRefusal,
} from '../obligations.js';
import { OBLIGATION_NAME_MAX_LENGTH } from '../models/index.js';
import { saveFailureMessage } from '../labels.js';

/** Ставка из базисных пунктов в текст поля: 1250 → «12,5», 1200 → «12». */
function formatRateInput(bp) {
  if (!Number.isSafeInteger(bp)) return '';
  return (bp / 100).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

/**
 * Модальная форма обязательства: создание (#/obligation/add) и правка
 * условий (#/obligation/edit/{id}) на одном листе, по образцу листа
 * планового платежа. В edit-режиме правятся name/contractPayment/
 * annualRateBp/paymentDay/accountId; сумма кредита, остаток, тип и архив
 * скрыты и командой не меняются. Отказ guard'а и предупреждение о росте
 * долга печатаются в форму, форма остаётся открытой с введёнными данными.
 * План-проекцию синхронизирует агрегатная команда updateObligation.
 */
export function createObligationSheet(app) {
  const dialog = document.getElementById('obligation-sheet');
  if (!dialog) throw new Error('Не найден контейнер формы: obligation-sheet');

  const refs = {
    form: $('#obligation-form', dialog),
    title: $('#obligation-sheet-title', dialog),
    name: $('#obligation-name', dialog),
    loanField: $('#obligation-loan-field', dialog),
    loan: $('#obligation-loan', dialog),
    principalField: $('#obligation-principal-field', dialog),
    principal: $('#obligation-principal', dialog),
    rate: $('#obligation-rate', dialog),
    payment: $('#obligation-payment', dialog),
    day: $('#obligation-day', dialog),
    account: $('#obligation-account', dialog),
    typeGroup: $('#obligation-type', dialog),
    error: $('#obligation-error', dialog),
    close: $('#obligation-close', dialog),
    submit: $('button[type="submit"]', dialog),
  };

  let type = 'mortgage';
  let mode = 'create';
  let editing = null;
  let lastTrigger = null;
  let returnFocusObligationId = null;
  let accountsErrorShown = false;
  // Предупреждение о росте долга не блокирует сохранение: второе нажатие
  // «Сохранить» подтверждает. Любая правка поля сбрасывает подтверждение.
  let debtGrowthAcknowledged = false;

  /**
   * Счёт списания — только расходный (cash | card | bank), накопления
   * недоступны (AD-9). В edit-режиме добавляем архивный счёт, на который
   * ссылается обязательство, иначе связь потеряется (паттерн формы операции).
   */
  function formAccounts() {
    const referenced = editing ? new Set([editing.accountId]) : new Set();
    return app.state.accounts.filter(
      (account) => OBLIGATION_ACCOUNT_KINDS.includes(account.kind)
        && (!account.archived || referenced.has(account.id)),
    );
  }

  function showError(message) {
    refs.error.textContent = message;
    refs.error.hidden = false;
  }

  function clearError() {
    refs.error.textContent = '';
    refs.error.hidden = true;
  }

  function setType(next) {
    type = next;

    for (const button of $$('.segmented__btn', refs.typeGroup)) {
      const active = button.dataset.type === type;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  /**
   * В edit-режиме поля создания (сумма кредита, остаток, тип) скрыты и
   * отключены: история 2.3 их не правит, submit берёт значения из записи.
   */
  function applyMode() {
    const isEdit = mode === 'edit';
    refs.loanField.hidden = isEdit;
    refs.principalField.hidden = isEdit;
    refs.typeGroup.hidden = isEdit;
    refs.loan.disabled = isEdit;
    refs.principal.disabled = isEdit;
  }

  function render() {
    const accounts = formAccounts();

    fillSelect(
      refs.account,
      accounts.map((account) => ({
        value: account.id,
        label: `${account.name}${account.archived ? ' · в архиве' : ''}`,
      })),
      { placeholder: accounts.length ? null : 'Нет счетов' },
    );
    setType(type);
    applyMode();

    refs.submit.disabled = accounts.length === 0;
    if (!accounts.length) {
      accountsErrorShown = true;
      showError('Для обязательства нужен счёт наличных, карты или банка — добавьте его в настройках.');
    } else if (accountsErrorShown) {
      accountsErrorShown = false;
      clearError();
    }
  }

  function resetForm() {
    mode = 'create';
    editing = null;
    type = 'mortgage';
    refs.form.reset();
    refs.title.textContent = 'Новое обязательство';
    accountsErrorShown = false;
    debtGrowthAcknowledged = false;
    clearError();
    render();
  }

  function fillForm(obligation) {
    mode = 'edit';
    editing = obligation;
    type = obligation.type;

    refs.form.reset();
    refs.title.textContent = 'Правка условий';
    refs.name.value = obligation.name;
    refs.loan.value = formatAmountInput(obligation.loanAmount);
    refs.principal.value = formatAmountInput(obligation.initialPrincipal);
    refs.rate.value = formatRateInput(obligation.annualRateBp);
    refs.payment.value = formatAmountInput(obligation.contractPayment);
    refs.day.value = String(obligation.paymentDay);
    accountsErrorShown = false;
    debtGrowthAcknowledged = false;
    clearError();

    render();

    refs.account.value = obligation.accountId;
  }

  function open({ mode: nextMode = 'create', obligationId = null } = {}) {
    lastTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    returnFocusObligationId = nextMode === 'edit' ? obligationId : null;

    if (nextMode === 'edit') {
      const obligation = (app.state.obligations || []).find((item) => item.id === obligationId);
      if (!obligation) {
        // Неизвестный id: overlay не открывается, роутер вернёт на обзор.
        app.toast('Обязательство не найдено');
        return false;
      }
      fillForm(obligation);
    } else {
      resetForm();
    }

    document.body.classList.add('is-sheet-open');
    if (!dialog.open) dialog.showModal();

    requestAnimationFrame(() => {
      if (dialog.open) refs.name.focus({ preventScroll: true });
    });

    return true;
  }

  function close() {
    document.body.classList.remove('is-sheet-open');
    if (dialog.open) dialog.close();
  }

  function requestClose() {
    if (!dialog.open) return;
    app.back();
  }

  function parsePaymentDay(raw) {
    const text = String(raw ?? '').trim();
    if (!/^\d{1,2}$/.test(text)) return null;
    const day = Number(text);
    return Number.isInteger(day) && day >= 1 && day <= 31 ? day : null;
  }

  function onSubmit(event) {
    event.preventDefault();
    clearError();

    const isEdit = mode === 'edit';

    const name = refs.name.value.trim();
    if (!name || name.length > OBLIGATION_NAME_MAX_LENGTH) {
      showError(`Название должно быть от 1 до ${OBLIGATION_NAME_MAX_LENGTH} символов.`);
      refs.name.focus();
      return;
    }

    // В edit-режиме сумма кредита и остаток не правятся — берутся из записи.
    let loanAmount = editing ? editing.loanAmount : null;
    let initialPrincipal = editing ? editing.initialPrincipal : null;
    if (!isEdit) {
      loanAmount = parseAmount(refs.loan.value);
      if (!loanAmount) {
        showError('Введите сумму кредита больше нуля, например 2 500 000.');
        refs.loan.focus();
        return;
      }

      initialPrincipal = parseAmount(refs.principal.value);
      if (!initialPrincipal) {
        showError('Введите остаток основного долга больше нуля.');
        refs.principal.focus();
        return;
      }
      if (initialPrincipal > loanAmount) {
        showError('Остаток основного долга не может быть больше суммы кредита.');
        refs.principal.focus();
        return;
      }
    }

    const annualRateBp = parseRateBp(refs.rate.value);
    if (annualRateBp === null) {
      showError('Ставка — число от 0 до 100 с точностью до 0,01, например 12,5.');
      refs.rate.focus();
      return;
    }

    const contractPayment = parseAmount(refs.payment.value);
    if (!contractPayment) {
      showError('Введите договорный платёж больше нуля, например 25 000.');
      refs.payment.focus();
      return;
    }

    const paymentDay = parsePaymentDay(refs.day.value);
    if (paymentDay === null) {
      showError('День платежа — целое число от 1 до 31.');
      refs.day.focus();
      return;
    }

    const accountId = refs.account.value;
    if (!accountId) {
      showError('Выберите счёт списания.');
      return;
    }

    if (isEdit) {
      // Отказ — до команды: commit наружу даёт только generic-причину, лист
      // показывает конкретное объяснение в форму. Тот же helper держит отказ
      // в updateObligation для прямого вызова. Форма открыта, введённое цело.
      const refusal = obligationEditRefusal(app.state, editing.id, {
        contractPayment,
        annualRateBp,
        paymentDay,
        accountId,
      });
      if (refusal) {
        showError(refusal.message);
        const focusByField = {
          contractPayment: refs.payment,
          annualRateBp: refs.rate,
          paymentDay: refs.day,
          accountId: refs.account,
        };
        (focusByField[refusal.field] ?? refs.payment).focus({ preventScroll: true });
        return;
      }
    }

    // FR-15: платёж меньше процентов за месяц — долг будет расти.
    // При создании смотрим первый месяц от initialPrincipal, при правке —
    // проценты на текущий остаток и новую ставку, и только когда платёж или
    // ставка действительно меняются (решение OQ-2026-12-03/A1).
    // Предупреждаем до сохранения, но не блокируем: повторное «Сохранить»
    // подтверждает.
    if (!debtGrowthAcknowledged) {
      // Снимок editing снят при открытии, а живой app.state мог измениться
      // storage-событием из другой вкладки: «изменён ли платёж/ставка»
      // сверяем со свежей записью, снимок — только fallback.
      const live = isEdit
        ? (app.state.obligations || []).find((item) => item.id === editing.id) || editing
        : null;
      let monthInterest = 0;
      if (!isEdit) {
        monthInterest = firstMonthInterest({ initialPrincipal, annualRateBp });
      } else if (contractPayment !== live.contractPayment || annualRateBp !== live.annualRateBp) {
        monthInterest = monthInterestOnRemaining(app.state, editing.id, annualRateBp, todayISO());
      }
      if (contractPayment < monthInterest) {
        debtGrowthAcknowledged = true;
        showError(
          isEdit
            ? `Проценты за месяц на текущий остаток — ${formatMoney(monthInterest, app.state.settings.currency)}, `
              + 'больше платежа: долг будет расти. Нажмите «Сохранить» ещё раз, если это верно.'
            : `Проценты за первый месяц — ${formatMoney(monthInterest, app.state.settings.currency)}, `
              + 'больше платежа: долг будет расти. Нажмите «Сохранить» ещё раз, если это верно.',
        );
        refs.payment.focus();
        return;
      }
    }

    let result;
    try {
      result = isEdit
        ? app.actions.updateObligation(editing.id, {
          name,
          annualRateBp,
          contractPayment,
          paymentDay,
          accountId,
        })
        : app.actions.createObligation({
          type,
          name,
          loanAmount,
          initialPrincipal,
          annualRateBp,
          contractPayment,
          paymentDay,
          accountId,
          archived: false,
        });
    } catch (error) {
      console.error('Не удалось сохранить обязательство', error);
      showError(error instanceof Error ? error.message : 'Проверьте данные обязательства.');
      return;
    }

    if (!result.ok) {
      // Форма остаётся открытой с введёнными данными: можно повторить
      // действие, предупреждение о росте долга не показывать заново.
      showError(saveFailureMessage(result.reason));
      return;
    }

    app.toast(isEdit ? 'Обязательство обновлено' : 'Обязательство создано');
    app.back();
  }

  refs.typeGroup.addEventListener('click', (event) => {
    const button = event.target.closest('[data-type]');
    if (!button) return;
    setType(button.dataset.type);
    clearError();
  });

  for (const node of [refs.name, refs.loan, refs.principal, refs.rate, refs.payment, refs.day]) {
    node.addEventListener('input', () => {
      clearError();
      debtGrowthAcknowledged = false;
    });
  }
  refs.account.addEventListener('change', () => {
    clearError();
    debtGrowthAcknowledged = false;
  });

  refs.form.addEventListener('submit', onSubmit);
  refs.close.addEventListener('click', requestClose);

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    requestClose();
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) requestClose();
  });

  dialog.addEventListener('close', () => {
    document.body.classList.remove('is-sheet-open');

    const trigger = lastTrigger;
    const obligationId = returnFocusObligationId;
    lastTrigger = null;
    returnFocusObligationId = null;

    const restoreFocus = () => {
      // Правка: возврат фокуса на ссылку «Править» строки блока, если она
      // ещё в списке (паттерн возврата на строку из листа плана).
      if (obligationId) {
        const href = `#/obligation/edit/${encodeURIComponent(obligationId)}`;
        const editLink = Array.from(document.querySelectorAll('a[href^="#/obligation/edit/"]'))
          .find((link) => link.getAttribute('href') === href && !link.closest('[hidden]'));
        if (editLink) {
          editLink.focus({ preventScroll: true });
          return true;
        }
      }

      if (trigger?.isConnected && trigger !== document.body) {
        trigger.focus({ preventScroll: true });
        return true;
      }

      // Пустое состояние перерисовано после создания — ищем кнопку заново,
      // затем ссылку «Создать» в заголовке блока.
      const actionButton = document.querySelector(
        '#dash-obligations [data-action="add-obligation"]',
      );
      if (actionButton) {
        actionButton.focus({ preventScroll: true });
        return true;
      }

      const createLink = document.getElementById('dash-obligation-add');
      if (createLink) {
        createLink.focus({ preventScroll: true });
        return true;
      }

      const title = document.getElementById('screen-title');
      if (title) {
        title.focus({ preventScroll: true });
        return true;
      }

      return false;
    };

    // Фокус ставим после выхода из modal-состояния: пока <dialog> открыт,
    // элементы под ним инертны и focus() игнорируется.
    setTimeout(restoreFocus, 0);
  });

  return {
    open,
    close,
    render,
    isOpen: () => dialog.open,
  };
}
