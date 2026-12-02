/* Isolated worker lifecycle. Termination cancels CPU work; IDs reject stale replies. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GomokuSearch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function abortError() { const error = new Error('搜索已取消'); error.name = 'AbortError'; return error; }
  function createClient({ fallback, createWorker, schedule = setTimeout, unschedule = clearTimeout, now = () => performance.now() }) {
    let worker = null, active = null, generation = 0, unavailable = false;
    function cancel() {
      generation++;
      if (active) { unschedule(active.timer); active.reject(abortError()); active = null; }
      if (worker) { worker.terminate(); worker = null; }
    }
    function clear() { cancel(); fallback.clear(); }
    function search(options) {
      cancel();
      const id = generation, started = now();
      const turnLimit = 15000;
      const budget = typeof options.budgetMs === 'number' && Number.isFinite(options.budgetMs) ? Math.max(0,Math.min(turnLimit,options.budgetMs)) : turnLimit;
      const elapsed = () => Math.max(0,now()-started);
      return new Promise((resolve, reject) => {
        const job = active = { id, resolve, reject, timer: null, fallbackStarted: false };
        const current = () => active === job && generation === id;
        const measured = value => value && typeof value === 'object' ? { ...value, requestedBudgetMs: budget, totalElapsedMs: elapsed(), ...(job.fallbackStarted ? { fallbackBudgetMs: job.fallbackBudgetMs } : {}) } : value;
        const finish = value => { if (!current()) return; unschedule(job.timer); active = null; if (worker) { worker.terminate(); worker = null; } resolve(measured(value)); };
        const runFallback = () => {
          if (!current() || job.fallbackStarted) return;
          job.fallbackStarted = true;
          if (worker) { worker.terminate(); worker = null; }
          unschedule(job.timer);
          // Worker startup, failures and cooperative fallback share one allowance.
          // The recovery watchdog gives delivery grace, never a second full search.
          Promise.resolve().then(() => {
            if (!current()) return null;
            job.fallbackBudgetMs = Math.max(0,budget-elapsed());
            return fallback.search({ ...options, budgetMs: job.fallbackBudgetMs, cancelled: () => !current() || Boolean(options.cancelled?.()),
              onProgress: info => { if (current()) options.onProgress?.(measured(info)); } });
          }).then(finish, error => {
            if (current()) { active = null; reject(error); }
          });
        };
        if (unavailable || !createWorker) { runFallback(); return; }
        try {
          const instance = worker = createWorker();
          instance.onmessage = event => {
            if (!current() || worker !== instance || event.data?.id !== id) return;
            if (event.data.error) { unavailable = true; runFallback(); }
            else if (event.data.progress) options.onProgress?.(measured(event.data.progress));
            else finish(event.data.result);
          };
          instance.onerror = () => { if (current() && worker === instance) { unavailable = true; runFallback(); } };
          job.timer = schedule(() => { if (current()) runFallback(); }, budget + 2000);
          const { onProgress, cancelled, ...serializable } = options;
          worker.postMessage({ id, options: { ...serializable, budgetMs: budget } });
        } catch (_) { unavailable = true; runFallback(); }
      });
    }
    return Object.freeze({ search, cancel, clear });
  }
  return Object.freeze({ createClient });
});
