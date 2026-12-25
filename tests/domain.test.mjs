import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Domain = require('../app/js/domain.js');

test('parseAmount accepts grouped, decimal and Arabic-Indic digits', () => {
  assert.equal(Domain.parseAmount('1,250.5'), 1250.5);
  assert.equal(Domain.parseAmount('١٢٥٠'), 1250);
  assert.equal(Domain.parseAmount(' 300 '), 300);
  assert.ok(Number.isNaN(Domain.parseAmount('')));
  assert.ok(Number.isNaN(Domain.parseAmount('12a')));
});

test('formatEGP trims trailing zeros and groups thousands', () => {
  assert.equal(Domain.formatEGP(200), '200 ج.م');
  assert.equal(Domain.formatEGP(1234.5), '1,234.5 ج.م');
  assert.equal(Domain.formatEGP(0.25), '0.25 ج.م');
  assert.equal(Domain.formatEGP(-50), '-50 ج.م');
});

test('monthRange handles month lengths and leap years', () => {
  assert.equal(Domain.monthRange('2026-02').days, 28);
  assert.equal(Domain.monthRange('2028-02').days, 29);
  assert.equal(Domain.monthRange('2026-12').to, '2026-12-31');
  assert.throws(() => Domain.monthRange('2026-13'), Domain.ValidationError);
});

test('dates reject impossible and future days', () => {
  assert.equal(Domain.parseISO('2026-02-30'), null);
  assert.equal(Domain.isValidDate('2026-02-30'), false);
  assert.equal(Domain.isValidDate(Domain.todayISO()), true);
  assert.equal(Domain.isValidDate(Domain.addDays(Domain.todayISO(), 5)), false);
});

test('validateCustomer trims, requires a name and checks the phone', () => {
  const clean = Domain.validateCustomer({ name: '  أحمد   عبد الله ', phone: '01012345678' });
  assert.equal(clean.name, 'أحمد عبد الله');
  assert.throws(() => Domain.validateCustomer({ name: '   ' }), (err) => err.code === 'name_required');
  assert.throws(() => Domain.validateCustomer({ name: 'x', phone: '123' }), (err) => err.code === 'bad_phone');
});

test('findDuplicate matches on phone or on the same name', () => {
  const customers = [{ id: 'c1', name: 'أحمد', phone: '01012345678' }];
  assert.equal(Domain.findDuplicate(customers, { name: 'أحمد' }).id, 'c1');
  assert.equal(Domain.findDuplicate(customers, { name: 'محمود', phone: '01012345678' }).id, 'c1');
  assert.equal(Domain.findDuplicate(customers, { name: 'أحمد' }, 'c1'), null);
});

test('validateTxn enforces the rules that protect the ledger', () => {
  const ctx = { customerIds: ['c1'] };
  assert.throws(() => Domain.validateTxn({ type: 'sale', amount: '0' }, ctx), (e) => e.code === 'bad_amount');
  assert.throws(() => Domain.validateTxn({ type: 'sale', amount: '10', credit: true }, ctx), (e) => e.code === 'customer_required');
  assert.throws(() => Domain.validateTxn({ type: 'payment', amount: '10' }, ctx), (e) => e.code === 'customer_required');
  assert.throws(() => Domain.validateTxn({ type: 'sale', amount: '10', credit: true, customerId: 'zz' }, ctx), Domain.NotFoundError);
  assert.throws(() => Domain.validateTxn({ type: 'expense', amount: '10', category: 'سفر' }, ctx), (e) => e.code === 'bad_category');
  const cash = Domain.validateTxn({ type: 'sale', amount: '10', credit: false }, ctx);
  assert.equal(cash.credit, false);
  assert.equal(cash.customerId, null);
});

test('balances, receivables and top debtors stay consistent', () => {
  const customers = [{ id: 'c1', name: 'أحمد' }, { id: 'c2', name: 'محمود' }, { id: 'c3', name: 'سامح' }];
  const txns = [
    { type: 'sale', credit: true, amount: 300, customerId: 'c1', date: '2026-12-01' },
    { type: 'payment', amount: 100, customerId: 'c1', date: '2026-12-05' },
    { type: 'sale', credit: true, amount: 50, customerId: 'c2', date: '2026-12-06' },
    { type: 'sale', credit: true, amount: 40, customerId: 'c3', date: '2026-12-06' },
    { type: 'payment', amount: 40, customerId: 'c3', date: '2026-12-07' }
  ];
  const summary = Domain.summarize(txns, customers);
  assert.equal(summary.balances.c1, 200);
  assert.equal(summary.balances.c3, 0);
  assert.equal(summary.receivables, 250);
  const top = Domain.topDebtors(customers, summary.balances, 5);
  assert.deepEqual(top.map((row) => row.customer.id), ['c1', 'c2']);
});

test('totals separate cash from credit and net the cash box', () => {
  const txns = [
    { type: 'sale', credit: false, amount: 500, date: '2026-12-26' },
    { type: 'sale', credit: true, amount: 300, customerId: 'c1', date: '2026-12-26' },
    { type: 'payment', amount: 200, customerId: 'c1', date: '2026-12-26' },
    { type: 'expense', amount: 150, category: 'بضاعة', date: '2026-12-26' },
    { type: 'sale', credit: false, amount: 999, date: '2026-11-30' }
  ];
  const totals = Domain.totalsInRange(txns, '2026-12-01', '2026-12-31');
  assert.equal(totals.sales, 800);
  assert.equal(totals.cashSales, 500);
  assert.equal(totals.credit, 300);
  assert.equal(totals.payments, 200);
  assert.equal(totals.expenses, 150);
  assert.equal(totals.cash, 550);
  assert.equal(totals.count, 4);
});

test('daily series covers every day of the month', () => {
  const rows = Domain.dailySeries([{ type: 'sale', credit: false, amount: 100, date: '2026-12-03' }], '2026-12');
  assert.equal(rows.length, 31);
  assert.equal(rows[2].cash, 100);
  assert.equal(rows[0].cash, 0);
});

test('expenses by category are grouped and sorted', () => {
  const rows = Domain.expensesByCategory([
    { type: 'expense', amount: 100, category: 'بضاعة', date: '2026-12-01' },
    { type: 'expense', amount: 300, category: 'بضاعة', date: '2026-12-02' },
    { type: 'expense', amount: 250, category: 'إيجار', date: '2026-12-03' }
  ], '2026-12-01', '2026-12-31');
  assert.deepEqual(rows, [{ category: 'بضاعة', total: 400 }, { category: 'إيجار', total: 250 }]);
});

test('reminder and statement texts carry the numbers the owner would send', () => {
  const customer = { id: 'c1', name: 'أحمد' };
  const reminder = Domain.reminderText('محل النور', customer, 250);
  assert.ok(reminder.includes('أحمد'));
  assert.ok(reminder.includes('250 ج.م'));
  const statement = Domain.statementText('محل النور', customer, [
    { type: 'sale', credit: true, amount: 300, date: '2026-12-01', note: '' },
    { type: 'payment', amount: 50, date: '2026-12-02', note: 'دفعة' }
  ], 250);
  assert.ok(statement.includes('الإجمالي المطلوب: 250 ج.م'));
  assert.ok(statement.includes('دفعة'));
});

test('waLink turns a local mobile number into an international link', () => {
  assert.equal(Domain.waLink('01012345678', 'hi'), 'https://wa.me/201012345678?text=hi');
  assert.equal(Domain.waLink('', 'hi'), 'https://wa.me/?text=hi');
});

test('searchCustomers matches name or phone and sorts by balance', () => {
  const customers = [
    { id: 'c1', name: 'أحمد عبد الله', phone: '01011111111' },
    { id: 'c2', name: 'محمود سيد', phone: '01022222222' }
  ];
  const balances = { c1: 100, c2: 500 };
  assert.deepEqual(Domain.searchCustomers(customers, balances, '').map((c) => c.id), ['c2', 'c1']);
  assert.deepEqual(Domain.searchCustomers(customers, balances, 'محمود').map((c) => c.id), ['c2']);
  assert.deepEqual(Domain.searchCustomers(customers, balances, '1111').map((c) => c.id), ['c1']);
});
