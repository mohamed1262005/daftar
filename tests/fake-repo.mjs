/* In-memory repository with the same contract as js/repo.js.
   Used by the service-layer tests so the whole backend runs in Node. */
export function createFakeRepo(seed = {}) {
  const db = {
    customers: structuredClone(seed.customers || []),
    txns: structuredClone(seed.txns || []),
    settings: structuredClone(seed.settings || {})
  };
  const clone = (v) => structuredClone(v);

  return {
    db,
    async getSnapshot() {
      return {
        customers: clone(db.customers),
        txns: clone(db.txns),
        settings: clone(db.settings)
      };
    },
    async insertCustomer(customer) {
      const i = db.customers.findIndex((c) => c.id === customer.id);
      if (i === -1) db.customers.push(clone(customer));
      else db.customers[i] = clone(customer);
      return customer;
    },
    async insertTxn(txn) {
      const i = db.txns.findIndex((t) => t.id === txn.id);
      if (i === -1) db.txns.push(clone(txn));
      else db.txns[i] = clone(txn);
      return txn;
    },
    async deleteTxn(id) {
      const before = db.txns.length;
      db.txns = db.txns.filter((t) => t.id !== id);
      return before !== db.txns.length;
    },
    async deleteCustomer(id) {
      const before = db.txns.length;
      db.customers = db.customers.filter((c) => c.id !== id);
      db.txns = db.txns.filter((t) => t.customerId !== id);
      return before - db.txns.length;
    },
    async putSetting(key, value) {
      db.settings[key] = clone(value);
      return { key, value };
    },
    async replaceAll(snapshot) {
      db.customers = clone(snapshot.customers || []);
      db.txns = clone(snapshot.txns || []);
      db.settings = clone(snapshot.settings || {});
      return true;
    }
  };
}
