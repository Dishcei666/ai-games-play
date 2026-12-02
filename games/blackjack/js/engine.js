(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BlackjackEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 1, DECKS = 6, SHOE_SIZE = 312, CUT_REMAINING = 78;
  const DEFAULT_BANKROLL_UNITS = 2000, MAX_UNITS = 2000000000;
  const MAX_BET_CHIPS = 1000000;
  const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'];
  const SYMBOLS = ['♠', '♥', '♣', '♦'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const ACTIONS = ['hit', 'stand', 'double', 'split', 'surrender', 'insure', 'declineInsurance'];
  const integer = (value, min = 0, max = MAX_UNITS) => Number.isSafeInteger(value) && value >= min && value <= max;
  const cardValid = value => integer(value, 0, SHOE_SIZE - 1);
  const uint32 = value => integer(value, 0, 0xffffffff);
  const dense = (array, predicate) => Array.isArray(array) && Array.from(array).every(predicate);

  function cardInfo(id) {
    if (!cardValid(id)) return null;
    const rank = id % 13 + 1, suit = Math.floor(id % 52 / 13);
    return { rank, suit: SUITS[suit], symbol: SYMBOLS[suit], value: rank === 1 ? 11 : Math.min(rank, 10), label: RANKS[rank - 1] + SYMBOLS[suit] };
  }

  function evaluateHand(cards) {
    if (!Array.isArray(cards) || cards.length > SHOE_SIZE || !dense(cards, cardValid)) return null;
    let total = 0, aces = 0;
    for (const card of cards) {
      const info = cardInfo(card);
      total += info.value;
      if (info.rank === 1) aces++;
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return { total, soft: aces > 0, bust: total > 21, blackjack: cards.length === 2 && total === 21 };
  }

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

  function shuffled(rngState) {
    const shoe = Array.from({ length: SHOE_SIZE }, (_, i) => i);
    for (let i = shoe.length - 1; i > 0; i--) {
      rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(rngState / 0x100000000 * (i + 1));
      [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
    }
    return { shoe, rngState };
  }

  function createGame(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('请提供有效配置。');
    const initialBankrollUnits = options.bankrollUnits === undefined ? DEFAULT_BANKROLL_UNITS : options.bankrollUnits;
    if (!integer(initialBankrollUnits)) throw new RangeError('虚拟筹码余额无效。');
    const seed = normalizeSeed(options.seed), deck = shuffled(seed);
    return {
      version: VERSION, seed, rngState: deck.rngState, shoe: deck.shoe, cursor: 0, shuffleCount: 1,
      initialBankrollUnits, bankrollUnits: initialBankrollUnits, phase: 'betting', round: 0,
      roundStartCursor: 0, roundAnchor: null, baseBetUnits: 0, hands: [], dealer: [], activeHand: -1,
      insuranceUnits: 0, insuranceReturnUnits: 0, insuranceResolved: true,
      dealerRevealed: false, roundNetUnits: 0, refillUnits: 0, actions: []
    };
  }

  function cloneRound(state) {
    return { ...state, hands: state.hands.map(hand => ({ ...hand, cards: hand.cards.slice() })), dealer: state.dealer.slice(), actions: state.actions.slice() };
  }

  function draw(state) {
    if (state.cursor >= state.shoe.length) throw new Error('牌靴已用尽。');
    return state.shoe[state.cursor++];
  }

  function hand(cards, wagerUnits, fromSplit = false, splitAces = false) {
    return { cards, wagerUnits, status: 'playing', fromSplit, splitAces, result: null, returnUnits: 0 };
  }

  function settle(state) {
    const dealer = evaluateHand(state.dealer), dealerBlackjack = dealer.blackjack;
    let credited = state.insuranceReturnUnits;
    for (const current of state.hands) {
      const value = evaluateHand(current.cards), natural = value.blackjack && !current.fromSplit;
      if (!value.bust && current.status !== 'surrendered') current.status = natural ? 'blackjack' : 'stood';
      if (current.status === 'surrendered') { current.result = 'surrender'; current.returnUnits = current.wagerUnits / 2; }
      else if (value.bust) { current.result = 'loss'; current.returnUnits = 0; current.status = 'bust'; }
      else if (dealerBlackjack) { current.result = natural ? 'push' : 'loss'; current.returnUnits = natural ? current.wagerUnits : 0; }
      else if (natural) { current.result = 'blackjack'; current.returnUnits = current.wagerUnits * 5 / 2; current.status = 'blackjack'; }
      else if (dealer.bust || value.total > dealer.total) { current.result = 'win'; current.returnUnits = current.wagerUnits * 2; }
      else if (value.total === dealer.total) { current.result = 'push'; current.returnUnits = current.wagerUnits; }
      else { current.result = 'loss'; current.returnUnits = 0; }
      credited += current.returnUnits;
    }
    state.bankrollUnits += credited;
    state.phase = 'settled';
    state.dealerRevealed = true;
    state.activeHand = -1;
    state.roundNetUnits = state.bankrollUnits - state.roundAnchor.bankrollUnits;
    return state;
  }

  function finishPlayers(state) {
    const mustPlay = state.hands.some(current => !['bust', 'surrendered'].includes(current.status) && !(evaluateHand(current.cards).blackjack && !current.fromSplit));
    if (mustPlay) while (evaluateHand(state.dealer).total < 17) state.dealer.push(draw(state));
    return settle(state);
  }

  function advance(state) {
    for (let i = Math.max(0, state.activeHand); i < state.hands.length; i++) {
      if (state.hands[i].status === 'waiting' || state.hands[i].status === 'playing') {
        state.activeHand = i;
        state.hands[i].status = 'playing';
        return state;
      }
    }
    return finishPlayers(state);
  }

  function afterPeek(state) {
    state.insuranceResolved = true;
    if (evaluateHand(state.dealer).blackjack) {
      state.insuranceReturnUnits = state.insuranceUnits * 3;
      return settle(state);
    }
    if (evaluateHand(state.hands[0].cards).blackjack) return settle(state);
    state.phase = 'player';
    return state;
  }

  function dealRound(state, betChips) {
    let deck = state.shoe, rngState = state.rngState, shuffleCount = state.shuffleCount, cursor = state.cursor;
    if (SHOE_SIZE - cursor < CUT_REMAINING) { const next = shuffled(rngState); deck = next.shoe; rngState = next.rngState; cursor = 0; shuffleCount++; }
    const next = {
      ...state, shoe: deck, rngState, shuffleCount, cursor,
      phase: 'player', round: state.round + 1, roundStartCursor: cursor,
      roundAnchor: { cursor, bankrollUnits: state.bankrollUnits, round: state.round, shuffleCount, rngState },
      baseBetUnits: betChips * 2, bankrollUnits: state.bankrollUnits - betChips * 2,
      hands: [], dealer: [], activeHand: 0, insuranceUnits: 0, insuranceReturnUnits: 0,
      insuranceResolved: true, dealerRevealed: false, roundNetUnits: 0, refillUnits: 0, actions: []
    };
    const first = draw(next), up = draw(next), second = draw(next), hole = draw(next);
    next.hands = [hand([first, second], next.baseBetUnits)];
    next.dealer = [up, hole];
    if (cardInfo(up).rank === 1) { next.phase = 'insurance'; next.insuranceResolved = false; return next; }
    return afterPeek(next);
  }

  function actionsFor(state) {
    if (state.phase === 'betting' || state.phase === 'settled') {
      const actions = [];
      if (state.bankrollUnits >= 2 && state.bankrollUnits + 16 <= MAX_UNITS) actions.push('deal');
      if (state.bankrollUnits < DEFAULT_BANKROLL_UNITS) actions.push('refill');
      return actions;
    }
    if (state.phase === 'insurance') return state.bankrollUnits >= state.baseBetUnits / 2 ? ['insure', 'declineInsurance'] : ['declineInsurance'];
    const current = state.hands[state.activeHand];
    if (!current || current.status !== 'playing') return [];
    const actions = ['hit', 'stand'];
    if (current.cards.length === 2 && !current.splitAces && state.bankrollUnits >= current.wagerUnits) {
      actions.push('double');
      if (state.hands.length < 4 && cardInfo(current.cards[0]).value === cardInfo(current.cards[1]).value) actions.push('split');
    }
    if (state.hands.length === 1 && !current.fromSplit && current.cards.length === 2) actions.push('surrender');
    return actions;
  }

  function actionRound(state, action) {
    if (!actionsFor(state).includes(action) || !ACTIONS.includes(action)) return state;
    const next = cloneRound(state);
    next.actions.push(action);
    if (action === 'insure' || action === 'declineInsurance') {
      if (action === 'insure') { next.insuranceUnits = next.baseBetUnits / 2; next.bankrollUnits -= next.insuranceUnits; }
      return afterPeek(next);
    }
    const current = next.hands[next.activeHand];
    if (action === 'hit') {
      current.cards.push(draw(next));
      const value = evaluateHand(current.cards);
      if (value.total >= 21) current.status = value.bust ? 'bust' : 'stood';
    } else if (action === 'stand') current.status = 'stood';
    else if (action === 'double') {
      next.bankrollUnits -= current.wagerUnits;
      current.wagerUnits *= 2;
      current.cards.push(draw(next));
      current.status = evaluateHand(current.cards).bust ? 'bust' : 'stood';
    } else if (action === 'surrender') current.status = 'surrendered';
    else if (action === 'split') {
      next.bankrollUnits -= current.wagerUnits;
      const first = current.cards[0], second = current.cards[1], aces = cardInfo(first).rank === 1;
      current.cards = [first, draw(next)]; current.fromSplit = true; current.splitAces = aces;
      const added = hand([second, draw(next)], current.wagerUnits, true, aces);
      current.status = aces || evaluateHand(current.cards).total === 21 ? 'stood' : 'playing';
      added.status = aces || evaluateHand(added.cards).total === 21 ? 'stood' : 'waiting';
      next.hands.splice(next.activeHand + 1, 0, added);
    }
    return advance(next);
  }

  const comparedFields = ['phase', 'round', 'cursor', 'roundStartCursor', 'bankrollUnits', 'baseBetUnits', 'hands', 'dealer', 'activeHand', 'insuranceUnits', 'insuranceReturnUnits', 'insuranceResolved', 'dealerRevealed', 'roundNetUnits', 'refillUnits', 'actions', 'roundAnchor'];
  function canonical(state) {
    const out = {};
    for (const key of comparedFields) out[key] = state[key];
    out.hands = state.hands.map(current => ({ cards: current.cards, wagerUnits: current.wagerUnits, status: current.status, fromSplit: current.fromSplit, splitAces: current.splitAces, result: current.result, returnUnits: current.returnUnits }));
    if (state.roundAnchor) {
      const anchor = state.roundAnchor;
      out.roundAnchor = { cursor: anchor.cursor, bankrollUnits: anchor.bankrollUnits, round: anchor.round, shuffleCount: anchor.shuffleCount, rngState: anchor.rngState };
    }
    return JSON.stringify(out);
  }

  function validateState(state) {
    try {
      if (!state || typeof state !== 'object' || Array.isArray(state) || state.version !== VERSION || !uint32(state.seed) || !uint32(state.rngState)) return false;
      if (!Array.isArray(state.shoe) || state.shoe.length !== SHOE_SIZE || !dense(state.shoe, cardValid) || new Set(state.shoe).size !== SHOE_SIZE) return false;
      if (!integer(state.cursor, 0, SHOE_SIZE) || !integer(state.shuffleCount, 1, MAX_UNITS) || !integer(state.round) || !integer(state.initialBankrollUnits) || !integer(state.bankrollUnits) || !integer(state.refillUnits)) return false;
      if (!Array.isArray(state.actions) || state.actions.length > SHOE_SIZE + 16 || !dense(state.actions, action => ACTIONS.includes(action))) return false;
      if (!['betting', 'insurance', 'player', 'settled'].includes(state.phase) || !Array.isArray(state.hands) || state.hands.length > 4 || !Array.isArray(state.dealer) || state.dealer.length > SHOE_SIZE || !dense(state.dealer, cardValid)) return false;
      if (!dense(state.hands, current => current && typeof current === 'object' && Array.isArray(current.cards) && current.cards.length <= SHOE_SIZE && dense(current.cards, cardValid))) return false;
      if (state.round === 0) {
        const expected = createGame({ seed: state.seed, bankrollUnits: state.initialBankrollUnits });
        if (state.refillUnits) {
          if (state.initialBankrollUnits >= DEFAULT_BANKROLL_UNITS || state.refillUnits !== DEFAULT_BANKROLL_UNITS - state.initialBankrollUnits) return false;
          expected.bankrollUnits = DEFAULT_BANKROLL_UNITS; expected.refillUnits = state.refillUnits;
        }
        return state.shuffleCount === 1 && canonical(expected) === canonical(state);
      }
      const anchor = state.roundAnchor;
      if (!anchor || !integer(anchor.cursor, 0, SHOE_SIZE - 4) || !integer(anchor.bankrollUnits) || !integer(anchor.round) || anchor.round !== state.round - 1 || anchor.shuffleCount !== state.shuffleCount || anchor.rngState !== state.rngState || state.roundStartCursor !== anchor.cursor) return false;
      if (!integer(state.baseBetUnits, 2) || state.baseBetUnits % 2 || state.baseBetUnits / 2 > MAX_BET_CHIPS || anchor.bankrollUnits < state.baseBetUnits || anchor.bankrollUnits + state.baseBetUnits * 8 > MAX_UNITS) return false;
      const base = { ...state, cursor: anchor.cursor, bankrollUnits: anchor.bankrollUnits, round: anchor.round, phase: 'betting' };
      let expected = dealRound(base, state.baseBetUnits / 2);
      if (expected.roundStartCursor !== anchor.cursor || expected.shuffleCount !== state.shuffleCount || expected.rngState !== state.rngState) return false;
      for (const action of state.actions) { const next = actionRound(expected, action); if (next === expected) return false; expected = next; }
      if (state.refillUnits) {
        if (expected.phase !== 'settled' || expected.bankrollUnits >= DEFAULT_BANKROLL_UNITS || state.refillUnits !== DEFAULT_BANKROLL_UNITS - expected.bankrollUnits) return false;
        expected.bankrollUnits = DEFAULT_BANKROLL_UNITS; expected.refillUnits = state.refillUnits;
      }
      return canonical(expected) === canonical(state);
    } catch (_) { return false; }
  }

  function legalActions(state) { return validateState(state) ? actionsFor(state) : []; }
  function deal(state, betChips = 10) {
    if (!validateState(state) || !['betting', 'settled'].includes(state.phase) || !integer(betChips, 1, MAX_BET_CHIPS) || state.bankrollUnits < betChips * 2 || state.bankrollUnits + betChips * 16 > MAX_UNITS) return state;
    return dealRound(state, betChips);
  }
  function act(state, action) { return validateState(state) ? actionRound(state, action) : state; }
  function refill(state) {
    if (!validateState(state) || !['betting', 'settled'].includes(state.phase) || state.bankrollUnits >= DEFAULT_BANKROLL_UNITS) return state;
    return { ...state, bankrollUnits: DEFAULT_BANKROLL_UNITS, refillUnits: state.refillUnits + DEFAULT_BANKROLL_UNITS - state.bankrollUnits };
  }

  function getPublicState(state) {
    if (!validateState(state)) return null;
    const revealed = state.dealerRevealed, visible = revealed ? state.dealer : state.dealer.slice(0, 1), value = evaluateHand(visible);
    return {
      version: VERSION, phase: state.phase, round: state.round, bankrollUnits: state.bankrollUnits,
      baseBetUnits: state.baseBetUnits, activeHand: state.activeHand, insuranceUnits: state.insuranceUnits,
      insuranceReturnUnits: state.insuranceReturnUnits, roundNetUnits: state.roundNetUnits,
      dealer: { cards: state.dealer.map((id, i) => revealed || i === 0 ? id : null), upCard: state.dealer[0] ?? null, hidden: !revealed && state.dealer.length > 1, total: value.total, soft: value.soft, blackjack: revealed ? value.blackjack : null },
      hands: state.hands.map(current => ({ cards: current.cards.slice(), wagerUnits: current.wagerUnits, status: current.status, fromSplit: current.fromSplit, splitAces: current.splitAces, result: current.result, returnUnits: current.returnUnits, ...evaluateHand(current.cards), blackjack: !current.fromSplit && evaluateHand(current.cards).blackjack })),
      legalActions: actionsFor(state)
    };
  }

  return Object.freeze({ VERSION, DECKS, SHOE_SIZE, CUT_REMAINING, DEFAULT_BANKROLL_UNITS, MAX_UNITS, MAX_BET_CHIPS, createGame, deal, act, legalActions, evaluateHand, cardInfo, getPublicState, validateState, refill });
});
