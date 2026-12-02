(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MinesweeperEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const PRESETS = Object.freeze(Object.assign(Object.create(null), {
    easy: Object.freeze({ rows: 9, cols: 9, mines: 10 }),
    medium: Object.freeze({ rows: 16, cols: 16, mines: 40 }),
    hard: Object.freeze({ rows: 16, cols: 30, mines: 99 })
  }));
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const active = state => state && (state.status === 'ready' || state.status === 'playing');
  const validIndex = (state, index) => Number.isInteger(index) && index >= 0 && index < state.rows * state.cols;
  const maxMines = (rows, cols) => Math.min(rows * cols - 9, Math.floor(rows * cols * 35 / 100));
  const validDimensions = (rows, cols) => Number.isInteger(rows) && rows >= 8 && rows <= 24 && Number.isInteger(cols) && cols >= 8 && cols <= 30;

  function normalizeSeed(seed) {
    if (seed === undefined) return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
    if (typeof seed === 'number' && Number.isFinite(seed)) return Math.trunc(seed) >>> 0;
    if (typeof seed === 'string') {
      let hash = 2166136261;
      for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
      return hash >>> 0;
    }
    throw new RangeError('种子必须是有限数字或字符串。');
  }

  function randomSource(seed) {
    let value = seed >>> 0;
    return function () {
      value = (value + 0x6d2b79f5) >>> 0;
      let next = Math.imul(value ^ value >>> 15, 1 | value);
      next ^= next + Math.imul(next ^ next >>> 7, 61 | next);
      return ((next ^ next >>> 14) >>> 0) / 0x100000000;
    };
  }

  function createGame(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('请提供有效的扫雷配置。');
    const rows = options.rows === undefined ? 9 : options.rows;
    const cols = options.cols === undefined ? 9 : options.cols;
    const mines = options.mines === undefined ? 10 : options.mines;
    if (!validDimensions(rows, cols) || !Number.isInteger(mines) || mines < 1 || mines > maxMines(rows, cols)) {
      throw new RangeError('棋盘须为 8–24 行、8–30 列，雷数须为 1 至格数的 35%。');
    }
    const size = rows * cols;
    return {
      version: VERSION, rows, cols, mineCount: mines, seed: normalizeSeed(options.seed),
      board: null, counts: null, revealed: Array(size).fill(false), flags: Array(size).fill(false),
      status: 'ready', firstIndex: null, exploded: null, moves: 0
    };
  }

  function neighbors(rows, cols, index) {
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 ||
        !Number.isInteger(index) || index < 0 || index >= rows * cols) return [];
    const row = Math.floor(index / cols), col = index % cols, result = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const r = row + dr, c = col + dc;
        if ((dr !== 0 || dc !== 0) && r >= 0 && r < rows && c >= 0 && c < cols) result.push(r * cols + c);
      }
    }
    return result;
  }

  function layMines(state, firstIndex) {
    const size = state.rows * state.cols;
    const excluded = new Set([firstIndex, ...neighbors(state.rows, state.cols, firstIndex)]);
    const available = Array.from({ length: size }, (_, i) => i).filter(i => !excluded.has(i));
    const board = Array(size).fill(0), random = randomSource(state.seed);
    // Partial Fisher–Yates: every eligible layout has equal probability, with no duplicate mines.
    for (let i = 0; i < state.mineCount; i++) {
      const target = i + Math.floor(random() * (available.length - i));
      [available[i], available[target]] = [available[target], available[i]];
      board[available[i]] = 1;
    }
    const counts = Array.from({ length: size }, (_, i) => neighbors(state.rows, state.cols, i).reduce((sum, j) => sum + board[j], 0));
    return { ...state, board, counts, firstIndex, status: 'playing' };
  }

  function flood(state, starts, revealed) {
    const queue = starts.slice();
    for (let head = 0; head < queue.length; head++) {
      const index = queue[head];
      if (revealed[index] || state.flags[index] || state.board[index]) continue;
      revealed[index] = true;
      if (state.counts[index] === 0) {
        for (const next of neighbors(state.rows, state.cols, index)) {
          if (!revealed[next] && !state.flags[next] && !state.board[next]) queue.push(next);
        }
      }
    }
  }

  function finishReveal(state, revealed, exploded) {
    const status = exploded !== null ? 'lost' : revealed.every((open, i) => state.board[i] || open) ? 'won' : 'playing';
    return { ...state, revealed, status, exploded, moves: state.moves + 1 };
  }

  function reveal(state, index) {
    if (!active(state) || !validIndex(state, index) || state.flags[index] || state.revealed[index]) return state;
    const next = state.status === 'ready' ? layMines(state, index) : state;
    const revealed = next.revealed.slice();
    if (next.board[index]) {
      revealed[index] = true;
      return finishReveal(next, revealed, index);
    }
    flood(next, [index], revealed);
    return finishReveal(next, revealed, null);
  }

  function toggleFlag(state, index) {
    if (!active(state) || !validIndex(state, index) || state.revealed[index]) return state;
    const flags = state.flags.slice();
    flags[index] = !flags[index];
    // Only moves during an active round count; flagging on a still-ready board is free.
    return { ...state, flags, moves: state.status === 'playing' ? state.moves + 1 : state.moves };
  }

  function chord(state, index) {
    if (!state || state.status !== 'playing' || !validIndex(state, index) || !state.revealed[index] || state.counts[index] === 0) return state;
    const around = neighbors(state.rows, state.cols, index);
    if (around.filter(i => state.flags[i]).length !== state.counts[index]) return state;
    const targets = around.filter(i => !state.flags[i] && !state.revealed[i]);
    if (!targets.length) return state;
    const revealed = state.revealed.slice();
    const mines = targets.filter(i => state.board[i]);
    for (const mine of mines) revealed[mine] = true;
    flood(state, targets, revealed);
    return finishReveal(state, revealed, mines.length ? mines[0] : null);
  }

  function countFlags(state) { return state.flags.reduce((sum, flagged) => sum + Number(flagged), 0); }
  function countRevealed(state) { return state.revealed.reduce((sum, open) => sum + Number(open), 0); }

  function getPublicState(state) {
    return {
      rows: state.rows, cols: state.cols, mineCount: state.mineCount, status: state.status,
      cells: state.revealed.map((revealed, i) => ({
        revealed, flagged: state.flags[i], value: revealed && state.board && !state.board[i] ? state.counts[i] : null
      }))
    };
  }

  function denseArray(value, size, predicate) {
    if (!Array.isArray(value) || value.length !== size) return false;
    for (let i = 0; i < size; i++) if (!own(value, i) || !predicate(value[i])) return false;
    return true;
  }

  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
    const prototype = Object.getPrototypeOf(state);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const fields = ['version', 'rows', 'cols', 'mineCount', 'seed', 'board', 'counts', 'revealed', 'flags', 'status', 'firstIndex', 'exploded', 'moves'];
    if (!fields.every(field => own(state, field)) || state.version !== VERSION || !validDimensions(state.rows, state.cols)) return false;
    const size = state.rows * state.cols;
    if (!Number.isInteger(state.mineCount) || state.mineCount < 1 || state.mineCount > maxMines(state.rows, state.cols) ||
        !Number.isInteger(state.seed) || state.seed < 0 || state.seed > 0xffffffff ||
        !Number.isSafeInteger(state.moves) || state.moves < 0 ||
        !['ready', 'playing', 'won', 'lost'].includes(state.status)) return false;
    if (!denseArray(state.revealed, size, value => typeof value === 'boolean') ||
        !denseArray(state.flags, size, value => typeof value === 'boolean') ||
        state.revealed.some((open, i) => open && state.flags[i])) return false;
    if (state.status === 'ready') {
      return state.board === null && state.counts === null && state.firstIndex === null && state.exploded === null && !state.revealed.some(Boolean);
    }
    if (!validIndex(state, state.firstIndex) || state.moves < 1 ||
        !denseArray(state.board, size, value => value === 0 || value === 1) ||
        !denseArray(state.counts, size, value => Number.isInteger(value) && value >= 0 && value <= 8) ||
        state.board.reduce((sum, mine) => sum + mine, 0) !== state.mineCount) return false;
    if ([state.firstIndex, ...neighbors(state.rows, state.cols, state.firstIndex)].some(i => state.board[i])) return false;
    if (!state.revealed[state.firstIndex]) return false;
    for (let i = 0; i < size; i++) {
      if (state.counts[i] !== neighbors(state.rows, state.cols, i).reduce((sum, j) => sum + state.board[j], 0)) return false;
    }
    const allSafeOpen = state.revealed.every((open, i) => state.board[i] || open);
    const anyMineOpen = state.revealed.some((open, i) => open && state.board[i]);
    if (state.status === 'lost') {
      return validIndex(state, state.exploded) && state.board[state.exploded] === 1 && state.revealed[state.exploded];
    }
    if (state.exploded !== null || anyMineOpen) return false;
    return state.status === 'won' ? allSafeOpen : !allSafeOpen;
  }

  function threeBV(state) {
    if (!state.board || !state.counts) return null;
    const visited = Array(state.rows * state.cols).fill(false);
    let total = 0;
    for (let i = 0; i < visited.length; i++) {
      if (state.board[i] || state.counts[i] !== 0 || visited[i]) continue;
      total++;
      const queue = [i]; visited[i] = true;
      for (let head = 0; head < queue.length; head++) {
        for (const next of neighbors(state.rows, state.cols, queue[head])) {
          if (visited[next] || state.board[next]) continue;
          visited[next] = true;
          if (state.counts[next] === 0) queue.push(next);
        }
      }
    }
    for (let i = 0; i < visited.length; i++) if (!state.board[i] && !visited[i]) total++;
    return total;
  }

  return Object.freeze({ VERSION, PRESETS, createGame, neighbors, reveal, toggleFlag, chord, countFlags, countRevealed, getPublicState, validateState, threeBV });
});
