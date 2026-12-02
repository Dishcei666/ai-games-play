(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpiderEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const SUITS = Object.freeze(['spades', 'hearts', 'clubs', 'diamonds']);
  const DIFFICULTIES = Object.freeze([1, 2, 4]);
  const MAX_ACTIONS = 10000;
  const MAX_SAVE_BYTES = 2000000;
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const validSeed = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
  // Undo keeps only prior position arrays, never recursively serializes old states or action arrays.
  const undoPositions = new WeakMap();
  // 只认证本模块构造或完整重放过的局面；缓存命中前仍比较内容指纹，
  // 因此外部原地修改、撤销分支或伪造动作不会借对象身份绕过存档验证。
  const certificates = new WeakMap();

  function normalizeSeed(seed) {
    if (seed === undefined) return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
    if (typeof seed === 'number' && Number.isSafeInteger(seed)) return seed >>> 0;
    if (typeof seed === 'string' && seed.length <= 10000) {
      let hash = 2166136261;
      for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
      return hash >>> 0;
    }
    throw new RangeError('种子须为安全整数或字符串。');
  }

  const cardFor = (id, suits, faceUp = false) => ({ id, rank: id % 13 + 1, suit: SUITS[Math.floor(id / 13) % suits], faceUp });

  function initialGame(suits, seed) {
    let rng = seed >>> 0;
    const deck = Array.from({ length: 104 }, (_, id) => cardFor(id, suits));
    for (let i = deck.length - 1; i > 0; i--) {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(rng / 0x100000000 * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const columns = Array.from({ length: 10 }, () => []);
    for (let row = 0; row < 6; row++) for (let col = 0; col < 10; col++) {
      if (row === 5 && col >= 4) continue;
      columns[col].push(deck.shift());
    }
    for (const column of columns) column[column.length - 1] = { ...column[column.length - 1], faceUp: true };
    return certify({ version: VERSION, suits, seed, columns, stock: deck, completed: [], moves: 0, status: 'playing', actions: [] });
  }

  function createGame(options = {}) {
    if (!object(options)) throw new RangeError('请提供有效的蜘蛛纸牌配置。');
    const suits = options.suits === undefined ? 1 : options.suits;
    if (!DIFFICULTIES.includes(suits)) throw new RangeError('花色数须为 1、2 或 4。');
    return initialGame(suits, normalizeSeed(options.seed));
  }

  function validAction(action) {
    if (!object(action) || !own(action, 'type')) return false;
    if (action.type === 'deal') return Object.keys(action).length === 1;
    return action.type === 'move' && Object.keys(action).length === 4 && ['from', 'index', 'to'].every(key => own(action, key) && Number.isInteger(action[key])) && action.from >= 0 && action.from < 10 && action.to >= 0 && action.to < 10 && action.from !== action.to && action.index >= 0 && action.index < 104;
  }

  function completeSuffix(column) {
    if (column.length < 13) return false;
    const run = column.slice(-13), suit = run[0].suit;
    return run.every((card, index) => card.faceUp && card.suit === suit && card.rank === 13 - index);
  }

  // Structural validation is bounded by 104 cards plus the compact action list.
  // Save restoration additionally replays that list from the original shuffle.
  function validateState(state) {
    if (!object(state) || !['version', 'suits', 'seed', 'columns', 'stock', 'completed', 'moves', 'status', 'actions'].every(key => own(state, key))) return false;
    if (state.version !== VERSION || !DIFFICULTIES.includes(state.suits) || !validSeed(state.seed)) return false;
    if (!Array.isArray(state.columns) || state.columns.length !== 10 || !Array.isArray(state.stock) || state.stock.length > 50 || state.stock.length % 10 || !Array.isArray(state.completed) || state.completed.length > 8) return false;
    if (!Array.isArray(state.actions) || state.actions.length > MAX_ACTIONS || !Number.isSafeInteger(state.moves) || state.moves !== state.actions.length) return false;
    for (const action of state.actions) if (!validAction(action)) return false;
    if (state.actions.filter(action => action.type === 'deal').length !== (50 - state.stock.length) / 10) return false;
    if (!['playing', 'won'].includes(state.status)) return false;
    const seen = new Set();
    const validCard = card => {
      if (!object(card) || !['id', 'rank', 'suit', 'faceUp'].every(key => own(card, key)) || !Number.isInteger(card.id) || card.id < 0 || card.id >= 104 || seen.has(card.id) || typeof card.faceUp !== 'boolean') return false;
      if (card.rank !== card.id % 13 + 1 || card.suit !== SUITS[Math.floor(card.id / 13) % state.suits]) return false;
      seen.add(card.id); return true;
    };
    for (const column of state.columns) {
      if (!Array.isArray(column) || column.length > 104) return false;
      let exposed = false;
      for (const card of column) {
        if (!validCard(card) || exposed && !card.faceUp) return false;
        exposed = exposed || card.faceUp;
      }
      if (column.length && !column[column.length - 1].faceUp || completeSuffix(column)) return false;
    }
    for (const card of state.stock) if (!validCard(card) || card.faceUp) return false;
    for (const run of state.completed) {
      if (!Array.isArray(run) || run.length !== 13) return false;
      for (const card of run) if (!validCard(card) || !card.faceUp) return false;
      if (!completeSuffix(run)) return false;
    }
    if (seen.size !== 104) return false;
    const won = state.completed.length === 8 && state.stock.length === 0 && state.columns.every(column => column.length === 0);
    return (state.status === 'won') === won;
  }

  function movableSuffix(column, index) {
    if (!Number.isInteger(index) || index < 0 || index >= column.length || !column[index].faceUp) return false;
    for (let i = index + 1; i < column.length; i++) if (!column[i].faceUp || column[i].suit !== column[index].suit || column[i - 1].rank !== column[i].rank + 1) return false;
    return true;
  }

  function legalMove(state, from, index, to) {
    if (state.status !== 'playing' || state.moves >= MAX_ACTIONS || !Number.isInteger(from) || from < 0 || from >= 10 || !Number.isInteger(to) || to < 0 || to >= 10 || from === to || !movableSuffix(state.columns[from], index)) return false;
    const target = state.columns[to];
    return !target.length || target[target.length - 1].faceUp && target[target.length - 1].rank === state.columns[from][index].rank + 1;
  }

  function canMove(state, from, index, to) { return validateState(state) && legalMove(state, from, index, to); }
  function legalDeal(state) { return state.status === 'playing' && state.moves < MAX_ACTIONS && state.stock.length >= 10 && state.columns.every(column => column.length > 0); }
  function canDeal(state) { return validateState(state) && legalDeal(state); }

  function getLegalMoves(state) {
    if (!validateState(state) || state.status !== 'playing' || state.moves >= MAX_ACTIONS) return [];
    const moves = [];
    for (let from = 0; from < 10; from++) for (let index = 0; index < state.columns[from].length; index++) {
      if (!movableSuffix(state.columns[from], index)) continue;
      for (let to = 0; to < 10; to++) if (legalMove(state, from, index, to)) moves.push({ type: 'move', from, index, to });
    }
    return moves;
  }

  function settle(columns, completed) {
    for (const column of columns) {
      while (column.length) {
        if (!column[column.length - 1].faceUp) column[column.length - 1] = { ...column[column.length - 1], faceUp: true };
        if (!completeSuffix(column)) break;
        completed.push(column.splice(-13));
      }
    }
  }

  function apply(state, action, keepUndo = true, keepCertificate = true) {
    if (!validAction(action) || (action.type === 'move' ? !legalMove(state, action.from, action.index, action.to) : !legalDeal(state))) return state;
    const columns = state.columns.map(column => column.slice()), completed = state.completed.slice();
    let stock = state.stock;
    if (action.type === 'move') columns[action.to].push(...columns[action.from].splice(action.index));
    else {
      stock = state.stock.slice(10);
      for (let col = 0; col < 10; col++) columns[col].push({ ...state.stock[col], faceUp: true });
    }
    settle(columns, completed);
    const next = { ...state, columns, stock, completed, moves: state.moves + 1, status: completed.length === 8 ? 'won' : 'playing', actions: state.actions.concat({ ...action }) };
    const predecessorStamp=keepCertificate&&isCertified(state)?certificates.get(state).stamp:null;
    if (keepUndo) undoPositions.set(next, { columns: state.columns, stock: state.stock, completed: state.completed, status: state.status, previous: undoPositions.get(state), verifiedStamp:predecessorStamp });
    if (predecessorStamp!==null) certify(next);
    return next;
  }

  function move(state, from, index, to) { return validateState(state) ? apply(state, { type: 'move', from, index, to }) : state; }
  function deal(state) { return validateState(state) ? apply(state, { type: 'deal' }) : state; }

  function replay(suits, seed, actions, keepUndo) {
    let state = initialGame(suits, seed);
    for (const action of actions) {
      const next = apply(state, action, keepUndo, false);
      if (next === state) return null;
      state = next;
    }
    return certify(state);
  }

  function undo(state) {
    if (!validateState(state) || !state.actions.length) return state;
    const patch = undoPositions.get(state);
    if (!patch) return replay(state.suits, state.seed, state.actions.slice(0, -1), true) || state;
    const next = { ...state, columns: patch.columns, stock: patch.stock, completed: patch.completed, status: patch.status, moves: state.moves - 1, actions: state.actions.slice(0, -1) };
    // 前驱数组可能仍被外部旧对象引用；当前局面可信并不能证明这些旧数组未被改。
    if (patch.verifiedStamp && stamp(next)===patch.verifiedStamp) {
      if (patch.previous) undoPositions.set(next, patch.previous);
      return certify(next);
    }
    if (patch.verifiedStamp) return replay(state.suits,state.seed,state.actions.slice(0,-1),true)||state;
    // 未认证的自定义局面仍支持精确撤销，但不能凭撤销获得认证。
    if (patch.previous) undoPositions.set(next,patch.previous);
    return next;
  }

  function getPublicState(state) {
    if (!validateState(state)) return null;
    return { suits: state.suits, columns: state.columns.map(column => column.map(card => card.faceUp ? { rank: card.rank, suit: card.suit } : null)), stockCount: state.stock.length, completed: state.completed.map(run => run[0].suit), moves: state.moves, status: state.status };
  }

  function positionKey(state) {
    const cards = values => values.map(card => card.id + (card.faceUp ? 'u' : 'd')).join(',');
    return state.columns.map(cards).join('|') + ';' + cards(state.stock) + ';' + state.completed.map(cards).join('|') + ';' + state.status;
  }

  function stamp(state) {
    return JSON.stringify([state.version,state.suits,state.seed,state.moves,positionKey(state),state.actions]);
  }
  function certify(state) { certificates.set(state,{stamp:stamp(state),text:null});return state; }
  function isCertified(state) {const entry=certificates.get(state);return !!entry && entry.stamp===stamp(state);}

  function serializeState(state) {
    if (!validateState(state)) return null;
    if (!isCertified(state)) {
      const rebuilt = replay(state.suits, state.seed, state.actions, false);
      if (!rebuilt || stamp(rebuilt)!==stamp(state)) return null;
      certify(state);
    }
    const entry=certificates.get(state);
    if (entry.text===null) entry.text=JSON.stringify({ version: VERSION, suits: state.suits, seed: state.seed, actions: state.actions });
    return entry.text;
  }

  function deserializeState(raw) {
    if (typeof raw !== 'string' || raw.length > MAX_SAVE_BYTES) return null;
    try {
      const data = JSON.parse(raw);
      if (!object(data) || Object.keys(data).length !== 4 || !['version', 'suits', 'seed', 'actions'].every(key => own(data, key)) || data.version !== VERSION || !DIFFICULTIES.includes(data.suits) || !validSeed(data.seed) || !Array.isArray(data.actions) || data.actions.length > MAX_ACTIONS || !data.actions.every(validAction)) return null;
      return replay(data.suits, data.seed, data.actions, true);
    } catch (_) { return null; }
  }

  function score(state) { return validateState(state) ? Math.max(0, 500 - state.moves + 100 * state.completed.length) : 0; }

  return Object.freeze({ VERSION, SUITS, DIFFICULTIES, MAX_ACTIONS, createGame, move, deal, undo, getLegalMoves, canMove, canDeal, getPublicState, serializeState, deserializeState, validateState, score });
});
