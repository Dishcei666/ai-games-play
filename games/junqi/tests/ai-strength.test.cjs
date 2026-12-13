'use strict';
const assert=require('node:assert/strict');
const {createContext}=require('./ai-fixture.cjs');
const {cases,position}=require('../benchmarks/suite.cjs');
const c=createContext(),S=c.JunqiState,R=c.JunqiRules,A=c.JunqiAI;
let groups=0;function test(name,fn){fn();groups++;console.log('✓ '+name);}
const serial=value=>JSON.stringify(value);
test('完整假想局满足双方兵种总量、初始军旗雷炸弹约束，已知子不会被更改',()=>{
  for(const mode of ['暗棋','翻翻棋'])for(const seed of [2,7,22]){
    const game=S.createState(mode,'ai','hard',seed),before=serial(game),result=A.hypotheses(game,'red',6);
    assert(result.model.valid);assert.equal(result.samples.length,6);assert.equal(serial(game),before);
    for(const sample of result.samples)for(const side of ['red','blue']){
      for(const [kind,,,count]of S.template)assert.equal(sample.pieces.filter(p=>p.side===side&&p.kind===kind).length,count);
      if(mode==='暗棋')for(const p of sample.pieces.filter(p=>p.alive))assert(S.setupAllowed(p,p.position));
    }
  }
});
test('公开剩余组成缩小候选，公开移动排除旗雷，铁路转弯证明工兵',()=>{
  const game=cases.find(t=>t.id==='hidden-remaining-mines').createGame(),model=A.belief(game,'red');
  assert.deepEqual(Object.keys(model.remaining.blue).filter(k=>model.remaining.blue[k]>0).sort(),['flag','mine']);
  const d=model.domains.find(d=>d.position==='r02c02');assert(d.choices.every(c=>c.kind==='mine'));
  const moving=S.createState('暗棋','ai','hard',7),enemy=moving.pieces.find(p=>p.side==='blue'&&p.kind==='engineer');
  const displaced=moving.pieces.find(p=>p.position==='r06c03');[displaced.position,enemy.position]=[enemy.position,displaced.position];
  moving.replay.push({action:'move',from:'r02c01',to:enemy.position});moving.moveCount=1;
  const proof=A.belief(moving,'red').domains.find(d=>d.position===enemy.position);assert(proof.moved);assert(proof.engineer);assert(proof.choices.every(c=>c.kind==='engineer'));
  for(const sample of A.hypotheses(moving,'red',3).samples)assert.equal(sample.pieces.find(p=>p.position===enemy.position).kind,'engineer');
});
test('暗子军衔、真实阵营、原ID、布局种子均不能进入投影或改变假想局',()=>{
  for(const mode of ['暗棋','翻翻棋']){
    const original=S.createState(mode,'ai','hard',71);if(mode==='翻翻棋')R.flipAt(original,original.pieces[0].position);
    const expected=A.createRequest(original,'red',mode==='翻翻棋'),left=A.hypotheses(original,'red',4);
    const changed=S.deserializeState(S.serializeState(original));changed.pieces.reverse();
    for(const p of changed.pieces.filter(p=>mode==='翻翻棋'?!p.revealed:p.side!=='red'&&!p.revealed))for(const field of ['kind','rank','id','flipColor',...(mode==='翻翻棋'?['side']:[])])Object.defineProperty(p,field,{get(){throw Error('Hidden '+field);},enumerable:true});
    for(const key of ['seed','rngState','history'])Object.defineProperty(changed,key,{get(){throw Error('Private '+key);},enumerable:true});
    const actual=A.createRequest(changed,'red',mode==='翻翻棋');assert.equal(serial(actual),serial(expected));
    assert.equal(serial(A.hypotheses(changed,'red',4)),serial(left));
    assert(!serial(actual).includes('rngState'));assert(!serial(actual).includes('flipColor'));
    if(mode==='翻翻棋')assert(actual.state.pieces.filter(p=>!p.revealed).every(p=>p.side==='unassigned'));
  }
});
test('完整公开轨迹保留初始首排禁炸，合法前移炸弹仍允许；截断历史明确放宽',()=>{
  const game=S.createState('暗棋','ai','hard',7);
  function play(from,to){const m=R.moves(game,game.turn).find(m=>m.from===from&&m.to===to);assert(m,'Fixture must use a legal move '+from+'>'+to);R.apply(game,m);game.replay.push({action:m.action,from:m.from,to:m.to});game.moveCount++;game.turn=game.turn==='red'?'blue':'red';}
  const first=R.moves(game,'red').find(m=>m.from==='r10c05'&&m.to==='r10c04');assert(first);play(first.from,first.to);
  const initialModel=A.belief(game,'red');assert.equal(initialModel.constraintsLimited,false);
  for(const domain of initialModel.domains.filter(d=>/^r06/.test(d.position)))assert(!domain.choices.some(choice=>choice.kind==='bomb'),'尚未行动的蓝方首排不能是假想炸弹');
  const initialSamples=A.hypotheses(game,'red',8);assert.equal(initialSamples.samples.length,8);
  for(const sample of initialSamples.samples)assert(!sample.pieces.some(p=>p.side==='blue'&&p.kind==='bomb'&&/^r06/.test(p.position)));
  const moving=S.createState('暗棋','ai','hard',7),bomb=moving.pieces.find(p=>p.side==='blue'&&p.kind==='bomb'),occupant=moving.pieces.find(p=>p.position==='r05c01');
  [bomb.position,occupant.position]=[occupant.position,bomb.position];assert(R.validateSetup(moving,'blue').valid);
  function move(s,from,to){const m=R.moves(s,s.turn).find(m=>m.from===from&&m.to===to);assert(m,from+'>'+to);R.apply(s,m);s.replay.push({action:m.action,from:m.from,to:m.to});s.moveCount++;s.turn=s.turn==='red'?'blue':'red';}
  move(moving,'r10c05','r10c04');move(moving,'r06c01','r05c02');move(moving,'r10c04','r10c05');move(moving,'r05c01','r06c01');
  const moved=A.belief(moving,'red'),domain=moved.domains.find(d=>d.position==='r06c01');assert.equal(domain.origin,'r05c01');assert(domain.choices.some(c=>c.kind==='bomb'));assert(!moved.constraintsLimited);
  const partial=JSON.parse(JSON.stringify(moving));partial.replay=partial.replay.slice(-1);
  const limited=A.belief(partial,'red'),unknownOrigin=limited.domains.find(d=>d.position==='r06c01');assert(limited.constraintsLimited);assert.equal(unknownOrigin.origin,null);assert(unknownOrigin.choices.some(c=>c.kind==='bomb'));
  assert.equal(A.createRequest(partial,'red',false).state.publicHistoryComplete,false);assert(A.belief(A.createRequest(partial,'red',false).state,'red').constraintsLimited,'Worker再投影也不能把缺失的前缀变成完整历史');
});
test('18手合法交错轨迹：两子反复经过同格、攻守方吃子后仍准确追溯未知工兵',()=>{
  const game=S.createState('暗棋','ai','hard',7),commander=game.pieces.find(p=>p.side==='red'&&p.kind==='commander');
  function play(from,to){
    const m=R.moves(game,game.turn).find(m=>m.from===from&&m.to===to);assert(m,game.turn+' '+from+'>'+to);
    const result=R.apply(game,m);game.replay.push({action:m.action,from,to,result:result.result});game.moveCount++;game.turn=game.turn==='red'?'blue':'red';
  }
  function quiet(){play(commander.position,commander.position==='r10c05'?'r10c04':'r10c05');}
  quiet();play('r06c02','r05c02');quiet();play('r06c01','r06c02');
  quiet();play('r05c02','r06c01');quiet();play('r06c02','r05c02');
  play('r07c01','r06c01');play('r06c01','r07c01'); // 蓝军长防守胜，下一手离开被攻击点。
  quiet();play('r07c01','r08c01'); // 同一军长进攻胜，离开工兵稍后通过的格子。
  quiet();play('r05c02','r06c01');quiet();play('r06c01','r07c01');
  quiet();play('r07c01','r06c02'); // 工兵铁路转弯，回到另一枚蓝子最初占过的格子。
  assert.equal(game.replay.length,18);assert(game.replay.some(e=>e.result==='attacker'));assert(game.replay.some(e=>e.result==='defender'));
  const model=A.belief(game,'red'),domain=model.domains.find(d=>d.position==='r06c02');
  assert(model.valid);assert(!model.constraintsLimited);assert.equal(domain.origin,'r06c01');assert(domain.engineer);assert(domain.choices.every(c=>c.kind==='engineer'));
  for(const world of A.hypotheses(game,'red',8).samples)assert.equal(world.pieces.find(p=>p.alive&&p.position==='r06c02').kind,'engineer');
  const projected=A.createRequest(game,'red',false).state;assert.equal(A.belief(projected,'red').domains.find(d=>d.position==='r06c02').origin,'r06c01');
});
test('联合数量传播排除已被证实工兵占用的名额，并拒绝单格合法但总量矛盾的模型',()=>{
  const game=cases.find(t=>t.id==='public-engineer-capacity').createGame(),model=A.belief(game,'red');
  assert(model.valid);assert(model.constraintPruned>0);
  const forced=model.domains.find(d=>d.position==='r02c03'),remaining=model.domains.find(d=>d.position==='r06c02');
  assert.deepEqual(Array.from(forced.choices,c=>c.kind),['engineer']);assert.deepEqual(Array.from(remaining.choices,c=>c.kind),['company']);
  assert.equal(remaining.choices[0].weight,1);
  const weighted=JSON.parse(serial(game)),extra=weighted.pieces.find(p=>p.side==='blue'&&p.kind==='engineer'&&!p.alive);
  Object.assign(extra,{alive:true,revealed:false,position:'r06c04'});
  const uncertain=A.belief(weighted,'red').domains.find(d=>d.position==='r06c02');
  assert.equal(uncertain.choices.find(c=>c.kind==='engineer').weight,.5,'两名剩余工兵中一名已被轨迹锁定，其他格仅剩一名工兵名额');
  assert.equal(uncertain.choices.find(c=>c.kind==='company').weight,.5);
  const impossible=JSON.parse(serial(game));impossible.replay.push({action:'move',from:'r02c01',to:'r06c02'});impossible.moveCount++;
  assert(!A.belief(impossible,'red').valid,'不能在只剩一名工兵时把两枚子都推为工兵');assert.equal(A.hypotheses(impossible,'red',4).samples.length,0);
});
test('公开种子下联合样本可复现且具有多样性，报告独立世界数量和采样工作量',()=>{
  for(const mode of ['暗棋','翻翻棋']){
    const game=S.createState(mode,'ai','hard',71),first=A.hypotheses(game,'red',8),second=A.hypotheses(game,'red',8);
    assert.equal(serial(first),serial(second));assert.equal(first.samples.length,8);assert.equal(first.uniqueSamples,8);
    assert(first.samplingNodes>=8&&first.samplingNodes<=8*4001);
    for(const sample of first.samples)for(const side of ['red','blue'])for(const [kind,,,count]of S.template)assert.equal(sample.pieces.filter(p=>p.side===side&&p.kind===kind).length,count);
  }
});
test('明棋迭代只报告完成层，时间和节点有限且同预算残局做出真实合法战术',()=>{
  for(const item of cases){const game=item.createGame(),move=A.choose(game,'red',{timeLimitMs:150,nodeLimit:20000});assert(move,item.id);assert(R.moves(game,'red').some(m=>m.from===move.from&&m.to===move.to));assert(item.accept(game,move),item.id+' '+move.from+'>'+move.to);assert(game.aiDecision.depth>=0&&game.aiDecision.depth<=3);assert(game.aiDecision.nodes<=20001);assert(game.aiDecision.elapsedMs<300);}
});
test('翻棋存在公开必胜吃旗时先走棋，不盲目把所有暗子翻完',()=>{
  const game=position('翻翻棋',[['red','flag','r12c02'],['blue','flag','r02c02'],['red','engineer','r02c01'],['blue','company','r04c01']]);game.flipAssigned=true;
  const hidden=game.pieces.find(p=>p.side==='blue'&&p.kind==='bomb');Object.assign(hidden,{alive:true,position:'r07c05',revealed:false});
  const decision=A.decide(A.createRequest(game,'red',true),{timeLimitMs:100});assert(decision.move);assert.equal(decision.move.to,'r02c02');assert.equal(decision.flipPosition,null);
});
console.log('Junqi strength: '+groups+' groups passed (public counts, constrained samples, movement evidence, private-getter guards, bounded tactics and flip decisions).');
