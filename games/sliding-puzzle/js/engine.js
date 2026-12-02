(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SlidingPuzzleEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const SIZES = Object.freeze([3, 4, 5, 6]);
  const DIFFICULTIES = Object.freeze(['easy', 'standard', 'challenge']);
  const DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);
  const SOLUTION_STEP_LIMIT = 6000;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const validSize = size => SIZES.includes(size);
  const validUint32 = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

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

  function shuffleRng(seed) {
    let state = seed >>> 0;
    return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x100000000; };
  }

  const solvedBoard = size => { const board = Array(size * size).fill(0); for (let index = 0; index < board.length - 1; index++) board[index] = index + 1; return board; };
  const isSolvedBoard = (board, size) => board.length === size * size && board[board.length - 1] === 0 && board.every((value, index) => index === board.length - 1 || value === index + 1);

  function inversions(board) {
    const values = board.filter(value => value !== 0);
    let count = 0;
    for (let i = 0; i < values.length; i++) for (let j = i + 1; j < values.length; j++) if (values[i] > values[j]) count++;
    return count;
  }

  // 目标为空格在末位：奇数宽只看逆序数；偶数宽还叠加空格所在行（自下而上数）。
  function solvable(board, size) {
    const blankRowFromBottom = size - Math.floor(board.indexOf(0) / size);
    return size % 2 === 1 ? inversions(board) % 2 === 0 : (inversions(board) + blankRowFromBottom) % 2 === 1;
  }

  function createShuffle(size, seed) {
    const rng = shuffleRng(seed);
    for (let attempt = 0; attempt < 64; attempt++) {
      const board = solvedBoard(size);
      for (let i = board.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [board[i], board[j]] = [board[j], board[i]]; }
      if (!solvable(board, size)) {
        for (let i = 0; i + 1 < board.length; i++) {
          if (board[i] !== 0 && board[i + 1] !== 0) { [board[i], board[i + 1]] = [board[i + 1], board[i]]; break; }
        }
      }
      if (!isSolvedBoard(board, size)) return board;
    }
    const fallback = solvedBoard(size);
    [fallback[fallback.length - 2], fallback[fallback.length - 1]] = [fallback[fallback.length - 1], fallback[fallback.length - 2]];
    return fallback;
  }

  function createGame(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('请提供有效的数字华容道配置。');
    const size = options.size === undefined ? 4 : options.size;
    if (!validSize(size)) throw new RangeError('棋盘尺寸须为 3、4、5 或 6。');
    const seed = normalizeSeed(options.seed);
    const difficulty = options.difficulty;
    if (difficulty !== undefined && !DIFFICULTIES.includes(difficulty)) throw new RangeError('难度须为入门、标准或挑战。');
    const scramble = difficulty && difficulty !== 'challenge' ? reverseShuffle(size, seed, difficulty) : { board: createShuffle(size, seed), steps: null };
    const initial = scramble.board;
    return { version: VERSION, size, board: initial.slice(), initial, moves: 0, seed, status: 'playing', ...(difficulty === undefined ? {} : { difficulty, shuffleSteps: scramble.steps }) };
  }

  // 从目标盘面合法逆行，限制的是生成步数，不宣称是最短解长度。
  function reverseShuffle(size, seed, difficulty) {
    const rng = shuffleRng(seed), board = solvedBoard(size);
    const count = (difficulty === 'easy' ? [8, 12, 18, 24] : [30, 70, 110, 160])[size - 3];
    let blank = board.length - 1, previous = -1, steps = 0;
    for (; steps < count || isSolvedBoard(board, size); steps++) {
      const choices = neighbors(blank, size).filter(index => index !== previous);
      const next = choices[Math.floor(rng() * choices.length)];
      [board[blank], board[next]] = [board[next], board[blank]];
      previous = blank; blank = next;
    }
    return { board, steps };
  }

  function validateInitial(state) {
    if (!validateState(state)) return false;
    const rebuilt = createGame({ size: state.size, seed: state.seed, difficulty: state.difficulty });
    return state.initial.every((value, index) => value === rebuilt.initial[index]) && state.shuffleSteps === rebuilt.shuffleSteps;
  }

  const neighbors = (index, size, rotation = 0) => {
    const list = [], row = Math.floor(index / size), col = index % size;
    if (row > 0) list.push(index - size);
    if (row < size - 1) list.push(index + size);
    if (col > 0) list.push(index - 1);
    if (col < size - 1) list.push(index + 1);
    return rotation ? list.slice(rotation % list.length).concat(list.slice(0, rotation % list.length)) : list;
  };

  function moveTile(state, index) {
    if (!validateState(state) || state.status === 'solved' || state.moves === Number.MAX_SAFE_INTEGER || !Number.isInteger(index) || index < 0 || index >= state.board.length) return state;
    const blank = state.board.indexOf(0);
    if (!neighbors(blank, state.size).includes(index)) return state;
    const board = state.board.slice();
    board[blank] = board[index];
    board[index] = 0;
    return { ...state, board, moves: state.moves + 1, status: isSolvedBoard(board, state.size) ? 'solved' : 'playing' };
  }

  // 方向键指"方块朝该方向滑入空格"：返回该方块的索引，不可移动返回 -1。
  function directionTile(state, direction) {
    if (!validateState(state) || state.status === 'solved' || state.moves === Number.MAX_SAFE_INTEGER || !DIRECTIONS.includes(direction)) return -1;
    const blank = state.board.indexOf(0), size = state.size, row = Math.floor(blank / size), col = blank % size;
    if (direction === 'up') return row < size - 1 ? blank + size : -1;
    if (direction === 'down') return row > 0 ? blank - size : -1;
    if (direction === 'left') return col < size - 1 ? blank + 1 : -1;
    return col > 0 ? blank - 1 : -1;
  }

  function moveDirection(state, direction) {
    const index = directionTile(state, direction);
    return index < 0 ? state : moveTile(state, index);
  }

  function availableMoves(state) {
    if (!validateState(state) || state.status === 'solved' || state.moves === Number.MAX_SAFE_INTEGER) return [];
    return neighbors(state.board.indexOf(0), state.size);
  }

  function availableSlides(state) {
    if (!validateState(state) || state.status === 'solved') return [];
    const blank = state.board.indexOf(0), row = Math.floor(blank / state.size), col = blank % state.size;
    const remaining = Number.MAX_SAFE_INTEGER - state.moves;
    return state.board.flatMap((value, index) => value && (Math.floor(index / state.size) === row || index % state.size === col) && Math.abs(Math.floor(index / state.size) - row) + Math.abs(index % state.size - col) <= remaining ? [index] : []);
  }

  // 点击同一直线的方块时，逐块滑入空格；方向输入仍只移动相邻的一块。
  function slideTile(state, index) {
    if (!validateState(state) || state.status === 'solved' || !Number.isInteger(index) || !availableSlides(state).includes(index)) return state;
    const blank = state.board.indexOf(0), size = state.size;
    const distance = Math.abs(Math.floor(index / size) - Math.floor(blank / size)) + Math.abs(index % size - blank % size);
    if (!Number.isSafeInteger(state.moves + distance)) return state;
    const step = Math.floor(index / size) === Math.floor(blank / size) ? Math.sign(index - blank) : Math.sign(index - blank) * size;
    const board = state.board.slice();
    for (let current = blank; current !== index; current += step) { board[current] = board[current + step]; board[current + step] = 0; }
    return { ...state, board, moves: state.moves + distance, status: isSolvedBoard(board, size) ? 'solved' : 'playing' };
  }

  function resetShuffle(state) {
    if (!validateState(state)) return state;
    return { ...state, board: state.initial.slice(), moves: 0, status: 'playing' };
  }

  function validBoard(board, size) {
    if (!Array.isArray(board) || board.length !== size * size) return false;
    const seen = new Array(board.length).fill(false);
    for (const value of board) {
      if (!Number.isSafeInteger(value) || value < 0 || value >= board.length || seen[value]) return false;
      seen[value] = true;
    }
    return true;
  }

  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
    const required = ['version', 'size', 'board', 'initial', 'moves', 'seed', 'status'];
    if (!required.every(key => own(state, key)) || state.version !== VERSION || !validSize(state.size)) return false;
    if (own(state, 'difficulty') && (!DIFFICULTIES.includes(state.difficulty) || (state.difficulty === 'challenge' ? state.shuffleSteps !== null : !Number.isSafeInteger(state.shuffleSteps) || state.shuffleSteps < 1 || state.shuffleSteps > 1000))) return false;
    if (!own(state, 'difficulty') && own(state, 'shuffleSteps')) return false;
    if (!validBoard(state.board, state.size) || !validBoard(state.initial, state.size)) return false;
    if (isSolvedBoard(state.initial, state.size) || !solvable(state.initial, state.size) || !solvable(state.board, state.size)) return false;
    if (!Number.isSafeInteger(state.moves) || state.moves < 0 || !validUint32(state.seed)) return false;
    if (!['playing', 'solved'].includes(state.status)) return false;
    if ((state.status === 'solved') !== isSolvedBoard(state.board, state.size)) return false;
    if (state.moves === 0 && state.board.some((value, index) => value !== state.initial[index])) return false;
    const initialPositions = Array(state.board.length);
    state.initial.forEach((value, index) => { initialPositions[value] = index; });
    const distance = state.board.reduce((sum, value, index) => value ? sum + Math.abs(Math.floor(index / state.size) - Math.floor(initialPositions[value] / state.size)) + Math.abs(index % state.size - initialPositions[value] % state.size) : sum, 0);
    const blank = state.board.indexOf(0), initialBlank = initialPositions[0];
    const blankDistance = Math.abs(Math.floor(blank / state.size) - Math.floor(initialBlank / state.size)) + Math.abs(blank % state.size - initialBlank % state.size);
    if (state.moves < distance || state.moves % 2 !== blankDistance % 2) return false;
    return true;
  }

  // —— 求解器：分层归位（行 → 列 → 剩余 3×3 A*）；只有完整 3×3 盘面保证最短 ——

  function applyTileMove(board, index) {
    const blank = board.indexOf(0);
    board[blank] = board[index];
    board[index] = 0;
    return index;
  }

  // 把空格移到 target：返回途经的方块索引序列（不改变 locked 格），不可达返回 null。
  function blankRoute(board, size, target, blocked, rotation = 0, control) {
    const blank = board.indexOf(0);
    if (blank === target) return [];
    const previous = new Map([[blank, -1]]);
    const queue = [blank];
    for (let head = 0; head < queue.length; head++) {
      if (control) control.tick();
      const current = queue[head];
      for (const next of neighbors(current, size, rotation)) {
        if (previous.has(next) || blocked.has(next)) continue;
        previous.set(next, current);
        if (next === target) { const path = []; let step = target; while (previous.get(step) !== -1) { path.unshift(step); step = previous.get(step); } return path; }
        queue.push(next);
      }
    }
    return null;
  }

  // 把 from 处方块推送到 to：在 (空格位置, 方块位置) 上广搜，返回依次被移动方块的索引序列。
  function tileRoute(board, size, from, to, locked, rotation = 0, control) {
    if (from === to) return [];
    const start = board.indexOf(0), cells = board.length;
    const key = (blank, tile) => blank * cells + tile;
    const startKey = key(start, from);
    const parent = new Map([[startKey, null]]);
    const queue = [[start, from]];
    for (let head = 0; head < queue.length; head++) {
      if (control) control.tick();
      const [blank, tile] = queue[head];
      for (const next of neighbors(blank, size, rotation)) {
        const push = next === tile;
        if (!push && locked.has(next)) continue;
        const newTile = push ? blank : tile;
        const nextKey = key(next, newTile);
        if (parent.has(nextKey)) continue;
        parent.set(nextKey, { from: key(blank, tile), moved: push ? tile : next });
        if (newTile === to) {
          const sequence = [];
          for (let k = nextKey; k !== startKey; k = parent.get(k).from) sequence.unshift(parent.get(k).moved);
          return sequence;
        }
        queue.push([next, newTile]);
      }
    }
    return null;
  }

  function solveBoard(board, size, rotation = 0, preserveCorrect = false, control) {
    // 分层求解：普通格直接归位；每行/列最后两格因"角落只能从左侧进入、邻格在两侧落锁后成为死口袋"
    // 必须成对处理——倒数第二块先暂存角落、行/列末块到其外侧，再旋转入位。搭档无条件预置到角落远格
    // 并冻结（角落格被冻结不会切断连通），杜绝"冻结格堵走廊"类死锁。剩余 3×3 交给 A* 精确收尾。
    // rotation 只改变各广搜的邻居探索顺序；preserveCorrect 把"当前已在目标格的方块"视为不可打扰，
    // 让接近复原的局面得到简短提示解——若因此无解，由上层回退到普通形态。
    const work = board.slice();
    const locked = new Set();
    const steps = [];
    const index = (row, col) => row * size + col;
    const routeTo = (value, target, blocked) => {
      const from = work.indexOf(value);
      if (from === target) return [];
      let full = blocked;
      if (preserveCorrect) {
        full = new Set(blocked);
        for (let i = 0; i + 1 < work.length; i++) if (work[i] === i + 1) full.add(i);
      }
      return tileRoute(work, size, from, target, full, rotation, control);
    };
    const place = (value, target) => {
      const route = routeTo(value, target, locked);
      if (route === null) return false;
      for (const tileIndex of route) steps.push(applyTileMove(work, tileIndex));
      locked.add(target);
      return true;
    };
    const placeFree = (value, target) => {
      const route = routeTo(value, target, locked);
      if (route === null) return false;
      for (const tileIndex of route) steps.push(applyTileMove(work, tileIndex));
      return true;
    };
    const finishRow = row => {
      for (let col = 0; col <= size - 3; col++) if (!place(row * size + col + 1, index(row, col))) return false;
      const last = index(row, size - 1), second = index(row, size - 2), below = index(row + 1, size - 1);
      const valueU = row * size + size - 1, valueV = row * size + size;
      if (work.indexOf(valueU) === second && work.indexOf(valueV) === last) { locked.add(second); locked.add(last); return true; }
      // 搭档无条件预置到左下角落并冻结：角落格被冻结不会切断自由区连通，杜绝"冻结格堵走廊"类死锁。
      if (!placeFree(valueV, index(size - 1, 0))) return false;
      const frozen = new Set(locked); frozen.add(work.indexOf(valueV));
      let route = routeTo(valueU, last, frozen);
      if (route === null) return false;
      for (const tileIndex of route) steps.push(applyTileMove(work, tileIndex));
      locked.add(last);
      if (!place(valueV, below)) return false;
      const blankSteps = blankRoute(work, size, second, locked, rotation, control);
      if (blankSteps === null) return false;
      for (const tileIndex of blankSteps) steps.push(applyTileMove(work, tileIndex));
      steps.push(applyTileMove(work, last));
      steps.push(applyTileMove(work, below));
      locked.add(second);
      locked.delete(below);
      return true;
    };
    const finishColumn = col => {
      if (!place((size - 3) * size + col + 1, index(size - 3, col))) return false;
      const bottom = index(size - 1, col), secondBottom = index(size - 2, col), right = index(size - 1, col + 1);
      const valueU = (size - 2) * size + col + 1, valueV = (size - 1) * size + col + 1;
      if (work.indexOf(valueU) === secondBottom && work.indexOf(valueV) === bottom) { locked.add(secondBottom); locked.add(bottom); return true; }
      // 同理：搭档预置到剩余区域右上角落并冻结。
      if (!placeFree(valueV, index(size - 3, size - 1))) return false;
      const frozen = new Set(locked); frozen.add(work.indexOf(valueV));
      const route = routeTo(valueU, bottom, frozen);
      if (route === null) return false;
      for (const tileIndex of route) steps.push(applyTileMove(work, tileIndex));
      locked.add(bottom);
      if (!place(valueV, right)) return false;
      const blankSteps = blankRoute(work, size, secondBottom, locked, rotation, control);
      if (blankSteps === null) return false;
      for (const tileIndex of blankSteps) steps.push(applyTileMove(work, tileIndex));
      steps.push(applyTileMove(work, bottom));
      steps.push(applyTileMove(work, right));
      locked.add(secondBottom);
      locked.delete(right);
      return true;
    };
    for (let row = 0; row <= size - 4; row++) if (!finishRow(row)) return null;
    for (let col = 0; col <= size - 4; col++) if (!finishColumn(col)) return null;
    return solveCorner(work, size, locked, steps, rotation, preserveCorrect, control) ? steps : null;
  }

  class MinHeap {
    constructor() { this.items = []; this.serial = 0; }
    less(a, b) { return a.f < b.f || a.f === b.f && (a.g > b.g || a.g === b.g && a.serial < b.serial); }
    push(node) {
      node.serial = this.serial++;
      const a = this.items; a.push(node);
      for (let i = a.length - 1; i > 0;) { const p = Math.floor((i - 1) / 2); if (!this.less(a[i], a[p])) break; [a[i], a[p]] = [a[p], a[i]]; i = p; }
    }
    pop() {
      const a = this.items, first = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        for (let i = 0;;) { let best = i; const left = i * 2 + 1, right = left + 1; if (left < a.length && this.less(a[left], a[best])) best = left; if (right < a.length && this.less(a[right], a[best])) best = right; if (best === i) break; [a[i], a[best]] = [a[best], a[i]]; i = best; }
      }
      return first;
    }
    get length() { return this.items.length; }
  }

  function solveCorner(board, size, locked, steps, rotation = 0, preserveCorrect = false, control) {
    // 最后 3×3 使用具有 gScore 更新的小顶堆 A*；全盘为 3×3 时得到最短解。
    const cells = [];
    for (let row = size - 3; row < size; row++) for (let col = size - 3; col < size; col++) cells.push(row * size + col);
    const position = new Map(cells.map((cell, i) => [cell, i]));
    const goalValues = cells.map((cell, i) => i === 8 ? 0 : Math.floor(cell / size) * size + cell % size + 1);
    const goalSlot = new Map(goalValues.map((value, i) => [value, i]));
    const encode = values => String.fromCharCode(...values.map(value => value + 1));
    const goalKey = encode(goalValues);
    const startValues = cells.map(cell => board[cell]);
    if (!startValues.every(value => goalSlot.has(value))) return false;
    if (encode(startValues) === goalKey) return true;
    const adjacency = cells.map(cell => neighbors(cell, size, rotation).filter(next => position.has(next)).map(next => position.get(next)));
    const heuristic = values => { let sum = 0; for (let i = 0; i < 9; i++) { const value = values[i]; if (!value) continue; const target = goalSlot.get(value); sum += Math.abs(Math.floor(i / 3) - Math.floor(target / 3)) + Math.abs(i % 3 - target % 3); } return sum; };
    const open = new MinHeap(), startKey = encode(startValues);
    open.push({ key: startKey, g: 0, f: heuristic(startValues) });
    const parent = new Map([[startKey, null]]), scores = new Map([[startKey, 0]]);
    while (open.length) {
      if (control) control.tick();
      const node = open.pop();
      if (node.g !== scores.get(node.key)) continue;
      if (node.key === goalKey) {
        const sequence = [];
        for (let k = goalKey; parent.get(k); k = parent.get(k).from) sequence.unshift(parent.get(k).moved);
        for (const tile of sequence) steps.push(applyTileMove(board, tile));
        return true;
      }
      const values = [];
      for (let i = 0; i < 9; i++) values.push(node.key.charCodeAt(i) - 1);
      const blank = values.indexOf(0);
      for (const next of adjacency[blank]) {
        if (preserveCorrect && values[next] === goalValues[next]) continue;
        const nextValues = values.slice();
        nextValues[blank] = nextValues[next];
        nextValues[next] = 0;
        const nextKey = encode(nextValues);
        const nextG = node.g + 1;
        if (scores.has(nextKey) && scores.get(nextKey) <= nextG) continue;
        scores.set(nextKey, nextG);
        parent.set(nextKey, { from: node.key, moved: cells[next] });
        open.push({ key: nextKey, g: nextG, f: nextG + heuristic(nextValues) });
      }
    }
    return false;
  }

  function verifySolution(state, steps, control) {
    if (!Array.isArray(steps) || steps.length > SOLUTION_STEP_LIMIT || steps.length > Number.MAX_SAFE_INTEGER - state.moves) return false;
    const replay = state.board.slice();
    for (const tile of steps) {
      if (control) control.tick();
      if (!Number.isInteger(tile) || !neighbors(replay.indexOf(0), state.size).includes(tile)) return false;
      applyTileMove(replay, tile);
    }
    return isSolvedBoard(replay, state.size);
  }

  function analyzeSolution(state, options = {}) {
    const method = state && state.size === 3 ? 'a-star' : 'layered';
    const invalid = { steps: null, nodes: 0, elapsedMs: 0, status: 'invalid', optimal: false, method };
    if (!validateState(state) || !options || typeof options !== 'object' || Array.isArray(options)) return invalid;
    const timeLimitMs = options.timeLimitMs === undefined ? options.maxMs === undefined ? 250 : options.maxMs : options.timeLimitMs;
    const maxNodes = options.maxNodes === undefined ? 250000 : options.maxNodes;
    if (!Number.isFinite(timeLimitMs) || timeLimitMs < 0 || timeLimitMs > 5000 || !Number.isSafeInteger(maxNodes) || maxNodes < 0 || maxNodes > 2000000 || options.shouldCancel !== undefined && typeof options.shouldCancel !== 'function' || options.now !== undefined && typeof options.now !== 'function') return invalid;
    const now = options.now || (() => typeof performance !== 'undefined' ? performance.now() : Date.now());
    let started, elapsedMs = 0, nodes = 0;
    try { started = now(); if (!Number.isFinite(started)) return invalid; } catch (_) { return invalid; }
    const result = (status, steps = null) => ({ steps, nodes, elapsedMs, status, optimal: state.size === 3 && (status === 'solved' || status === 'already-solved'), method });
    if (state.status === 'solved') return result('already-solved', []);
    const interrupted = {};
    let stopReason;
    const control = { tick(weight = 1) {
      if (options.shouldCancel && options.shouldCancel() || options.signal && options.signal.aborted) { stopReason = 'cancelled'; throw interrupted; }
      if (nodes + weight > maxNodes) { stopReason = 'node-limit'; throw interrupted; }
      nodes += weight;
      elapsedMs = Math.max(0, now() - started);
      if (!Number.isFinite(elapsedMs) || elapsedMs >= timeLimitMs) { stopReason = 'timeout'; throw interrupted; }
    } };
    try {
      control.tick(0);
      if (state.size === 3) {
        const steps = [];
        if (solveCorner(state.board.slice(), 3, new Set(), steps, 0, false, control) && verifySolution(state, steps, control)) return result('solved', steps);
      } else {
        // 已归位块保护仅影响优先解法；失败时尝试普通分层，全过程共用预算。
        for (let rotation = 0; rotation < 8; rotation++) {
          const steps = solveBoard(state.board, state.size, rotation, true, control);
          if (steps && verifySolution(state, steps, control)) return result('solved', steps);
        }
        const plain = solveBoard(state.board, state.size, 0, false, control);
        if (plain && verifySolution(state, plain, control)) return result('solved', plain);
      }
      return result('not-found');
    } catch (error) {
      return result(error === interrupted ? stopReason : 'not-found');
    }
  }

  function solution(state, options) {
    const result = analyzeSolution(state, options);
    return result.status === 'solved' ? result.steps : null;
  }

  function hint(state, options) {
    if (!validateState(state) || state.status === 'solved') return null;
    const steps = solution(state, options);
    if (!steps || !steps.length || !availableMoves(state).includes(steps[0])) return null;
    return { index: steps[0], value: state.board[steps[0]] };
  }

  return Object.freeze({ VERSION, SIZES, DIFFICULTIES, DIRECTIONS, createGame, moveTile, slideTile, availableSlides, moveDirection, directionTile, availableMoves, resetShuffle, validateState, validateInitial, analyzeSolution, solution, hint, isSolved: state => validateState(state) && isSolvedBoard(state.board, state.size) });
});
