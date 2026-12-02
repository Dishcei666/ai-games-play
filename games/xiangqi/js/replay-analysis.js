(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.XiangqiReplayAnalysis = factory(root.XiangqiEngine);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';
  const LEVELS = ['easy', 'medium', 'hard'];
  function positionAt(game, index) {
    if (!E.validateGame(game) || !Number.isInteger(index) || index < 0 || index > game.moves.length) return null;
    const state = index === game.moves.length ? game : E.undo(game, game.moves.length - index);
    // 认输是对局结算，不改变盘面；可分析认输前依然可行棋的局面。
    return state.reason === 'resignation' ? { ...state, status: 'playing', winner: null, reason: null, resignedBy: undefined } : state;
  }
  function positionKey(state, difficulty) {
    if (!state || !LEVELS.includes(difficulty)) return '';
    // 相同棋子位置仍可能有不同长将/重复与无吃子结果，不能只按棋盘缓存。
    const start = Math.max(0, state.moves.length - state.halfmove);
    return difficulty + '|' + E.positionKey(state.board, state.turn) + '|' + state.halfmove + '|' +
      state.history.slice(start).map(s => E.positionKey(s.board, s.turn)).join(';') + '|' +
      state.moves.slice(start).map(m => (m.side || '') + (m.check ? '+' : '-')).join(',');
  }
  function create(chooseMove, capacity = 80) {
    if (typeof chooseMove !== 'function' || !Number.isInteger(capacity) || capacity < 1 || capacity > 500) throw Error('复盘分析配置无效。');
    const cache = new Map();
    const aborted = signal => !!signal && signal.aborted;
    const valid = result => result && !result.cancelled && !result.error && Number.isFinite(result.score) && Number.isInteger(result.depth) && result.depth >= 0 && Number.isFinite(result.nodes) && result.nodes >= 0 && Number.isFinite(result.elapsedMs) && result.elapsedMs >= 0;
    const metrics = result => ({ depth: result.depth, nodes: result.nodes, elapsedMs: result.elapsedMs, budgetReached: !!result.budgetReached });
    const copyMove = move => move ? Object.freeze({ from: move.from, to: move.to }) : null;
    function keyFor(game, index, difficulty) {
      if (!LEVELS.includes(difficulty)) return null;
      const position = positionAt(game, index);if (!position) return null;
      const actual = game.moves[index];
      // 同一局面不同棋谱可能有不同实战下一着，比较结果也须进入缓存键。
      return { position, actual, key: positionKey(position, difficulty) + '|' + (actual ? actual.from + ':' + actual.to : '-') };
    }
    function peek(game, index, difficulty = 'medium') {
      const item = keyFor(game, index, difficulty);
      if (!item || !cache.has(item.key)) return null;
      const result = cache.get(item.key);cache.delete(item.key);cache.set(item.key, result);
      return { ...result, cached: true };
    }
    async function analyze(game, index, options = {}) {
      const difficulty = LEVELS.includes(options.difficulty) ? options.difficulty : 'medium', signal = options.signal;
      const item = keyFor(game, index, difficulty);
      if (!item) return { error: true };
      if (aborted(signal)) return { cancelled: true };
      const cached = peek(game, index, difficulty);if (cached) return cached;
      const { position, actual } = item;
      if (position.status !== 'playing') return { terminal: true, reason: position.reason, winner: position.winner, move: null };
      const best = await chooseMove(position, { difficulty, signal });
      if (aborted(signal) || best && best.cancelled) return { cancelled: true };
      if (!valid(best) || !best.move || !E.applyMove(position, best.move.from, best.move.to)) return { error: true };
      let comparison = null, nodes = best.nodes, elapsedMs = best.elapsedMs;
      if (actual) {
        const matched = actual.from === best.move.from && actual.to === best.move.to;
        comparison = { actual: copyMove(actual), matched, comparable: matched && best.depth > 0, loss: matched && best.depth > 0 ? 0 : null };
        if (!matched && best.depth > 0) {
          const played = await chooseMove(position, { difficulty, signal, maxDepth: best.depth, rootMove: { from: actual.from, to: actual.to } });
          if (aborted(signal) || played && played.cancelled) return { cancelled: true };
          if (valid(played)) {
            nodes += played.nodes;elapsedMs += played.elapsedMs;
            const comparable = played.depth === best.depth && played.move && played.move.from === actual.from && played.move.to === actual.to;
            comparison = { ...comparison, comparable, loss: comparable ? Math.max(0, best.score - played.score) : null, playedDepth: played.depth };
          }
        }
        comparison = Object.freeze(comparison);
      }
      const result = Object.freeze({ move: copyMove(best.move), turn: position.turn, score: best.score, redScore: best.score * (position.turn === 'red' ? 1 : -1), ...metrics(best), nodes, elapsedMs, comparison, cached: false });
      // 深度 0 只有保底着法和静态分，不当作完成的分析缓存。
      if (best.depth > 0 && (!comparison || comparison.comparable)) { cache.set(item.key, result);while (cache.size > capacity) cache.delete(cache.keys().next().value); }
      return result;
    }
    return Object.freeze({ analyze, peek, clear: () => cache.clear(), get size() { return cache.size; } });
  }
  return Object.freeze({ create, positionAt, positionKey });
});
