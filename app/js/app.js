/* ============================================================
   Daftar (دفتر) — controller
   Boots the app, routes between screens, opens the bottom sheets,
   turns service errors into Arabic messages and keeps several open
   tabs in step. No data rules live here.
   ============================================================ */
(function (global) {
  'use strict';

  var D = global.Domain;
  var V = global.Views;

  var services = null;
  var booted = false;
  var searchFocus = false;
  var view = {
    tab: 'home',
    customerId: null,
    term: '',
    month: D.monthKey(new Date()),
    ledgerType: 'all'
  };
  var el = {};

  function byId(id) { return document.getElementById(id); }

  /* ---------- boot ---------- */

  function boot() {
    el.topbar = byId('topbar');
    el.screen = byId('screen');
    el.tabbar = byId('tabbar');
    el.demoNote = byId('demoNote');
    el.sheetWrap = byId('sheetWrap');
    el.sheet = byId('sheet');
    el.toast = byId('toast');

    el.screen.innerHTML = V.loading();

    services = global.Services.create({
      repo: global.Repo,
      cache: global.Cache.create()
    });

    bindEvents();

    services.init()
      .then(seedOnFirstRun)
      .then(function () {
        booted = true;
        render();
        listenForOtherTabs();
        registerServiceWorker();
      })
      .catch(function (error) {
        booted = false;
        el.screen.innerHTML = V.errorScreen(
          (error && error.message) || 'مش قادرين نفتح الدفتر على المتصفح ده.',
          'حدّث الصفحة'
        );
        el.tabbar.innerHTML = '';
      });
  }

  /* The very first open seeds a labelled demo ledger so nothing looks broken. */
  function seedOnFirstRun() {
    var state = services.state();
    if (!state.firstRun) return null;
    /* Real data with a missing settings row must never be replaced by demo data. */
    if (state.counts.customers > 0 || state.counts.txns > 0) return null;
    var now = new Date().toISOString();
    return services.replaceData(global.DemoData.build(), { demo: true, createdAt: now, seededAt: now });
  }

  /* ---------- render ---------- */

  function cashOnHand(state) {
    return D.totalsInRange(state.txns, '2000-01-01', '2999-12-31').cash;
  }

  function render() {
    if (!booted) return;
    var state = services.state();
    var html = '';

    if (view.tab === 'customers' && view.customerId) {
      var detail = services.customerView(view.customerId);
      if (!detail) {
        view.customerId = null;
        html = V.customers({ list: services.searchCustomers(view.term), term: view.term, balances: state.summary.balances });
      } else {
        html = V.customerDetail({
          customer: detail.customer,
          balance: detail.balance,
          txns: detail.txns,
          shopName: state.shop.name
        });
      }
    } else if (view.tab === 'customers') {
      html = V.customers({
        list: services.searchCustomers(view.term),
        term: view.term,
        balances: state.summary.balances
      });
    } else if (view.tab === 'ledger') {
      html = V.ledger({
        month: view.month,
        type: view.ledgerType,
        rows: services.ledger({ month: view.month, type: view.ledgerType }),
        customers: state.customers
      });
    } else if (view.tab === 'reports') {
      html = V.reports({
        state: state,
        month: services.monthStats(view.month),
        debtors: services.debtors(5)
      });
    } else {
      html = V.home({
        state: state,
        day: services.dayStats(),
        month: services.monthStats(view.month),
        debtors: services.debtors(5),
        recent: services.ledger({}).slice(0, 5),
        cashOnHand: cashOnHand(state)
      });
    }

    el.screen.innerHTML = html;
    el.tabbar.innerHTML = V.tabbar(view.tab);
    renderTopbar(state);
    renderDemoNote(state);
    restoreSearchFocus();
  }

  function renderTopbar(state) {
    el.topbar.innerHTML =
      '<div class="brand"><span class="brand-mark">' + V.icon('book') + '</span>' +
      '<span class="brand-text"><b>دفتر</b><small>' + V.esc(state.shop.name || 'سجل ديونك ومبيعاتك') + '</small></span></div>' +
      '<button class="icon-btn" data-act="edit-shop" aria-label="بيانات المحل">' + V.icon('gear') + '</button>';
  }

  function renderDemoNote(state) {
    if (!state.demo) {
      el.demoNote.hidden = true;
      el.demoNote.innerHTML = '';
      return;
    }
    el.demoNote.hidden = false;
    el.demoNote.innerHTML = '<span>' + V.icon('alert') + 'دي بيانات تجريبية للعرض، مش بيانات محلك.</span>' +
      '<button class="link" data-act="start-clean">امسحها وابدأ</button>';
  }

  function restoreSearchFocus() {
    if (!searchFocus) return;
    var input = byId('customerSearch');
    if (!input) return;
    input.focus();
    var end = input.value.length;
    try { input.setSelectionRange(end, end); } catch (error) { /* older mobile browsers */ }
  }

  /* ---------- sheets ---------- */

  function openSheet(html) {
    el.sheet.innerHTML = html;
    el.sheetWrap.hidden = false;
    document.body.classList.add('sheet-open');
    var focusable = el.sheet.querySelector('input, select, textarea, button');
    if (focusable) setTimeout(function () { focusable.focus(); }, 80);
  }

  function closeSheet() {
    el.sheetWrap.hidden = true;
    el.sheet.innerHTML = '';
    document.body.classList.remove('sheet-open');
  }

  function bindForm(id, handler) {
    var form = byId(id);
    if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var submit = form.querySelector('[type=submit]');
      if (submit) submit.disabled = true;
      Promise.resolve()
        .then(function () { return handler(form); })
        .catch(function (error) {
          if (submit) submit.disabled = false;
          showError(error);
        });
    });
  }

  function formData(form) {
    var data = {};
    new FormData(form).forEach(function (value, key) { data[key] = value; });
    return data;
  }

  function customerOptions(customers, selectedId) {
    return customers.map(function (customer) {
      return '<option value="' + V.esc(customer.id) + '"' + (customer.id === selectedId ? ' selected' : '') + '>' +
        V.esc(customer.name) + '</option>';
    }).join('');
  }

  function openSaleSheet(customerId) {
    var state = services.state();
    var customers = state.customers.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
    var startCredit = Boolean(customerId);

    openSheet(
      '<div class="sheet-head"><h2>بيعة جديدة</h2><button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<form id="form-sale" novalidate>' +
      '<label class="field"><span>المبلغ</span>' +
      '<input name="amount" inputmode="decimal" placeholder="0" autocomplete="off" required></label>' +
      '<div class="seg" role="group">' +
      '<button type="button" class="seg-btn' + (startCredit ? '' : ' is-on') + '" data-pay="cash">كاش</button>' +
      '<button type="button" class="seg-btn' + (startCredit ? ' is-on' : '') + '" data-pay="credit">آجل على عميل</button>' +
      '</div>' +
      '<input type="hidden" name="credit" value="' + (startCredit ? '1' : '0') + '">' +
      '<div class="credit-only"' + (startCredit ? '' : ' hidden') + '>' +
      (customers.length
        ? '<label class="field"><span>العميل</span><select name="customerId">' + customerOptions(customers, customerId) + '</select></label>'
        : '<p class="hint">مفيش عملاء لسه. أضيف عميل الأول عشان تسجل عليه آجل.</p>') +
      '</div>' +
      '<label class="field"><span>ملاحظة (اختياري)</span><input name="note" maxlength="160" autocomplete="off"></label>' +
      '<button class="btn btn-primary btn-block" type="submit">سجّل البيعة</button>' +
      '</form>'
    );

    var form = byId('form-sale');
    var creditInput = form.querySelector('[name=credit]');
    var creditBox = form.querySelector('.credit-only');
    el.sheet.querySelectorAll('[data-pay]').forEach(function (button) {
      button.addEventListener('click', function () {
        var credit = button.getAttribute('data-pay') === 'credit';
        creditInput.value = credit ? '1' : '0';
        creditBox.hidden = !credit;
        el.sheet.querySelectorAll('[data-pay]').forEach(function (other) {
          other.classList.toggle('is-on', other === button);
        });
      });
    });

    bindForm('form-sale', function (form) {
      var data = formData(form);
      return services.recordSale({
        amount: data.amount,
        credit: data.credit === '1',
        customerId: data.customerId,
        note: data.note
      }).then(function (result) {
        closeSheet();
        toast('تم تسجيل البيعة — ' + D.formatEGP(result.txn.amount));
        render();
        window.scrollTo(0, 0);
      });
    });
  }

  function openPaymentSheet(customerId) {
    var state = services.state();
    var customers = state.customers.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
    if (!customers.length) {
      toast('أضيف عميل الأول عشان تسجل دفعة.', 'error');
      openCustomerSheet(null);
      return;
    }
    var selected = customerId || customers[0].id;
    var balance = D.balanceOf(state.txns, selected);

    openSheet(
      '<div class="sheet-head"><h2>دفعة من عميل</h2><button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<form id="form-payment" novalidate>' +
      '<label class="field"><span>العميل</span><select name="customerId">' + customerOptions(customers, selected) + '</select></label>' +
      '<p class="hint" id="paymentHint">' + (balance > 0 ? 'عليه ' + V.esc(D.formatEGP(balance)) : 'الحساب مسدد') + '</p>' +
      '<label class="field"><span>المبلغ</span>' +
      '<input name="amount" inputmode="decimal" placeholder="0" autocomplete="off" required></label>' +
      '<label class="field"><span>ملاحظة (اختياري)</span><input name="note" maxlength="160" autocomplete="off"></label>' +
      '<button class="btn btn-primary btn-block" type="submit">سجّل الدفعة</button>' +
      '</form>'
    );

    var form = byId('form-payment');
    var hint = byId('paymentHint');
    form.querySelector('[name=customerId]').addEventListener('change', function (event) {
      var current = D.balanceOf(services.state().txns, event.target.value);
      hint.textContent = current > 0 ? 'عليه ' + D.formatEGP(current) : 'الحساب مسدد';
    });

    bindForm('form-payment', function (form) {
      var data = formData(form);
      return services.recordPayment({
        amount: data.amount,
        customerId: data.customerId,
        note: data.note
      }).then(function (result) {
        closeSheet();
        toast(result.warning || ('تم تسجيل الدفعة — ' + D.formatEGP(result.txn.amount)), result.warning ? 'warn' : 'ok');
        render();
        window.scrollTo(0, 0);
      });
    });
  }

  function openExpenseSheet() {
    openSheet(
      '<div class="sheet-head"><h2>مصروف جديد</h2><button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<form id="form-expense" novalidate>' +
      '<label class="field"><span>المبلغ</span>' +
      '<input name="amount" inputmode="decimal" placeholder="0" autocomplete="off" required></label>' +
      '<div class="field"><span>نوع المصروف</span><div class="chips chips-wrap">' +
      D.EXPENSE_CATEGORIES.map(function (category, index) {
        return '<button type="button" class="chip' + (index === 0 ? ' is-on' : '') + '" data-cat="' + V.esc(category) + '">' + V.esc(category) + '</button>';
      }).join('') + '</div></div>' +
      '<input type="hidden" name="category" value="' + V.esc(D.EXPENSE_CATEGORIES[0]) + '">' +
      '<label class="field"><span>ملاحظة (اختياري)</span><input name="note" maxlength="160" autocomplete="off"></label>' +
      '<button class="btn btn-primary btn-block" type="submit">سجّل المصروف</button>' +
      '</form>'
    );

    var form = byId('form-expense');
    var categoryInput = form.querySelector('[name=category]');
    el.sheet.querySelectorAll('[data-cat]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        categoryInput.value = chip.getAttribute('data-cat');
        el.sheet.querySelectorAll('[data-cat]').forEach(function (other) {
          other.classList.toggle('is-on', other === chip);
        });
      });
    });

    bindForm('form-expense', function (form) {
      var data = formData(form);
      return services.recordExpense({
        amount: data.amount,
        category: data.category,
        note: data.note
      }).then(function (result) {
        closeSheet();
        toast('تم تسجيل المصروف — ' + D.formatEGP(result.txn.amount));
        render();
        window.scrollTo(0, 0);
      });
    });
  }

  function openCustomerSheet(customerId, options) {
    var opts = options || {};
    var existing = customerId ? services.customerView(customerId) : null;
    if (customerId && !existing) {
      toast('العميل ده مش موجود.', 'error');
      return;
    }
    var customer = existing ? existing.customer : { name: '', phone: '', note: '' };

    openSheet(
      '<div class="sheet-head"><h2>' + (existing ? 'تعديل عميل' : 'عميل جديد') + '</h2>' +
      '<button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<form id="form-customer" novalidate>' +
      '<label class="field"><span>الاسم</span>' +
      '<input name="name" value="' + V.esc(customer.name) + '" maxlength="60" autocomplete="off" required></label>' +
      '<label class="field"><span>الموبايل (اختياري)</span>' +
      '<input name="phone" value="' + V.esc(customer.phone) + '" inputmode="tel" placeholder="01xxxxxxxxx" autocomplete="off"></label>' +
      '<label class="field"><span>ملاحظة (اختياري)</span>' +
      '<input name="note" value="' + V.esc(customer.note || '') + '" maxlength="160" autocomplete="off"></label>' +
      (opts.duplicate
        ? '<p class="hint warn">في عميل بنفس الاسم أو الرقم. لو ده عميل مختلف فعلاً اضغط "أضيفه برضه".</p>'
        : '') +
      '<button class="btn btn-primary btn-block" type="submit">' +
      (existing ? 'احفظ التعديل' : (opts.duplicate ? 'أضيفه برضه' : 'أضيف العميل')) + '</button>' +
      (existing ? '<button type="button" class="btn btn-line danger btn-block" data-act="delete-customer" data-id="' + V.esc(customer.id) + '">حذف العميل</button>' : '') +
      '</form>'
    );

    bindForm('form-customer', function (form) {
      var data = formData(form);
      var promise = existing
        ? services.updateCustomer(existing.customer.id, data)
        : services.createCustomer(data, { allowDuplicate: Boolean(opts.duplicate) });
      return promise.then(function (result) {
        closeSheet();
        view.tab = 'customers';
        view.customerId = existing ? existing.customer.id : result.customer.id;
        toast(existing ? 'تم حفظ التعديل' : 'تمت إضافة العميل');
        render();
      }).catch(function (error) {
        if (error && error.code === 'duplicate_customer' && !existing) {
          openCustomerSheet(null, { duplicate: true });
          return;
        }
        throw error;
      });
    });
  }

  function openStatementSheet(customerId) {
    var detail = services.customerView(customerId);
    if (!detail) {
      toast('العميل ده مش موجود.', 'error');
      return;
    }
    var state = services.state();
    var text = D.statementText(state.shop.name, detail.customer, detail.txns, detail.balance);

    openSheet(
      '<div class="sheet-head"><h2>كشف حساب</h2><button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<pre class="statement" id="statementText">' + V.esc(text) + '</pre>' +
      '<div class="actions actions-2">' +
      '<button class="btn btn-line" data-act="copy-statement">' + V.icon('copy') + 'انسخ</button>' +
      '<a class="btn btn-primary" href="' + V.esc(D.waLink(detail.customer.phone, text)) + '" target="_blank" rel="noopener">' +
      V.icon('whatsapp') + 'ابعتها واتساب</a>' +
      '</div>'
    );
  }

  function openShopSheet() {
    var state = services.state();
    openSheet(
      '<div class="sheet-head"><h2>بيانات المحل</h2><button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<form id="form-shop" novalidate>' +
      '<label class="field"><span>اسم المحل</span>' +
      '<input name="name" value="' + V.esc(state.shop.name) + '" maxlength="60" autocomplete="off" placeholder="مثال: محل النور"></label>' +
      '<label class="field"><span>رقم المحل (اختياري)</span>' +
      '<input name="phone" value="' + V.esc(state.shop.phone) + '" inputmode="tel" placeholder="01xxxxxxxxx" autocomplete="off"></label>' +
      '<p class="hint">الاسم بيظهر في كشف الحساب اللي تبعته للعميل.</p>' +
      '<button class="btn btn-primary btn-block" type="submit">احفظ</button>' +
      '</form>'
    );

    bindForm('form-shop', function (form) {
      return services.saveShop(formData(form)).then(function () {
        closeSheet();
        toast('تم حفظ بيانات المحل');
        render();
      });
    });
  }

  function confirmSheet(options) {
    openSheet(
      '<div class="sheet-head"><h2>' + V.esc(options.title) + '</h2>' +
      '<button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<p class="confirm-text">' + V.esc(options.message) + '</p>' +
      '<div class="actions actions-2">' +
      '<button class="btn btn-line" data-act="close-sheet">رجوع</button>' +
      '<button class="btn btn-primary' + (options.danger ? ' danger' : '') + '" id="confirmGo">' + V.esc(options.confirmLabel || 'تأكيد') + '</button>' +
      '</div>'
    );
    byId('confirmGo').addEventListener('click', function () {
      var button = byId('confirmGo');
      button.disabled = true;
      Promise.resolve()
        .then(options.onConfirm)
        .then(function () { closeSheet(); render(); })
        .catch(function (error) {
          button.disabled = false;
          showError(error);
        });
    });
  }

  function confirmDeleteTxn(id) {
    confirmSheet({
      title: 'حذف حركة',
      message: 'هتحذف الحركة دي من الدفتر نهائي. متأكد؟',
      confirmLabel: 'احذف',
      danger: true,
      onConfirm: function () {
        return services.deleteTxn(id).then(function () { toast('تم حذف الحركة'); });
      }
    });
  }

  function confirmDeleteCustomer(id) {
    var detail = services.customerView(id);
    if (!detail) { toast('العميل ده مش موجود.', 'error'); return; }
    var message = detail.balance === 0
      ? 'هتحذف ' + detail.customer.name + ' وكل حركاته. متأكد؟'
      : 'حساب ' + detail.customer.name + ' فيه ' + D.formatEGP(Math.abs(detail.balance)) +
        '. لو حذفته هتتمسح كل حركاته معاه. متأكد؟';
    confirmSheet({
      title: 'حذف العميل',
      message: message,
      confirmLabel: 'احذف نهائي',
      danger: true,
      onConfirm: function () {
        return services.deleteCustomer(id, { force: true }).then(function (result) {
          view.customerId = null;
          toast('تم حذف العميل' + (result.removedTxns ? ' و' + result.removedTxns + ' حركة' : ''));
        });
      }
    });
  }

  function confirmStartClean() {
    var state = services.state();
    confirmSheet({
      title: state.demo ? 'ابدأ ببياناتك' : 'ابدأ من جديد',
      message: state.demo
        ? 'هتمسح البيانات التجريبية كلها وتفضل الدفتر فاضي عشان تسجل شغلك الحقيقي. متأكد؟'
        : 'هتمسح كل العملاء والحركات من الجهاز. خد نسخة احتياطية الأول لو محتاجها. متأكد؟',
      confirmLabel: 'امسح وابدأ',
      danger: true,
      onConfirm: function () {
        return services.startClean().then(function () {
          view.tab = 'home';
          view.customerId = null;
          view.term = '';
          toast('الدفتر فاضي وجاهز لبياناتك');
        });
      }
    });
  }

  function exportBackup() {
    var backup = services.exportBackup();
    var blob = new Blob([backup.json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = backup.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('تم تنزيل النسخة الاحتياطية');
  }

  function openImportSheet() {
    openSheet(
      '<div class="sheet-head"><h2>استرجاع نسخة</h2><button class="icon-btn" data-act="close-sheet" aria-label="إغلاق">✕</button></div>' +
      '<p class="hint">اختار ملف النسخة الاحتياطية اللي نزلته من دفتر. الاسترجاع بيلغي البيانات الحالية.</p>' +
      '<label class="field"><span>ملف النسخة</span><input id="importFile" type="file" accept="application/json,.json"></label>' +
      '<button class="btn btn-primary btn-block" id="importGo">استرجع البيانات</button>'
    );
    byId('importGo').addEventListener('click', function () {
      var input = byId('importFile');
      var button = byId('importGo');
      if (!input.files || !input.files[0]) {
        toast('اختار الملف الأول.', 'error');
        return;
      }
      button.disabled = true;
      var reader = new FileReader();
      reader.onload = function () {
        services.importBackup(String(reader.result))
          .then(function (result) {
            closeSheet();
            toast('تم استرجاع ' + result.customers + ' عميل و' + result.txns + ' حركة');
            render();
          })
          .catch(function (error) {
            button.disabled = false;
            showError(error);
          });
      };
      reader.onerror = function () {
        button.disabled = false;
        toast('مش قادرين نقرا الملف ده.', 'error');
      };
      reader.readAsText(input.files[0]);
    });
  }

  /* ---------- feedback ---------- */

  var toastTimer = null;
  function toast(message, tone) {
    el.toast.textContent = message;
    el.toast.className = 'toast' + (tone ? ' ' + tone : '');
    el.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, 3400);
  }

  function showError(error) {
    var message = (error && error.message) ? error.message : 'حصلت مشكلة غير متوقعة. جرب تاني.';
    toast(message, 'error');
  }

  /* ---------- events ---------- */

  function bindEvents() {
    document.addEventListener('click', function (event) {
      var target = event.target.closest('[data-act]');
      if (target) {
        var act = target.getAttribute('data-act');
        var id = target.getAttribute('data-id');
        handle(act, id, target, event);
        return;
      }
      if (event.target.closest('.sheet-backdrop')) closeSheet();
    });

    document.addEventListener('input', function (event) {
      if (event.target && event.target.id === 'customerSearch') {
        view.term = event.target.value;
        searchFocus = true;
        render();
        searchFocus = false;
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !el.sheetWrap.hidden) closeSheet();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && booted) {
        services.externalChange().then(render).catch(function () {});
      }
    });
  }

  function handle(act, id, target, event) {
    var monthDelta;
    switch (act) {
      case 'tab':
        view.tab = target.getAttribute('data-tab');
        if (view.tab !== 'customers') view.customerId = null;
        window.scrollTo(0, 0);
        render();
        break;
      case 'open-customer':
        view.tab = 'customers';
        view.customerId = id;
        window.scrollTo(0, 0);
        render();
        break;
      case 'back':
        view.customerId = null;
        render();
        break;
      case 'new-customer':
        openCustomerSheet(null);
        break;
      case 'edit-customer':
        openCustomerSheet(id);
        break;
      case 'open-sale':
        openSaleSheet(id || view.customerId || null);
        break;
      case 'open-payment':
        openPaymentSheet(id || view.customerId || null);
        break;
      case 'open-expense':
        openExpenseSheet();
        break;
      case 'edit-shop':
        openShopSheet();
        break;
      case 'statement':
        openStatementSheet(id);
        break;
      case 'delete-txn':
        confirmDeleteTxn(id);
        break;
      case 'delete-customer':
        confirmDeleteCustomer(id);
        break;
      case 'backup-export':
        exportBackup();
        break;
      case 'backup-import':
        openImportSheet();
        break;
      case 'start-clean':
        confirmStartClean();
        break;
      case 'close-sheet':
        closeSheet();
        break;
      case 'ledger-type':
        view.ledgerType = target.getAttribute('data-type');
        render();
        break;
      case 'ledger-prev':
      case 'ledger-next':
        monthDelta = act === 'ledger-prev' ? -1 : 1;
        view.month = D.shiftMonth(view.month, monthDelta);
        render();
        break;
      case 'reports-prev':
      case 'reports-next':
        monthDelta = act === 'reports-prev' ? -1 : 1;
        view.month = D.shiftMonth(view.month, monthDelta);
        render();
        break;
      case 'copy-statement':
        copyStatement();
        break;
      case 'retry':
        global.location.reload();
        break;
      default:
        break;
    }
  }

  function copyStatement() {
    var node = byId('statementText');
    if (!node) return;
    var text = node.textContent;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('تم نسخ كشف الحساب'); },
        function () { toast('مش قادرين ننسخ، حدد النص وانسخه بإيدك.', 'error'); });
    } else {
      toast('حدد النص وانسخه بإيدك.', 'error');
    }
  }

  /* ---------- several tabs / installed app ---------- */

  function listenForOtherTabs() {
    if (typeof BroadcastChannel !== 'undefined') {
      var channel = new BroadcastChannel('daftar-sync');
      channel.onmessage = function (event) {
        if (event.data && event.data.type === 'changed') {
          services.externalChange().then(render).catch(function () {});
        }
      };
      services.subscribe(function (event) {
        if (event.type === 'external.change') return;
        channel.postMessage({ type: 'changed' });
      });
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
    navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(function () {
      /* offline support is a bonus, the app works without it */
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
