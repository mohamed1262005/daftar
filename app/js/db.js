/* ============================================================
   Daftar (دفتر) — storage layer
   IndexedDB schema, migrations and a tiny transaction helper.
   No business rules live here: only reads and writes.
   ============================================================ */
(function (global) {
  'use strict';

  var DB_NAME = 'daftar';
  var DB_VERSION = 1;

  var STORE = {
    CUSTOMERS: 'customers',
    TXNS: 'transactions',
    SETTINGS: 'settings'
  };

  /* Schema migrations run in order; index i upgrades version i -> i+1. */
  var MIGRATIONS = [
    function v1(db) {
      var customers = db.createObjectStore(STORE.CUSTOMERS, { keyPath: 'id' });
      customers.createIndex('by_name', 'name');
      customers.createIndex('by_phone', 'phone');
      customers.createIndex('by_created', 'createdAt');

      var txns = db.createObjectStore(STORE.TXNS, { keyPath: 'id' });
      txns.createIndex('by_customer', 'customerId');
      txns.createIndex('by_date', 'date');
      txns.createIndex('by_customer_date', ['customerId', 'date']);
      txns.createIndex('by_type_date', ['type', 'date']);

      db.createObjectStore(STORE.SETTINGS, { keyPath: 'key' });
    }
  ];

  var handle = null;

  function open() {
    if (handle) return Promise.resolve(handle);
    return new Promise(function (resolve, reject) {
      var request = global.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function (event) {
        var db = request.result;
        for (var version = event.oldVersion; version < DB_VERSION; version++) {
          if (MIGRATIONS[version]) MIGRATIONS[version](db);
        }
      };
      request.onsuccess = function () {
        handle = request.result;
        handle.onversionchange = function () { handle.close(); handle = null; };
        resolve(handle);
      };
      request.onerror = function () { reject(request.error); };
      request.onblocked = function () {
        reject(new Error('التطبيق مفتوح في نافذة تانية. اقفل النوافذ التانية وحاول تاني.'));
      };
    });
  }

  /*
   * Runs fn(store) inside one transaction and resolves when the transaction
   * commits. fn must attach onsuccess handlers that write into a box object
   * because request results are only readable after commit.
   */
  function withStore(name, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t;
        try {
          t = db.transaction(name, mode);
        } catch (err) {
          reject(err);
          return;
        }
        var box = { value: undefined };
        t.oncomplete = function () { resolve(box.value); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('تم إلغاء العملية')); };
        try {
          fn(t.objectStore(name), box);
        } catch (err) {
          try { t.abort(); } catch (e) {}
          reject(err);
        }
      });
    });
  }

  /* Reads every record of a store, or of one index. */
  function getAll(name, indexName, range) {
    return withStore(name, 'readonly', function (store, box) {
      var source = indexName ? store.index(indexName) : store;
      var request = range ? source.getAll(range) : source.getAll();
      request.onsuccess = function () { box.value = request.result || []; };
    });
  }

  function get(name, key) {
    return withStore(name, 'readonly', function (store, box) {
      var request = store.get(key);
      request.onsuccess = function () { box.value = request.result || null; };
    });
  }

  function put(name, value) {
    return withStore(name, 'readwrite', function (store, box) {
      store.put(value);
      box.value = value;
    });
  }

  /* Writes several records of the same store in one transaction. */
  function putMany(name, values) {
    return withStore(name, 'readwrite', function (store, box) {
      values.forEach(function (value) { store.put(value); });
      box.value = values.length;
    });
  }

  function remove(name, key) {
    return withStore(name, 'readwrite', function (store, box) {
      store.delete(key);
      box.value = true;
    });
  }

  /* Deletes a customer and every transaction that points at them, atomically. */
  function removeCustomerCascade(customerId) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t;
        try {
          t = db.transaction([STORE.CUSTOMERS, STORE.TXNS], 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        var removed = 0;
        t.objectStore(STORE.CUSTOMERS).delete(customerId);
        var cursor = t.objectStore(STORE.TXNS).index('by_customer').openKeyCursor(IDBKeyRange.only(customerId));
        cursor.onsuccess = function () {
          var row = cursor.result;
          if (!row) return;
          t.objectStore(STORE.TXNS).delete(row.primaryKey);
          removed++;
          row.continue();
        };
        t.oncomplete = function () { resolve(removed); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('تم إلغاء العملية')); };
      });
    });
  }

  /* Empties every store. Used by "start clean" and by demo resets. */
  function clearAll() {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var names = [STORE.CUSTOMERS, STORE.TXNS, STORE.SETTINGS];
        var t = db.transaction(names, 'readwrite');
        names.forEach(function (name) { t.objectStore(name).clear(); });
        t.oncomplete = function () { resolve(true); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('تم إلغاء العملية')); };
      });
    });
  }

  global.DB = {
    STORE: STORE,
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    open: open,
    withStore: withStore,
    getAll: getAll,
    get: get,
    put: put,
    putMany: putMany,
    remove: remove,
    removeCustomerCascade: removeCustomerCascade,
    clearAll: clearAll
  };
})(typeof window !== 'undefined' ? window : globalThis);
