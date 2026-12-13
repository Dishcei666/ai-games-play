'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../js/coach.js'),M=require('../js/learning.js');
let groups=0;function test(name,fn){fn();groups++;console.log('✓ '+name);}
const q=C.getPractice('hard',7),expected=C.checkAnswer(q,q.legalActions[0]).expected,wrong=q.legalActions.find(a=>a!==expected),now=1800000000000;
const clone=state=>JSON.parse(JSON.stringify(state));
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}

test('浏览器API一致，旧学习数据迁移保留总答题/每日/错题且不虚构首答',()=>{
  const browser={BlackjackCoach:C};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/learning.js'),'utf8'),browser);assert.equal(JSON.stringify(browser.BlackjackLearning.create()),JSON.stringify(M.create()));
  const date='2026-10-25',daily=C.dailyQuestions(date)[0],old={version:1,wrongIds:[q.id],counts:{hard:{total:20,correct:12}},daily:{[date]:{answers:{[daily.id]:daily.legalActions[0]}}}};freeze(old);
  const migrated=M.restore(old);assert.equal(migrated.version,2);assert.deepEqual(migrated.counts,old.counts);assert.deepEqual(migrated.daily,old.daily);assert.deepEqual(migrated.wrongIds,[q.id]);assert(migrated.items[q.id].legacyWrong);assert.equal(M.summary(migrated,now).first.total,0);assert.equal(M.reviewQueue(migrated,now)[0].id,q.id);assert.deepEqual(M.restore(migrated),migrated);
});

test('答错十分钟后到期，可提前巩固；答对后的间隔逐步增长且连续答错重置',()=>{
  const initial=freeze(M.create()),bad=M.recordAnswer(initial,q.id,wrong,now);assert.equal(bad.items[q.id].dueAt,now+M.RELEARN);assert.equal(bad.items[q.id].errors,1);assert.equal(M.summary(bad,now).due,0);assert.equal(M.summary(bad,now+M.RELEARN).due,1);assert.equal(M.reviewQueue(bad,now)[0].id,q.id);assert.deepEqual(initial,M.create());
  let state=bad,time=now+M.RELEARN;
  for(const days of [1,3,7,14,30,60,60]){state=M.recordAnswer(freeze(state),q.id,expected,time);assert.equal(state.items[q.id].dueAt,time+days*M.DAY);assert(!state.wrongIds.includes(q.id));assert.equal(M.reviewQueue(state,time).length,0);assert.equal(M.reviewQueue(state,time+days*M.DAY)[0].id,q.id);assert.deepEqual(M.restore(state),state);time=state.items[q.id].dueAt;}
  state=M.recordAnswer(state,q.id,wrong,time);assert.equal(state.items[q.id].streak,0);assert.equal(state.items[q.id].dueAt,time+M.RELEARN);state=M.recordAnswer(state,q.id,expected,time+1);assert.equal(state.items[q.id].dueAt,time+1+M.DAY);
});

test('首答按每题一次固定，重答不会美化首答，专项累计保留真实尝试次数',()=>{
  let state=M.recordAnswer(M.create(),q.id,wrong,now);state=M.recordAnswer(state,q.id,expected,now+1);state=M.recordAnswer(state,q.id,expected,now+2);assert.deepEqual(M.summary(state,now).first,{total:1,correct:0});assert.equal(state.counts.hard.total,3);assert.equal(state.counts.hard.correct,2);
  const another=C.getPractice('soft',8),answer=C.checkAnswer(another,another.legalActions[0]).expected;state=M.recordAnswer(state,another.id,answer,now+3);assert.deepEqual(M.summary(state,now).first,{total:2,correct:1});assert.deepEqual(M.summary(state,now).categories.soft,{total:1,correct:1});assert.deepEqual(M.restore(state),state);
});

test('复习按到期、错次与最近作答排序；自适应优先到期题和薄弱未练类别，种子确定且不重复',()=>{
  const soft=C.getPractice('soft',1),softWrong=soft.legalActions.find(a=>a!==C.checkAnswer(soft,soft.legalActions[0]).expected);
  let state=M.recordAnswer(M.create(),q.id,wrong,now-M.RELEARN-5);state=M.recordAnswer(state,q.id,wrong,now-M.RELEARN-4);state=M.recordAnswer(state,soft.id,softWrong,now-M.RELEARN-6);
  assert.deepEqual(M.reviewQueue(state,now).map(item=>item.id),[q.id,soft.id]);assert.deepEqual(M.practiceQueue(state,{seed:2,now,count:2}).map(item=>item.id),[q.id,soft.id]);
  const old={version:1,wrongIds:[],daily:{},counts:Object.fromEntries(C.CATEGORIES.map(c=>[c.id,{total:20,correct:c.id==='pairs'?0:20}]))},weak=M.restore(old),queue=M.practiceQueue(weak,{seed:17,now,count:6});assert(queue.every(question=>question.category==='pairs'));
  const fresh=M.create();assert.deepEqual(M.practiceQueue(fresh,{seed:44,now}),M.practiceQueue(fresh,{seed:44,now}));assert.equal(new Set(M.practiceQueue(fresh,{seed:44,now}).map(item=>item.id)).size,6);assert(M.practiceQueue(fresh,{category:'soft',seed:2,now}).every(item=>item.category==='soft'));
});

test('严格恢复拒绝未知题、假答案、伪造时间/首答/索引和计数，损坏不越界污染题库',()=>{
  const valid=M.recordAnswer(M.create(),q.id,wrong,now);
  for(const alter of [s=>s.version=99,s=>s.items[q.id].attempts=-1,s=>s.items[q.id].errors=10,s=>s.items[q.id].firstAction='fake',s=>s.items[q.id].firstCorrect=true,s=>s.items[q.id].dueAt=now-1,s=>s.items[q.id].dueAt=now+61*M.DAY,s=>s.items[q.id].streak=2,s=>s.wrongIds=[],s=>s.items.fake=s.items[q.id],s=>s.counts.hard.total=0,s=>s.daily={bad:{answers:{}}}]){const state=clone(valid);alter(state);assert.throws(()=>M.restore(state));}
  const sparse={version:1,wrongIds:Array(1),daily:{},counts:{}};assert.throws(()=>M.restore(sparse));
  for(const action of ['hack',null,undefined])assert.equal(M.recordAnswer(valid,q.id,action,now),valid);for(const time of [-1,NaN,Infinity,8.64e15])assert.equal(M.recordAnswer(valid,q.id,expected,time),valid);
  assert.equal(M.recordAnswer(null,q.id,expected,now),null);assert.deepEqual(M.reviewQueue(null,now),[]);assert.deepEqual(M.practiceQueue(null,{now}),[]);assert.deepEqual(M.practiceQueue(valid,null),[]);
});

test('每日题序和首答账本完全独立于练习排序，旧每日已答不能伪造为新首答',()=>{
  const date='2026-10-25',ids=C.dailyQuestions(date).map(q=>q.id),old={version:1,wrongIds:[],daily:{[date]:{answers:{[ids[0]]:C.resolveQuestion(ids[0]).legalActions[0]}}},counts:{}};
  const migrated=M.restore(old);M.practiceQueue(migrated,{seed:123,now});assert.deepEqual(C.dailyQuestions(date).map(q=>q.id),ids);assert.equal(M.summary(migrated,now).first.total,0);assert.equal(Object.keys(migrated.daily[date].answers).length,1);
});
test('未到期连续巩固不刷高间隔等级，到了原到期时才升级，首答仍只一次',()=>{
  let state=M.recordAnswer(M.create(),q.id,expected,now),due=state.items[q.id].dueAt;
  for(let i=1;i<=6;i++)state=M.recordAnswer(state,q.id,expected,now+i);
  assert.equal(state.items[q.id].streak,1);assert.equal(state.items[q.id].dueAt,due);assert.equal(state.items[q.id].attempts,7);assert.equal(state.counts.hard.correct,7);assert.deepEqual(M.summary(state,now).first,{total:1,correct:1});assert.deepEqual(M.restore(state),state);
  assert.equal(M.recordAnswer(state,q.id,expected,now),state,'时钟倒退不制造过去的复习记录');
  state=M.recordAnswer(state,q.id,expected,due);assert.equal(state.items[q.id].streak,2);assert.equal(state.items[q.id].dueAt,due+3*M.DAY);assert.deepEqual(M.restore(state),state);
});

console.log('Blackjack learning: '+groups+' groups passed; spaced repetition, immutable first answers, adaptive practice and validated v1 migration.');
