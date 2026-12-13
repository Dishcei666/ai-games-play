'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js');
const A=require('../ai.js');
const {sources}=require('../benchmarks/tradeoffs-19.json');
const {contact,endgameControl,replay,inspect,fourPlyMaterial}=require('../benchmarks/tradeoffs-19.cjs');

(async()=>{
  assert.equal(new Set(sources.map(record=>record.seed)).size,12);
  assert.equal(sources.filter(record=>record.partition==='holdout').length,4);
  for(const record of sources){
    const game=replay(record);
    assert.equal(game.history.length,record.moves.length);
    assert(E.restore(E.serialize(game)));
    assert(record.referenceMoves.every(move=>E.play(game,move).ok));
  }
  const game=replay(contact),options={difficulty:'hard',budgetMs:10000,maxDepth:2};
  const result=await A.chooseMove(game,{...options,rootTrace:true});
  const ordinary=await A.chooseMove(game,options);
  assert.equal(result.move,120);
  assert.equal(ordinary.move,result.move);
  assert.equal(ordinary.stats.rootTrace,undefined);
  const trace=result.stats.rootTrace;
  assert(trace.scanComplete);
  assert(contact.referenceMoves.every(move=>trace.initial.includes(move)));
  assert.deepEqual(trace.iterations.map(row=>row.depth),[1,2]);
  assert.equal(trace.evaluation.contestedSpace,true);

  const late=replay(endgameControl);
  assert.equal(inspect(late,313,{global:false}).settledArea,1);
  assert.equal(inspect(late,null,{global:false}).settledArea,null);

  const comparison=replay(sources.find(record=>record.id==='seed-7113'));
  const pressure={difficulty:'hard',budgetMs:10000,maxDepth:3,rootTrace:true};
  const saved=E.serialize(comparison);
  const current=await A.chooseMove(comparison,pressure);
  const baseline=await A.chooseMove(comparison,{...pressure,multiGroupRescue:false});
  assert.equal(current.stats.rootTrace.evaluation.contestedSpace,true);
  assert.equal(baseline.stats.rootTrace.evaluation.contestedSpace,undefined);
  assert.equal(current.move,198);
  assert.equal(inspect(comparison,current.move,{global:false}).maxTaken,3);
  assert.equal(inspect(comparison,baseline.move,{global:false}).maxTaken,4);
  assert.equal(E.serialize(comparison),saved);
  // Two chains sharing the same last liberty pose one capture decision.
  const boardWithSharedLiberty=Array(361).fill(0);
  for(const column of [5,6,7,9,10,11]){
    boardWithSharedLiberty[9*19+column]=1;
    boardWithSharedLiberty[8*19+column]=2;
    boardWithSharedLiberty[10*19+column]=2;
  }
  for(const column of [4,12])boardWithSharedLiberty[9*19+column]=2;
  const shared=E.createPosition({size:19,board:boardWithSharedLiberty,turn:1});
  for(const column of [5,9])assert.deepEqual(E.groupAt(shared.board,9*19+column,19).liberties,[9*19+8]);
  const sharedDefense=await A.chooseMove(shared,{...pressure,maxDepth:1,rescueComparison:false,localProofs:false});
  assert.equal(sharedDefense.stats.rootTrace.evaluation.contestedSpace,undefined);
  const witness=fourPlyMaterial(comparison,198);
  assert.equal(witness.net,-2);
  let board=comparison;
  for(const move of [witness.move,witness.reply,witness.response,witness.last]){
    const result=move===null?E.pass(board):E.play(board,move);
    assert(result.ok);
    board=result.game;
  }
  const net=board.captures[comparison.turn]-board.captures[E.opponent(comparison.turn)];
  const before=comparison.captures[comparison.turn]-comparison.captures[E.opponent(comparison.turn)];
  assert.equal(net-before,witness.net);
  console.log('Go 19-line tradeoffs: legal ledgers, opt-in search trace, independently settled area and four-ply material witness passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
