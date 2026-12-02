(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Game2048Engine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const SIZES = Object.freeze([4, 5, 6]);
  const DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);
  const MAX_TILE = 2 ** 52;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const validSize = size => SIZES.includes(size);
  const validTile = value => value === 0 || Number.isSafeInteger(value) && value >= 2 && value <= MAX_TILE && 2 ** Math.round(Math.log2(value)) === value;
  const validUint32 = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
  const validIndex = (state, index) => Number.isInteger(index) && index >= 0 && index < state.board.length;

  function normalizeSeed(seed) {
    if (seed === undefined) return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
    if (typeof seed === 'number' && Number.isSafeInteger(seed)) return seed >>> 0;
    if (typeof seed === 'string' && seed.length <= 10000) {
      let hash = 2166136261;
      for (let index = 0; index < seed.length; index++) hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
      return hash >>> 0;
    }
    throw new RangeError('种子须为安全整数或字符串。');
  }

  function random(rngState) {
    const next = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return { rngState: next, value: next / 0x100000000 };
  }

  function spawn(board, rngState) {
    const empty = [];
    for (let index = 0; index < board.length; index++) if (board[index] === 0) empty.push(index);
    if (!empty.length) return { board, rngState };
    const position = random(rngState), tile = random(position.rngState);
    const next = board.slice();
    next[empty[Math.floor(position.value * empty.length)]] = tile.value < 0.9 ? 2 : 4;
    return { board: next, rngState: tile.rngState };
  }

  function createGame(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('请提供有效的 2048 配置。');
    const size = options.size === undefined ? 4 : options.size;
    if (!validSize(size)) throw new RangeError('棋盘尺寸须为 4、5 或 6。');
    const seed = normalizeSeed(options.seed);
    const first = spawn(Array(size * size).fill(0), seed), second = spawn(first.board, first.rngState);
    return { version: VERSION, size, board: second.board, score: 0, moves: 0, seed, rngState: second.rngState, status: 'playing', won: false };
  }

  function lineIndices(size, direction, line) {
    const indices = [];
    for (let offset = 0; offset < size; offset++) {
      if (direction === 'left') indices.push(line * size + offset);
      else if (direction === 'right') indices.push(line * size + size - 1 - offset);
      else if (direction === 'up') indices.push(offset * size + line);
      else indices.push((size - 1 - offset) * size + line);
    }
    return indices;
  }

  function slide(board, size, direction) {
    const next = Array(size * size).fill(0), merges = [], movements = [], mergeSources = [];
    let scoreGain = 0;
    for (let line = 0; line < size; line++) {
      const indices = lineIndices(size, direction, line), sources = indices.filter(index => board[index]), values = sources.map(index => board[index]);
      let target = 0;
      for (let index = 0; index < values.length; index++) {
        const value = values[index];
        if (index + 1 < values.length && value === values[index + 1] && value <= MAX_TILE / 2) {
          const combined = value * 2;
          next[indices[target]] = combined;
          scoreGain += combined;
          merges.push(indices[target]);
          mergeSources.push({ to: indices[target], from: [sources[index], sources[index + 1]], value: combined });
          movements.push({ from: sources[index], to: indices[target], value, merged: true }, { from: sources[index + 1], to: indices[target], value, merged: true });
          index++;
        } else { next[indices[target]] = value; movements.push({ from: sources[index], to: indices[target], value, merged: false }); }
        target++;
      }
    }
    return { board: next, scoreGain, changed: board.some((value, index) => value !== next[index]), merges, movements, mergeSources };
  }

  function hasMoves(board, size) {
    if (board.some(value => value === 0)) return true;
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
      const index = row * size + col, value = board[index];
      if (value > MAX_TILE / 2) continue;
      if (col + 1 < size && board[index + 1] === value || row + 1 < size && board[index + size] === value) return true;
    }
    return false;
  }

  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
    const required = ['version', 'size', 'board', 'score', 'moves', 'seed', 'rngState', 'status', 'won'];
    if (!required.every(key => own(state, key)) || state.version !== VERSION || !validSize(state.size)) return false;
    if (!Array.isArray(state.board) || state.board.length !== state.size * state.size || !Array.from(state.board).every(validTile)) return false;
    if (!Number.isSafeInteger(state.board.reduce((sum, value) => sum + value, 0))) return false;
    if (!Number.isSafeInteger(state.score) || state.score < 0 || state.score % 4 !== 0 || !Number.isSafeInteger(state.moves) || state.moves < 0) return false;
    if (!validUint32(state.seed) || !validUint32(state.rngState) || !['playing', 'lost'].includes(state.status) || typeof state.won !== 'boolean') return false;
    if (state.board.some(value => value >= 2048) && !state.won) return false;
    return (state.status === 'playing') === hasMoves(state.board, state.size);
  }

  function previewMove(state, direction) {
    if (!validateState(state) || !DIRECTIONS.includes(direction)) return null;
    return slide(state.board, state.size, direction);
  }

  function availableMoves(state) {
    if (!validateState(state) || state.status === 'lost') return [];
    // Clearing the final value leaves an empty board; a directional input seeds it again.
    if (state.board.every(value => value === 0)) return DIRECTIONS.slice();
    return DIRECTIONS.filter(direction => slide(state.board, state.size, direction).changed);
  }

  function canMove(state, direction) {
    if (!validateState(state) || state.status === 'lost') return false;
    return direction === undefined ? hasMoves(state.board, state.size) : availableMoves(state).includes(direction);
  }

  function move(state, direction) {
    if (!validateState(state) || state.status === 'lost' || !DIRECTIONS.includes(direction)) return state;
    const result = slide(state.board, state.size, direction), empty = state.board.every(value => value === 0);
    if (!result.changed && !empty) return state;
    const score = state.score + result.scoreGain;
    if (!Number.isSafeInteger(score) || !Number.isSafeInteger(state.moves + 1) || !Number.isSafeInteger(result.scoreGain)) return state;
    const generated = spawn(result.board, state.rngState), board = generated.board;
    return { ...state, board, score, moves: state.moves + 1, rngState: generated.rngState, status: hasMoves(board, state.size) ? 'playing' : 'lost', won: state.won || board.some(value => value >= 2048) };
  }

  function maxTile(state) {
    return validateState(state) ? Math.max(...state.board) : 0;
  }

  // 动画描述属于一次动作的输出，不写入规则状态或存档，不消耗额外随机数。
  function moveWithDetails(state, direction) {
    const next = move(state, direction);
    if (next === state) return { state, movements: [], merges: [], spawn: null };
    const preview = slide(state.board, state.size, direction);
    const index = next.board.findIndex((value, at) => value !== 0 && preview.board[at] === 0);
    return { state: next, movements: preview.movements, merges: preview.mergeSources, spawn: index < 0 ? null : { index, value: next.board[index] } };
  }

  function swap(state, first, second) {
    if (!validateState(state) || !validIndex(state, first) || !validIndex(state, second) || first === second || !state.board[first] || !state.board[second] || state.board[first] === state.board[second]) return state;
    const board = state.board.slice();
    [board[first], board[second]] = [board[second], board[first]];
    return { ...state, board, status: hasMoves(board, state.size) ? 'playing' : 'lost' };
  }

  function clearValue(state, value) {
    if (!validateState(state) || !validTile(value) || value === 0 || !state.board.includes(value)) return state;
    const board = state.board.map(tile => tile === value ? 0 : tile);
    return { ...state, board, status: 'playing' };
  }

  return Object.freeze({ VERSION, SIZES, DIRECTIONS, createGame, previewMove, move, moveWithDetails, canMove, availableMoves, maxTile, swap, clearValue, validateState });
});
