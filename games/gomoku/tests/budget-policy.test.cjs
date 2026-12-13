'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const AI=require('../ai.js'),E=require('../engine.js');
(async()=>{
  const empty=E.createGame(9).grid;
  for(const [difficulty,ms]of [['casual',15000],['standard',15000],['sharp',15000]]){
    const result=await AI.createEngine().search({grid:empty,piece:1,difficulty});assert.equal(result.budgetMs,ms);
    const capped=await AI.createEngine().search({grid:empty,piece:1,difficulty,budgetMs:20000});assert.equal(capped.budgetMs,15000);
  }
  const fractions=Object.values(AI.BUDGET_POLICY);assert(fractions.every((f,i)=>f>0&&f<1&&(!i||f>fractions[i-1])));
  let clock=0;const mod={exports:{}};
  vm.compileFunction(fs.readFileSync(path.join(__dirname,'../ai.js'),'utf8'),['module','require','performance','setTimeout'],{filename:'budget-ai.js'})(mod,id=>require('../'+id.slice(2)),{now:()=>clock+=.1},fn=>{fn();return 0;});
  const board=E.replay(9,[[4,4],[4,5],[5,2],[2,5]].map(([r,c],i)=>({r,c,piece:i%2+1}))).grid;
  const result=await mod.exports.createEngine().search({grid:board,piece:1,difficulty:'sharp',budgetMs:1000,useBook:false,maxDepth:4});
  assert.equal(result.budgetMs,1000);assert(result.elapsed<=1010,'Tactical stages and ordinary search share one absolute deadline');
  assert(result.searchNodes>0,'Early tactical completion leaves time for ordinary search');
  assert(result.forcingStages.some(s=>s.status==='refuted'));
  const before=JSON.stringify(board);let ticks=0,alive=true,progressSeen=false,cancelled;
  // Cancel from a real task after progress, rather than synchronously cancelling
  // before the 5ms timer has had a chance to run on faster machines.
  const timer=setInterval(()=>{if(progressSeen){ticks++;alive=false;}},5);
  try{
    cancelled=await AI.createEngine().search({grid:board,piece:1,useBook:false,budgetMs:15000,cancelled:()=>!alive,onProgress:()=>{progressSeen=true;}});
  }finally{clearInterval(timer);}
  assert(progressSeen);assert.equal(cancelled,null);assert(ticks>0,'Fifteen-second mode must continue processing real event-loop tasks');assert.equal(JSON.stringify(board),before);
  const zero=await AI.createEngine().search({grid:board,piece:1,budgetMs:0,useBook:false});assert.equal(zero.depth,0);assert(E.isLegalMove(board,zero.move.r,zero.move.c,1));
  const limited=await AI.createEngine().search({grid:board,piece:1,budgetMs:15000,maxNodes:17,useBook:false});
  assert.equal(limited.nodes,17);assert.equal(limited.nodes,limited.searchNodes+limited.tacticalNodes);
  assert.equal(limited.stopReason,'node-limit');assert.equal(limited.nodeLimit,17);
  assert(E.isLegalMove(board,limited.move.r,limited.move.c,1));
  await assert.rejects(AI.createEngine().search({grid:board,piece:1,maxNodes:-1}),RangeError);

  // A proof candidate found inside the VCF slice must still be validated
  // before that slice ends. Force only its verification to hit the deadline.
  const proof=require('../proof.js'),timed={exports:{}};let time=0,first=true;
  const wrapped={...proof,async inspectForcedLineAsync(grid,piece,line,options){
    if(first){first=false;assert.equal(options.deadline,250);time=250;await options.checkpoint();}
    return proof.inspectForcedLineAsync(grid,piece,line,options);
  }};
  vm.compileFunction(fs.readFileSync(path.join(__dirname,'../ai.js'),'utf8'),['module','require','performance','setTimeout'],{filename:'certificate-budget-ai.js'})(timed,id=>id==='./proof.js'?wrapped:require('../'+id.slice(2)),{now:()=>time},fn=>{fn();return 0;});
  const live=E.replay(13,[[6,5],[2,2],[6,6],[10,3],[6,7],[4,10]].map(([r,c],i)=>({r,c,piece:i%2+1}))).grid;
  const resumed=await timed.exports.createEngine().search({grid:live,piece:1,budgetMs:1000,maxDepth:1,useBook:false});
  assert.equal(resumed.forcingStages[0].status,'unknown');
  assert.equal(resumed.forcingStages[0].verification.reason,'stage-deadline');
  assert(resumed.forcingStages.length>1,'Verification on a spent slice must leave other stages able to search');
  assert(E.isLegalMove(live,resumed.move.r,resumed.move.c,1));
  console.log('Budget policy passed: 15s defaults, monotonic shared deadlines, early-stage reuse, real-task cancellation, immutable board and zero-budget legal delivery.');
})().catch(error=>{console.error(error);process.exitCode=1;});
