import { $, el, icon, clear } from '../dom.js';
import {
  formatDateShort,
  formatMoney,
  isMonthKey,
  monthKey,
  monthRange,
  shiftMonthKey,
  todayISO,
} from '../format.js';
import { accountBalance } from '../reports/balanceSheet.js';
import { buildDashboardOverview } from '../reports/overview.js';
import {
  remainingAsOf, obligationArchiveRefusal, obligationRestoreRefusal,
  obligationDeleteRefusal,
} from '../obligations.js';
import { createTransactionRow } from '../components/transactionRow.js';
import { accountSubtitle, PAYMENT_STATUS_LABELS, saveFailureMessage } from '../labels.js';
import { buildUpcomingPayments, paymentAmount, paymentTitle } from '../payments.js';

export function createDashboard(app) {
  let totalEl;
  let incomeEl;
  let expenseEl;
  let monthEl;
  let currentMonthBtn;
  let accountsEl;
  let obligationsEl;
  let recentTitleEl;
  let recentEl;
  let allTransactionsLink;
  let paymentsEl;
  let calendarLink;

  let month = monthKey();

  function renderAccounts(state) {
    const currency = state.settings.currency;
    clear(accountsEl);

    if (!state.accounts.length) {
      accountsEl.append(el('li', { class: 'empty', text: 'Счетов пока нет — добавьте их в настройках' }));
      return;
    }

    for (const account of state.accounts) {
      const sub = accountSubtitle(account);
      accountsEl.append(el('li', { class: `row${account.archived ? ' row--muted' : ''}` }, [
        el('div', { class: 'row__main' }, [
          el('span', { class: 'row__title', text: account.name }),
          sub ? el('span', { class: 'row__sub', text: sub }) : null,
        ]),
        el('span', {
          class: 'row__amount',
          text: formatMoney(accountBalance(state, account.id), currency),
        }),
      ]));
    }
  }

  function renderObligations(state) {
    clear(obligationsEl);
    const currency = state.settings.currency;
    const obligations = state.obligations || [];

    if (!obligations.length) {
      // Блок виден и при нуле: честное пустое состояние с прямым действием.
      obligationsEl.append(el('li', { class: 'empty' }, [
        el('span', { text: 'Обязательств пока нет — заведите ипотеку или кредит.' }),
        el('button', {
          class: 'btn btn--tiny empty__action',
          type: 'button',
          text: 'Создать обязательство',
          dataset: { action: 'add-obligation' },
        }),
      ]));
      return;
    }

    // Полный список без свёртки: строка — название, остаток на сегодня,
    // договорный платёж и его день. Ссылка «Править» (история 2.3) ведёт
    // на overlay #/obligation/edit/{id}; тач-цель — .icon-btn ≥ 44 px.
    for (const obligation of obligations) {
      const remaining = remainingAsOf(state, obligation.id, todayISO()) ?? 0;
      obligationsEl.append(el('li', {
        class: `row${obligation.archived ? ' row--muted' : ''}`,
      }, [
        el('div', { class: 'row__main' }, [
          el('span', { class: 'row__title', text: obligation.name }),
          el('span', {
            class: 'row__sub',
            text: `Платёж ${formatMoney(obligation.contractPayment, currency)} · ${obligation.paymentDay} числа`,
          }),
          obligation.archived ? el('span', { class: 'row__sub', text: 'В архиве' }) : null,
        ]),
        el('span', { class: 'row__amount', text: formatMoney(remaining, currency) }),
        el('div', { class: 'row__actions' }, [
          el('a', {
            class: 'icon-btn',
            href: `#/obligation/edit/${encodeURIComponent(obligation.id)}`,
            attrs: { 'aria-label': `Править обязательство «${obligation.name}»` },
          }, [
            icon(['M4 20h4l10-10-4-4L4 16v4Z', 'M13.5 6.5l4 4']),
          ]),
          obligation.archived ? null : el('a', {
            class: 'icon-btn',
            href: `#/obligation/correct/${encodeURIComponent(obligation.id)}`,
            attrs: { 'aria-label': `Корректировать остаток «${obligation.name}»` },
          }, [
            icon(['M12 5v14', 'M5 12h14']),
          ]),
          el('button', {
            class: 'icon-btn',
            type: 'button',
            dataset: {
              action: obligation.archived ? 'restore-obligation' : 'archive-obligation',
              id: obligation.id,
            },
            attrs: {
              'aria-label': obligation.archived
                ? `Вернуть обязательство «${obligation.name}» из архива`
                : `Архивировать обязательство «${obligation.name}»`,
            },
          }, [
            icon(obligation.archived
              ? ['M4 20h16', 'M6 20V9l6-5 6 5v11', 'M9 14l3-3 3 3', 'M12 11v6']
              : ['M3 7h18v14H3z', 'M3 11h18', 'M10 15h4']),
          ]),
          el('button', {
            class: 'icon-btn',
            type: 'button',
            dataset: { action: 'delete-obligation', id: obligation.id },
            attrs: { 'aria-label': `Удалить обязательство «${obligation.name}»` },
          }, [
            icon(['M4 7h16', 'M10 11v6', 'M14 11v6', 'M5 7l1 14h12l1-14', 'M9 7V4h6v3']),
          ]),
        ]),
      ]));
    }
  }

  function renderRecent(state, transactions, range) {
    clear(recentEl);
    recentTitleEl.textContent = `Операции за ${range.label.toLowerCase()}`;

    if (!transactions.length) {
      recentEl.append(el('li', {
        class: 'empty',
        text: `За ${range.label.toLowerCase()} операций нет. Нажмите «+», чтобы добавить.`,
      }));
      return;
    }

    for (const transaction of transactions) {
      recentEl.append(createTransactionRow(state, transaction));
    }
  }

  function renderPayments(state) {
    clear(paymentsEl);
    const payments = buildUpcomingPayments(state, { limit: 3 });

    if (!payments.length) {
      paymentsEl.append(el('li', {
        class: 'empty',
        text: 'Плановых платежей нет — добавьте их в календаре.',
      }));
      return;
    }

    for (const occurrence of payments) {
      const amount = paymentAmount(occurrence, state.settings.currency);
      paymentsEl.append(el('li', { class: 'row' }, [
        el('button', {
          class: 'row__main row__main--button',
          type: 'button',
          dataset: { action: 'open-payment', date: occurrence.date },
          attrs: {
            'aria-label': `Открыть календарь на ${formatDateShort(occurrence.date)}`,
          },
        }, [
          el('span', { class: 'row__title', text: paymentTitle(state, occurrence) }),
          el('span', {
            class: 'row__sub',
            text: `${formatDateShort(occurrence.date)} · ${PAYMENT_STATUS_LABELS[occurrence.status] || ''}`,
          }),
        ]),
        el('span', {
          class: `row__amount${amount.tone ? ` amount--${amount.tone}` : ''}`,
          text: amount.text,
        }),
      ]));
    }
  }

  function render() {
    if (!totalEl) return;

    const state = app.state;
    const { currency } = state.settings;
    const range = monthRange(month);
    const overview = buildDashboardOverview(state, range);

    totalEl.textContent = formatMoney(overview.total, currency);
    totalEl.classList.toggle('is-negative', overview.total < 0);

    incomeEl.textContent = formatMoney(overview.income, currency);
    expenseEl.textContent = formatMoney(overview.expense, currency);

    if (monthEl.textContent !== range.label) monthEl.textContent = range.label;
    currentMonthBtn.hidden = month === monthKey();

    renderAccounts(state);
    renderObligations(state);
    renderPayments(state);
    renderRecent(state, overview.transactions, range);
  }

  function setMonth(next) {
    month = isMonthKey(next) ? next : monthKey();
    render();
  }

  return {
    id: 'dashboard',
    title: 'Обзор',

    init(root) {
      totalEl = $('#dash-total', root);
      incomeEl = $('#dash-income', root);
      expenseEl = $('#dash-expense', root);
      monthEl = $('#dash-month', root);
      currentMonthBtn = $('#dash-current-month', root);
      accountsEl = $('#dash-accounts', root);
      obligationsEl = $('#dash-obligations', root);
      recentTitleEl = $('#dash-recent-title', root);
      recentEl = $('#dash-recent', root);
      allTransactionsLink = $('#dash-all-transactions', root);
      paymentsEl = $('#dash-payments', root);
      calendarLink = $('#dash-calendar', root);

      $('#dash-prev-month', root).addEventListener('click', () => {
        setMonth(shiftMonthKey(month, -1));
      });
      $('#dash-next-month', root).addEventListener('click', () => {
        setMonth(shiftMonthKey(month, 1));
      });
      currentMonthBtn.addEventListener('click', () => setMonth(monthKey()));

      allTransactionsLink.addEventListener('click', () => {
        app.transactions?.setMonth(month);
      });

      calendarLink.addEventListener('click', () => {
        app.calendar?.setMonth(month);
      });

      paymentsEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="open-payment"]');
        if (!button) return;
        app.calendar?.setSelectedDate(button.dataset.date);
        app.navigate('/calendar');
      });

      obligationsEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="add-obligation"]');
        if (button) {
          app.navigate('/obligation/add');
          return;
        }

        const deleteAction = event.target.closest('[data-action="delete-obligation"]');
        if (deleteAction) {
          const { id } = deleteAction.dataset;
          const refusal = obligationDeleteRefusal(app.state, id);
          if (refusal) {
            app.toast(refusal.message);
            return;
          }

          const obligation = app.state.obligations.find((item) => item.id === id);
          const rows = Array.from(obligationsEl.querySelectorAll('li.row'));
          const rowIndex = rows.indexOf(deleteAction.closest('li.row'));
          const confirmed = window.confirm(
            `Удалить «${obligation.name}» вместе с графиком и корректировками? Операции и счета не затрагиваются.`,
          );
          if (!confirmed) return;

          const result = app.actions.deleteObligationAggregate(id);
          if (!result.ok) {
            const currentRefusal = obligationDeleteRefusal(app.state, id);
            app.toast(currentRefusal?.message || saveFailureMessage(result.reason));
            return;
          }

          app.toast('Обязательство удалено');
          const remainingRows = Array.from(obligationsEl.querySelectorAll('li.row'));
          const focusRow = remainingRows[Math.min(rowIndex, remainingRows.length - 1)];
          const focusTarget = focusRow?.querySelector('.row__actions a, .row__actions button')
            || obligationsEl.querySelector('[data-action="add-obligation"]');
          focusTarget?.focus();
          return;
        }

        const action = event.target.closest(
          '[data-action="archive-obligation"], [data-action="restore-obligation"]',
        );
        if (!action) return;
        const { id } = action.dataset;
        const isRestore = action.dataset.action === 'restore-obligation';
        const refusal = isRestore
          ? obligationRestoreRefusal(app.state, id)
          : obligationArchiveRefusal(app.state, id);
        if (refusal) {
          app.toast(refusal.message);
          return;
        }

        const obligation = app.state.obligations.find((item) => item.id === id);
        const confirmed = isRestore
          ? window.confirm(`Вернуть «${obligation.name}» из архива? График начнётся с ближайшей даты после сегодня и сохранённой истории.`)
          : window.confirm(`Отправить «${obligation.name}» в архив? Будущие сохранённые вхождения удалятся, история на/до сегодня сохранится.`);
        if (!confirmed) return;

        const result = isRestore
          ? app.actions.restoreObligation(id)
          : app.actions.archiveObligation(id);
        if (!result.ok) {
          const currentRefusal = isRestore
            ? obligationRestoreRefusal(app.state, id)
            : obligationArchiveRefusal(app.state, id);
          app.toast(currentRefusal?.message || saveFailureMessage(result.reason));
          return;
        }

        app.toast(isRestore ? 'Обязательство возвращено из архива' : 'Обязательство отправлено в архив');
        // commit синхронно перерисовывает обзор, поэтому возвращаем фокус
        // на эквивалентное действие уже в новой строке.
        const nextAction = Array.from(obligationsEl.querySelectorAll('button[data-action]'))
          .find((item) => item.dataset.id === id);
        nextAction?.focus();
      });

      recentEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="delete-tx"]');
        if (!button) return;
        if (!window.confirm('Удалить операцию?')) return;

        const result = app.actions.deleteTransaction(button.dataset.id);
        if (!result.ok) {
          app.toast(saveFailureMessage(result.reason));
          return;
        }
        app.toast('Операция удалена');
      });
    },

    render,
    getMonth: () => month,
    setMonth,
  };
}
