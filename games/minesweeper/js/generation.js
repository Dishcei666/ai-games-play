(function (root, factory) {
  'use strict';
  const api = typeof module === 'object' && module.exports ? factory(require('./engine.js'), require('./solver.js')) : factory(root.MinesweeperEngine, root.MinesweeperSolver);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MinesweeperGeneration = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, Solver) {
  'use strict';
  const standard = c => Object.values(E.PRESETS).some(p => p.rows === c.rows && p.cols === c.cols && p.mines === (c.mines ?? c.mineCount));
  function verify(state, options = {}) {
    if (!E.validateState(state) || !standard(state) || state.status === 'ready') return { verified: false, reason: 'invalid', steps: 0 };
    const deadline = Date.now() + Math.max(1, Math.min(2000, options.maxTimeMs ?? 1200));
    let game = E.reveal(E.createGame({ rows: state.rows, cols: state.cols, mines: state.mineCount, seed: state.seed }), state.firstIndex), steps = 0;
    if (state.board.some((v, i) => v !== game.board[i])) return { verified: false, reason: 'layout-mismatch', steps };
    while (game.status === 'playing' && steps < game.rows * game.cols) {
      if (Date.now() >= deadline) return { verified: false, reason: 'time-limit', steps };
      // 私有雷区只由规则引擎执行翻格；每一次候选推导严格来自公开数字。
      const deductions = Solver.getDeductions(E.getPublicState(game), { deadline });
      if (!deductions || !deductions.safe.length) return { verified: false, reason: Date.now() >= deadline ? 'time-limit' : 'stuck', steps };
      let progress = false;
      for (const index of deductions.safe) {
        if (Date.now() >= deadline) return { verified: false, reason: 'time-limit', steps };
        const next = E.reveal(game, index);
        if (next !== game) { steps++; progress = true; game = next; }
        if (game.status === 'lost') return { verified: false, reason: 'inconsistent-deduction', steps };
        if (game.status === 'won') break;
      }
      if (!progress) return { verified: false, reason: 'stuck', steps };
    }
    return { verified: game.status === 'won', reason: game.status === 'won' ? 'solved' : 'step-limit', steps };
  }
  function generate(options = {}) {
    if (!standard(options)) throw new RangeError('无猜模式仅支持标准的简单、中等、困难棋盘');
    const first = E.createGame(options);
    const baseline = E.reveal(first, options.firstIndex);
    if (baseline === first) throw new RangeError('首次点击位置无效');
    const maxAttempts = Math.max(1, Math.min(32, Number.isInteger(options.maxAttempts) ? options.maxAttempts : 12));
    const deadline = Date.now() + Math.max(1, Math.min(2000, options.maxTimeMs ?? 1200));
    let attempts = 0, lastReason = 'attempt-limit';
    for (; attempts < maxAttempts && Date.now() < deadline; attempts++) {
      const seed = (first.seed + Math.imul(attempts, 0x9e3779b9)) >>> 0;
      const game = attempts === 0 ? baseline : E.reveal(E.createGame({ rows: first.rows, cols: first.cols, mines: first.mineCount, seed }), options.firstIndex);
      const proof = verify(game, { maxTimeMs: Math.max(1, deadline - Date.now()) });
      lastReason = proof.reason;
      if (proof.verified) return { state: game, verified: true, attempts: attempts + 1, steps: proof.steps, reason: 'solved' };
    }
    return { state: baseline, verified: false, attempts, steps: 0, reason: Date.now() >= deadline ? 'time-limit' : lastReason };
  }
  function run(payload, limits = {}) {
    if (payload?.type === 'verify') return verify(payload.state, limits);
    if (payload?.type === 'generate') return generate({ ...payload.options, ...limits });
    if (payload?.type === 'hint') return Solver.getHint(payload.publicState, { deadline: Date.now() + Math.max(1, limits.maxTimeMs ?? 600) });
    throw new RangeError('未知扫雷计算任务');
  }
  return Object.freeze({ generate, verify, run, standard });
});
