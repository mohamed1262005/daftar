/* ============================================================
   Daftar (دفتر) — domain layer
   Pure functions only: no DOM, no storage, no network.
   Everything here is unit-tested in tests/domain.test.mjs.
   ============================================================ */
(function (global) {
  'use strict';

  var MAX_AMOUNT = 1000000;
  var MAX_NAME = 60;
  var MAX_NOTE = 160;
  var MIN_DATE = '2000-01-01';

  var EXPENSE_CATEGORIES = ['بضاعة', 'إيجار', 'كهربا ومياه', 'مرتبات', 'مواصلات', 'صيانة', 'تانية'];

  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  /* ---------- errors ---------- */

  function AppError(code, message) {
    this.name = 'AppError';
    this.code = code;
    this.message = message;
  }
  AppError.prototype = Object.create(Error.prototype);
  AppError.prototype.constructor = AppError;

  function ValidationError(code, message) {
    AppError.call(this, code || 'invalid', message);
    this.name = 'ValidationError';
  }
  ValidationError.prototype = Object.create(AppError.prototype);
  ValidationError.prototype.constructor = ValidationError;

  function ConflictError(code, message, details) {
    AppError.call(this, code || 'conflict', message);
    this.name = 'ConflictError';
    this.details = details || null;
  }
  ConflictError.prototype = Object.create(AppError.prototype);
  ConflictError.prototype.constructor = ConflictError;

  function NotFoundError(message) {
    AppError.call(this, 'not_found', message || 'العنصر ده مش موجود. يمكن اتحذف من جهاز تاني.');
    this.name = 'NotFoundError';
  }
  NotFoundError.prototype = Object.create(AppError.prototype);
  NotFoundError.prototype.constructor = NotFoundError;

  /* ---------- dates ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function toISO(date) {
    var d = date ? new Date(date) : new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function todayISO() { return toISO(new Date()); }

  function parseISO(isoDate) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
    return d;
  }

  function isValidDate(isoDate) {
    var d = parseISO(isoDate);
    if (!d) return false;
    if (isoDate < MIN_DATE) return false;
    var tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return isoDate <= toISO(tomorrow);
  }

  function assertDate(isoDate, field) {
    var value = isoDate || todayISO();
    if (!isValidDate(value)) {
      throw new ValidationError('bad_date', 'التاريخ غير صحيح. اختار تاريخ من النهاردة أو قبله.');
    }
    return value;
  }

  function addDays(isoDate, days) {
    var d = parseISO(isoDate) || new Date();
    d.setDate(d.getDate() + days);
    return toISO(d);
  }

  function monthOf(isoDate) { return String(isoDate || '').slice(0, 7); }

  function monthKey(date) { return toISO(date).slice(0, 7); }

  function monthRange(month) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    if (!m) throw new ValidationError('bad_month', 'الشهر غير صحيح.');
    var year = Number(m[1]);
    var index = Number(m[2]);
    if (index < 1 || index > 12) throw new ValidationError('bad_month', 'الشهر غير صحيح.');
    var days = new Date(year, index, 0).getDate();
    return {
      month: month,
      from: year + '-' + pad(index) + '-01',
      to: year + '-' + pad(index) + '-' + pad(days),
      days: days
    };
  }

  function shiftMonth(month, delta) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    if (!m) throw new ValidationError('bad_month', 'الشهر غير صحيح.');
    var d = new Date(Number(m[1]), Number(m[2]) - 1 + Number(delta || 0), 1);
    return monthKey(d);
  }

  function formatDate(isoDate) {
    var d = parseISO(isoDate);
    if (!d) return String(isoDate || '');
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatDateShort(isoDate) {
    var d = parseISO(isoDate);
    if (!d) return String(isoDate || '');
    return d.getDate() + ' ' + MONTHS[d.getMonth()];
  }

  function monthLabel(month) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    if (!m) return '';
    return MONTHS[Number(m[2]) - 1] + ' ' + m[1];
  }

  function relativeDay(isoDate) {
    var today = todayISO();
    if (isoDate === today) return 'النهاردة';
    if (isoDate === addDays(today, -1)) return 'امبارح';
    return formatDateShort(isoDate);
  }

  /* ---------- money ---------- */

  function round2(value) {
    var n = Number(value);
    if (!isFinite(n)) return 0;
    return Math.round(n * 100) / 100;
  }

  function formatMoney(value) {
    var n = round2(value);
    var negative = n < 0;
    var text = Math.abs(n).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    var parts = text.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (negative ? '-' : '') + parts.join('.');
  }

  function formatEGP(value) { return formatMoney(value) + ' ج.م'; }

  function parseAmount(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return NaN;
    var normalized = text
      .replace(/[٠-٩]/g, function (digit) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)); })
      .replace(/[,\u066C\s]/g, '')
      .replace(/[٫,]/g, '.');
    if (!/^\d*(\.\d*)?$/.test(normalized)) return NaN;
    var value = Number(normalized);
    return isFinite(value) ? value : NaN;
  }

  function assertAmount(raw) {
    var value = parseAmount(raw);
    if (!isFinite(value) || value <= 0) {
      throw new ValidationError('bad_amount', 'اكتب مبلغ صحيح أكبر من صفر.');
    }
    if (value > MAX_AMOUNT) {
      throw new ValidationError('amount_too_large', 'المبلغ كبير أوي. أقصى مبلغ ' + formatEGP(MAX_AMOUNT) + '.');
    }
    return round2(value);
  }

  /* ---------- customers ---------- */

  function normalizeName(raw) {
    return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  }

  function normalizePhone(raw) {
    return String(raw == null ? '' : raw).replace(/[^\d+]/g, '').replace(/^\+/, '');
  }

  function isValidPhone(phone) {
    if (!phone) return true; // optional field
    if (!/^\d{7,15}$/.test(phone)) return false;
    if (phone.charAt(0) === '0' && phone.length !== 11) return false; // Egyptian mobile: 01xxxxxxxxx
    return true;
  }

  function validateCustomer(input) {
    var name = normalizeName(input && input.name);
    var phone = normalizePhone(input && input.phone);
    var note = normalizeName(input && input.note);

    if (!name) throw new ValidationError('name_required', 'اكتب اسم العميل.');
    if (name.length > MAX_NAME) throw new ValidationError('name_too_long', 'الاسم طويل أوي، اختصره شوية.');
    if (note.length > MAX_NOTE) throw new ValidationError('note_too_long', 'الملاحظة طويلة أوي.');
    if (!isValidPhone(phone)) {
      throw new ValidationError('bad_phone', 'رقم الموبايل مش صح. اكتبه زي 01012345678.');
    }
    return { name: name, phone: phone, note: note };
  }

  function findDuplicate(customers, candidate, ignoreId) {
    var name = normalizeName(candidate.name).toLowerCase();
    var phone = normalizePhone(candidate.phone);
    for (var i = 0; i < customers.length; i++) {
      var c = customers[i];
      if (ignoreId && c.id === ignoreId) continue;
      var sameName = normalizeName(c.name).toLowerCase() === name;
      if (phone && normalizePhone(c.phone) === phone) return c;
      if (sameName) return c;
    }
    return null;
  }

  /* ---------- transactions ---------- */

  function validateTxn(input, context) {
    var type = input && input.type;
    if (['sale', 'expense', 'payment'].indexOf(type) === -1) {
      throw new ValidationError('bad_type', 'نوع الحركة مش معروف.');
    }
    var amount = assertAmount(input.amount);
    var date = assertDate(input.date, 'date');
    var note = normalizeName(input.note);
    if (note.length > MAX_NOTE) throw new ValidationError('note_too_long', 'الملاحظة طويلة أوي.');

    var out = { type: type, amount: amount, date: date, note: note, credit: false, customerId: null, category: '' };

    if (type === 'expense') {
      var category = input.category || 'تانية';
      if (EXPENSE_CATEGORIES.indexOf(category) === -1) {
        throw new ValidationError('bad_category', 'اختار نوع مصروف من القائمة.');
      }
      out.category = category;
      return out;
    }

    /* A sale is cash unless the caller explicitly says it is on credit. */
    var credit = type === 'sale' ? input.credit === true : false;
    var customerId = input.customerId || null;

    if (needsCustomer(type, credit) && !customerId) {
      throw new ValidationError('customer_required', type === 'payment' ? 'اختار العميل اللي بيدفع.' : 'اختار العميل اللي هياخد آجل.');
    }
    if (customerId && context && context.customerIds && context.customerIds.indexOf(customerId) === -1) {
      throw new NotFoundError('العميل ده مش موجود في الدفتر. اختار عميل تاني أو أضيفه الأول.');
    }
    /* A cash sale is not tied to a customer account, even if one was picked. */
    out.customerId = needsCustomer(type, credit) ? customerId : null;
    out.credit = credit;
    return out;
  }

  /* A credit sale needs a customer; a cash sale does not. */
  function needsCustomer(type, credit) {
    return type === 'payment' || (type === 'sale' && credit);
  }

  function paymentWarning(amount, balance) {
    if (balance <= 0) return '';
    if (round2(amount) > round2(balance)) {
      return 'الدفعة أكبر من المطلوب (' + formatEGP(balance) + '). هيفضل له رصيد في الدفتر.';
    }
    return '';
  }

  /* ---------- derived data ---------- */

  function balanceOf(txns, customerId) {
    var balance = 0;
    for (var i = 0; i < txns.length; i++) {
      var t = txns[i];
      if (t.customerId !== customerId) continue;
      if (t.type === 'sale' && t.credit) balance += t.amount;
      else if (t.type === 'payment') balance -= t.amount;
    }
    return round2(balance);
  }

  function summarize(txns, customers) {
    var balances = {};
    (customers || []).forEach(function (c) { balances[c.id] = 0; });
    for (var i = 0; i < txns.length; i++) {
      var t = txns[i];
      if (!t.customerId || balances[t.customerId] === undefined) continue;
      if (t.type === 'sale' && t.credit) balances[t.customerId] += t.amount;
      else if (t.type === 'payment') balances[t.customerId] -= t.amount;
    }
    var receivables = 0;
    Object.keys(balances).forEach(function (id) {
      balances[id] = round2(balances[id]);
      if (balances[id] > 0) receivables += balances[id];
    });
    return { balances: balances, receivables: round2(receivables) };
  }

  function totalsInRange(txns, from, to) {
    var out = { sales: 0, credit: 0, cashSales: 0, expenses: 0, payments: 0, cash: 0, count: 0 };
    for (var i = 0; i < txns.length; i++) {
      var t = txns[i];
      if (t.date < from || t.date > to) continue;
      out.count++;
      if (t.type === 'sale' && t.credit) { out.sales += t.amount; out.credit += t.amount; }
      else if (t.type === 'sale') { out.sales += t.amount; out.cashSales += t.amount; }
      else if (t.type === 'expense') { out.expenses += t.amount; }
      else if (t.type === 'payment') { out.payments += t.amount; }
    }
    out.cash = round2(out.cashSales + out.payments - out.expenses);
    ['sales', 'credit', 'cashSales', 'expenses', 'payments'].forEach(function (key) { out[key] = round2(out[key]); });
    return out;
  }

  function dailySeries(txns, month) {
    var range = monthRange(month);
    var rows = [];
    var index = {};
    for (var day = 1; day <= range.days; day++) {
      var date = range.from.slice(0, 8) + pad(day);
      var row = { date: date, day: day, cash: 0, credit: 0, expenses: 0 };
      rows.push(row);
      index[date] = row;
    }
    for (var i = 0; i < txns.length; i++) {
      var t = txns[i];
      var target = index[t.date];
      if (!target) continue;
      if (t.type === 'sale' && t.credit) target.credit += t.amount;
      else if (t.type === 'sale') target.cash += t.amount;
      else if (t.type === 'expense') target.expenses += t.amount;
    }
    return rows;
  }

  function expensesByCategory(txns, from, to) {
    var map = {};
    for (var i = 0; i < txns.length; i++) {
      var t = txns[i];
      if (t.type !== 'expense' || t.date < from || t.date > to) continue;
      var key = t.category || 'تانية';
      map[key] = (map[key] || 0) + t.amount;
    }
    return Object.keys(map)
      .map(function (key) { return { category: key, total: round2(map[key]) }; })
      .sort(function (a, b) { return b.total - a.total; });
  }

  function sortNewest(a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  }

  function topDebtors(customers, balances, limit) {
    return customers
      .map(function (c) { return { customer: c, balance: balances[c.id] || 0 }; })
      .filter(function (row) { return row.balance > 0; })
      .sort(function (a, b) { return b.balance - a.balance; })
      .slice(0, limit || 5);
  }

  /* ---------- texts sent to people ---------- */

  function reminderText(shopName, customer, balance) {
    var shop = shopName || 'المحل';
    return [
      'أهلاً ' + customer.name + '،',
      'تذكير ودّي من ' + shop + ': الحساب عليه ' + formatEGP(balance) + '.',
      'لو تحب أبعتلك كشف الحساب كامل، قولي وأنا أبعته.',
      'شكراً لتعاملك معانا.'
    ].join('\n');
  }

  function statementText(shopName, customer, txns, balance) {
    var shop = shopName || 'المحل';
    var lines = ['كشف حساب — ' + customer.name, shop, '————————'];
    txns.slice().sort(sortNewest).reverse().forEach(function (t) {
      var label = t.type === 'payment' ? 'دفعة' : 'بضاعة آجل';
      lines.push(formatDate(t.date) + ' — ' + label + ': ' + formatEGP(t.amount) + (t.note ? ' (' + t.note + ')' : ''));
    });
    lines.push('————————');
    if (balance > 0) lines.push('الإجمالي المطلوب: ' + formatEGP(balance));
    else if (balance < 0) lines.push('له عندنا: ' + formatEGP(-balance));
    else lines.push('الحساب مسدد بالكامل');
    return lines.join('\n');
  }

  function waLink(phone, text) {
    var digits = normalizePhone(phone);
    if (digits && digits.charAt(0) === '0') digits = '20' + digits.slice(1);
    var query = '?text=' + encodeURIComponent(text || '');
    return digits ? 'https://wa.me/' + digits + query : 'https://wa.me/' + query;
  }

  /* ---------- search ---------- */

  function searchCustomers(customers, balances, term) {
    var needle = normalizeName(term).toLowerCase();
    var list = customers.slice().sort(function (a, b) {
      var ba = balances[a.id] || 0;
      var bb = balances[b.id] || 0;
      if (bb !== ba) return bb - ba;
      return a.name.localeCompare(b.name, 'ar');
    });
    if (!needle) return list;
    var phoneNeedle = normalizePhone(needle);
    return list.filter(function (c) {
      if (normalizeName(c.name).toLowerCase().indexOf(needle) !== -1) return true;
      /* Only compare digits when the term actually has some, otherwise every phone matches. */
      return phoneNeedle.length >= 2 && normalizePhone(c.phone).indexOf(phoneNeedle) !== -1;
    });
  }

  var Domain = {
    MAX_AMOUNT: MAX_AMOUNT,
    MAX_NAME: MAX_NAME,
    MAX_NOTE: MAX_NOTE,
    EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
    AppError: AppError,
    ValidationError: ValidationError,
    ConflictError: ConflictError,
    NotFoundError: NotFoundError,
    toISO: toISO,
    todayISO: todayISO,
    parseISO: parseISO,
    isValidDate: isValidDate,
    assertDate: assertDate,
    addDays: addDays,
    monthOf: monthOf,
    monthKey: monthKey,
    monthRange: monthRange,
    shiftMonth: shiftMonth,
    formatDate: formatDate,
    formatDateShort: formatDateShort,
    monthLabel: monthLabel,
    relativeDay: relativeDay,
    round2: round2,
    formatMoney: formatMoney,
    formatEGP: formatEGP,
    parseAmount: parseAmount,
    assertAmount: assertAmount,
    normalizeName: normalizeName,
    normalizePhone: normalizePhone,
    isValidPhone: isValidPhone,
    validateCustomer: validateCustomer,
    findDuplicate: findDuplicate,
    validateTxn: validateTxn,
    needsCustomer: needsCustomer,
    paymentWarning: paymentWarning,
    balanceOf: balanceOf,
    summarize: summarize,
    totalsInRange: totalsInRange,
    dailySeries: dailySeries,
    expensesByCategory: expensesByCategory,
    sortNewest: sortNewest,
    topDebtors: topDebtors,
    reminderText: reminderText,
    statementText: statementText,
    waLink: waLink,
    searchCustomers: searchCustomers
  };

  global.Domain = Domain;
  if (typeof module !== 'undefined' && module.exports) module.exports = Domain;
})(typeof window !== 'undefined' ? window : globalThis);
