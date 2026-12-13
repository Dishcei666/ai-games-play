'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),A=require('../ai.js'),V=require('../evaluation.js'),C=require('../candidates.js'),Life=require('../life-death.js');
const {crowdedCapture}=require('../benchmarks/suite.cjs');
function position(size,black,white,turn=1,komi=6.5){const board=Array(size*size).fill(0);black.forEach(i=>board[i]=1);white.forEach(i=>board[i]=2);return E.createPosition({size,board,turn,komi});}
function middle(){return position(9,[20,21,29,30,60,61],[24,25,33,34,56,57]);}
function seededPositions(size){
  let game=E.createGame({size}),seed=0x6a09e667+size;
  const result=[game],plies=Math.round(size*size*.4);
  for(let ply=0;ply<plies;ply++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    for(let offset=0;offset<game.board.length;offset++){
      const next=E.play(game,(seed+offset)%game.board.length);
      if(next.ok){game=next.game;break;}
    }
    if((ply+1)%Math.ceil(plies/6)===0)result.push(game);
  }
  result.push(game);
  return result;
}
function compareCandidates(game){
  const optimized=C.inspect(game,{global:false});
  assert.deepEqual(optimized,C.inspect(game,{global:false,useCandidateSummary:false}), 'Every tactical field, score, and ordered point must agree with the flood-fill reference');
  const threatened=V.analyze(game.board,game.size).groups.filter(b=>b.color===game.turn&&b.liberties.length===1);
  const legal=new Map(optimized.map(move=>[move.move,move]));
  for(let index=0;index<game.board.length;index++){
    const actual=E.play(game,index),candidate=legal.get(index);
    assert.equal(Boolean(candidate),actual.ok,'Candidate summary must agree with the independent rules transition');
    if(actual.ok){
      const saved=threatened.filter(b=>E.groupAt(actual.game.board,b.stones[0],game.size).liberties.length>1);
      assert.equal(candidate.rescued,saved.reduce((sum,b)=>sum+b.stones.length,0));
      assert.equal(candidate.captured,actual.captured.length);
      assert.equal(candidate.liberties,E.groupAt(actual.game.board,index,game.size).liberties.length);
    }
  }
}
(async()=>{
  // Rule-generated contact game, independent of the AI's move ranking.
  let contact=E.createGame({size:19});
  for(const point of [103,122,141,175,82,123,179,156,80,160,104,138,158,195,102,200,194,119,162,140,100,84,83,121,99,177,159,137,118,181,198,101,124,199,139,157,142,197,180,176,196,178]){
    const next=E.play(contact,point);assert(next.ok);contact=next.game;
  }
  compareCandidates(contact);
  const refutation=C.inspect(contact,{global:false}).find(m=>m.move===161);
  assert.equal(refutation.captured,1);
  assert.equal(refutation.rescued,3);
  // Freeze the local material comparison independently of search scores.
  // The opponent may reply anywhere or pass. This is not an area-score oracle.
  function worstReplyNet(move){
    const next=E.play(contact,move);
    assert(next.ok);
    let maxLoss=0;
    for(let i=0;i<next.game.board.length;i++){
      const answer=E.play(next.game,i);
      if(answer.ok)maxLoss=Math.max(maxLoss,answer.captured.length);
    }
    return next.captured.length-maxLoss;
  }
  assert.deepEqual([21,120,161].map(worstReplyNet),[-3,4,0]);

  const rescue=await A.chooseMove(contact,{difficulty:'hard',budgetMs:10000,maxDepth:2});
  assert.equal(rescue.stats.priorityPolicy?.source,'reviewed-countercapture');
  assert.equal(rescue.stats.priorityPolicy.minNetCaptureDelta,4);
  assert.equal(rescue.move,120);
  assert(rescue.stats.candidates.includes(21),'Tenuki must still be searched');
  const crowded=crowdedCapture(),tiny=C.generate(crowded,{width:1});
  assert(tiny.some(m=>m.move===11&&m.protected&&m.captured===6),'再窄的普通候选也保留提六子');
  for(const m of tiny)assert(E.play(crowded,m.move).ok,'候选完整遵守历史同形禁');
  const cross=position(9,[31,39,41,49],[]);assert.equal(V.analyze(cross.board,9).eyeOwner[40],0,'四个不相连且斜角空的棋子不伪装真眼');
  const p=middle(),before=E.serialize(p);
  assert.equal(V.evaluate(p,1),-V.evaluate(p,2),'估值统一视角且黑白反对称');
  assert(V.evaluate({...p,komi:7.5},1)<V.evaluate(p,1),'贴目进入全局估值');
  const settings={budgetMs:4000,maxDepth:2,nodeLimit:40000};
  const medium=await A.chooseMove(p,{...settings,difficulty:'medium'}),hard=await A.chooseMove(p,{...settings,difficulty:'hard'});
  assert.equal(medium.stats.depth,2);assert.equal(hard.stats.depth,2);assert.equal(medium.move,hard.move);assert.equal(medium.stats.score,hard.stats.score);assert.equal(medium.stats.nodes,hard.stats.nodes,'相同局面和完成深度共用策略');
  const uncached=await A.chooseMove(p,{...settings,difficulty:'hard',cache:false});
  assert.equal(uncached.stats.depth,2);assert.equal(uncached.move,hard.move);assert.equal(uncached.stats.score,hard.stats.score,'缓存边界不改变完成搜索的结果');
  const progress=[];const deeper=await A.chooseMove(p,{difficulty:'hard',budgetMs:600,maxDepth:7,onProgress:x=>progress.push(x)});
  assert(deeper.stats.iterations>=2);assert(deeper.stats.nodes>hard.stats.nodes);assert(progress.some(x=>x.stage==='search'));
  assert(deeper.stats.elapsedMs<1200,'所有迭代共用截止时间');
  const clamped=await A.chooseMove(E.createGame(),{difficulty:'hard',budgetMs:10001});assert.equal(clamped.stats.budgetMs,10000);
  assert.equal(E.serialize(p),before,'搜索/缓存/取消均不改调用者棋局');
  const openAgainstAlive=position(9,[0,1,2,3,4,9,11,13,18,19,20,21,22],[],2);
  assert.equal(Life.analyze(openAgainstAlive).groups[0].status,'alive');
  assert.equal(C.passStatus(openAgainstAlive).canPass,false,'对方局部双眼活不等于整盘空地已归属，仍可占外部空场');
  assert.notEqual((await A.chooseMove(openAgainstAlive,{difficulty:'hard',budgetMs:50})).move,null);
  const one=position(9,[40],[]);assert.equal(C.passStatus(one).canPass,false,'一枚棋子不能使整个空盘进入收官');
  const fullyAlive=Array(81).fill(1);[10,16,64,70].forEach(i=>fullyAlive[i]=0);
  const settled=E.createPosition({size:9,board:fullyAlive});assert.equal(C.passStatus(settled).canPass,true);
  assert.equal((await A.chooseMove(settled,{difficulty:'hard'})).move,null);
  const afterCapture=E.play(position(9,[1,9,19],[10,2,20,12]),11).game;
  const resumedKo=E.resume(E.pass(E.pass(afterCapture).game).game).game;
  assert.equal(E.play(resumedKo,10).code,'superko');compareCandidates(resumedKo);
  compareCandidates(crowded);compareCandidates(settled);
  const partialBoard=Array(81).fill(1);[0,2,4,6,8,18,36,72,73].forEach(i=>partialBoard[i]=0);
  const partial=E.createPosition({size:9,board:partialBoard,turn:2});
  assert(E.play(partial,72).ok,'The legal reply exists past the interrupted scan');
  const interrupted=await C.generateAsync(partial,{includePass:'settled'},async()=>false);
  assert.equal(interrupted.complete,false);assert.deepEqual(interrupted.moves,[],'An interrupted candidate scan must not fabricate a settled pass');
  for(const size of [9,13,19]){
    const positions=seededPositions(size);for(const game of positions)compareCandidates(game);
    const sample=positions.at(-1),options={difficulty:'hard',maxDepth:3,budgetMs:10000,nodeLimit:100000,localProofs:false,priorityPolicy:false,profile:true};
    const original=E.serialize(sample),fast=await A.chooseMove(sample,options),reference=await A.chooseMove(sample,{...options,useCandidateSummary:false});
    const projection=result=>({move:result.move,depth:result.stats.depth,nodes:result.stats.nodes,score:result.stats.score,extensions:result.stats.extensions,candidates:result.stats.candidates});
    assert.equal(fast.stats.stopReason,'depth-cap');assert.equal(reference.stats.stopReason,'depth-cap');
    assert.deepEqual(projection(fast),projection(reference),'Search at fixed depth must preserve moves, score, nodes, and ordinary extensions');
    assert(fast.stats.profile.operations.candidates.calls>1);assert(fast.stats.profile.operations.evaluation.calls>0);assert(fast.stats.profile.stageMs.search>=0);
    assert.equal(E.serialize(sample),original);
  }
  const limited=await A.chooseMove(p,{difficulty:'hard',budgetMs:10000,maxDepth:9,nodeLimit:2,localProofs:false,priorityPolicy:false});
  assert.equal(limited.stats.stopReason,'node-limit');
  assert.equal((await A.chooseMove(p,{budgetMs:0})).stats.stopReason,'time-limit');
  for(const size of [13,19]){
    let g=E.createGame({size});const corners=new Set();
    for(let ply=0;ply<4;ply++){const r=await A.chooseMove(g,{difficulty:'hard',budgetMs:100});assert.notEqual(r.move,null);corners.add((Math.floor(r.move/size)<size/2?0:2)+(r.move%size<size/2?0:1));g=E.play(g,r.move).game;}
    assert.equal(corners.size,4,'四角开局覆盖，不因同分索引只往左上堆');
  }
  console.log('Go search quality: protected captures, conservative passing, exact summary versus full flood-fill and rule transitions, all three sizes at fixed depth, stop reasons and profile passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
