(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpiderHints = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // This module accepts the public projection only. Hidden cards are null;
  // neither card IDs, the stock, the seed nor the action ledger are needed.
  const SUITS = Object.freeze(['spades', 'hearts', 'clubs', 'diamonds']);
  const MAX_ACTIONS = 10000; // Matches the rule engine's persisted action limit.
  const allowedSuits = count => count === 1 ? SUITS.slice(0, 1) : count === 2 ? SUITS.slice(0, 2) : SUITS;

  function validView(view) {
    if (!view || typeof view !== 'object' || Array.isArray(view) || ![1, 2, 4].includes(view.suits)) return false;
    const { columns, stockCount, completed, moves, status } = view;
    if (!Array.isArray(columns) || columns.length !== 10 || !Array.isArray(completed) || completed.length > 8 ||
        !Number.isSafeInteger(stockCount) || stockCount < 0 || stockCount > 50 || stockCount % 10 !== 0 ||
        !Number.isSafeInteger(moves) || moves < 0 || moves > MAX_ACTIONS || !['playing', 'won'].includes(status)) return false;
    const allowed = allowedSuits(view.suits), counts = new Map();
    let total = stockCount + completed.length * 13;
    const countCard = (rank, suit) => {
      const key = suit + ':' + rank, next = (counts.get(key) || 0) + 1;
      if (next > 8 / view.suits) return false;
      counts.set(key, next);return true;
    };
    for (const suit of completed) {
      if (!allowed.includes(suit)) return false;
      for (let rank = 1; rank <= 13; rank++) if (!countCard(rank, suit)) return false;
    }
    for (const column of columns) {
      if (!Array.isArray(column) || column.length > 104) return false;
      total += column.length;let faceUp = false;
      for (let index = 0; index < column.length; index++) {
        const card = column[index];
        if (card === null) { if (faceUp || index === column.length - 1) return false;continue; }
        if (!card || typeof card !== 'object' || Array.isArray(card) || !Number.isInteger(card.rank) || card.rank < 1 || card.rank > 13 ||
            !allowed.includes(card.suit) || !countCard(card.rank, card.suit)) return false;
        faceUp = true;
      }
    }
    return total === 104 && (status === 'won' ? completed.length === 8 && stockCount === 0 && columns.every(column => !column.length) : completed.length < 8);
  }

  function movesFor(columns) {
    const moves = [];
    for (let from = 0; from < 10; from++) {
      const source = columns[from];
      for (let index = source.length - 1; index >= 0; index--) {
        const first = source[index];
        if (first === null) break;
        if (index < source.length - 1 && (first.suit !== source[index + 1].suit || first.rank !== source[index + 1].rank + 1)) break;
        for (let to = 0; to < 10; to++) {
          if (from === to) continue;
          const target = columns[to], last = target[target.length - 1];
          if (!target.length || last.rank === first.rank + 1) moves.push({ type: 'move', from, index, to });
        }
      }
    }
    return moves;
  }

  function listMoves(view) {
    return validView(view) && view.status === 'playing' && view.moves < MAX_ACTIONS ? movesFor(view.columns) : [];
  }

  function completesRun(source, index, target) {
    const joined = target.concat(source.slice(index));
    if (joined.length < 13) return false;
    const suffix = joined.slice(-13), suit = suffix[0] && suffix[0].suit;
    return suffix.every((card, offset) => card !== null && card.suit === suit && card.rank === 13 - offset);
  }

  function evaluate(columns, move) {
    const source = columns[move.from], target = columns[move.to], first = source[move.index];
    const previous = move.index > 0 ? source[move.index - 1] : null, last = target[target.length - 1];
    const joinsSuit = !!last && last.suit === first.suit;
    const breaksSuit = !!previous && previous.suit === first.suit && previous.rank === first.rank + 1;
    const reveals = move.index > 0 && source[move.index - 1] === null;
    const emptying = move.index === 0 && target.length > 0;
    const complete = completesRun(source, move.index, target);
    const wholeToEmpty = move.index === 0 && target.length === 0;
    const score = (complete ? 2000 : 0) + (reveals ? 400 : 0) + (joinsSuit ? 150 : 0) - (breaksSuit ? 170 : 0) +
      (emptying ? 100 : 0) - (target.length === 0 ? 15 : 0) - (wholeToEmpty ? 1000 : 0);
    const position = '把第 ' + (move.from + 1) + ' 列的牌组移到第 ' + (move.to + 1) + ' 列';
    if (complete) return { score, tier: 'complete', reason: position + '，可整理出一组同花 K 到 A。' };
    if (reveals) return { score, tier: 'reveal', reason: position + '，先翻开下方的暗牌，增加可见选择。' };
    if (joinsSuit && !breaksSuit) return { score, tier: 'same-suit', reason: position + '，接成更长的同花降序牌组。' };
    if (emptying) return { score, tier: 'space', reason: position + '，腾出一列作为调整空间。' };
    return { score, tier: 'reorganize', reason: position + '，这是一个合法调整；不保证优于其他走法。' };
  }

  function choose(view) {
    if (!validView(view)) return { type: 'none', tier: 'none', reason: '当前公开盘面无效，无法提供提示。' };
    if (view.status === 'won') return { type: 'none', tier: 'none', reason: '八组同花顺已全部收齐。' };
    if (view.moves >= MAX_ACTIONS) return { type: 'none', tier: 'none', reason: '本局已达到操作记录上限，可撤销或重开本局。' };
    const moves = movesFor(view.columns);
    let best = null;
    for (const move of moves) {
      const evaluation = evaluate(view.columns, move);
      // Stable traversal breaks ties, so the same public position has the same hint.
      if (!best || evaluation.score > best.score) best = { ...move, ...evaluation };
    }
    if (best && best.score > 0) { const { score, ...hint } = best;return hint; }
    if (view.stockCount >= 10 && view.columns.every(column => column.length > 0)) {
      return { type: 'deal', tier: 'deal', reason: '暂未找到优先翻牌或整理同花的移动，可发下一排十张牌；新牌内容未知。' };
    }
    if (best) { const { score, ...hint } = best;return hint; }
    return { type: 'none', tier: 'none', reason: view.stockCount > 0 ?
      '当前没有合法移动，且空列阻止发牌；可以撤销或重开本局，提示不判断整局是否可解。' :
      '当前没有合法移动，也没有余牌；可以撤销尝试其他顺序，或重新开局。' };
  }

  return Object.freeze({ listMoves, choose });
});
