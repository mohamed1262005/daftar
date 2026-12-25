/* ============================================================
   Daftar (دفتر) — service layer (the app's "backend")
   Use cases live here: validation, business rules, duplicate and
   concurrency guards, cache invalidation and change events.
   Dependencies are injected so the whole layer runs in Node tests
   against an in-memory repository.
   ============================================================ */
(function (global) {
  'use strict';

  var Domain = global.Domain;

  function create(deps) {
    if (!deps || !deps.repo) throw new Error('services: repo is required');

    var repo = deps.repo;
    var cache = deps.cache || global.Cache.create();
    var clock = deps.clock || function () { return new Date(); };

    var snap = null;
    var listeners = [];
    var writeQueue = Promise.resolve();
    var recentWrites = [];
    var DUPLICATE_WINDOW_MS = 5000;

    /* ---------- internals ---------- */

    function now() { return clock(); }
    function today() { return Domain.toISO(now()); }

    function newId(prefix) {
      var cryptoObj = global.crypto;
      var rand;
      if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
        rand = cryptoObj.randomUUID().replace(/-/g, '').slice(0, 20);
      } else {
        rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      }
      return (prefix || 'x') + '_' + rand;
    }

    function ensureReady() {
      if (!snap) {
        throw new Domain.AppError('not_ready', 'الدفتر لسه بيتحمّل. استنى ثانية وجرب تاني.');
      }
    }

    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (err) { /* a broken listener must not break a write */ }
      });
    }

    function subscribe(fn) {
      listeners.push(fn);
      return function () {
        listeners = listeners.filter(function (item) { return item !== fn; });
      };
    }

    function customerIds() {
      return snap.customers.map(function (c) { return c.id; });
    }

    function findCustomer(id) {
      for (var i = 0; i < snap.customers.length; i++) {
        if (snap.customers[i].id === id) return snap.customers[i];
      }
      return null;
    }

    /* Rejects a second identical write inside the duplicate window. */
    function assertNotDuplicate(signature) {
      var time = now().getTime();
      recentWrites = recentWrites.filter(function (row) { return time - row.at < DUPLICATE_WINDOW_MS; });
      var seen = recentWrites.some(function (row) { return row.signature === signature; });
      if (seen) {
        throw new Domain.ValidationError('duplicate_write', 'الحركة دي اتسجلت حالاً. لو عايز تسجلها تاني، استنى ثانية.');
      }
      recentWrites.push({ signature: signature, at: time });
    }

    /* Writes run one at a time: no interleaved read-modify-write. */
    function write(fn) {
      var run = writeQueue.then(fn);
      writeQueue = run.then(function () {}, function () {});
      return run;
    }

    function cleanCustomer(row) {
      return {
        id: String(row.id),
        name: Domain.normalizeName(row.name),
        phone: Domain.normalizePhone(row.phone),
        note: Domain.normalizeName(row.note),
        createdAt: row.createdAt || now().toISOString()
      };
    }

    function cleanTxn(row, customerSet) {
      var type = row.type;
      if (['sale', 'expense', 'payment'].indexOf(type) === -1) return null;
      var amount = Domain.round2(row.amount);
      if (!(amount > 0) || amount > Domain.MAX_AMOUNT) return null;
      var date = String(row.date || '');
      if (!Domain.parseISO(date)) return null;
      var customerId = row.customerId || null;
      if (Domain.needsCustomer(type, row.credit) && (!customerId || !customerSet[customerId])) return null;
      return {
        id: String(row.id),
        type: type,
        amount: amount,
        credit: type === 'sale' ? !!row.credit : false,
        customerId: type === 'expense' ? null : customerId,
        category: type === 'expense' ? (Domain.EXPENSE_CATEGORIES.indexOf(row.category) !== -1 ? row.category : 'تانية') : '',
        note: Domain.normalizeName(row.note),
        date: date,
        createdAt: row.createdAt || now().toISOString()
      };
    }

    /* Drops malformed or orphaned rows instead of letting them crash a screen. */
    function normalizeSnapshot(raw) {
      var customers = [];
      var seen = {};
      (raw.customers || []).forEach(function (row) {
        if (!row || !row.id || !Domain.normalizeName(row.name)) return;
        var id = String(row.id);
        if (seen[id]) return;
        seen[id] = true;
        customers.push(cleanCustomer(row));
      });

      var dropped = 0;
      var txns = [];
      (raw.txns || []).forEach(function (row) {
        if (!row || !row.id) { dropped++; return; }
        var clean = cleanTxn(row, seen);
        if (!clean) { dropped++; return; }
        txns.push(clean);
      });

      var settings = raw.settings || {};
      var shop = settings.shop && typeof settings.shop === 'object'
        ? { name: Domain.normalizeName(settings.shop.name), phone: Domain.normalizePhone(settings.shop.phone) }
        : { name: '', phone: '' };

      return {
        customers: customers,
        txns: txns,
        settings: {
          shop: shop,
          meta: settings.meta && typeof settings.meta === 'object' ? settings.meta : null
        },
        dropped: dropped
      };
    }

    function refresh() {
      return repo.getSnapshot().then(function (raw) {
        snap = normalizeSnapshot(raw);
        return snap;
      });
    }

    function commit(event) {
      cache.bump();
      emit(event);
    }

    /* ---------- reads ---------- */

    function init() {
      return refresh().then(function () { return state(); });
    }

    function state() {
      ensureReady();
      return cache.memo('state', function () {
        var summary = Domain.summarize(snap.txns, snap.customers);
        return {
          shop: snap.settings.shop,
          demo: !!(snap.settings.meta && snap.settings.meta.demo),
          firstRun: !snap.settings.meta,
          customers: snap.customers,
          txns: snap.txns,
          summary: summary,
          dropped: snap.dropped,
          counts: { customers: snap.customers.length, txns: snap.txns.length }
        };
      });
    }

    function dayStats(date) {
      ensureReady();
      var day = date || today();
      return cache.memo('day:' + day, function () {
        return Domain.totalsInRange(snap.txns, day, day);
      });
    }

    function monthStats(month) {
      ensureReady();
      var key = month || Domain.monthKey(now());
      return cache.memo('month:' + key, function () {
        var range = Domain.monthRange(key);
        return {
          month: key,
          range: range,
          totals: Domain.totalsInRange(snap.txns, range.from, range.to),
          daily: Domain.dailySeries(snap.txns, key),
          expenses: Domain.expensesByCategory(snap.txns, range.from, range.to)
        };
      });
    }

    function customerView(id) {
      ensureReady();
      return cache.memo('customer:' + id, function () {
        var customer = findCustomer(id);
        if (!customer) return null;
        var txns = snap.txns
          .filter(function (t) { return t.customerId === id; })
          .sort(Domain.sortNewest);
        return { customer: customer, txns: txns, balance: Domain.balanceOf(snap.txns, id) };
      });
    }

    function searchCustomers(term) {
      ensureReady();
      var summary = state().summary;
      return Domain.searchCustomers(snap.customers, summary.balances, term);
    }

    function debtors(limit) {
      ensureReady();
      return Domain.topDebtors(snap.customers, state().summary.balances, limit || 5);
    }

    function ledger(options) {
      ensureReady();
      var opts = options || {};
      return cache.memo('ledger:' + (opts.month || 'all') + ':' + (opts.type || 'all') + ':' + (opts.customerId || 'all'), function () {
        var rows = snap.txns;
        if (opts.month) {
          var range = Domain.monthRange(opts.month);
          rows = rows.filter(function (t) { return t.date >= range.from && t.date <= range.to; });
        }
        if (opts.type && opts.type !== 'all') {
          rows = rows.filter(function (t) { return t.type === opts.type; });
        }
        if (opts.customerId) {
          rows = rows.filter(function (t) { return t.customerId === opts.customerId; });
        }
        return rows.slice().sort(Domain.sortNewest);
      });
    }

    /* ---------- customer use cases ---------- */

    function createCustomer(input, options) {
      var opts = options || {};
      return write(function () {
        ensureReady();
        var clean = Domain.validateCustomer(input);
        var duplicate = Domain.findDuplicate(snap.customers, clean, null);
        if (duplicate && !opts.allowDuplicate) {
          throw new Domain.ConflictError(
            'duplicate_customer',
            'في عميل بنفس الاسم أو الرقم: ' + duplicate.name + '. لو ده عميل تاني فعلاً، أكد الإضافة.',
            { customerId: duplicate.id, name: duplicate.name }
          );
        }
        var customer = {
          id: newId('c'),
          name: clean.name,
          phone: clean.phone,
          note: clean.note,
          createdAt: now().toISOString()
        };
        return repo.insertCustomer(customer)
          .then(refresh)
          .then(function () {
            commit({ type: 'customer.created', customer: customer });
            return { customer: customer };
          });
      });
    }

    function updateCustomer(id, input) {
      return write(function () {
        ensureReady();
        var existing = findCustomer(id);
        if (!existing) throw new Domain.NotFoundError();
        var clean = Domain.validateCustomer(input);
        var duplicate = Domain.findDuplicate(snap.customers, clean, id);
        if (duplicate) {
          throw new Domain.ConflictError('duplicate_customer', 'في عميل تاني بنفس الاسم: ' + duplicate.name + '.');
        }
        var updated = {
          id: existing.id,
          name: clean.name,
          phone: clean.phone,
          note: clean.note,
          createdAt: existing.createdAt
        };
        return repo.insertCustomer(updated)
          .then(refresh)
          .then(function () {
            commit({ type: 'customer.updated', customer: updated });
            return { customer: updated };
          });
      });
    }

    function deleteCustomer(id, options) {
      var opts = options || {};
      return write(function () {
        ensureReady();
        var existing = findCustomer(id);
        if (!existing) throw new Domain.NotFoundError();
        var balance = Domain.balanceOf(snap.txns, id);
        if (balance !== 0 && !opts.force) {
          throw new Domain.ConflictError(
            'customer_has_balance',
            'حساب ' + existing.name + ' مش مسدد (' + Domain.formatEGP(Math.abs(balance)) + (balance > 0 ? ' عليه' : ' له') + '). سدده أو احذف حركاته الأول.',
            { balance: balance }
          );
        }
        return repo.deleteCustomer(id).then(function (removed) {
          return refresh().then(function () {
            commit({ type: 'customer.deleted', customerId: id, removedTxns: removed });
            return { removedTxns: removed || 0 };
          });
        });
      });
    }

    /* ---------- transaction use cases ---------- */

    function recordSale(input) {
      return write(function () {
        ensureReady();
        var clean = Domain.validateTxn({
          type: 'sale',
          amount: input.amount,
          credit: input.credit,
          customerId: input.customerId,
          note: input.note,
          date: input.date
        }, { customerIds: customerIds() });

        assertNotDuplicate(['sale', clean.amount, clean.credit ? clean.customerId : 'cash', clean.date].join('|'));

        var txn = {
          id: newId('t'),
          type: 'sale',
          amount: clean.amount,
          credit: clean.credit,
          customerId: clean.customerId,
          category: '',
          note: clean.note,
          date: clean.date,
          createdAt: now().toISOString()
        };
        return repo.insertTxn(txn)
          .then(refresh)
          .then(function () {
            commit({ type: 'txn.created', txn: txn });
            return { txn: txn, warning: '' };
          });
      });
    }

    function recordPayment(input) {
      return write(function () {
        ensureReady();
        var clean = Domain.validateTxn({
          type: 'payment',
          amount: input.amount,
          customerId: input.customerId,
          note: input.note,
          date: input.date
        }, { customerIds: customerIds() });

        assertNotDuplicate(['payment', clean.amount, clean.customerId, clean.date].join('|'));

        var balanceBefore = Domain.balanceOf(snap.txns, clean.customerId);
        var txn = {
          id: newId('t'),
          type: 'payment',
          amount: clean.amount,
          credit: false,
          customerId: clean.customerId,
          category: '',
          note: clean.note,
          date: clean.date,
          createdAt: now().toISOString()
        };
        return repo.insertTxn(txn)
          .then(refresh)
          .then(function () {
            commit({ type: 'txn.created', txn: txn });
            return { txn: txn, warning: Domain.paymentWarning(clean.amount, balanceBefore) };
          });
      });
    }

    function recordExpense(input) {
      return write(function () {
        ensureReady();
        var clean = Domain.validateTxn({
          type: 'expense',
          amount: input.amount,
          category: input.category,
          note: input.note,
          date: input.date
        });

        assertNotDuplicate(['expense', clean.amount, clean.category, clean.date].join('|'));

        var txn = {
          id: newId('t'),
          type: 'expense',
          amount: clean.amount,
          credit: false,
          customerId: null,
          category: clean.category,
          note: clean.note,
          date: clean.date,
          createdAt: now().toISOString()
        };
        return repo.insertTxn(txn)
          .then(refresh)
          .then(function () {
            commit({ type: 'txn.created', txn: txn });
            return { txn: txn, warning: '' };
          });
      });
    }

    function deleteTxn(id) {
      return write(function () {
        ensureReady();
        var existing = null;
        for (var i = 0; i < snap.txns.length; i++) {
          if (snap.txns[i].id === id) { existing = snap.txns[i]; break; }
        }
        if (!existing) throw new Domain.NotFoundError('الحركة دي مش موجودة. يمكن اتحذفت من جهاز تاني.');
        return repo.deleteTxn(id)
          .then(refresh)
          .then(function () {
            commit({ type: 'txn.deleted', txn: existing });
            return { txn: existing };
          });
      });
    }

    /* ---------- settings, backup, demo ---------- */

    function saveShop(input) {
      return write(function () {
        ensureReady();
        var name = Domain.normalizeName(input && input.name);
        var phone = Domain.normalizePhone(input && input.phone);
        if (name.length > Domain.MAX_NAME) throw new Domain.ValidationError('name_too_long', 'اسم المحل طويل أوي.');
        if (!Domain.isValidPhone(phone)) throw new Domain.ValidationError('bad_phone', 'رقم الموبايل مش صح.');
        var shop = { name: name, phone: phone };
        return repo.putSetting('shop', shop)
          .then(refresh)
          .then(function () {
            commit({ type: 'shop.updated', shop: shop });
            return { shop: shop };
          });
      });
    }

    function exportBackup() {
      ensureReady();
      var payload = {
        app: 'daftar',
        schema: 1,
        exportedAt: now().toISOString(),
        shop: snap.settings.shop,
        customers: snap.customers,
        txns: snap.txns
      };
      repo.putSetting('meta', Object.assign({}, snap.settings.meta || {}, { lastBackupAt: now().toISOString() }))
        .then(refresh)
        .catch(function () {});
      return {
        filename: 'daftar-backup-' + today() + '.json',
        json: JSON.stringify(payload, null, 2),
        counts: { customers: snap.customers.length, txns: snap.txns.length }
      };
    }

    function importBackup(text) {
      return write(function () {
        ensureReady();
        var parsed;
        try {
          parsed = JSON.parse(text);
        } catch (err) {
          throw new Domain.ValidationError('bad_file', 'الملف مش مقروء. اتأكد إنه ملف نسخة احتياطية من دفتر.');
        }
        var data = parsed && parsed.app === 'daftar' ? parsed : (parsed && parsed.data ? parsed.data : parsed);
        if (!data || !Array.isArray(data.customers) || !Array.isArray(data.txns)) {
          throw new Domain.ValidationError('bad_file', 'الملف ده مش نسخة احتياطية من دفتر.');
        }
        var incoming = normalizeSnapshot({
          customers: data.customers,
          txns: data.txns,
          settings: {
            shop: data.shop || (data.settings && data.settings.shop) || { name: '', phone: '' },
            meta: { demo: false, importedAt: now().toISOString() }
          }
        });
        if (!incoming.customers.length && !incoming.txns.length) {
          throw new Domain.ValidationError('empty_file', 'الملف مفيهوش عملاء ولا حركات.');
        }
        return repo.replaceAll(incoming)
          .then(refresh)
          .then(function () {
            commit({ type: 'data.imported', customers: incoming.customers.length, txns: incoming.txns.length });
            return {
              customers: incoming.customers.length,
              txns: incoming.txns.length,
              dropped: incoming.dropped
            };
          });
      });
    }

    /* Replaces the ledger with a demo data set (or with nothing). */
    function replaceData(dataset, meta) {
      return write(function () {
        ensureReady();
        var incoming = normalizeSnapshot({
          customers: dataset.customers || [],
          txns: dataset.txns || [],
          settings: {
            shop: dataset.shop || snap.settings.shop,
            meta: meta || { demo: false, createdAt: now().toISOString() }
          }
        });
        return repo.replaceAll(incoming)
          .then(refresh)
          .then(function () {
            commit({ type: 'data.replaced', customers: incoming.customers.length, txns: incoming.txns.length });
            return { customers: incoming.customers.length, txns: incoming.txns.length };
          });
      });
    }

    function startClean() {
      return replaceData({ customers: [], txns: [], shop: snap ? snap.settings.shop : { name: '', phone: '' } }, {
        demo: false,
        createdAt: (snap && snap.settings.meta && snap.settings.meta.createdAt) || now().toISOString(),
        clearedAt: now().toISOString()
      });
    }

    /* Another tab wrote something: drop the cache and re-read. */
    function externalChange() {
      cache.bump();
      return refresh().then(function () { emit({ type: 'external.change' }); return state(); });
    }

    return {
      init: init,
      subscribe: subscribe,
      state: state,
      dayStats: dayStats,
      monthStats: monthStats,
      customerView: customerView,
      searchCustomers: searchCustomers,
      debtors: debtors,
      ledger: ledger,
      createCustomer: createCustomer,
      updateCustomer: updateCustomer,
      deleteCustomer: deleteCustomer,
      recordSale: recordSale,
      recordPayment: recordPayment,
      recordExpense: recordExpense,
      deleteTxn: deleteTxn,
      saveShop: saveShop,
      exportBackup: exportBackup,
      importBackup: importBackup,
      replaceData: replaceData,
      startClean: startClean,
      externalChange: externalChange,
      cacheStats: function () { return cache.stats(); },
      today: today
    };
  }

  global.Services = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
