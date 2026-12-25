/* ============================================================
   Daftar (دفتر) — views
   Pure functions: state in, HTML out. No storage, no side effects.
   Every string that comes from the database is escaped here.
   ============================================================ */
(function (global) {
  'use strict';

  var D = global.Domain;

  var ICONS = {
    home: '<path d="M4 10.5 12 3.5l8 7V21h-5.5v-6h-5v6H4z"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c0-3.2 2.5-5.8 5.5-5.8s5.5 2.6 5.5 5.8"/><path d="M16.5 5.4a3 3 0 0 1 0 5.2"/><path d="M18 20c0-2.2-.8-4-2.2-5.2"/>',
    book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17h14"/><path d="M9 8h6"/>',
    chart: '<path d="M4 20V11M10 20V5M16 20v-6M22 20H2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><circle cx="17" cy="14.5" r="1.2"/>',
    whatsapp: '<path d="M20.5 12a8.5 8.5 0 0 1-12.6 7.4L3.5 20.5l1.2-4.3A8.5 8.5 0 1 1 20.5 12z"/><path d="M9 9.6c0 3 2.4 5.4 5.4 5.4"/>',
    phone: '<path d="M6 3h3l2 5-2.2 1.4a11 11 0 0 0 5.8 5.8L16 13l5 2v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4 5.2A2 2 0 0 1 6 3z"/>',
    doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 12h6M10 16h6"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
    download: '<path d="M12 4v10"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/>',
    upload: '<path d="M12 20V9"/><path d="M8 12l4-4 4 4"/><path d="M5 5h14"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    check: '<path d="M5 13l4 4L19 7"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3.1-6.5 7-6.5s7 2.9 7 6.5"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    edit: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'
  };

  function icon(name, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function initial(name) {
    var text = D.normalizeName(name);
    return text ? text.charAt(0) : '؟';
  }

  function balanceTone(balance) {
    if (balance > 0) return 'due';
    if (balance < 0) return 'credit';
    return 'settled';
  }

  function balanceText(balance) {
    if (balance > 0) return 'عليه ' + D.formatEGP(balance);
    if (balance < 0) return 'له ' + D.formatEGP(-balance);
    return 'الحساب مسدد';
  }

  /* Arabic counts: 1, 2, 3-10 and 11+ each take a different word. */
  function plural(count, forms) {
    var n = Math.abs(Number(count) || 0);
    if (n === 1) return forms[0];
    if (n === 2) return forms[1];
    if (n >= 3 && n <= 10) return forms[2];
    return forms[3];
  }

  function debtorLabel(count) {
    var n = Math.abs(Number(count) || 0);
    if (n === 1) return 'عميل واحد عليه فلوس';
    if (n === 2) return 'عميلين عليهم فلوس';
    if (n >= 3 && n <= 10) return n + ' عملاء عليهم فلوس';
    return n + ' عميل عليهم فلوس';
  }

  function debtorsHeading(count) {
    var n = Math.abs(Number(count) || 0);
    if (n === 1) return 'فلوسك عند عميل واحد';
    if (n === 2) return 'فلوسك عند عميلين';
    if (n >= 3 && n <= 10) return 'فلوسك عند ' + n + ' عملاء';
    return 'فلوسك عند ' + n + ' عميل';
  }

  /* ---------- shared pieces ---------- */

  function emptyBlock(iconName, title, text, action) {
    return '<div class="empty">' +
      '<span class="empty-ico">' + icon(iconName) + '</span>' +
      '<h3>' + esc(title) + '</h3>' +
      '<p>' + esc(text) + '</p>' +
      (action || '') +
      '</div>';
  }

  function stat(label, value, hint, tone) {
    return '<div class="stat' + (tone ? ' ' + tone : '') + '">' +
      '<span class="stat-label">' + esc(label) + '</span>' +
      '<b class="stat-value">' + esc(value) + '</b>' +
      (hint ? '<span class="stat-hint">' + esc(hint) + '</span>' : '') +
      '</div>';
  }

  function txnRow(txn, customer, options) {
    var opts = options || {};
    var label = txn.type === 'expense' ? 'مصروف'
      : txn.type === 'payment' ? 'دفعة'
        : (txn.credit ? 'بيعة آجل' : 'بيعة كاش');
    var detail = [];
    if (customer) detail.push(customer.name);
    if (txn.category) detail.push(txn.category);
    if (txn.note) detail.push(txn.note);

    var sign = '';
    var tone = 'flat';
    if (txn.type === 'expense') { sign = '−'; tone = 'out'; }
    else if (txn.type === 'payment') { sign = '+'; tone = 'in'; }
    else if (txn.credit) { sign = ''; tone = 'due'; }
    else { sign = '+'; tone = 'in'; }

    var action = opts.deletable
      ? '<button class="row-del" data-act="delete-txn" data-id="' + esc(txn.id) + '" aria-label="حذف الحركة">' + icon('trash') + '</button>'
      : '';

    var rowIcon = txn.type === 'expense' ? 'minus'
      : txn.type === 'payment' ? 'wallet'
        : txn.credit ? 'receipt' : 'plus';

    return '<li class="row">' +
      '<span class="row-ico ' + tone + '">' + icon(rowIcon) + '</span>' +
      '<span class="row-main"><b>' + esc(label) + '</b>' +
      (detail.length ? '<small>' + esc(detail.join(' · ')) + '</small>' : '') + '</span>' +
      '<span class="row-side"><span class="amt ' + tone + '">' + sign + D.formatEGP(txn.amount) + '</span>' +
      (opts.showDate ? '<small>' + esc(D.relativeDay(txn.date)) + '</small>' : '') + '</span>' +
      action +
      '</li>';
  }

  function customerRow(customer, balance) {
    return '<li class="row row-link" data-act="open-customer" data-id="' + esc(customer.id) + '">' +
      '<span class="avatar">' + esc(initial(customer.name)) + '</span>' +
      '<span class="row-main"><b>' + esc(customer.name) + '</b>' +
      (customer.phone ? '<small>' + esc(customer.phone) + '</small>' : '<small class="muted">بدون رقم</small>') + '</span>' +
      '<span class="row-side"><span class="badge ' + balanceTone(balance) + '">' + esc(balanceText(balance)) + '</span></span>' +
      '</li>';
  }

  function monthNav(month, actPrefix) {
    return '<div class="month-nav">' +
      '<button class="icon-btn" data-act="' + actPrefix + '-next" aria-label="الشهر اللي بعده">' + icon('back') + '</button>' +
      '<span>' + esc(D.monthLabel(month)) + '</span>' +
      '<button class="icon-btn" data-act="' + actPrefix + '-prev" aria-label="الشهر اللي فات">' + icon('right') + '</button>' +
      '</div>';
  }

  /* ---------- screens ---------- */

  function home(model) {
    var state = model.state;
    var day = model.day;
    var month = model.month;
    var debtors = model.debtors;
    var customerById = {};
    state.customers.forEach(function (c) { customerById[c.id] = c; });

    var hero = '<section class="card hero">' +
      '<div class="hero-head"><span>الخزنة</span><span class="pill">' + esc(D.formatDate(D.todayISO())) + '</span></div>' +
      '<div class="hero-amount">' + esc(D.formatMoney(model.cashOnHand)) + '<small>ج.م</small></div>' +
      '<div class="hero-today">حركة النهاردة <b class="' + (day.cash < 0 ? 'out' : 'in') + '">' +
      (day.cash < 0 ? '−' : '+') + esc(D.formatMoney(Math.abs(day.cash))) + ' ج.م</b></div>' +
      '<div class="hero-split">' +
      '<div><span>مبيعات كاش</span><b>' + esc(D.formatMoney(day.cashSales)) + '</b></div>' +
      '<div><span>تحصيل ديون</span><b>' + esc(D.formatMoney(day.payments)) + '</b></div>' +
      '<div><span>مصروفات</span><b>' + esc(D.formatMoney(day.expenses)) + '</b></div>' +
      '</div></section>';

    var quick = '<div class="quick">' +
      '<button class="quick-btn" data-act="open-sale"><span class="quick-ico in">' + icon('plus') + '</span><span>بيعة</span></button>' +
      '<button class="quick-btn" data-act="open-expense"><span class="quick-ico out">' + icon('minus') + '</span><span>مصروف</span></button>' +
      '<button class="quick-btn" data-act="open-payment"><span class="quick-ico due">' + icon('wallet') + '</span><span>دفعة</span></button>' +
      '<button class="quick-btn" data-act="new-customer"><span class="quick-ico">' + icon('user') + '</span><span>عميل</span></button>' +
      '</div>';

    var overview = '<div class="grid-2">' +
      stat('اللي ليك عند الناس', D.formatEGP(state.summary.receivables), debtorLabel(debtors.length), 'due') +
      stat('مبيعات ' + D.monthLabel(month.month), D.formatEGP(month.totals.sales), 'منها آجل ' + D.formatEGP(month.totals.credit)) +
      '</div>';

    var debtorsBlock = '';
    if (debtors.length) {
      debtorsBlock = '<section class="card list-card">' +
        '<div class="card-head"><h2>' + esc(debtorsHeading(debtors.length)) + '</h2>' +
        '<button class="link" data-act="tab" data-tab="customers">الكل</button></div>' +
        '<ul class="rows">' + debtors.slice(0, 3).map(function (row) {
          var link = D.waLink(row.customer.phone, D.reminderText(state.shop.name, row.customer, row.balance));
          return '<li class="row">' +
            '<span class="avatar">' + esc(initial(row.customer.name)) + '</span>' +
            '<span class="row-main row-link" data-act="open-customer" data-id="' + esc(row.customer.id) + '"><b>' + esc(row.customer.name) + '</b>' +
            '<small>عليه ' + esc(D.formatEGP(row.balance)) + '</small></span>' +
            '<a class="chip-btn" href="' + esc(link) + '" target="_blank" rel="noopener">' + icon('whatsapp') + 'تذكير</a>' +
            '</li>';
        }).join('') + '</ul></section>';
    }

    var recent = '<section class="card list-card">' +
      '<div class="card-head"><h2>آخر الحركات</h2>' +
      '<button class="link" data-act="tab" data-tab="ledger">الكل</button></div>' +
      (model.recent.length
        ? '<ul class="rows">' + model.recent.map(function (txn) {
          return txnRow(txn, txn.customerId ? customerById[txn.customerId] : null, { showDate: true });
        }).join('') + '</ul>'
        : emptyBlock('book', 'لسه مفيش حركات', 'أول ما تسجل بيعة أو مصروف هتلاقيه هنا.')) +
      '</section>';

    return hero + overview + quick + debtorsBlock + recent;
  }

  function customers(model) {
    var list = model.list;
    var head = '<div class="search-box">' + icon('search') +
      '<input id="customerSearch" type="search" inputmode="search" placeholder="دوّر بالاسم أو الموبايل" value="' + esc(model.term) + '" autocomplete="off">' +
      '</div>' +
      '<div class="list-head"><h2>العملاء</h2><span class="count">' + list.length + '</span>' +
      '<button class="link" data-act="new-customer">+ عميل جديد</button></div>';

    if (!list.length) {
      return head + (model.term
        ? emptyBlock('search', 'مفيش نتايج', 'مفيش عميل بالاسم أو الرقم ده. جرب كلمة تانية.')
        : emptyBlock('users', 'لسه مفيش عملاء', 'أضيف أول عميل عشان تسجل اللي عليه وتعرف تطلبه منه إمتى.', '<button class="btn btn-primary" data-act="new-customer">أضيف عميل</button>'));
    }

    return head + '<ul class="rows card">' + list.map(function (customer) {
      return customerRow(customer, model.balances[customer.id] || 0);
    }).join('') + '</ul>';
  }

  function customerDetail(model) {
    var customer = model.customer;
    var balance = model.balance;
    var tone = balanceTone(balance);
    var waText = balance > 0 ? D.reminderText(model.shopName, customer, balance) : 'أهلاً ' + customer.name + '،';

    var head = '<div class="subhead">' +
      '<button class="icon-btn" data-act="back" aria-label="رجوع">' + icon('right') + '</button>' +
      '<div class="subhead-title"><h2>' + esc(customer.name) + '</h2>' +
      (customer.phone ? '<span>' + esc(customer.phone) + '</span>' : '<span class="muted">بدون رقم</span>') + '</div>' +
      '<button class="icon-btn" data-act="edit-customer" data-id="' + esc(customer.id) + '" aria-label="تعديل بيانات العميل">' + icon('edit') + '</button>' +
      '</div>';

    var card = '<section class="card balance-card ' + tone + '">' +
      '<span>' + (balance > 0 ? 'عليه' : balance < 0 ? 'ليه' : 'الحساب') + '</span>' +
      '<b>' + esc(D.formatEGP(Math.abs(balance))) + '</b>' +
      '<small>' + (customer.note ? esc(customer.note) : 'آخر حركة ' + (model.txns.length ? esc(D.relativeDay(model.txns[0].date)) : '—')) + '</small>' +
      '</section>';

    var actions = '<div class="actions">' +
      '<button class="btn btn-ghost" data-act="open-sale" data-id="' + esc(customer.id) + '">' + icon('plus') + 'آجل</button>' +
      '<button class="btn btn-primary" data-act="open-payment" data-id="' + esc(customer.id) + '">' + icon('wallet') + 'دفعة</button>' +
      '<a class="btn btn-ghost" href="' + esc(D.waLink(customer.phone, waText)) + '" target="_blank" rel="noopener">' + icon('whatsapp') + 'واتساب</a>' +
      '</div>' +
      '<div class="actions actions-2">' +
      '<button class="btn btn-line" data-act="statement" data-id="' + esc(customer.id) + '">' + icon('doc') + 'كشف حساب</button>' +
      (customer.phone ? '<a class="btn btn-line" href="tel:' + esc(customer.phone) + '">' + icon('phone') + 'اتصال</a>' : '') +
      '</div>';

    var list = model.txns.length
      ? '<ul class="rows card">' + model.txns.map(function (txn) {
        return txnRow(txn, null, { deletable: true, showDate: true });
      }).join('') + '</ul>'
      : emptyBlock('book', 'مفيش حركات على العميل', 'أول ما تسجل عليه آجل أو دفعة هتظهر هنا بالترتيب.');

    return head + card + actions + '<div class="list-head"><h2>الحركات</h2><span class="count">' + model.txns.length + '</span></div>' + list;
  }

  function ledger(model) {
    var head = monthNav(model.month, 'ledger') +
      '<div class="chips">' +
      ['all', 'sale', 'payment', 'expense'].map(function (type) {
        var label = { all: 'الكل', sale: 'مبيعات', payment: 'تحصيل', expense: 'مصروفات' }[type];
        return '<button class="chip' + (model.type === type ? ' is-on' : '') + '" data-act="ledger-type" data-type="' + type + '">' + label + '</button>';
      }).join('') + '</div>';

    if (!model.rows.length) {
      return head + emptyBlock('book', 'مفيش حركات هنا', 'الشهر ده مفيهوش حركات من النوع اللي اخترته.');
    }

    var customerById = {};
    model.customers.forEach(function (c) { customerById[c.id] = c; });

    var groups = [];
    model.rows.forEach(function (txn) {
      var group = groups[groups.length - 1];
      if (!group || group.date !== txn.date) {
        group = { date: txn.date, rows: [], total: 0 };
        groups.push(group);
      }
      group.rows.push(txn);
      if (txn.type === 'sale' && !txn.credit) group.total += txn.amount;
      if (txn.type === 'payment') group.total += txn.amount;
      if (txn.type === 'expense') group.total -= txn.amount;
    });

    return head + groups.map(function (group) {
      return '<section class="day-group">' +
        '<div class="day-head"><span>' + esc(D.relativeDay(group.date)) + '</span>' +
        '<b class="' + (group.total < 0 ? 'out' : 'in') + '">' + (group.total < 0 ? '−' : '+') + esc(D.formatMoney(Math.abs(group.total))) + ' ج.م</b></div>' +
        '<ul class="rows card">' + group.rows.map(function (txn) {
          return txnRow(txn, txn.customerId ? customerById[txn.customerId] : null, { deletable: true });
        }).join('') + '</ul></section>';
    }).join('');
  }

  function reports(model) {
    var totals = model.month.totals;
    var month = model.month.month;

    var stats = '<div class="grid-2">' +
      stat('مبيعات الشهر', D.formatEGP(totals.sales), 'كاش ' + D.formatEGP(totals.cashSales)) +
      stat('مصروفات الشهر', D.formatEGP(totals.expenses), plural(totals.count, ['حركة واحدة', 'حركتين', totals.count + ' حركات', totals.count + ' حركة'])) +
      stat('صافي الخزنة من الشهر', D.formatEGP(totals.cash), 'كاش + تحصيل − مصروفات', totals.cash < 0 ? 'due' : '') +
      stat('تحصيل ديون', D.formatEGP(totals.payments), 'اللي ليك ' + D.formatEGP(model.state.summary.receivables), 'due') +
      '</div>';

    var chartBlock = '<section class="card">' +
      '<div class="card-head"><h2>المبيعات يوم بيوم</h2><span class="legend"><i class="dot sales"></i>مبيعات<i class="dot exp"></i>مصروفات</span></div>' +
      chart(model.month.daily) +
      '</section>';

    var expensesBlock = '';
    if (model.month.expenses.length) {
      var maxExpense = model.month.expenses[0].total;
      expensesBlock = '<section class="card">' +
        '<div class="card-head"><h2>المصروفات رايحة فين</h2></div>' +
        model.month.expenses.map(function (row) {
          var width = Math.max(4, Math.round((row.total / maxExpense) * 100));
          return '<div class="bar-row"><span>' + esc(row.category) + '</span>' +
            '<span class="bar-track"><i style="width:' + width + '%"></i></span>' +
            '<b>' + esc(D.formatMoney(row.total)) + '</b></div>';
        }).join('') + '</section>';
    }

    var debtorsBlock = '';
    if (model.debtors.length) {
      debtorsBlock = '<section class="card">' +
        '<div class="card-head"><h2>أكبر حسابات عليهم فلوس</h2></div>' +
        '<ul class="rows">' + model.debtors.map(function (row) {
          return '<li class="row row-link" data-act="open-customer" data-id="' + esc(row.customer.id) + '">' +
            '<span class="avatar">' + esc(initial(row.customer.name)) + '</span>' +
            '<span class="row-main"><b>' + esc(row.customer.name) + '</b></span>' +
            '<span class="row-side"><span class="amt due">' + esc(D.formatEGP(row.balance)) + '</span></span></li>';
        }).join('') + '</ul></section>';
    }

    var tools = '<section class="card">' +
      '<div class="card-head"><h2>بياناتك</h2></div>' +
      '<p class="hint">البيانات محفوظة على الموبايل اللي بتفتح منه الدفتر. خد نسخة احتياطية كل فترة، وخصوصاً قبل ما تغيّر الموبايل.</p>' +
      '<div class="actions actions-2">' +
      '<button class="btn btn-line" data-act="backup-export">' + icon('download') + 'نسخة احتياطية</button>' +
      '<button class="btn btn-line" data-act="backup-import">' + icon('upload') + 'استرجاع نسخة</button>' +
      '</div>' +
      '<div class="actions actions-2">' +
      '<button class="btn btn-line" data-act="edit-shop">' + icon('gear') + 'بيانات المحل</button>' +
      '<button class="btn btn-line danger" data-act="start-clean">' + icon('trash') + 'ابدأ من جديد</button>' +
      '</div>' +
      '</section>';

    return monthNav(month, 'reports') + stats + chartBlock + expensesBlock + debtorsBlock + tools;
  }

  function chart(daily) {
    var max = 0;
    daily.forEach(function (day) {
      max = Math.max(max, day.cash + day.credit, day.expenses);
    });
    if (!max) {
      return '<div class="chart-empty">مفيش حركات في الشهر ده.</div>';
    }
    return '<div class="chart">' + daily.map(function (day) {
      var salesHeight = Math.round(((day.cash + day.credit) / max) * 100);
      var expenseHeight = Math.round((day.expenses / max) * 100);
      var label = D.formatDateShort(day.date);
      return '<div class="chart-col">' +
        '<div class="chart-bars" title="' + esc(label + ': مبيعات ' + D.formatEGP(day.cash + day.credit) + ' — مصروفات ' + D.formatEGP(day.expenses)) + '">' +
        '<i class="bar sales" style="height:' + Math.max(salesHeight, day.cash + day.credit > 0 ? 3 : 0) + '%"></i>' +
        '<i class="bar exp" style="height:' + Math.max(expenseHeight, day.expenses > 0 ? 3 : 0) + '%"></i>' +
        '</div>' +
        '<span class="chart-x">' + (day.day % 5 === 0 || day.day === 1 ? day.day : '') + '</span>' +
        '</div>';
    }).join('') + '</div>';
  }

  function tabbar(active) {
    var tabs = [
      { id: 'home', label: 'الرئيسية', icon: 'home' },
      { id: 'customers', label: 'العملاء', icon: 'users' },
      { id: 'ledger', label: 'الحركة', icon: 'book' },
      { id: 'reports', label: 'التقارير', icon: 'chart' }
    ];
    return tabs.map(function (tab) {
      return '<button class="tab' + (active === tab.id ? ' is-on' : '') + '" data-act="tab" data-tab="' + tab.id + '">' +
        icon(tab.icon) + '<span>' + tab.label + '</span></button>';
    }).join('');
  }

  function loading() {
    return '<div class="skeleton">' +
      '<div class="sk-card"></div><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div>' +
      '</div>';
  }

  function errorScreen(message, retryLabel) {
    return '<div class="empty">' +
      '<span class="empty-ico danger">' + icon('alert') + '</span>' +
      '<h3>حصلت مشكلة</h3>' +
      '<p>' + esc(message) + '</p>' +
      '<button class="btn btn-primary" data-act="retry">' + esc(retryLabel || 'حاول تاني') + '</button>' +
      '</div>';
  }

  global.Views = {
    icon: icon,
    esc: esc,
    emptyBlock: emptyBlock,
    balanceTone: balanceTone,
    balanceText: balanceText,
    home: home,
    customers: customers,
    customerDetail: customerDetail,
    ledger: ledger,
    reports: reports,
    tabbar: tabbar,
    loading: loading,
    errorScreen: errorScreen
  };
})(typeof window !== 'undefined' ? window : globalThis);
