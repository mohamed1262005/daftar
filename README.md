# دفتر (Daftar) — سجل ديون ومبيعات للمحلات

A phone-first Arabic ledger for small shops: record a sale (cash or on account), an
expense, or a payment, and the app keeps every customer's balance, the cash box, and the
monthly numbers up to date. It also writes the WhatsApp reminder and the customer
statement for you.

* **App:** https://mohamed1262005.github.io/daftar/app/
* **Landing page:** https://mohamed1262005.github.io/daftar/
* **No build step, no server, no dependencies.** Plain HTML/CSS/JS.

The demo ledger the app opens with is generated sample data and is labelled as such in the
UI until the owner clears it.

## Run it

```bash
# serve the folder (any static server works)
python3 -m http.server 8080
# then open http://localhost:8080/app/

# run the test suite (Node 18+, no dependencies)
npm test          # or: node --test tests/*.test.mjs
```

The app needs a real HTTP origin (or `file://` is fine too) and a browser with IndexedDB,
which every current mobile browser has. A service worker adds offline support when the app
is served over HTTPS.

## How it is built

```
index.html            marketing page
app/index.html        app shell
app/css/app.css       styles (RTL, phone-first)
app/js/db.js          IndexedDB schema, migrations, transaction helpers
app/js/repo.js        repository: every read/write the app performs
app/js/domain.js      pure domain logic: validation, money, balances, texts (no I/O)
app/js/cache.js       query cache keyed by a single data version
app/js/services.js    use cases: the app's "backend" (rules, guards, events)
app/js/views.js       pure view functions: state in, HTML out
app/js/app.js         controller: routing, sheets, error messages, cross-tab sync
app/js/demo.js        generated demo data set
app/sw.js             service worker (offline shell, stale-while-revalidate)
tests/                Node test suite for the domain and service layers
```

Each layer only talks to the one below it: `views` → `app` → `services` → `repo` → `db`.
Business rules live in `domain.js` and `services.js` only, so they can be tested in Node
without a browser, and the storage layer can be swapped for a server client without
touching a screen.

### Why local-first

A shop counter is the worst place for a network dependency: the till must work when the
line is down. So the source of truth is the device's IndexedDB, and the app is fully
usable offline. The cost is that data does not follow the owner between devices; the app
handles that with a JSON backup/restore in the reports screen. `repo.js` is the single
seam where a sync client (Supabase or a small API) would be added: the service layer
already treats every write as asynchronous and re-reads a snapshot after it commits.

### Data model

IndexedDB database `daftar`, schema version 1, migrations in `db.js`.

| Store | Key | Fields | Indexes |
| --- | --- | --- | --- |
| `customers` | `id` | `name`, `phone`, `note`, `createdAt` | `by_name`, `by_phone`, `by_created` |
| `transactions` | `id` | `type` (`sale` \| `payment` \| `expense`), `amount`, `credit`, `customerId`, `category`, `note`, `date` (`YYYY-MM-DD`), `createdAt` | `by_customer`, `by_date`, `by_customer_date`, `by_type_date` |
| `settings` | `key` | `{ key, value }` — `shop`, `meta` (`demo`, timestamps) | — |

Relationships and invariants, all enforced in `services.js`:

* `transactions.customerId` → `customers.id`. A `sale` with `credit: true` and a `payment`
  must point at an existing customer; an `expense` never does. Deleting a customer removes
  their transactions in the same IndexedDB transaction.
* **Balances are derived, never stored.** `balance(customer) = Σ credit sales − Σ payments`.
  Nothing can drift, because there is only one copy of the truth. (At tens of thousands of
  transactions the derived summary would move into a stored aggregate updated in the same
  write transaction; the cache in `cache.js` is what makes this cheap today.)
* Money is rounded to 2 decimals at the boundary (`domain.assertAmount`) and formatted for
  display only. Dates are local calendar days (`YYYY-MM-DD`), never UTC instants, so a sale
  at 11pm belongs to the day the shop experienced.
* The cash box is derived per day: `cash = cash sales + payments − expenses`. A credit sale
  moves the customer's balance, not the cash box.

### Correctness details a reviewer usually asks about

* **Validation** (`domain.js`): amounts must be > 0 and ≤ 1,000,000, Arabic-Indic digits are
  accepted, names and notes are trimmed and length-capped, phone numbers are normalised and
  checked, dates must be real calendar days and not in the future. Every failure is a typed
  error (`ValidationError`, `ConflictError`, `NotFoundError`) carrying an Arabic message the
  owner can act on.
* **Duplicate entries:** an identical write (same type, amount, target and date) inside a
  5-second window is refused, so a double tap cannot book the same sale twice.
* **Duplicate customers:** a new customer with the same name or phone is a `ConflictError`
  the UI turns into an explicit "add anyway" confirmation, not a silent merge.
* **Concurrent edits:** all writes are serialised through one promise queue inside the
  service layer (no interleaved read-modify-write), and every open tab is kept in step with
  a `BroadcastChannel` message plus a refresh when the tab becomes visible again.
* **Wrong ids / corrupt rows:** reads return `null` and writes raise `NotFoundError`; rows
  that fail shape checks on load are dropped and counted instead of crashing a screen.
* **Cache:** `cache.js` memoises derived reads (state, day, month, per-customer, ledger
  filters) against one monotonically increasing data version, bumped by every write and by
  any external change. Coarse on purpose: a stale balance is the one bug that must not
  happen.
* **Import:** a backup file is shape-checked, rows are re-validated, orphaned transactions
  are dropped and reported, and the whole replacement happens in one transaction.

### Known limits

* Data lives on one device (by design, see above); backup/restore is manual.
* The service worker is a plain stale-while-revalidate cache; bump `CACHE` in `sw.js` when
  shipping changes that must not be served from cache.
* The demo data set is fixed to the last ~45 days relative to the day it is seeded.

## License

Private project, all rights reserved.
