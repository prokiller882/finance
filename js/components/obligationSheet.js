import { $, $$, fillSelect } from '../dom.js';
import { formatMoney, parseAmount, parseRateBp } from '../format.js';
import { OBLIGATION_ACCOUNT_KINDS } from '../accounts.js';
import { firstMonthInterest } from '../obligations.js';
import { OBLIGATION_NAME_MAX_LENGTH } from '../models/index.js';
import { saveFailureMessage } from '../labels.js';

/**
 * Модальная форма создания обязательства. Живёт в <dialog> вне экранов;
 * #/obligation/add открывает её над обзором. Права и архива нет —
 * это истории 2.3–2.5; план-проекцию создаёт агрегатная команда
 * createObligation истории 2.2 одним commit.
 */
export function createObligationSheet(app) {
  const dialog = document.getElementById('obligation-sheet');
  if (!dialog) throw new Error('Не найден контейнер формы: obligation-sheet');

  const refs = {
    form: $('#obligation-form', dialog),
    title: $('#obligation-sheet-title', dialog),
    name: $('#obligation-name', dialog),
    loan: $('#obligation-loan', dialog),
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
  let lastTrigger = null;
  let accountsErrorShown = false;
  // Предупреждение о росте долга не блокирует сохранение: второе нажатие
  // «Сохранить» создаёт запись. Любая правка поля сбрасывает подтверждение.
  let debtGrowthAcknowledged = false;

  /** Счёт списания — только расходный (cash | card | bank), накопления недоступны (AD-9). */
  function spendingAccounts() {
    return app.state.accounts.filter(
      (account) => !account.archived && OBLIGATION_ACCOUNT_KINDS.includes(account.kind),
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

  function render() {
    const accounts = spendingAccounts();

    fillSelect(
      refs.account,
      accounts.map((account) => ({ value: account.id, label: account.name })),
      { placeholder: accounts.length ? null : 'Нет счетов' },
    );
    setType(type);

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
    type = 'mortgage';
    refs.form.reset();
    refs.title.textContent = 'Новое обязательство';
    accountsErrorShown = false;
    debtGrowthAcknowledged = false;
    clearError();
    render();
  }

  function open() {
    lastTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    resetForm();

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

    const name = refs.name.value.trim();
    if (!name || name.length > OBLIGATION_NAME_MAX_LENGTH) {
      showError(`Название должно быть от 1 до ${OBLIGATION_NAME_MAX_LENGTH} символов.`);
      refs.name.focus();
      return;
    }

    const loanAmount = parseAmount(refs.loan.value);
    if (!loanAmount) {
      showError('Введите сумму кредита больше нуля, например 2 500 000.');
      refs.loan.focus();
      return;
    }

    const initialPrincipal = parseAmount(refs.principal.value);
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

    // FR-15: платёж меньше процентов за первый месяц — долг будет расти.
    // Предупреждаем до сохранения, но не блокируем: повторное нажатие создаёт.
    if (!debtGrowthAcknowledged) {
      const interest = firstMonthInterest({ initialPrincipal, annualRateBp });
      if (contractPayment < interest) {
        debtGrowthAcknowledged = true;
        showError(
          `Проценты за первый месяц — ${formatMoney(interest, app.state.settings.currency)}, `
          + 'больше платежа: долг будет расти. Нажмите «Сохранить» ещё раз, если это верно.',
        );
        refs.payment.focus();
        return;
      }
    }

    let result;
    try {
      result = app.actions.createObligation({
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

    app.toast('Обязательство создано');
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
    lastTrigger = null;

    const restoreFocus = () => {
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
