'use strict';
const assert=require('node:assert/strict');
const {createContext}=require('./ai-fixture.cjs');
const {cases,turnedEngineer,flagDefense,twoHeadquarters,mineCorridor}=require('../benchmarks/holdout-20261101.cjs');
const {sixWorldFlagDefense}=require('../benchmarks/development-20261111.cjs');
const c=createContext(),A=c.JunqiAI,R=c.JunqiRules;
const serial=JSON.stringify;
let groups=0;function test(name,run){run();groups++;console.log('✓ '+name);}

// Exhaustive small-world oracle. Start from the public projection's explicit
// known piece counts and geometric movement facts, not production domains,
// weights, sample frequency or the true hidden identities.
function exactWorlds(publicState){
  const remaining={red:{},blue:{}};
  for(const side of ['red','blue'])for(const[kind,,rank,count]of c.JunqiState.template)remaining[side][kind]={count,rank};
  const hidden=publicState.pieces.filter(p=>p.kind==='unknown').sort((a,b)=>a.position.localeCompare(b.position));
  for(const p of publicState.pieces)if(p.kind!=='unknown')remaining[p.side][p.kind].count--;
  const worlds=[],assignment=new Map();
  function allowed(p,kind){
    const row=Number(p.position.slice(1,3));
    let at=p.position,moved=false,turned=false;
    for(let i=publicState.publicEvents.length-1;i>=0;i--){
      const event=publicState.publicEvents[i];
      if(event.action!=='move'||event.to!==at)continue;
      moved=true;const from=c.JunqiBoard.byId[event.from],to=c.JunqiBoard.byId[event.to];
      if(from?.rail&&to?.rail&&from.row!==to.row&&from.col!==to.col)turned=true;
      at=event.from;
    }
    if(turned&&kind!=='engineer')return false;
    if(moved&&['mine','flag'].includes(kind))return false;
    if(kind==='flag'&&!c.JunqiBoard.hq[p.side].includes(p.position))return false;
    if(kind==='mine'&&(p.side==='blue'?row>2:row<11))return false;
    return true;
  }
  function fill(index){
    if(index===hidden.length){
      if(Object.values(remaining).some(kinds=>Object.values(kinds).some(value=>value.count!==0)))return;
      worlds.push(hidden.map(p=>p.position+'='+p.side+':'+assignment.get(p.id)).join('|'));return;
    }
    const p=hidden[index];
    for(const[kind,value]of Object.entries(remaining[p.side]))if(value.count>0&&allowed(p,kind)){
      value.count--;assignment.set(p.id,kind);fill(index+1);assignment.delete(p.id);value.count++;
    }
  }
  fill(0);return worlds.sort();
}
function signature(state){return state.pieces.filter(p=>p.hypothetical).sort((a,b)=>a.position.localeCompare(b.position)).map(p=>p.position+'='+p.side+':'+p.kind).join('|');}

test('少暗子独立枚举：两个大本营有且仅有两种旗雷分配，转弯名额缩成唯一世界',()=>{
  for(const[game,expected]of [[twoHeadquarters(),2],[turnedEngineer(),1],[flagDefense(),2],[mineCorridor(),1]]){
    const request=A.createRequest(game,'red',false),before=serial(request),worlds=exactWorlds(request.state);
    assert.equal(worlds.length,expected);
    const model=A.belief(game,'red');assert(model.valid);assert(model.constraintsLimited);
    const allKinds=new Map();
    for(const world of worlds)for(const term of world.split('|')){const[position,value]=term.split('=');if(!allKinds.has(position))allKinds.set(position,new Set());allKinds.get(position).add(value.split(':')[1]);}
    for(const domain of model.domains)for(const choice of domain.choices)assert(allKinds.get(domain.position).has(choice.kind),'production support must not invent a capacity-infeasible identity');
    assert.equal(serial(request),before);
  }
});

test('12个公开历史变体：样本均属于精确枚举支持，确定世界可复现，不从私有种子补信息',()=>{
  let worldsSeen=new Set();
  for(let variant=0;variant<12;variant++){
    const game=twoHeadquarters();game.moveCount+=variant;
    // An older truncated prefix changes the public ledger length but carries no
    // extra hidden identity evidence. Different public keys exercise sample seeds.
    const request=A.createRequest(game,'red',false),worlds=exactWorlds(request.state),before=serial(game);
    const first=A.hypotheses(game,'red',12),second=A.hypotheses(game,'red',12);
    assert.equal(serial(first),serial(second));assert.equal(first.samples.length,12);
    for(const sample of first.samples){const s=signature(sample);assert(worlds.includes(s));worldsSeen.add(s);}
    const changed=JSON.parse(serial(game));
    Object.defineProperty(changed,'seed',{get(){throw Error('private seed');}});
    Object.defineProperty(changed,'rngState',{get(){throw Error('private rng');}});
    for(const p of changed.pieces.filter(p=>p.side==='blue'&&!p.revealed))for(const field of ['id','kind','rank','label','short'])Object.defineProperty(p,field,{get(){throw Error('private '+field);},enumerable:true});
    assert.equal(serial(A.hypotheses(changed,'red',12)),serial(first));assert.equal(serial(game),before);
  }
  assert.equal(worldsSeen.size,2,'the two possible worlds are both reachable across predetermined public keys; frequency is not a calibrated posterior');
});

test('冻结暗棋残局在有界搜索中保持合法、公开模型有效且无输入棋子变更',()=>{
  for(const item of cases){
    const game=item.createGame(),pieces=serial(game.pieces),move=A.choose(game,'red',{timeLimitMs:120,nodeLimit:20000});
    assert(move&&R.moves(game,'red').some(m=>m.from===move.from&&m.to===move.to),item.id);
    assert(game.aiDecision.publicInformationOnly&&game.aiDecision.beliefValid,item.id);
    assert.equal(serial(game.pieces),pieces);
    assert(item.accept(game,move),item.id+' public forced action');
  }
});

test('高手采样覆盖不同公开世界，唯一世界不重复消耗搜索样本',()=>{
  const game=twoHeadquarters();game.moveCount+=3;
  const worlds=exactWorlds(A.createRequest(game,'red',false).state),before=serial(game);
  assert.equal(worlds.length,2);
  const sampled=A.hypotheses(game,'red',4,true);
  assert.equal(sampled.samples.length,2);assert.equal(sampled.uniqueSamples,2);
  assert.deepEqual(Array.from(sampled.samples,signature).sort(),worlds);
  assert.equal(serial(A.hypotheses(game,'red',4,true)),serial(sampled));assert.equal(serial(game),before);
  const unique=A.hypotheses(turnedEngineer(),'red',4,true);
  assert.equal(unique.samples.length,1);assert.equal(unique.uniqueSamples,1);assert.equal(unique.complete,true);
  const large=A.hypotheses(c.JunqiState.createState('暗棋','ai','hard',71),'red',4,true);
  assert.equal(large.complete,false);assert.equal(large.samples.length,4);assert.equal(large.uniqueSamples,4);
  const move=A.choose(game,'red',{timeLimitMs:120,nodeLimit:20000});
  assert(move);assert.equal(game.aiDecision.beliefSamples,2);assert.equal(game.aiDecision.beliefUniqueSamples,2);
});

test('六世界暗棋唯一安全防守由独立规则证明，高手完整覆盖后执行',()=>{
  const game=sixWorldFlagDefense(),request=A.createRequest(game,'red',false),worlds=exactWorlds(request.state);
  assert.equal(worlds.length,6);
  const clone=value=>JSON.parse(serial(value));
  const states=worlds.map(world=>{
    const state=clone(request.state),assigned=new Map(world.split('|').map(term=>term.split('=')));
    for(const p of state.pieces)if(p.kind==='unknown'){
      const [side,kind]=assigned.get(p.position).split(':'),definition=c.JunqiState.template.find(row=>row[0]===kind);
      Object.assign(p,{side,kind,rank:definition[2],hypothetical:true});
    }
    return state;
  });
  const immediateWin=(state,side)=>R.moves(state,side).some(move=>{
    const next=clone(state);R.apply(next,move);return next.result?.winner===side;
  });
  const safe=new Set();
  for(const root of R.moves(states[0],'red')){
    let everyWorldSafe=true;
    for(const state of states){
      const move=R.moves(state,'red').find(m=>m.from===root.from&&m.to===root.to),next=clone(state);
      assert(move);R.apply(next,move);if(immediateWin(next,'blue')){everyWorldSafe=false;break;}
    }
    if(everyWorldSafe)safe.add(root.from+'>'+root.to);
  }
  assert.deepEqual(Array.from(safe),['r11c03>r11c02']);
  let defenderWins=0,flagLosses=0;
  for(const state of states){
    const move=R.moves(state,'red').find(m=>m.from==='r11c01'&&m.to==='r11c02'),next=clone(state),result=R.apply(next,move);
    if(result.result==='defender'){defenderWins++;if(immediateWin(next,'blue'))flagLosses++;}
  }
  assert.equal(defenderWins,2);assert.equal(flagLosses,2);
  const sampled=A.hypotheses(game,'red',4,true);
  assert(sampled.complete);assert.equal(sampled.samples.length,6);assert.equal(sampled.uniqueSamples,6);
  assert.deepEqual(Array.from(sampled.samples,signature).sort(),worlds);
  const guarded=clone(game);
  Object.defineProperty(guarded,'seed',{get(){throw Error('private seed');}});Object.defineProperty(guarded,'rngState',{get(){throw Error('private rng');}});
  for(const p of guarded.pieces.filter(p=>p.side==='blue'&&!p.revealed))for(const field of ['id','kind','rank','flipColor'])Object.defineProperty(p,field,{get(){throw Error('private '+field);},enumerable:true});
  assert.equal(serial(A.hypotheses(guarded,'red',4,true)),serial(sampled));
  const pieces=serial(game.pieces),move=A.choose(game,'red',{timeLimitMs:900,nodeLimit:120000});
  assert.equal(move.from,'r11c03');assert.equal(move.to,'r11c02');
  assert.equal(game.aiDecision.beliefSamples,6);assert.equal(game.aiDecision.beliefUniqueSamples,6);assert.equal(game.aiDecision.beliefComplete,true);
  assert(game.aiDecision.publicInformationOnly&&game.aiDecision.beliefValid);assert(game.aiDecision.nodes<=120001);assert(game.aiDecision.elapsedMs<1000);
  assert.equal(serial(game.pieces),pieces);
});

test('少暗子实际终局：两种真实旗雷布局均只给AI公开投影，最终吃旗结束而不以半步截断冒充胜负',()=>{
  for(const swapped of [false,true]){
    const game=twoHeadquarters();
    if(swapped){const flag=game.pieces.find(p=>p.side==='blue'&&p.kind==='flag'),mine=game.pieces.find(p=>p.side==='blue'&&p.kind==='mine'&&p.alive);[flag.position,mine.position]=[mine.position,flag.position];}
    for(let ply=0;ply<8&&!game.result;ply++){
      const side=game.turn,request=A.createRequest(game,side,false),decision=A.decide(request,{timeLimitMs:120,nodeLimit:15000});
      assert(decision.move,'both players must retain a legal decision');
      const move=R.moves(game,side).find(m=>m.from===decision.move.from&&m.to===decision.move.to);assert(move);
      const result=R.apply(game,move);game.replay.push({action:move.action,from:move.from,to:move.to,result:result.result});game.moveCount++;
      game.turn=side==='red'?'blue':'red';R.checkVictory(game);
    }
    assert(game.result&&!game.result.draw&&game.result.winner==='red','both fully enumerated true layouts must reach a real red flag-capture terminal');
    assert.equal(game.result.reason,'吃掉对方军旗');
  }
});
console.log('Junqi endgame belief: '+groups+' groups passed (exact small-world support, deterministic public sampling, private getter guards and actual dark terminals).');
