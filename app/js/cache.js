/* ============================================================
   Daftar (دفتر) — query cache
   One monotonically increasing data version. A memoised value is
   reused only while the version it was computed on is current, so
   any write (here or in another tab) invalidates everything derived.
   That is deliberately coarse: writes are rare, reads are constant,
   and a stale balance shown to a shop owner is the one bug that
   must not happen.
   ============================================================ */
(function (global) {
  'use strict';

  function createCache() {
    var version = 0;
    var entries = new Map();
    var hits = 0;
    var misses = 0;

    return {
      version: function () { return version; },

      bump: function () {
        version++;
        entries.clear();
      },

      memo: function (key, compute) {
        var hit = entries.get(key);
        if (hit && hit.version === version) {
          hits++;
          return hit.value;
        }
        misses++;
        var value = compute();
        entries.set(key, { version: version, value: value });
        return value;
      },

      stats: function () { return { version: version, entries: entries.size, hits: hits, misses: misses }; }
    };
  }

  global.Cache = { create: createCache };
})(typeof window !== 'undefined' ? window : globalThis);
