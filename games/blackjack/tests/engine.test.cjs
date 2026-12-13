'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../js/engine.js');
let groups = 0;
const copy = value => JSON.parse(JSON.stringify(value));
function test(name, run) { run(); groups++; console.log('✓ ' + name); }
function stack(ranks, options = {}) {
  const state = E.createGame({ seed: 123, ...options }), pool = Array.from({ length: 312 }, (_, i) => i), prefix = [];
  for (const rank of ranks) {
    const index = pool.findIndex(id => id % 13 + 1 === rank);
    assert(index >= 0, 'fixture rank exhausted'); prefix.push(pool.splice(index, 1)[0]);
  }
  state.shoe = prefix.concat(pool); assert(E.validateState(state)); return state;
}
const dealt = (ranks, bet = 10, options = {}) => E.deal(stack(ranks, options), bet);
function valid(state) { assert(E.validateState(state)); return state; }
function deepFreeze(value) { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; }

test('六副独立牌、种子复现、浏览器和Node导出一致', () => {
  const state = E.createGame({ seed: 'blackjack-2026' });
  assert.equal(state.shoe.length, 312); assert.equal(new Set(state.shoe).size, 312);
  assert.equal(state.bankrollUnits, 2000); assert.equal(state.phase, 'betting'); assert.equal(state.round, 0); valid(state);
  assert.deepEqual(state, E.createGame({ seed: 'blackjack-2026' }));
  assert.notDeepEqual(state.shoe, E.createGame({ seed: 'other' }).shoe);
  const browser = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/engine.js'), 'utf8'), browser);
  assert.equal(JSON.stringify(browser.BlackjackEngine.createGame({ seed: 1 })), JSON.stringify(E.createGame({ seed: 1 })));
  for (const options of [null, [], true, { seed: {} }, { seed: Infinity }, { seed: 1.5 }, { bankrollUnits: -1 }, { bankrollUnits: 0.5 }, { bankrollUnits: Number.MAX_SAFE_INTEGER }]) assert.throws(() => E.createGame(options), RangeError);
});

test('牌面与多A软硬点数：A可11或1，三张21非天然', () => {
  const cards = [0, 52, 104, 8];
  assert.deepEqual(E.evaluateHand(cards), { total: 12, soft: false, bust: false, blackjack: false });
  assert.equal(E.evaluateHand([0, 5]).total, 17); assert.equal(E.evaluateHand([0, 5]).soft, true);
  assert.equal(E.evaluateHand([0, 52, 8]).total, 21); assert.equal(E.evaluateHand([0, 52, 8]).soft, true);
  assert.equal(E.evaluateHand([0, 9]).blackjack, true); assert.equal(E.evaluateHand([0, 4, 4]).blackjack, false);
  assert.equal(E.cardInfo(25).label, 'K♥'); assert.equal(E.cardInfo(0).value, 11); assert.equal(E.cardInfo(12).value, 10);
  for (const bad of [-1, 312, null, 0.5, '0']) assert.equal(E.cardInfo(bad), null);
  assert.equal(E.evaluateHand([312]), null); assert.equal(E.evaluateHand(Array(2)), null);
});

test('发牌顺序玩家/庄家明/玩家/暗，下注局间扣款且禁止重复发牌', () => {
  const before = stack([4, 13, 6, 8]), state = valid(E.deal(before, 10));
  assert.deepEqual(state.hands[0].cards, [before.shoe[0], before.shoe[2]]); assert.deepEqual(state.dealer, [before.shoe[1], before.shoe[3]]);
  assert.equal(state.bankrollUnits, 1980); assert.equal(state.baseBetUnits, 20); assert.equal(state.cursor, 4);
  assert.equal(E.deal(state, 10), state); assert.equal(before.bankrollUnits, 2000); assert.equal(before.cursor, 0);
  for (const wager of [0, -1, 0.5, 1001, NaN, Infinity, '10', null]) assert.equal(E.deal(before, wager), before);
});

test('普通输赢和平局均以原注结算，玩家爆牌庄家不必补牌', () => {
  let state = dealt([10, 9, 10, 8]); state = valid(E.act(state, 'stand')); assert.equal(state.bankrollUnits, 2020); assert.equal(state.hands[0].result, 'win');
  state = valid(E.act(dealt([10, 10, 7, 8]), 'stand')); assert.equal(state.bankrollUnits, 1980); assert.equal(state.hands[0].result, 'loss');
  state = valid(E.act(dealt([10, 10, 8, 8]), 'stand')); assert.equal(state.bankrollUnits, 2000); assert.equal(state.hands[0].result, 'push');
  state = valid(E.act(dealt([10, 9, 6, 7, 10]), 'hit')); assert.equal(state.phase, 'settled'); assert.equal(state.hands[0].status, 'bust'); assert.equal(state.dealer.length, 2); assert.equal(state.bankrollUnits, 1980);
  assert.equal(E.act(state, 'hit'), state);
});

test('庄家所有17包括软17停牌，16及以下补牌', () => {
  let state = dealt([10, 1, 10, 6, 10]); assert.equal(state.phase, 'insurance'); state = valid(E.act(state, 'declineInsurance')); state = valid(E.act(state, 'stand'));
  assert.equal(state.dealer.length, 2); assert.equal(E.evaluateHand(state.dealer).total, 17); assert.equal(E.evaluateHand(state.dealer).soft, true);
  state = valid(E.act(dealt([10, 10, 7, 6, 5]), 'stand')); assert.equal(state.dealer.length, 3); assert.equal(E.evaluateHand(state.dealer).total, 21);
});

test('天然3:2含奇数注精确，庄家天然先查且双方天然平局', () => {
  let state = valid(dealt([1, 9, 10, 8])); assert.equal(state.phase, 'settled'); assert.equal(state.hands[0].result, 'blackjack'); assert.equal(state.bankrollUnits, 2030);
  state = valid(dealt([1, 9, 10, 8], 3)); assert.equal(state.bankrollUnits, 2009); assert.equal(state.roundNetUnits, 9);
  state = valid(dealt([10, 10, 6, 1])); assert.equal(state.phase, 'settled'); assert.equal(state.hands[0].result, 'loss'); assert.equal(state.bankrollUnits, 1980);
  state = valid(E.act(dealt([1, 1, 10, 10]), 'declineInsurance')); assert.equal(state.hands[0].result, 'push'); assert.equal(state.bankrollUnits, 2000);
});

test('保险仅庄家A阶段，半原注和2:1收益含奇数注且不二次结算', () => {
  let state = dealt([9, 1, 7, 10], 3); assert.deepEqual(E.legalActions(state), ['insure', 'declineInsurance']);
  state = valid(E.act(state, 'insure')); assert.equal(state.insuranceUnits, 3); assert.equal(state.insuranceReturnUnits, 9); assert.equal(state.bankrollUnits, 2000);
  assert.equal(E.act(state, 'insure'), state);
  state = valid(E.act(dealt([10, 1, 9, 9]), 'insure')); assert.equal(state.phase, 'player'); assert.equal(state.bankrollUnits, 1970); assert.equal(state.insuranceReturnUnits, 0);
  state = valid(E.act(state, 'stand')); assert.equal(state.bankrollUnits, 1970); assert.equal(state.roundNetUnits, -30);
  const short = dealt([9, 1, 7, 10], 10, { bankrollUnits: 20 }); assert.deepEqual(E.legalActions(short), ['declineInsurance']); assert.equal(E.act(short, 'insure'), short);
});

test('加倍仅首两张且足额：再扣原注，仅补一张，然后结算', () => {
  let state = dealt([5, 10, 6, 10, 10]); state = valid(E.act(state, 'double'));
  assert.equal(state.hands[0].cards.length, 3); assert.equal(state.hands[0].wagerUnits, 40); assert.equal(state.bankrollUnits, 2040); assert.equal(state.roundNetUnits, 40);
  state = valid(E.act(dealt([10, 10, 6, 7, 10]), 'double')); assert.equal(state.hands[0].status, 'bust'); assert.equal(state.bankrollUnits, 1960);
  state = valid(E.act(dealt([2, 10, 3, 8, 2]), 'hit')); assert(!E.legalActions(state).includes('double')); assert.equal(E.act(state, 'double'), state);
  const short = dealt([5, 10, 6, 10], 10, { bankrollUnits: 20 }); assert(!E.legalActions(short).includes('double'));
});

test('晚投降退半注，首两张限制与庄家天然优先', () => {
  let state = valid(E.act(dealt([10, 9, 6, 7]), 'surrender')); assert.equal(state.hands[0].result, 'surrender'); assert.equal(state.hands[0].returnUnits, 10); assert.equal(state.bankrollUnits, 1990);
  state = valid(E.act(dealt([10, 9, 6, 7, 2]), 'hit')); assert(!E.legalActions(state).includes('surrender'));
  state = dealt([10, 10, 6, 1]); assert.equal(E.act(state, 'surrender'), state); assert.equal(state.bankrollUnits, 1980);
});

test('分牌后可加倍，逐手行动并单独结算，不把分牌21算天然', () => {
  let state = dealt([8, 6, 8, 10, 3, 2, 10, 10, 4]); state = valid(E.act(state, 'split'));
  assert.equal(state.hands.length, 2); assert.equal(state.bankrollUnits, 1960); assert.equal(state.hands[0].status, 'playing'); assert.equal(state.hands[1].status, 'waiting');
  assert(E.legalActions(state).includes('double')); assert(!E.legalActions(state).includes('surrender'));
  state = valid(E.act(state, 'double')); assert.equal(state.activeHand, 1); state = valid(E.act(state, 'double'));
  assert.equal(state.phase, 'settled'); assert.deepEqual(state.hands.map(h => h.result), ['win', 'push']); assert.equal(state.bankrollUnits, 2040);
  const tens = dealt([10, 6, 11, 10]); assert(E.legalActions(tens).includes('split'), 'same ten-value face cards may split');
});

test('最多四手，分A仅补一张且不能再分，分后21按普通胜负', () => {
  let state = dealt([8, 6, 8, 10, 8, 8, 8, 8, 8, 8, 4]);
  for (let i = 0; i < 3; i++) state = valid(E.act(state, 'split'));
  assert.equal(state.hands.length, 4); assert(!E.legalActions(state).includes('split'));
  while (state.phase === 'player') state = valid(E.act(state, 'stand'));
  assert.equal(state.bankrollUnits, 1920);
  state = valid(E.act(dealt([1, 6, 1, 10, 10, 9, 5]), 'split'));
  assert.equal(state.phase, 'settled'); assert(state.hands.every(h => h.cards.length === 2 && h.splitAces)); assert.deepEqual(state.hands.map(h => h.result), ['push', 'loss']); assert.equal(state.bankrollUnits, 1980);
  assert.equal(E.getPublicState(state).hands[0].blackjack, false);
  state = valid(E.act(dealt([1, 6, 1, 10, 1, 1, 2]), 'split')); assert.equal(state.phase, 'settled'); assert.equal(state.hands.length, 2);
});

test('公开投影无底牌、牌靴、种子与动作账本，结算才亮牌且投影独立', () => {
  const state = dealt([4, 13, 6, 8]), publicState = E.getPublicState(state);
  assert.equal(publicState.dealer.cards[1], null); assert.equal(publicState.dealer.total, 10); assert.equal(publicState.dealer.blackjack, null);
  for (const key of ['shoe', 'cursor', 'seed', 'rngState', 'actions', 'roundAnchor']) assert.equal(key in publicState, false);
  const before = JSON.stringify(state); publicState.hands[0].cards[0] = 300; assert.equal(JSON.stringify(state), before);
  const done = E.getPublicState(E.act(state, 'stand')); assert.equal(done.dealer.hidden, false); assert(done.dealer.cards.every(Number.isInteger));
});

test('牌靴低于78张只在下一局洗牌，不中途洗，正常多局连续耗牌', () => {
  let state = E.createGame({ seed: 'cut-card' }); let previous = state.cursor, changed = false;
  for (let round = 0; round < 100; round++) {
    if (state.bankrollUnits < 20) state = valid(E.refill(state));
    const count = state.shuffleCount, oldCursor = state.cursor;
    state = valid(E.deal(state, 10));
    if (312 - oldCursor < 78) { assert.equal(state.shuffleCount, count + 1); assert.equal(state.roundStartCursor, 0); changed = true; }
    else { assert.equal(state.shuffleCount, count); assert.equal(state.roundStartCursor, oldCursor); }
    while (state.phase === 'insurance' || state.phase === 'player') state = valid(E.act(state, state.phase === 'insurance' ? 'declineInsurance' : 'stand'));
    assert(state.cursor >= state.roundStartCursor + 4); previous = state.cursor;
  }
  assert(changed); assert(previous > 0);
});

test('免费补充仅局间余额低于1000筹码，幂等，不改变上局净收益', () => {
  let state = E.createGame({ seed: 1, bankrollUnits: 0 }); state = valid(E.refill(state)); assert.equal(state.bankrollUnits, 2000); assert.equal(E.refill(state), state);
  const live = dealt([10, 9, 6, 7]); assert.equal(E.refill(live), live);
  let lost = valid(E.act(live, 'surrender')); const net = lost.roundNetUnits; lost = valid(E.refill(lost)); assert.equal(lost.bankrollUnits, 2000); assert.equal(lost.roundNetUnits, net);
  assert.equal(E.refill(lost), lost); valid(E.deal(lost, 10));
});

test('冻结输入、序列化恢复与非法动作均不修改原状态', () => {
  const initial = deepFreeze(stack([8, 6, 8, 10, 3, 2, 10, 10, 4])); const original = JSON.stringify(initial);
  let state = valid(E.deal(initial, 10)); deepFreeze(state); state = valid(E.act(state, 'split')); deepFreeze(state); state = valid(E.act(state, 'double')); deepFreeze(state); state = valid(E.act(state, 'stand'));
  assert.equal(JSON.stringify(initial), original); assert.deepEqual(E.getPublicState(copy(state)), E.getPublicState(state)); valid(copy(state));
  for (const action of ['', 'toString', null, {}, 'refill']) assert.equal(E.act(state, action), state);
});

test('损坏枚举、稀疏牌、重复牌、账本与金额篡改全部拒绝', () => {
  const source = E.act(dealt([10, 9, 8, 7, 4]), 'stand'); valid(source);
  for (const alter of [s => s.version = 2, s => s.shoe[0] = s.shoe[1], s => delete s.shoe[5], s => s.phase = 'toString', s => s.bankrollUnits++, s => s.hands[0].wagerUnits++, s => s.dealer[0] = 299, s => s.cursor++, s => s.roundAnchor.bankrollUnits++, s => s.actions.push('hit'), s => s.insuranceReturnUnits = 999, s => s.hands[0].returnUnits++, s => s.roundNetUnits = 1, s => s.refillUnits = 1, s => s.seed = Infinity, s => s.activeHand = 0]) {
    const state = copy(source); alter(state); assert.equal(E.validateState(state), false, alter.toString()); assert.equal(E.getPublicState(state), null);
  }
  for (const value of [null, {}, [], { ...source, bankrollUnits: 0.5 }, { ...source, actions: Array(4) }]) assert.equal(E.validateState(value), false);
});

test('100个种子随机合法动作完整结束，结算与余额始终可恢复', () => {
  let split = 0, insured = 0, double = 0, surrendered = 0;
  for (let seed = 0; seed < 100; seed++) {
    let state = valid(E.deal(E.createGame({ seed }), 10));
    for (let step = 0; step < 80 && state.phase !== 'settled'; step++) {
      const actions = E.legalActions(state), index = (seed * 13 + step * 7) % actions.length, action = actions[index];
      if (action === 'split') split++; if (action === 'insure') insured++; if (action === 'double') double++; if (action === 'surrender') surrendered++;
      state = valid(E.act(state, action)); assert(Number.isSafeInteger(state.bankrollUnits)); assert(state.bankrollUnits >= 0);
      assert.deepEqual(E.getPublicState(copy(state)), E.getPublicState(state));
    }
    assert.equal(state.phase, 'settled'); assert(state.hands.every(h => h.result !== null));
    assert.equal(state.roundNetUnits, state.bankrollUnits - state.roundAnchor.bankrollUnits);
  }
  assert(split && insured && double && surrendered);
});

test('长度先验证避免大稀疏数组展开，公开字段使用白名单且键序不影响恢复', () => {
  const source = dealt([8, 6, 8, 10]);
  for (const key of ['shoe', 'dealer', 'hands', 'actions']) assert.equal(E.validateState({ ...source, [key]: Array(1000000) }), false);
  assert.equal(E.evaluateHand(Array(1000000)), null);
  const state = copy(source), current = state.hands[0];
  state.hands[0] = { returnUnits: current.returnUnits, result: current.result, splitAces: current.splitAces, fromSplit: current.fromSplit, status: current.status, wagerUnits: current.wagerUnits, cards: current.cards, internalSecret: 'never exported' };
  state.roundAnchor = Object.fromEntries(Object.entries(state.roundAnchor).reverse());
  assert(E.validateState(state)); assert.equal('internalSecret' in E.getPublicState(state).hands[0], false);
});

console.log('Blackjack engine: ' + groups + ' groups passed, six-deck S17 rules and public projection.');
