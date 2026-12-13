'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const H = require('../js/hints.js');
let groups = 0;
function test(name, run) { run();groups++;console.log('✓ ' + name); }
const card = (rank, suit = 'spades') => ({ rank, suit });
function view(overrides = {}, options = {}) {
  const suits = options.suits || 4, adapt = suit => suits === 1 ? 'spades' : suits === 2 && !['spades','hearts'].includes(suit) ? 'hearts' : suit;
  const fillers = [card(13,'diamonds'),card(11,'diamonds'),card(9,'diamonds'),card(7,'diamonds'),card(5,'diamonds'),card(3,'diamonds'),card(1,'diamonds'),card(13,'clubs'),card(11,'clubs'),card(13,'diamonds')];
  const columns = fillers.map((filler, i) => overrides[i] ? structuredClone(overrides[i]) : [card(filler.rank,adapt(filler.suit))]);
  const stockCount = options.stockCount === undefined ? 50 : options.stockCount, completed = options.completed || [];
  const used = columns.reduce((total,column) => total + column.length, 0) + stockCount + completed.length * 13;
  if (used > 104) throw Error('fixture exceeds deck');
  columns[9] = Array(104-used).fill(null).concat(columns[9]);
  return { suits, columns, stockCount, completed, moves: 0, status: 'playing' };
}
function freeze(object) { if (object && typeof object === 'object') { Object.values(object).forEach(freeze);Object.freeze(object); }return object; }
const has = (moves, from, index, to) => moves.some(move => move.from === from && move.index === index && move.to === to);

test('浏览器与CommonJS公开相同的只读提示API', () => {
  const browser = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/hints.js'),'utf8'),browser);
  const position = view({0:[card(7)],1:[card(8)]});
  assert.equal(JSON.stringify(browser.SpiderHints.choose(position)),JSON.stringify(H.choose(position)));
  assert(Object.isFrozen(H));assert.deepEqual(Object.keys(H).sort(),['choose','listMoves']);
});

test('所有同花降序后缀都可选择，目标只需大一点且不限花色', () => {
  const position = view({0:[card(9),card(8),card(7)],1:[card(10,'hearts')],2:[card(9,'hearts')],3:[card(8,'hearts')],4:[]});
  const moves = H.listMoves(position);
  assert(has(moves,0,0,1));assert(has(moves,0,1,2));assert(has(moves,0,2,3));
  for (const index of [0,1,2]) assert(has(moves,0,index,4));
  assert(moves.every(move => move.type === 'move' && move.from !== move.to));
  assert(!has(moves,0,0,3),'目标必须只大一点');
});

test('异花或断档不能整段移动，末端合法同花后缀仍可移动', () => {
  const mixed = view({0:[card(9),card(8,'hearts'),card(7,'hearts')],1:[card(10)],2:[card(9)]});
  const moves = H.listMoves(mixed);
  assert(!moves.some(move => move.from === 0 && move.index === 0));assert(has(moves,0,1,2));
  const gap = view({0:[card(7),card(5)],1:[card(8)],2:[card(6)]});
  assert(!H.listMoves(gap).some(move => move.from === 0 && move.index === 0));assert(has(H.listMoves(gap),0,1,2));
});

test('同花K到A完成优先于普通翻牌与移位', () => {
  const position = view({0:[card(2),card(1)],1:Array.from({length:11},(_,i)=>card(13-i)),2:[null,card(7,'hearts')],3:[card(8,'hearts')]});
  const hint = H.choose(position);
  assert.equal(hint.type,'move');assert.equal(hint.from,0);assert.equal(hint.index,0);assert.equal(hint.to,1);assert.equal(hint.tier,'complete');assert.match(hint.reason,/同花 K 到 A/);
});

test('优先翻开可见暗牌，不猜测暗牌身份', () => {
  const position = view({0:[null,card(8)],1:[card(9,'hearts')],2:[card(4,'clubs')],3:[card(5,'clubs')]});
  const hint = H.choose(position);
  assert.equal(hint.from,0);assert.equal(hint.to,1);assert.equal(hint.tier,'reveal');assert.match(hint.reason,/翻开下方的暗牌/);
});

test('同点目标优先新同花连接，再考虑普通异花落点', () => {
  const position = view({0:[card(7)],1:[card(8)],2:[card(8,'hearts')]});
  const hint = H.choose(position);
  assert.equal(hint.from,0);assert.equal(hint.to,1);assert.equal(hint.tier,'same-suit');assert.match(hint.reason,/同花降序/);
});

test('没有翻牌与新同花连接时，腾空一列优于无收益倒牌', () => {
  const position = view({0:[card(5)],1:[card(6,'hearts')],2:[card(8,'clubs'),card(4,'clubs')],3:[card(5,'diamonds')]});
  const hint = H.choose(position);
  assert.equal(hint.from,0);assert.equal(hint.to,1);assert.equal(hint.tier,'space');assert.match(hint.reason,/腾出一列/);
});

test('整列移到另一空列列入合法动作，但优先能翻牌的移动', () => {
  const position = view({0:[null,card(7)],1:[card(8)],2:[],3:[card(13)]});
  assert(has(H.listMoves(position),3,0,2));
  const hint = H.choose(position);
  assert.equal(hint.from,0);assert.equal(hint.to,1);assert.equal(hint.tier,'reveal');
});

test('无高收益移动时可建议合法发牌，存在空列时不建议发牌', () => {
  const position = view();
  assert.deepEqual(H.listMoves(position),[]);
  const hint = H.choose(position);assert.equal(hint.type,'deal');assert.equal(hint.tier,'deal');assert.match(hint.reason,/新牌内容未知/);
  const empty = view({2:[]});assert.notEqual(H.choose(empty).type,'deal');
});

test('无余牌且无合法移动只说明当前状态，不宣称必然无解', () => {
  const hint = H.choose(view({}, {stockCount:0}));
  assert.equal(hint.type,'none');assert.match(hint.reason,/没有合法移动/);assert.doesNotMatch(hint.reason,/必然|保证|死局/);
});

test('八组完成时不再建议移动或发牌', () => {
  const position = {suits:1,columns:Array.from({length:10},()=>[]),stockCount:0,completed:Array(8).fill('spades'),moves:95,status:'won'};
  assert.deepEqual(H.listMoves(position),[]);assert.equal(H.choose(position).type,'none');assert.match(H.choose(position).reason,/全部收齐/);
});

test('一二四花色的枚举与可见数量边界都被验证', () => {
  for (const suits of [1,2,4]) {
    const position = view({0:[card(7)],1:[card(8)]},{suits});
    assert(has(H.listMoves(position),0,0,1));assert.equal(H.choose(position).type,'move');
  }
  const invalidSuit = view({}, {suits:1});invalidSuit.columns[0][0].suit = 'hearts';assert.equal(H.choose(invalidSuit).type,'none');
  const duplicates = view({0:Array(9).fill(0).map(()=>card(13))},{suits:1});assert.equal(H.choose(duplicates).type,'none');
});

test('坏盘面、暗牌对象、明牌后暗牌与不完整牌量安全拒绝', () => {
  const fresh = view();
  for (const value of [undefined,null,[],42,'state',{}, {...fresh,suits:3},{...fresh,moves:-1},{...fresh,moves:Infinity},{...fresh,status:'lost'}, {...fresh,stockCount:45}, {...fresh,completed:1}]) {
    assert.deepEqual(H.listMoves(value),[]);assert.equal(H.choose(value).type,'none');
  }
  for (const change of [p=>p.columns.pop(),p=>p.columns[0].push(null),p=>p.columns[0][0]={faceUp:false},p=>p.columns[0][0].rank=14,p=>p.columns[0][0].rank=1.5,p=>p.columns[0].pop(),p=>p.completed.push('joker')]) {
    const position=structuredClone(fresh);change(position);assert.deepEqual(H.listMoves(position),[]);assert.equal(H.choose(position).type,'none');
  }
});

test('Proxy禁读种子、牌靴、动作账本、牌ID或其他隐藏信息', () => {
  const position = view({0:[null,card(7)],1:[card(8)]});
  const allowed = new Set(['suits','columns','stockCount','completed','moves','status']);
  const guarded = new Proxy({...position,columns:position.columns.map(column=>column.map(c=>c===null?null:new Proxy(c,{get(target,key){if(!['rank','suit'].includes(key))throw Error('card private read: '+String(key));return target[key];}})))},{get(target,key){if(!allowed.has(key))throw Error('private read: '+String(key));return target[key];}});
  assert.deepEqual(H.choose(guarded),H.choose(position));assert.deepEqual(H.listMoves(guarded),H.listMoves(position));
  const polluted = {...position};
  for (const key of ['seed','stock','actions','history','deck','rngState'])Object.defineProperty(polluted,key,{get(){throw Error('hidden read '+key);}});
  assert.deepEqual(H.choose(polluted),H.choose(position));
});

test('输入不被修改且相同公开盘面始终返回同一提示', () => {
  const position = freeze(view({0:[null,card(7)],1:[card(8)]})),before=JSON.stringify(position),hint=H.choose(position);
  for(let i=0;i<20;i++)assert.deepEqual(H.choose(position),hint);
  assert.equal(JSON.stringify(position),before);assert.equal(H.listMoves(position).length,new Set(H.listMoves(position).map(move=>[move.from,move.index,move.to].join(':'))).size);
});

test('达到引擎操作记录上限后不再建议无法提交的移动或发牌', () => {
  const E = require('../js/engine.js'),position=view({0:[card(7)],1:[card(8)]});
  position.moves=E.MAX_ACTIONS;
  assert.deepEqual(H.listMoves(position),[]);assert.equal(H.choose(position).type,'none');assert.match(H.choose(position).reason,/记录上限/);
});

test('真实引擎六十个种子局中，全部候选和建议可被规则层接收', () => {
  const E = require('../js/engine.js');
  const key = move => [move.from,move.index,move.to].join(':');
  for(const suits of [1,2,4])for(let seed=1;seed<=20;seed++) {
    let game=E.createGame({suits,seed});
    for(let step=0;step<20 && game.status==='playing';step++) {
      const position=freeze(E.getPublicState(game)),moves=H.listMoves(position),hint=H.choose(position),before=JSON.stringify(position);
      assert.deepEqual(moves.map(key).sort(),E.getLegalMoves(game).map(key).sort());
      for(const move of moves)assert(E.canMove(game,move.from,move.index,move.to));
      if(hint.type==='move'){assert(E.canMove(game,hint.from,hint.index,hint.to));const next=E.move(game,hint.from,hint.index,hint.to);assert.notEqual(next,game);game=next;}
      else if(hint.type==='deal'){assert(E.canDeal(game));const next=E.deal(game);assert.notEqual(next,game);game=next;}
      else {assert.equal(moves.length,0);assert(!E.canDeal(game));break;}
      assert.equal(JSON.stringify(position),before);assert(E.validateState(game));
    }
  }
});

console.log('Spider public hints: ' + groups + ' groups passed. Uses visible ranks, suits, hidden-card counts and stock count only.');
