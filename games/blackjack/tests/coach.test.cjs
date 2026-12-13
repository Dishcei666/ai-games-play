'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const C = require('../js/coach.js');
let groups = 0;
function test(name, run) { run(); groups++; console.log('✓ ' + name); }
function projection(ranks, upRank, legal = ['hit','stand','double','split','surrender']) {
  const used = new Set();
  const card = rank => { let id=rank-1;while(used.has(id))id+=13;used.add(id);return id; };
  return { phase:'player',hands:[{cards:ranks.map(card)}],activeHand:0,dealer:{upCard:card(upRank)},legalActions:legal };
}
const answer = (ranks, up, legal) => C.advise(projection(ranks,up,legal))?.action;
function frozen(object) { if(object&&typeof object==='object'){Object.values(object).forEach(frozen);Object.freeze(object);}return object; }

test('浏览器与CommonJS导出同一基础策略API，元数据冻结',()=>{
  const browser={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/coach.js'),'utf8'),browser);
  assert.equal(JSON.stringify(browser.BlackjackCoach.dailyQuestions('2026-10-25')),JSON.stringify(C.dailyQuestions('2026-10-25')));
  assert(Object.isFrozen(C));assert(Object.isFrozen(C.CATEGORIES));assert(C.CATEGORIES.every(Object.isFrozen));
  assert.equal(C.CATEGORIES.length,6);assert.equal(C.ACTION_LABELS.declineInsurance,'不买保险');
});

test('硬牌策略覆盖9/10/11加倍边界、12停牌边界和17停牌',()=>{
  for(const [cards,up,expected]of [[[4,5],2,'hit'],[[4,5],3,'double'],[[4,5],6,'double'],[[4,5],7,'hit'],[[4,6],9,'double'],[[4,6],10,'hit'],[[5,6],10,'double'],[[5,6],1,'hit'],[[10,2],3,'hit'],[[10,2],4,'stand'],[[10,2],6,'stand'],[[10,2],7,'hit'],[[10,3],2,'stand'],[[10,3],7,'hit'],[[10,7],1,'stand'],[[3,5],6,'hit']])assert.equal(answer(cards,up),expected,JSON.stringify([cards,up]));
});

test('软牌A自动降点，软18与S17软19规则及不可加倍回退',()=>{
  for(const[cards,up,expected]of [[[1,2],4,'hit'],[[1,2],5,'double'],[[1,4],3,'hit'],[[1,4],4,'double'],[[1,6],2,'hit'],[[1,6],3,'double'],[[1,7],2,'stand'],[[1,7],3,'double'],[[1,7],7,'stand'],[[1,7],8,'stand'],[[1,7],9,'hit'],[[1,7],1,'hit'],[[1,8],6,'stand'],[[1,1,5],6,'double'],[[1,9,5],6,'stand']])assert.equal(answer(cards,up),expected,JSON.stringify([cards,up]));
  assert.equal(answer([1,7],4,['hit','stand']),'stand');assert.equal(answer([1,6],4,['hit','stand']),'hit');
  assert.match(C.advise(projection([1,7],4,['hit','stand'])).reason,/不能|不允许/);
});

test('对子优先AA/88、99边界、DAS下小对子，不分5与10',()=>{
  for(const[cards,up,expected]of [[[1,1],10,'split'],[[8,8],1,'split'],[[8,8],10,'split'],[[9,9],7,'stand'],[[9,9],8,'split'],[[9,9],9,'split'],[[9,9],10,'stand'],[[4,4],4,'hit'],[[4,4],5,'split'],[[6,6],2,'split'],[[6,6],7,'hit'],[[2,2],7,'split'],[[3,3],8,'hit'],[[7,7],7,'split'],[[7,7],8,'hit'],[[5,5],9,'double'],[[10,13],6,'stand']])assert.equal(answer(cards,up),expected,JSON.stringify([cards,up]));
});

test('晚投降仅可用时建议，禁止分牌或加倍时采用合法回退',()=>{
  for(const up of [9,10,1])assert.equal(answer([10,6],up),'surrender');
  assert.equal(answer([10,5],10),'surrender');assert.equal(answer([10,5],1),'hit');assert.equal(answer([10,7],1),'stand');
  assert.equal(answer([8,8],10,['hit','stand','surrender']),'surrender');assert.equal(answer([8,8],10,['hit','stand']),'hit');
  assert.equal(answer([6,6],2,['hit','stand']),'hit');assert.equal(answer([1,1],6,['hit','stand']),'hit');assert.equal(answer([5,6],6,['hit','stand']),'hit');
  assert.equal(answer([1,1],5,['hit','stand','double']),'hit');assert.equal(answer([1,1],6,['hit','stand','double']),'double');
  assert.equal(answer([8,3,5],10,['hit','stand']),'hit');
});

test('保险只用明A，自己的天然21也不买，不触碰暗牌',()=>{
  const p=projection([10,1],1);p.phase='insurance';p.legalActions=['insure','declineInsurance'];
  assert.equal(C.advise(p).action,'declineInsurance');
  assert.match(C.advise(p).reason,/不做牌张计数/);
  p.dealer.upCard=9;assert.equal(C.advise(p),null);
});

test('公开投影Proxy禁读牌靴、底牌与随机信息；污染私密字段也不改变建议',()=>{
  const p=projection([10,6],10),before=JSON.stringify(p);
  const dealer=new Proxy(p.dealer,{get(target,key){if(key!=='upCard')throw Error('dealer hidden read: '+String(key));return target[key];}});
  const allowed=new Set(['phase','legalActions','dealer','hands','activeHand']);
  const guarded=new Proxy({...p,dealer},{get(target,key){if(!allowed.has(key))throw Error('private state read: '+String(key));return target[key];}});
  assert.deepEqual(C.advise(guarded),C.advise(p));assert.equal(JSON.stringify(p),before);
  assert.deepEqual(C.advise({...p,shoe:Array(312).fill(0),seed:99,rngState:44,dealer:{...p.dealer,cards:[p.dealer.upCard,0],total:21}}),C.advise(p));
  assert(C.advise(frozen(structuredClone(p))));
});

test('坏公开状态与不可行动阶段返回null，不返回不合法建议',()=>{
  for(const p of [null,{},projection([],2),{...projection([10,6],10),phase:'settled'},{...projection([10,6],10),phase:'betting'},{...projection([10,6],10),activeHand:-1},{...projection([10,6],10),legalActions:['hack']},{...projection([10,6],10),legalActions:['split']},projection([10,12,5],2)])assert.equal(C.advise(p),null);
  for(let total=4;total<=20;total++)for(let up=1;up<=10;up++){const a=Math.min(10,total-2),b=total-a;if(b<1||b>10)continue;const p=projection([a,b],up,['hit','stand']);const result=C.advise(p);assert(result&&p.legalActions.includes(result.action));}
});

test('36道固定题涵盖六类，每道题都有唯一合法表建议和中文解释',()=>{
  const all=C.scenarios({seed:4,count:36});assert.equal(all.length,36);assert.equal(new Set(all.map(q=>q.id)).size,36);
  for(const category of C.CATEGORIES)assert.equal(all.filter(q=>q.category===category.id).length,6);
  for(const q of all){assert.deepEqual(C.resolveQuestion(q.id),q);let right=0;for(const action of q.legalActions){const result=C.checkAnswer(q,action);assert(result);assert(q.legalActions.includes(result.expected));assert(result.reason.length>15);if(result.correct)right++;}assert.equal(right,1);}
});

test('专项种子可复现不改题库，调用者改题不能改答案或污染后续调用',()=>{
  assert.deepEqual(C.scenarios({category:'soft',seed:'lesson',count:5}),C.scenarios({category:'soft',seed:'lesson',count:5}));
  assert.notDeepEqual(C.scenarios({seed:1,count:10}),C.scenarios({seed:2,count:10}));
  const q=C.getPractice('pairs',3),original=structuredClone(q);q.player[0]=99;q.legalActions.length=0;
  assert.deepEqual(C.resolveQuestion(q.id),original);const trusted=C.checkAnswer({id:q.id,player:[],expected:'hit'},C.checkAnswer(original,original.legalActions[0]).expected);assert(trusted.correct);
});

test('每日五题按本机日期确定、无重复且五种类别，坏日期拒绝',()=>{
  const daily=C.dailyQuestions('2026-10-25');assert.equal(daily.length,5);assert.equal(new Set(daily.map(q=>q.id)).size,5);assert.equal(new Set(daily.map(q=>q.category)).size,5);
  assert.deepEqual(daily,C.dailyQuestions('2026-10-25'));assert.notDeepEqual(daily,C.dailyQuestions('2026-10-26'));
  for(const date of [null,'','2026-2-01','2026-02-30','2026-13-01','bad','__proto__'])assert.deepEqual(C.dailyQuestions(date),[]);
  assert.equal(C.dailyQuestions('2028-02-29').length,5);
});

test('未知题目、非法答案、类别与种子失败不崩溃',()=>{
  for(const id of [null,'','__proto__','bj-missing',{},1])assert.equal(C.resolveQuestion(id),null);
  const q=C.getPractice('hard',0);assert.equal(C.checkAnswer(q,'hack'),null);assert.equal(C.checkAnswer('missing','hit'),null);assert.equal(C.checkAnswer(null,'hit'),null);
  assert.equal(C.getPractice('missing',1),null);for(const options of [null,[],{count:0},{count:37},{count:1.5},{seed:{}},{seed:Infinity},{category:'__proto__'}])assert.deepEqual(C.scenarios(options),[]);
});

test('真实引擎公开投影逐步建议均合法，无需读取底牌',()=>{
  const E=require('../js/engine.js');let suggestions=0;
  for(let seed=0;seed<40;seed++){
    let game=E.deal(E.createGame({seed}),10);
    for(let step=0;step<100&&['insurance','player'].includes(game.phase);step++){
      const p=E.getPublicState(game),advice=C.advise(p);assert(advice,'Missing advice for '+JSON.stringify(p));assert(p.legalActions.includes(advice.action));
      const next=E.act(game,advice.action);assert.notEqual(next,game);assert(E.validateState(next));game=next;suggestions++;
    }
    assert.equal(game.phase,'settled');
  }
  assert(suggestions>30);
});

console.log('Blackjack coach: '+groups+' groups passed; public information only, 36 rule-table questions.');
