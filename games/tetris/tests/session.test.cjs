'use strict';
const assert=require('node:assert/strict'),E=require('../js/engine.js'),S=require('../js/session.js');
const clone=value=>JSON.parse(JSON.stringify(value));
let groups=0;function test(name,fn){fn();groups++;console.log('✓ '+name);}
function four(game){
  const next=clone(game);next.board=Array.from({length:E.HEIGHT},()=>Array(E.WIDTH).fill(0));next.active={type:'I',rotation:1,x:3,y:3};
  const column=E.cells(next.active)[0].x;
  for(let y=E.HEIGHT-4;y<E.HEIGHT;y++)next.board[y]=Array.from({length:E.WIDTH},(_,x)=>x===column?0:8);
  return next;
}
function frozen(value){if(value&&typeof value==='object'){Object.freeze(value);Object.values(value).forEach(frozen);}return value;}
test('只支持两种模式，双人相同种子方块序列且双方盘面独立',()=>{
  const classic=S.create({seed:7}),versus=S.create({mode:'versus',opponent:'local',seed:7});
  assert.equal(classic.games.length,1);assert.equal(versus.games.length,2);assert.equal(versus.status,'ready');assert(S.validate(versus));
  assert.deepEqual(versus.games[0].next,versus.games[1].next);assert.equal(versus.games[0].active.type,versus.games[1].active.type);
  assert.notEqual(versus.games[0].board,versus.games[1].board);assert.equal(S.act(versus,0,{type:'hardDrop'}),versus);
  const started=S.start(versus);assert.equal(started.status,'playing');assert.equal(versus.status,'ready');
});
test('经典1至10级逐级可选，实际重力速度不同，新旧起始级存档均可恢复',()=>{
  assert.deepEqual(S.START_LEVELS,[1,2,3,4,5,6,7,8,9,10]);assert(Object.isFrozen(S.START_LEVELS));
  const intervals=[900,720,576,461,369,295,236,189,151,121];
  for(let level=1;level<=10;level++){
    let game=S.start(S.create({seed:7,startLevel:level}));const y=game.games[0].active.y;
    assert.equal(game.startLevel,level);assert.equal(game.games[0].level,level);assert.equal(E.dropInterval(level),intervals[level-1]);
    let remaining=intervals[level-1]-1;
    while(remaining){const dt=Math.min(200,remaining);game=S.advance(game,dt);remaining-=dt;}
    assert.equal(game.games[0].active.y,y,'not before level '+level+' gravity interval');
    game=S.advance(game,1);assert.equal(game.games[0].active.y,y+1);
    assert.deepEqual(S.deserializeState(S.serializeState(game)),game);
    const versus=S.create({mode:'versus',seed:7,startLevel:level});assert(versus.games.every(g=>g.startLevel===1));assert.equal(versus.startLevel,level);
  }
  for(const invalid of [0,11,1.5,'2',null]){assert.equal(S.create({startLevel:invalid}).startLevel,1);const bad=S.create();bad.startLevel=invalid;assert.equal(S.validate(bad),false);}
});
test('四消攻击只记一次，抵消己方排队垃圾后才向对方发送',()=>{
  let game=S.start(S.create({mode:'versus',seed:9}));game.games[0]=four(game.games[0]);game.pending[0]=[1,2,3];const before=JSON.stringify(game);
  const next=S.act(frozen(game),0,{type:'hardDrop'});assert.equal(JSON.stringify(game),before);assert.equal(next.games[0].lastEvent.cleared,4);
  assert.equal(next.pending[0].length,0);assert.equal(next.pending[1].length,1);assert.equal(next.sent[0],1);
  const moved=S.act(next,0,{type:'move',dx:-1});assert.equal(moved.sent[0],1);assert.equal(moved.pending[1].length,1,'移动不能重新发送上枚的攻击事件');
  const full=S.start(S.create({mode:'versus',seed:9}));full.games[0]=four(full.games[0]);full.pending[1]=Array(40).fill(0);
  const capped=S.act(full,0,{type:'hardDrop'});assert.equal(capped.sent[0],0,'已满队列丢弃的攻击不能冒充实际已发送');assert.equal(capped.pending[1].length,40);
});
test('待收垃圾在落锁后进入，孔位/数量保持，原盘面不被修改',()=>{
  let game=S.start(S.create({mode:'versus',seed:14}));game.pending[1]=[2,7];
  const moved=S.act(game,1,{type:'move',dx:1});assert.deepEqual(moved.pending[1],[2,7]);
  const next=S.act(moved,1,{type:'hardDrop'});assert.equal(next.pending[1].length,0);
  assert.deepEqual(next.games[1].board.at(-2),Array.from({length:10},(_,x)=>x===2?0:8));
  assert.deepEqual(next.games[1].board.at(-1),Array.from({length:10},(_,x)=>x===7?0:8));assert(S.validate(next));
});
test('同帧双方四消互相抵消，交换玩家顺序不会偏袒先结算的一方',()=>{
  let game=S.start(S.create({mode:'versus',seed:13}));
  game.games=game.games.map(g=>{const next=four(g);next.active=E.ghost(next);next.lockMs=E.LOCK_DELAY-1;return next;});
  const next=S.advance(game,1);assert.deepEqual(next.games.map(g=>g.lines),[4,4]);assert.deepEqual(next.pending,[[],[]]);assert.deepEqual(next.sent,[0,0]);
  assert.equal(next.status,'playing');assert(S.validate(next));
});
test('同帧双方到顶判平，单方失败泛化胜方而不写死P1',()=>{
  const topout=g=>{g=clone(g);g.active={type:'O',rotation:0,x:4,y:2};const points=E.cells(g.active),bottom=Math.max(...points.map(c=>c.y));for(const p of points)g.board[bottom+1][p.x]=8;g.lockMs=E.LOCK_DELAY-1;return g;};
  let both=S.start(S.create({mode:'versus',seed:3}));both.games=both.games.map(topout);
  const drawn=S.advance(both,1);assert.equal(drawn.status,'ended');assert.equal(drawn.winner,null);assert.equal(drawn.reason,'both-top-out');assert(S.validate(drawn));
  for(const lost of [0,1]){let single=S.start(S.create({mode:'versus',seed:3}));single.games[lost]=topout(single.games[lost]);single=S.advance(single,1);assert.equal(single.winner,1-lost);assert(S.validate(single));}
});
test('有界时间推进不补算离线时间，暂停/结束由调用层门控，拒绝异常动作',()=>{
  let game=S.start(S.create({seed:7}));const next=S.advance(game,600000);assert.equal(next.elapsedMs,200);assert.equal(game.elapsedMs,0);
  for(const ms of [NaN,Infinity,-1,0])assert.equal(S.advance(game,ms),game);
  assert.equal(S.act(game,3,{type:'hardDrop'}),game);assert.equal(S.act(game,0,{type:'unknown'}),game);assert.equal(S.act(game,0,{type:'move',dx:99}),game);
});
test('对局快照完整恢复，损坏模式、队列、胜方、棋盘、稀疏数组均拒绝',()=>{
  let game=S.start(S.create({mode:'versus',seed:27}));game=S.act(game,0,{type:'hold'});game=S.act(game,1,{type:'hardDrop'});game=S.advance(game,33);
  const restored=S.deserializeState(S.serializeState(game));assert.deepEqual(restored,game);assert.notEqual(restored.games[0].board,game.games[0].board);
  assert.equal(Object.hasOwn(S.deserializeState({version:1,state:{...game,unexpected:'discard'}}),'unexpected'),false);
  for(const mutate of [s=>s.mode='coop',s=>s.pending[0]=Array(2),s=>s.pending[1]=[10],s=>delete s.pending[0],s=>delete s.games[0],s=>s.winner=0,s=>s.status='ended',s=>s.games[0].board[0][0]=9,s=>s.games[0].active.x=99,s=>s.elapsedMs=Infinity,s=>{s.games[0].startLevel=5;s.games[0].level=5;}]){
    const broken=clone(game);mutate(broken);assert.equal(S.validate(broken),false);assert.throws(()=>S.deserializeState({version:1,state:broken}));
  }
});
console.log('Tetris session: '+groups+' groups passed (two modes, equal bags, attack cancellation, delivery timing, simultaneous resolution and validated saves).');
