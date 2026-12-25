import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createFakeRepo } from './fake-repo.mjs';

const require = createRequire(import.meta.url);
require('../app/js/domain.js');
require('../app/js/cache.js');
require('../app/js/services.js');

const { Services, Cache, Domain } = globalThis;

function setup(seed = {}) {
  const repo = createFakeRepo(seed);
  const clock = { now: new Date('2026-12-26T10:00:00') };
  const svc = Services.create({
    repo,
    cache: Cache.create(),
    clock: () => new Date(clock.now)
  });
  const advance = (ms) => { clock.now = new Date(clock.now.getTime() + ms); };
  return { repo, svc, advance };
}

async function withCustomer(seed = {}) {
  const ctx = setup(seed);
  await ctx.svc.init();
  const { customer } = await ctx.svc.createCustomer({ name: 'أحمد عبد الله', phone: '01012345678' });
  return { ...ctx, customer };
}

test('init reports an empty, first-run ledger', async () => {
  const { svc } = setup();
  const state = await svc.init();
  assert.equal(state.customers.length, 0);
  assert.equal(state.firstRun, true);
  assert.equal(state.demo, false);
  assert.equal(state.summary.receivables, 0);
});

test('customers are created, deduplicated and can be forced', async () => {
  const { svc } = await withCustomer();
  assert.equal(svc.state().customers.length, 1);

  await assert.rejects(
    () => svc.createCustomer({ name: 'أحمد عبد الله' }),
    (err) => err.name === 'ConflictError' && err.code === 'duplicate_customer'
  );

  const forced = await svc.createCustomer({ name: 'أحمد عبد الله' }, { allowDuplicate: true });
  assert.ok(forced.customer.id);
  assert.equal(svc.state().customers.length, 2);
});

test('a cash sale lands in the day totals without touching a customer', async () => {
  const { svc } = setup();
  await svc.init();
  await svc.recordSale({ amount: '500' });
  const day = svc.dayStats();
  assert.equal(day.sales, 500);
  assert.equal(day.cash, 500);
  assert.equal(svc.state().summary.receivables, 0);
});

test('a credit sale needs a customer and shows up as a debt', async () => {
  const { svc, customer } = await withCustomer();
  await assert.rejects(
    () => svc.recordSale({ amount: '300', credit: true }),
    (err) => err.code === 'customer_required'
  );
  await svc.recordSale({ amount: '300', credit: true, customerId: customer.id });
  const view = svc.customerView(customer.id);
  assert.equal(view.balance, 300);
  assert.equal(view.txns.length, 1);
  assert.equal(svc.state().summary.receivables, 300);
  assert.equal(svc.dayStats().cash, 0, 'credit does not put cash in the box');
});

test('a payment reduces the debt, adds cash and warns on overpayment', async () => {
  const { svc, customer } = await withCustomer();
  await svc.recordSale({ amount: '300', credit: true, customerId: customer.id });

  const first = await svc.recordPayment({ amount: '100', customerId: customer.id });
  assert.equal(first.warning, '');
  assert.equal(svc.customerView(customer.id).balance, 200);
  assert.equal(svc.dayStats().cash, 100);

  const second = await svc.recordPayment({ amount: '250', customerId: customer.id });
  assert.ok(second.warning.length > 0);
  assert.equal(svc.customerView(customer.id).balance, -50);
});

test('the same write twice in a row is refused, then allowed later', async () => {
  const { svc, advance } = setup();
  await svc.init();
  await svc.recordSale({ amount: '75' });
  await assert.rejects(
    () => svc.recordSale({ amount: '75' }),
    (err) => err.code === 'duplicate_write'
  );
  advance(6000);
  await svc.recordSale({ amount: '75' });
  assert.equal(svc.state().txns.length, 2);
});

test('two writes fired together are serialised, not lost', async () => {
  const { svc } = setup();
  await svc.init();
  await Promise.all([
    svc.recordSale({ amount: '10' }),
    svc.recordSale({ amount: '20' }),
    svc.recordExpense({ amount: '5', category: 'بضاعة' })
  ]);
  assert.equal(svc.state().txns.length, 3);
  assert.equal(svc.dayStats().sales, 30);
  assert.equal(svc.dayStats().expenses, 5);
});

test('a customer with a balance cannot be deleted without force', async () => {
  const { svc, customer } = await withCustomer();
  await svc.recordSale({ amount: '120', credit: true, customerId: customer.id });

  await assert.rejects(
    () => svc.deleteCustomer(customer.id),
    (err) => err.code === 'customer_has_balance'
  );

  const result = await svc.deleteCustomer(customer.id, { force: true });
  assert.equal(result.removedTxns, 1);
  assert.equal(svc.state().customers.length, 0);
  assert.equal(svc.state().txns.length, 0);
});

test('unknown ids fail with a readable error instead of a crash', async () => {
  const { svc } = setup();
  await svc.init();
  await assert.rejects(() => svc.deleteTxn('nope'), Domain.NotFoundError);
  await assert.rejects(() => svc.deleteCustomer('nope'), Domain.NotFoundError);
  assert.equal(svc.customerView('nope'), null);
});

test('the ledger filter respects month, type and customer', async () => {
  const { svc, customer, advance } = await withCustomer();
  await svc.recordSale({ amount: '100', credit: true, customerId: customer.id, date: '2026-11-15' });
  advance(1000);
  await svc.recordSale({ amount: '200', credit: true, customerId: customer.id });
  advance(1000);
  await svc.recordExpense({ amount: '50', category: 'كهربا ومياه' });

  assert.equal(svc.ledger({ month: '2026-11' }).length, 1);
  assert.equal(svc.ledger({ type: 'expense' }).length, 1);
  assert.equal(svc.ledger({ customerId: customer.id }).length, 2);
  assert.equal(svc.ledger({ month: '2026-12', type: 'sale' }).length, 1);
});

test('derived state is cached and invalidated by every write', async () => {
  const { svc } = setup();
  await svc.init();
  const first = svc.state();
  const second = svc.state();
  assert.equal(first, second, 'same object while nothing changed');

  await svc.recordSale({ amount: '40' });
  const third = svc.state();
  assert.notEqual(first, third);
  assert.equal(third.counts.txns, 1);
  assert.ok(svc.cacheStats().hits > 0);
});

test('a broken row in storage is dropped, not shown or crashed on', async () => {
  const { svc } = setup({
    customers: [{ id: 'c1', name: 'أحمد', phone: '01012345678' }, { id: 'c2' }],
    txns: [
      { id: 't1', type: 'sale', credit: true, amount: 100, customerId: 'ghost', date: '2026-12-01' },
      { id: 't2', type: 'sale', credit: false, amount: -5, date: '2026-12-01' },
      { id: 't3', type: 'sale', credit: false, amount: 60, date: '2026-12-01' }
    ]
  });
  const state = await svc.init();
  assert.equal(state.customers.length, 1);
  assert.equal(state.txns.length, 1);
  assert.equal(state.dropped, 2);
});

test('export then import round-trips the ledger and clears demo mode', async () => {
  const { svc, customer } = await withCustomer();
  await svc.recordSale({ amount: '300', credit: true, customerId: customer.id });
  const backup = svc.exportBackup();
  assert.equal(backup.filename, 'daftar-backup-2026-12-26.json');
  const parsed = JSON.parse(backup.json);
  assert.equal(parsed.app, 'daftar');
  assert.equal(parsed.customers.length, 1);
  assert.equal(parsed.txns.length, 1);

  const other = setup();
  await other.svc.init();
  const result = await other.svc.importBackup(backup.json);
  assert.equal(result.customers, 1);
  assert.equal(result.txns, 1);
  assert.equal(other.svc.state().demo, false);
  assert.equal(other.svc.customerView(customer.id).balance, 300);
});

test('import rejects junk and reports what it skipped', async () => {
  const { svc } = setup();
  await svc.init();
  await assert.rejects(() => svc.importBackup('not json'), (err) => err.code === 'bad_file');
  await assert.rejects(() => svc.importBackup('{"hello":1}'), (err) => err.code === 'bad_file');
  await assert.rejects(
    () => svc.importBackup(JSON.stringify({ app: 'daftar', customers: [], txns: [] })),
    (err) => err.code === 'empty_file'
  );

  const mixed = JSON.stringify({
    app: 'daftar',
    shop: { name: 'محل', phone: '' },
    customers: [{ id: 'c1', name: 'أحمد' }],
    txns: [
      { id: 't1', type: 'sale', credit: true, amount: 100, customerId: 'c1', date: '2026-12-01' },
      { id: 't2', type: 'sale', credit: true, amount: 100, customerId: 'ghost', date: '2026-12-01' }
    ]
  });
  const result = await svc.importBackup(mixed);
  assert.equal(result.txns, 1);
  assert.equal(result.dropped, 1);
});

test('start clean empties the ledger but keeps the shop name', async () => {
  const { svc, customer } = await withCustomer();
  await svc.saveShop({ name: 'محل النور', phone: '01012345678' });
  await svc.recordSale({ amount: '90', credit: true, customerId: customer.id });
  await svc.startClean();
  const state = svc.state();
  assert.equal(state.customers.length, 0);
  assert.equal(state.txns.length, 0);
  assert.equal(state.shop.name, 'محل النور');
  assert.equal(state.demo, false);
});

test('shop settings are validated', async () => {
  const { svc } = setup();
  await svc.init();
  await assert.rejects(() => svc.saveShop({ name: 'x', phone: '123' }), (err) => err.code === 'bad_phone');
  const saved = await svc.saveShop({ name: '  محل   النور ', phone: '01012345678' });
  assert.equal(saved.shop.name, 'محل النور');
  assert.equal(svc.state().shop.phone, '01012345678');
});

test('subscribers hear about writes and external changes', async () => {
  const { svc } = setup();
  await svc.init();
  const events = [];
  const off = svc.subscribe((event) => events.push(event.type));
  await svc.recordSale({ amount: '30' });
  await svc.externalChange();
  off();
  await svc.recordSale({ amount: '40' });
  assert.deepEqual(events, ['txn.created', 'external.change']);
});
