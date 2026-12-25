/* ============================================================
   Daftar (دفتر) — demo data set
   A believable stretch of trading for a small shop, so the app can
   be tried before it holds anyone's real money. Every record here
   is generated sample data and the app keeps a banner on screen
   until the owner clears it.
   ============================================================ */
(function (global) {
  'use strict';

  var D = global.Domain;

  /* Deterministic pseudo-random so the demo looks the same on every load. */
  function rng(seed) {
    var state = seed;
    return function () {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  }

  function build(options) {
    var opts = options || {};
    var random = rng(20261226);
    var today = opts.today || D.todayISO();
    var days = opts.days || 45;

    function between(min, max, step) {
      var unit = step || 1;
      return Math.max(unit, Math.round((min + random() * (max - min)) / unit) * unit);
    }
    function some(list) { return list[Math.floor(random() * list.length)]; }

    var people = [
      { name: 'أحمد عبد الله', phone: '01000000001' },
      { name: 'محمود سيد', phone: '01000000002' },
      { name: 'أم يوسف', phone: '01000000003' },
      { name: 'حسن فتحي', phone: '01000000004' },
      { name: 'كريمة محمد', phone: '01000000005' },
      { name: 'سامح رجب', phone: '01000000006' }
    ];

    var customers = people.map(function (person, index) {
      return {
        id: 'demo_c' + (index + 1),
        name: person.name,
        phone: person.phone,
        note: '',
        createdAt: new Date(D.addDays(today, -days) + 'T09:00:00').toISOString()
      };
    });

    var txns = [];
    var counter = 0;

    function add(entry) {
      counter++;
      var hour = 9 + (counter % 10);
      txns.push({
        id: 'demo_t' + counter,
        type: entry.type,
        amount: D.round2(entry.amount),
        date: entry.date,
        credit: !!entry.credit,
        customerId: entry.customerId || null,
        category: entry.category || '',
        note: entry.note || '',
        createdAt: new Date(entry.date + 'T' + String(hour).padStart(2, '0') + ':' + String((counter * 7) % 60).padStart(2, '0') + ':00').toISOString()
      });
    }

    for (var offset = days; offset >= 0; offset--) {
      var date = D.addDays(today, -offset);
      var dayOfMonth = Number(date.slice(8, 10));

      /* cash sales at the till */
      var tillCount = between(1, 2, 1);
      for (var i = 0; i < tillCount; i++) {
        add({ type: 'sale', amount: between(130, 700, 5), date: date });
      }

      /* regulars buying on account */
      if (offset % 2 === 0) {
        add({ type: 'sale', amount: between(90, 380, 5), date: date, credit: true, customerId: some(customers).id });
      }

      /* collecting old debts */
      if (offset % 4 === 1) {
        add({ type: 'payment', amount: between(80, 300, 10), date: date, customerId: some(customers).id, note: 'دفعة' });
      }

      /* restocking and running costs */
      if (offset % 4 === 0) add({ type: 'expense', amount: between(500, 1300, 50), date: date, category: 'بضاعة' });
      if (dayOfMonth === 1) add({ type: 'expense', amount: 2500, date: date, category: 'إيجار' });
      if (dayOfMonth === 1 || dayOfMonth === 15) add({ type: 'expense', amount: 1200, date: date, category: 'مرتبات' });
      if (dayOfMonth === 5) add({ type: 'expense', amount: between(210, 380, 10), date: date, category: 'كهربا ومياه' });
      if (offset % 5 === 2) add({ type: 'expense', amount: between(25, 70, 5), date: date, category: 'مواصلات' });
    }

    return {
      shop: { name: 'محل النور', phone: '' },
      customers: customers,
      txns: txns
    };
  }

  global.DemoData = { build: build };
})(typeof window !== 'undefined' ? window : globalThis);
