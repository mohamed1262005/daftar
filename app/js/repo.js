/* ============================================================
   Daftar (دفتر) — repository
   Every storage read and write the app performs, in one place.
   The service layer never touches IndexedDB directly, so this file
   is the only thing that would change if data moved to a server.
   ============================================================ */
(function (global) {
  'use strict';

  var DB = global.DB;
  var S = DB.STORE;

  function getSnapshot() {
    return Promise.all([
      DB.getAll(S.CUSTOMERS),
      DB.getAll(S.TXNS),
      DB.getAll(S.SETTINGS)
    ]).then(function (rows) {
      var settings = {};
      (rows[2] || []).forEach(function (row) { settings[row.key] = row.value; });
      return { customers: rows[0] || [], txns: rows[1] || [], settings: settings };
    });
  }

  function insertCustomer(customer) { return DB.put(S.CUSTOMERS, customer); }

  function insertTxn(txn) { return DB.put(S.TXNS, txn); }

  function deleteTxn(id) { return DB.remove(S.TXNS, id); }

  function deleteCustomer(id) { return DB.removeCustomerCascade(id); }

  function putSetting(key, value) { return DB.put(S.SETTINGS, { key: key, value: value }); }

  /* Replaces the whole data set in a single transaction (import / demo seed). */
  function replaceAll(snapshot) {
    return DB.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var names = [S.CUSTOMERS, S.TXNS, S.SETTINGS];
        var t;
        try {
          t = db.transaction(names, 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        names.forEach(function (name) { t.objectStore(name).clear(); });
        (snapshot.customers || []).forEach(function (c) { t.objectStore(S.CUSTOMERS).put(c); });
        (snapshot.txns || []).forEach(function (x) { t.objectStore(S.TXNS).put(x); });
        Object.keys(snapshot.settings || {}).forEach(function (key) {
          t.objectStore(S.SETTINGS).put({ key: key, value: snapshot.settings[key] });
        });
        t.oncomplete = function () { resolve(true); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('تم إلغاء العملية')); };
      });
    });
  }

  global.Repo = {
    getSnapshot: getSnapshot,
    insertCustomer: insertCustomer,
    insertTxn: insertTxn,
    deleteTxn: deleteTxn,
    deleteCustomer: deleteCustomer,
    putSetting: putSetting,
    replaceAll: replaceAll
  };
})(typeof window !== 'undefined' ? window : globalThis);
