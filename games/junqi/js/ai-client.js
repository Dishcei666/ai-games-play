(function () {
  'use strict';
  function create() {
    let generation = 0, active = null;
    function cancel() {
      generation++;
      if (!active) return;
      clearTimeout(active.timer);
      active.worker?.terminate();
      active = null;
    }
    function run(request, done) {
      cancel();
      const id = generation;
      const task = active = { worker: null, timer: null };
      const finish = (result, source) => {
        if (active !== task || id !== generation) return;
        clearTimeout(task.timer);
        task.worker?.terminate();
        active = null;
        done({ ...result, source });
      };
      const fallback = () => {
        if (active !== task || id !== generation || task.fallbackScheduled) return;
        task.fallbackScheduled = true;
        clearTimeout(task.timer);
        task.worker?.terminate();
        task.worker = null;
        // 同步计算不能由超时器中断：先让出一个宏任务，再使用显式较低预算。
        task.timer = setTimeout(() => {
          if (active !== task || id !== generation) return;
          const timeLimitMs = window.JunqiConfig.aiFallbackTimeLimitMs || 120;
          try { finish(window.JunqiAI.decide(request, { timeLimitMs, maxDepth: 2, beliefSamples: 2, nodeLimit: 3000 }), 'fallback'); }
          catch (_) { finish({ error: true }, 'fallback'); }
        }, 0);
      };
      try {
        if (typeof window.Worker !== 'function') { fallback(); return; }
        task.worker = new window.Worker('js/ai-worker.js');
        task.worker.onmessage = event => {
          if (active !== task || id !== generation || event.data?.id !== id) return;
          if (event.data.error) fallback(); else finish(event.data.result, 'worker');
        };
        task.worker.onerror = event => { event?.preventDefault?.(); fallback(); };
        task.timer = setTimeout(fallback, window.JunqiConfig.aiTimeLimitMs + 1200);
        task.worker.postMessage({ id, request });
      } catch (_) { fallback(); }
    }
    return { run, cancel };
  }
  window.JunqiAITasks = { create };
})();
