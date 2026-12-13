'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../js/engine.js');
let groups = 0;
const copy = value => JSON.parse(JSON.stringify(value));
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const test = (name, run) => { run(); groups++; console.log('✓ ' + name); };
const c = (rank, suit = 'spades', faceUp = true) => ({ rank, suit, faceUp });
const run = (suit = 'spades', last = 1) => Array.from({ length: 14 - last }, (_, i) => c(13 - i, suit));

// Position fixtures preserve all 104 original IDs. These intentionally test rules
// independently of a random shuffle; only real seeded play is tested for persistence.
function layout(suits, rows, options = {}) {
  const state = E.createGame({ suits, seed: 42 });
  const pool = [...state.columns.flat(), ...state.stock];
  const take = spec => {
    const index = pool.findIndex(card => card.rank === spec.rank && card.suit === spec.suit);
    assert(index >= 0, 'Fixture exhausted: ' + JSON.stringify(spec));
    return { ...pool.splice(index, 1)[0], faceUp: spec.faceUp };
  };
  state.columns = Array.from({ length: 10 }, (_, i) => (rows[i] || []).map(take));
  state.completed = (options.completed || []).map(suit => run(suit).map(take));
  const stockLength = options.stockLength === undefined ? 50 : options.stockLength;
  const stockPrefix = (options.stockPrefix || []).map(spec => take({ ...spec, faceUp: false }));
  assert(pool.length >= stockLength - stockPrefix.length);
  state.stock = stockPrefix.concat(pool.splice(0, stockLength - stockPrefix.length).map(card => ({ ...card, faceUp: false })));
  const pad = options.pad === undefined ? 9 : options.pad;
  state.columns[pad] = pool.map(card => ({ ...card, faceUp: false })).concat(state.columns[pad]);
  if (state.columns[pad].length && !state.columns[pad].at(-1).faceUp) state.columns[pad][state.columns[pad].length - 1] = { ...state.columns[pad].at(-1), faceUp: true };
  state.actions = Array.from({ length: (50 - stockLength) / 10 }, () => ({ type: 'deal' }));
  state.moves = state.actions.length;
  state.status = state.completed.length === 8 ? 'won' : 'playing';
  assert(E.validateState(state), 'Invalid layout fixture');
  return state;
}

test('104张独立牌，1/2/4花色分组、54张开局和50张牌库', () => {
  for (const suits of E.DIFFICULTIES) {
    const state = E.createGame({ suits, seed: 1 }), cards = state.columns.flat().concat(state.stock);
    assert(E.validateState(state)); assert.equal(cards.length, 104); assert.equal(new Set(cards.map(card => card.id)).size, 104);
    assert.deepEqual(state.columns.map(column => column.length), [6,6,6,6,5,5,5,5,5,5]);
    assert.equal(state.stock.length, 50); assert(state.stock.every(card => !card.faceUp));
    assert(state.columns.every(column => column.at(-1).faceUp && column.slice(0, -1).every(card => !card.faceUp)));
    assert.equal(new Set(cards.map(card => card.suit)).size, suits);
    for (const suit of E.SUITS.slice(0, suits)) for (let rank = 1; rank <= 13; rank++) assert.equal(cards.filter(card => card.suit === suit && card.rank === rank).length, 8 / suits);
    assert.equal(state.status, 'playing'); assert.equal(state.moves, 0); assert.equal(E.score(state), 500);
  }
});

test('同种子复现、不同种子变化，浏览器和Node导出同一引擎', () => {
  for (const suits of E.DIFFICULTIES) {
    assert.deepEqual(E.createGame({ suits, seed: 'daily:2026-10-26' }), E.createGame({ suits, seed: 'daily:2026-10-26' }));
    assert.notDeepEqual(E.createGame({ suits, seed: 1 }).stock, E.createGame({ suits, seed: 2 }).stock);
  }
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/engine.js'), 'utf8'), sandbox);
  assert.equal(JSON.stringify(sandbox.SpiderEngine.createGame({ suits: 2, seed: 42 })), JSON.stringify(E.createGame({ suits: 2, seed: 42 })));
  assert(Object.isFrozen(E)); assert(Object.isFrozen(E.SUITS));
});

test('非法配置与种子拒绝，默认一花色且数值种子规范为uint32', () => {
  assert.equal(E.createGame().suits, 1); assert.equal(E.createGame({ seed: -1 }).seed, 0xffffffff);
  for (const options of [null, [], true, 1, { suits: 3 }, { suits: '1' }, { suits: 0 }, { seed: {} }, { seed: Infinity }, { seed: NaN }, { seed: 0.5 }, { seed: 'a'.repeat(10001) }]) assert.throws(() => E.createGame(options), RangeError);
});

test('单牌可跨花色降序接牌；同花连续降序整段可移动', () => {
  const state = freeze(layout(2, { 0: [c(7), c(6)], 1: [c(8, 'hearts')], 2: [c(7, 'hearts')], 3: [c(9)] }));
  const before = JSON.stringify(state);
  assert(E.canMove(state, 0, 0, 1)); assert(E.canMove(state, 0, 1, 2));
  assert(!E.canMove(state, 0, 1, 1)); assert(!E.canMove(state, 0, 0, 3));
  const moved = E.move(state, 0, 0, 1);
  assert.equal(moved.columns[0].length, 0); assert.deepEqual(moved.columns[1].map(card => card.rank), [8,7,6]);
  assert.equal(moved.moves, 1); assert.equal(moved.actions.at(-1).type, 'move'); assert(E.validateState(moved));
  assert.equal(JSON.stringify(state), before);
});

test('混花、断序、暗牌不能成段搬运，空列可放任意合法明牌段', () => {
  const mixed = layout(2, { 0: [c(7), c(6, 'hearts')], 1: [c(8)], 2: [c(7, 'hearts')] });
  assert(!E.canMove(mixed, 0, 0, 1)); assert(E.canMove(mixed, 0, 1, 2)); assert(E.canMove(mixed, 0, 1, 3));
  const broken = layout(1, { 0: [c(9),c(6)], 1: [c(10)] }); assert(!E.canMove(broken, 0, 0, 1));
  const hidden = layout(1, { 0: [c(7, 'spades', false),c(6)], 1: [c(8)] }); assert(!E.canMove(hidden, 0, 0, 1));
  const kings = layout(1, { 0: [c(13),c(12)], 1: [c(1)] }); assert(E.canMove(kings, 0, 0, 2)); assert(!E.canMove(kings, 0, 0, 1));
});

test('移开末张后自动翻出暗牌，单次移动只记一步', () => {
  const state = freeze(layout(1, { 0: [c(9, 'spades', false),c(7)], 1: [c(8)] }));
  const next = E.move(state, 0, 1, 1);
  assert.equal(next.columns[0].length, 1); assert.equal(next.columns[0][0].faceUp, true); assert.equal(state.columns[0][0].faceUp, false);
  assert.equal(next.moves, 1); assert.equal(E.score(next), 499); assert(E.validateState(next));
  assert.deepEqual(E.undo(next), state);
});

test('完整同花K至A立即收走；混花完整降序不能收走', () => {
  const state = freeze(layout(1, { 0: run('spades', 2), 1: [c(1)] }));
  const next = E.move(state, 1, 0, 0);
  assert.equal(next.completed.length, 1); assert.deepEqual(next.completed[0].map(card => card.rank), [13,12,11,10,9,8,7,6,5,4,3,2,1]);
  assert.equal(next.columns[0].length, 0); assert.equal(E.score(next), 599); assert(E.validateState(next)); assert.deepEqual(E.undo(next), state);
  const mixed = layout(2, { 0: run('spades', 2), 1: [c(1, 'hearts')] });
  const notComplete = E.move(mixed, 1, 0, 0); assert.equal(notComplete.completed.length, 0); assert.equal(notComplete.columns[0].length, 13);
});

test('收组后继续收走下一整组，露出暗牌会自动翻面', () => {
  const state = freeze(layout(1, { 0: [c(8, 'spades', false), ...run(), ...run('spades', 2)], 1: [c(1)] }));
  const next = E.move(state, 1, 0, 0);
  assert.equal(next.completed.length, 2); assert.equal(next.columns[0].length, 1); assert.equal(next.columns[0][0].rank, 8); assert.equal(next.columns[0][0].faceUp, true);
  assert.equal(next.moves, 1); assert.equal(E.score(next), 699); assert(E.validateState(next)); assert.deepEqual(E.undo(next), state);
});

test('发牌每列一张明牌，消耗10张且只记一步；撤销恢复牌库与翻面', () => {
  const state = freeze(E.createGame({ suits: 4, seed: 123 })), before = JSON.stringify(state);
  assert(E.canDeal(state)); const next = E.deal(state);
  assert.equal(next.stock.length, 40); assert.equal(next.moves, 1);
  for (let col = 0; col < 10; col++) { assert.equal(next.columns[col].length, state.columns[col].length + 1); assert.equal(next.columns[col].at(-1).id, state.stock[col].id); assert.equal(next.columns[col].at(-1).faceUp, true); }
  assert.equal(JSON.stringify(state), before); assert(E.validateState(next)); assert.deepEqual(E.undo(next), state);
});

test('有空列或牌库耗尽时禁止发牌；发牌形成整组仍会收走', () => {
  const empty = layout(1, { 0: [c(6)] }); assert(!E.canDeal(empty)); assert.equal(E.deal(empty), empty);
  let exhausted = E.createGame({ suits: 2, seed: 7 }); for (let i = 0; i < 5; i++) exhausted = E.deal(exhausted);
  assert.equal(exhausted.stock.length, 0); assert(!E.canDeal(exhausted)); assert.equal(E.deal(exhausted), exhausted);
  const rows = Object.fromEntries(Array.from({ length: 10 }, (_, col) => [col, col === 0 ? run('spades', 2) : [c(col + 2)]]));
  const state = layout(1, rows, { stockPrefix: [c(1)] }); assert(E.canDeal(state));
  const dealt = E.deal(state); assert.equal(dealt.completed.length, 1); assert.equal(dealt.columns[0].length, 0); assert.equal(dealt.stock.length, 40); assert(E.validateState(dealt)); assert.deepEqual(E.undo(dealt), state);
});

test('第八组收走触发胜利，胜利拒绝后续移动发牌且仍能撤销', () => {
  const state = freeze(layout(1, { 0: run('spades', 2), 1: [c(1)] }, { stockLength: 0, completed: Array(7).fill('spades') }));
  const won = E.move(state, 1, 0, 0);
  assert.equal(won.status, 'won'); assert.equal(won.completed.length, 8); assert(won.columns.every(column => column.length === 0)); assert(E.validateState(won));
  assert.equal(E.move(won, 0, 0, 1), won); assert.equal(E.deal(won), won); assert.deepEqual(E.getLegalMoves(won), []); assert(!E.canDeal(won)); assert.deepEqual(E.undo(won), state);
});

test('非法动作、越界与安全整数边界不改变原状态', () => {
  const state = E.createGame({ seed: 12 });
  for (const [from,index,to] of [[-1,0,1],[0,-1,1],[0,0,10],[0,1,0],[0,104,1],[0,0.5,1],['0',0,1],[0,0,NaN]]) { assert(!E.canMove(state,from,index,to)); assert.equal(E.move(state,from,index,to),state); }
  for (const bad of [null, {}, [], 2, { ...state, moves: Number.MAX_SAFE_INTEGER }, { ...state, moves: Infinity }]) {
    assert.equal(E.validateState(bad), false); assert.equal(E.move(bad,0,0,1),bad); assert.equal(E.deal(bad),bad); assert.equal(E.undo(bad),bad); assert.deepEqual(E.getLegalMoves(bad),[]); assert.equal(E.getPublicState(bad),null); assert.equal(E.serializeState(bad),null); assert.equal(E.score(bad),0);
  }
  const capped = { ...state, moves: E.MAX_ACTIONS, actions: Array.from({ length: E.MAX_ACTIONS }, () => ({ type: 'move', from: 0, index: 0, to: 1 })) };
  assert(E.validateState(capped)); assert.deepEqual(E.getLegalMoves(capped),[]); assert(!E.canDeal(capped)); assert.equal(E.deal(capped),capped); assert.equal(E.score(capped),0);
});

test('严格结构检查：104牌身份、花色、面朝向、牌数、完整组和动作枚举', () => {
  const initial = E.createGame({ suits: 2, seed: 3 });
  for (const alter of [s=>s.version=2,s=>s.suits=3,s=>s.seed=-1,s=>s.status='lost',s=>s.columns.pop(),s=>s.stock.pop(),s=>s.columns[0][0].rank=99,s=>s.columns[0][0].suit='clubs',s=>s.columns[0][0].faceUp=1,s=>s.columns[0][1].id=s.columns[0][0].id,s=>s.columns[0].at(-1).faceUp=false,s=>s.columns[0][0].faceUp=true,s=>s.actions.push({type:'wat'}),s=>s.moves=-1,s=>s.moves=0.5,s=>s.completed=[[]],s=>s.actions=Array(1)]) {
    const bad=copy(initial);alter(bad);assert.equal(E.validateState(bad),false);
  }
  for (const field of ['version','suits','seed','columns','stock','completed','moves','status','actions']) { const bad=copy(initial);delete bad[field];assert(!E.validateState(bad)); }
  assert(!E.validateState(Object.create(initial)));
});

test('公开投影不含暗牌身份/种子/牌库/账本，返回数组与明牌独立复制', () => {
  const state = freeze(E.createGame({ suits: 4, seed: 123 })), before = JSON.stringify(state), view = E.getPublicState(state);
  assert.deepEqual(Object.keys(view).sort(), ['suits','columns','stockCount','completed','moves','status'].sort());
  assert.equal(view.stockCount, 50); assert.equal(view.columns.flat().filter(card => card === null).length, 44);
  for (const column of view.columns) { for (const card of column.slice(0, -1)) assert.equal(card,null); assert.deepEqual(Object.keys(column.at(-1)).sort(), ['rank','suit']); }
  assert(!JSON.stringify(view).includes('seed')); assert(!JSON.stringify(view).includes('id')); assert(!JSON.stringify(view).includes('actions'));
  view.columns[0].at(-1).rank=100;view.columns[0].push(null);view.completed.push('clubs');assert.equal(JSON.stringify(state),before);
});

test('存档只保存种子与合法账本，恢复完全重放且撤销链保留', () => {
  let state = E.createGame({ suits: 1, seed: 98 }); const history=[state];
  for(let i=0;i<30;i++) { const moves=E.getLegalMoves(state);const next=i%9===0&&E.canDeal(state)?E.deal(state):moves.length?E.move(state,moves[i%moves.length].from,moves[i%moves.length].index,moves[i%moves.length].to):state;if(next===state)break;state=next;history.push(state); }
  const serialized=E.serializeState(state);assert.equal(typeof serialized,'string');assert.deepEqual(Object.keys(JSON.parse(serialized)).sort(),['version','suits','seed','actions'].sort());assert(!serialized.includes('columns'));
  let restored=E.deserializeState(serialized);assert.deepEqual(restored,state);assert(E.validateState(restored));
  for(let i=history.length-2;i>=0;i--) { restored=E.undo(restored);assert.deepEqual(restored,history[i]); }
  assert.equal(E.undo(restored),restored);assert.deepEqual(restored,E.createGame({suits:1,seed:98}));
  const branched=E.deal(E.undo(state));assert(E.validateState(branched));assert.deepEqual(E.deserializeState(E.serializeState(branched)),branched);
});

test('损坏/越界/非法动作存档拒绝，不信任被修改的运行盘面', () => {
  const state=E.createGame({suits:4,seed:2}),raw=JSON.parse(E.serializeState(state));
  for(const alter of [s=>s.version=2,s=>s.suits=3,s=>s.seed=-1,s=>s.seed=1.5,s=>s.seed=0x100000000,s=>s.actions={},s=>s.actions=[{type:'move',from:0,index:0,to:1}],s=>s.actions=[{type:'deal',extra:true}],s=>s.actions=Array(E.MAX_ACTIONS+1).fill({type:'deal'}),s=>s.actions=[{type:'move',from:0,index:-1,to:1}],s=>s.columns=[]]) { const bad=copy(raw);alter(bad);assert.equal(E.deserializeState(JSON.stringify(bad)),null); }
  for(const bad of [null,{},[],2,'', 'not-json','{', ' '.repeat(2000001)])assert.equal(E.deserializeState(bad),null);
  const changed=copy(state),first=changed.columns[0].at(-1),second=changed.columns[1].at(-1);changed.columns[0][changed.columns[0].length-1]=second;changed.columns[1][changed.columns[1].length-1]=first;
  assert(E.validateState(changed));assert.equal(E.serializeState(changed),null,'合法排列但不对应种子账本时不得静默存成别的盘面');
});

test('36种子合法随机流程保持104牌与不可变性，完整存档及连续撤销', () => {
  for(const suits of E.DIFFICULTIES)for(let seed=0;seed<12;seed++) {
    let state=E.createGame({suits,seed});const initial=copy(state);
    for(let step=0;step<90;step++) {
      assert(E.validateState(state));const before=JSON.stringify(state),moves=E.getLegalMoves(state);
      for(const action of moves)assert(E.canMove(state,action.from,action.index,action.to));
      const selected=moves[(seed*7+step*11)%Math.max(1,moves.length)];
      const next=step%17===0&&E.canDeal(state)?E.deal(freeze(state)):selected?E.move(freeze(state),selected.from,selected.index,selected.to):state;
      assert.equal(JSON.stringify(state),before);if(next===state)break;state=next;
    }
    assert(E.validateState(state));assert.deepEqual(E.deserializeState(E.serializeState(state)),state);
    while(state.actions.length) { const undone=E.undo(state);assert.notEqual(undone,state);state=undone;assert(E.validateState(state)); }
    assert.deepEqual(state,initial);
  }
});

test('长局保存缓存保留完整重放防线，原地修改和撤销分支均重新校验', () => {
  let state=E.createGame({suits:1,seed:98});
  for(let i=0;i<1200;i++)state=i%2===0?E.move(state,7,4,5):E.move(state,5,5,7);
  assert.equal(state.moves,1200);
  const text=E.serializeState(state);assert.equal(E.serializeState(state),text);
  const restored=E.deserializeState(text);assert.deepEqual(restored,state);assert.equal(E.serializeState(restored),text);
  const branch=E.undo(state);assert.equal(branch.moves,1199);assert.deepEqual(E.deserializeState(E.serializeState(branch)),branch);
  const swapped=state.columns[0].at(-1);state.columns[0][state.columns[0].length-1]=state.columns[1].at(-1);state.columns[1][state.columns[1].length-1]=swapped;
  assert(E.validateState(state));assert.equal(E.serializeState(state),null,'认证过的原对象也不能篡改盘面后命中缓存');
  const altered=E.deserializeState(text);E.serializeState(altered);altered.seed=altered.seed+1;
  assert.equal(E.serializeState(altered),null,'种子包含在缓存指纹内');
  const actions=E.deserializeState(text);E.serializeState(actions);actions.actions[0].to=6;
  assert.equal(E.serializeState(actions),null,'动作内容原地修改不能沿用旧认证');
  const before=E.createGame({suits:1,seed:23}),firstMove=E.getLegalMoves(before)[0],expected=copy(before),after=E.move(before,firstMove.from,firstMove.index,firstMove.to);
  [before.columns[0][0],before.columns[0][1]]=[before.columns[0][1],before.columns[0][0]];
  assert(E.validateState(before));assert(E.validateState(after));
  const undone=E.undo(after);assert.deepEqual(undone,expected,'旧对象污染undo快照时应从动作前缀重建真实历史');
  assert.deepEqual(E.deserializeState(E.serializeState(undone)),undone);
});

console.log('Spider engine: '+groups+' groups passed, including 36 deterministic legal-play and persistence regressions.');
