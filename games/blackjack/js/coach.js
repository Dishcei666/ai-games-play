(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BlackjackCoach = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Total-dependent basic strategy for 4–8 decks, S17, DAS and late surrender.
  // Reference: https://wizardofodds.com/games/blackjack/strategy/4-decks/
  // Surrender: https://wizardofodds.com/games/blackjack/surrender/
  // This module never accesses the shoe, the dealer's hole card or RNG state.
  const RULES = '六副牌 · 软17停牌 · 分牌后可加倍 · 晚投降';
  const ACTION_LABELS = Object.freeze({
    hit: '要牌', stand: '停牌', double: '加倍', split: '分牌',
    surrender: '投降', insure: '购买保险', declineInsurance: '不买保险'
  });
  const CATEGORIES = Object.freeze([
    { id: 'hard', label: '硬牌' }, { id: 'soft', label: '软牌' },
    { id: 'pairs', label: '对子' }, { id: 'double', label: '加倍' },
    { id: 'surrender', label: '投降' }, { id: 'insurance', label: '保险' }
  ].map(category => Object.freeze(category)));
  const validCard = card => Number.isInteger(card) && card >= 0 && card < 312;
  const cardValue = card => card % 13 === 0 ? 11 : Math.min(card % 13 + 1, 10);
  const dealerName = value => value === 11 ? 'A' : String(value);

  function handValue(cards) {
    if (!Array.isArray(cards) || cards.length < 2 || cards.length > 24 ||
        !Array.from(cards).every(validCard) || new Set(cards).size !== cards.length) return null;
    let total = 0, aces = 0;
    for (const card of cards) {
      const value = cardValue(card);
      total += value;
      if (value === 11) aces++;
    }
    let highAces = aces;
    while (total > 21 && highAces) { total -= 10; highAces--; }
    return { total, soft: highAces > 0 };
  }

  function wantsSplit(value, dealer) {
    if (value === 11 || value === 8) return true;
    if (value === 9) return dealer <= 6 || dealer === 8 || dealer === 9;
    if (value === 7 || value === 2 || value === 3) return dealer >= 2 && dealer <= 7;
    if (value === 6) return dealer >= 2 && dealer <= 6;
    if (value === 4) return dealer === 5 || dealer === 6;
    return false;
  }

  function totalStrategy(total, soft, dealer) {
    if (soft) {
      if (total >= 19) return { action: 'stand' };
      if (total === 18) {
        if (dealer >= 3 && dealer <= 6) return { action: 'double', fallback: 'stand' };
        return { action: [2, 7, 8].includes(dealer) ? 'stand' : 'hit' };
      }
      const doubleFrom = total === 17 ? 3 : total >= 15 ? 4 : 5;
      return { action: dealer >= doubleFrom && dealer <= 6 ? 'double' : 'hit', fallback: 'hit' };
    }
    if (total >= 17) return { action: 'stand' };
    if (total >= 13) return { action: dealer >= 2 && dealer <= 6 ? 'stand' : 'hit' };
    if (total === 12) return { action: dealer >= 4 && dealer <= 6 ? 'stand' : 'hit' };
    if (total === 11) return { action: dealer !== 11 ? 'double' : 'hit', fallback: 'hit' };
    if (total === 10) return { action: dealer >= 2 && dealer <= 9 ? 'double' : 'hit', fallback: 'hit' };
    if (total === 9) return { action: dealer >= 3 && dealer <= 6 ? 'double' : 'hit', fallback: 'hit' };
    return { action: 'hit' };
  }

  function advise(publicState) {
    if (!publicState || typeof publicState !== 'object') return null;
    const phase = publicState.phase;
    if (!['insurance', 'player'].includes(phase)) return null;
    const legal = publicState.legalActions;
    if (!Array.isArray(legal) || !legal.length || !Array.from(legal).every(action => Object.hasOwn(ACTION_LABELS, action))) return null;
    const dealer = publicState.dealer;
    if (!dealer || !validCard(dealer.upCard)) return null;
    const up = cardValue(dealer.upCard);
    if (phase === 'insurance') {
      if (up !== 11 || !legal.includes('declineInsurance')) return null;
      return {
        action: 'declineInsurance', label: ACTION_LABELS.declineInsurance,
        reason: '保险只判断庄家是否为天然二十一点。在不做牌张计数的基础策略中选择不买保险；这与自己的手牌是否接近 21 点无关。'
      };
    }
    const hands = publicState.hands, active = publicState.activeHand;
    if (!Array.isArray(hands) || !Number.isInteger(active) || active < 0 || active >= hands.length) return null;
    const hand = hands[active];
    if (!hand || !Array.isArray(hand.cards)) return null;
    const cards = hand.cards, value = handValue(cards);
    if (!value || value.total > 21 || cards.includes(dealer.upCard)) return null;
    if (!legal.includes('hit') && !legal.includes('stand')) return null;
    const values = cards.map(cardValue);
    let preferred;
    if (cards.length === 2 && values[0] === values[1] && wantsSplit(values[0], up) && legal.includes('split')) {
      preferred = { action: 'split', detail: '这组对子在当前庄家明牌下，基础策略优先分成两手处理。' };
    } else if (cards.length === 2 && values[0] === 11 && values[1] === 11) {
      preferred = { action: up === 6 && legal.includes('double') ? 'double' : 'hit', fallback: 'hit' };
    } else if (!value.soft && cards.length === 2 && legal.includes('surrender') &&
      (value.total === 16 && [9, 10, 11].includes(up) || value.total === 15 && up === 10)) {
      preferred = { action: 'surrender', detail: '当前可晚投降，基础策略选择收回一半原注，而非继续承担这一手的风险。' };
    } else preferred = totalStrategy(value.total, value.soft, up);
    let action = preferred.action, fallback = '';
    if (action === 'double' && !legal.includes('double')) {
      action = preferred.fallback || 'hit';
      fallback = '原本优先加倍，但当前不允许加倍，因此改为' + ACTION_LABELS[action] + '。';
    }
    if (!legal.includes(action)) return null;
    const type = value.soft ? '软牌' : '硬牌';
    const detail = preferred.detail || (action === 'stand' ? '按本游戏软 17 停牌规则的基础策略，在此选择停牌。' : action === 'double' ? '这手牌属于基础策略优先加倍的组合；加倍后只会再补一张。' : '按当前手牌总点数与庄家明牌的基础策略，在此选择要牌。');
    return { action, label: ACTION_LABELS[action], reason: type + ' ' + value.total + ' 点，对庄家明牌 ' + dealerName(up) + '。' + fallback + detail };
  }

  function cardsForRanks(playerRanks, dealerRank) {
    const used = new Set();
    const take = rank => {
      let card = rank - 1;
      while (used.has(card)) card += 13;
      used.add(card);
      return card;
    };
    return { player: playerRanks.map(take), dealerUpcard: take(dealerRank) };
  }
  const questionSpecs = [
    ['hard','08-6',[3,5],6], ['hard','12-2',[10,2],2], ['hard','12-4',[10,2],4],
    ['hard','13-7',[10,3],7], ['hard','17-a',[10,7],1], ['hard','16-6',[10,6],6],
    ['soft','13-5',[1,2],5], ['soft','15-3',[1,4],3], ['soft','17-6',[1,6],6],
    ['soft','18-2',[1,7],2], ['soft','18-9',[1,7],9], ['soft','19-6',[1,8],6],
    ['pairs','aa-10',[1,1],10], ['pairs','88-a',[8,8],1], ['pairs','99-7',[9,9],7],
    ['pairs','99-9',[9,9],9], ['pairs','44-5',[4,4],5], ['pairs','66-7',[6,6],7],
    ['double','09-3',[4,5],3], ['double','09-2',[4,5],2], ['double','10-9',[4,6],9],
    ['double','10-10',[4,6],10], ['double','11-10',[5,6],10], ['double','11-a',[5,6],1],
    ['surrender','15-10',[10,5],10], ['surrender','16-9',[10,6],9], ['surrender','16-a',[9,7],1],
    ['surrender','15-a',[10,5],1], ['surrender','16-8',[9,7],8], ['surrender','17-10',[10,7],10],
    ['insurance','16-a',[10,6],1], ['insurance','20-a',[1,9],1], ['insurance','88-a',[8,8],1],
    ['insurance','11-a',[5,6],1], ['insurance','21-a',[10,1],1], ['insurance','05-a',[2,3],1]
  ];
  const questions = questionSpecs.map(([category, key, playerRanks, dealerRank]) => {
    const cards = cardsForRanks(playerRanks, dealerRank);
    const legalActions = category === 'insurance' ? ['insure','declineInsurance'] : ['hit','stand','double','surrender'];
    if (category !== 'insurance' && cardValue(cards.player[0]) === cardValue(cards.player[1])) legalActions.push('split');
    return Object.freeze({
      id: 'bj-s17-v1-' + category + '-' + key, category, phase: category === 'insurance' ? 'insurance' : 'player',
      player: Object.freeze(cards.player), dealerUpcard: cards.dealerUpcard,
      legalActions: Object.freeze(legalActions), prompt: category === 'insurance' ? '庄家明牌是 A，是否购买保险？' : '请选择当前规则下的基础策略动作。'
    });
  });
  const byId = new Map(questions.map(question => [question.id, question]));
  function copyQuestion(question) {
    return question ? { ...question, player: question.player.slice(), legalActions: question.legalActions.slice() } : null;
  }
  function resolveQuestion(id) { return typeof id === 'string' ? copyQuestion(byId.get(id)) : null; }
  function normalizeSeed(seed) {
    if (seed === undefined) return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
    if (Number.isSafeInteger(seed)) return seed >>> 0;
    if (typeof seed === 'string' && seed.length <= 10000) {
      let hash = 2166136261;
      for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
      return hash >>> 0;
    }
    return null;
  }
  function shuffled(values, seed) {
    let state = normalizeSeed(seed);
    if (state === null) return null;
    const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      state = (Math.imul(state,1664525) + 1013904223) >>> 0;
      const j = Math.floor(state / 0x100000000 * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  function scenarios(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) return [];
    const { category = 'all', seed, count = 5 } = options;
    if (category !== 'all' && !CATEGORIES.some(c => c.id === category) || !Number.isInteger(count) || count < 1 || count > 36) return [];
    const selected = shuffled(questions.filter(q => category === 'all' || q.category === category), seed);
    return selected ? selected.slice(0,count).map(copyQuestion) : [];
  }
  function getPractice(category = 'all', seed) { return scenarios({category,seed,count:1})[0] || null; }
  function validDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const [year,month,day] = date.split('-').map(Number), value = new Date(year,month-1,day);
    return value.getFullYear() === year && value.getMonth() === month-1 && value.getDate() === day;
  }
  function dailyQuestions(date) {
    if (!validDate(date)) return [];
    const categories = shuffled(CATEGORIES, 'bj-s17-daily-v1:' + date).slice(0,5);
    return categories.map(category => getPractice(category.id,'bj-s17-daily-v1:' + date + ':' + category.id));
  }
  function checkAnswer(questionOrId, action) {
    const id = typeof questionOrId === 'string' ? questionOrId : questionOrId && questionOrId.id;
    const question = resolveQuestion(id);
    if (!question || !question.legalActions.includes(action)) return null;
    const advice = advise({ phase: question.phase, hands: [{cards:question.player}], activeHand:0, dealer:{upCard:question.dealerUpcard}, legalActions:question.legalActions });
    return advice ? { correct: action === advice.action, expected: advice.action, label: advice.label, reason: advice.reason } : null;
  }

  return Object.freeze({ RULES, ACTION_LABELS, CATEGORIES, advise, getPractice, scenarios, dailyQuestions, resolveQuestion, checkAnswer });
});
