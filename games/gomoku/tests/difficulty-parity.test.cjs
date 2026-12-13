'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../engine.js');
const source=fs.readFileSync(path.join(__dirname,'../ai.js'),'utf8');

// Compare completed computations rather than races against a wall clock. The
// real production code receives a fixed monotonic clock, fresh private TT and
// immediate task boundaries. Depth / forcing-node caps still bound every tree.
function deterministicAI(){
  const module={exports:{}};
  const run=vm.compileFunction(source,['module','exports','require','performance','setTimeout','globalThis'],{filename:path.join(__dirname,'../ai.js')});
  run(module,module.exports,id=>require('../'+id.slice(2)),{now:()=>0},resolve=>{resolve();return 0;},{});
  return module.exports;
}
function board(size,black=[],white=[]){
  const result=Array.from({length:size},()=>Array(size).fill(0));
  for(const [r,c]of black)result[r][c]=1;
  for(const [r,c]of white)result[r][c]=2;
  return result;
}
async function pair(options){
  const before=JSON.stringify(options.grid),reports=[];
  const results=[];
  for(const difficulty of ['standard','sharp']){
    const progress=[];
    results.push(await deterministicAI().createEngine().search({...options,difficulty,onProgress:value=>progress.push(value)}));
    reports.push(progress);
    assert.equal(JSON.stringify(options.grid),before,'Search must preserve its caller board');
  }
  assert.deepEqual(results[0],results[1],'Same complete policy: nodes, candidate coverage, score, move and forcing certificates');
  assert.deepEqual(reports[0],reports[1],'Every completed search/progress iteration agrees');
  const result=results[0];
  if(result?.move)assert(E.isLegalMove(options.grid,result.move.r,result.move.c,options.piece,options.rule));
  if(result?.forcedLine)assert(deterministicAI().verifyForcedLine(options.grid,options.piece,result.forcedLine,{rule:options.rule||'freestyle'}));
  return result;
}
(async()=>{
  const opening=await pair({grid:board(15),piece:1,openingIndex:5,diagnostics:true});
  assert.equal(opening.budgetMs,15000);assert.equal(opening.targetDepth,10);assert.equal(opening.source,'BOOK');
  const casual=await deterministicAI().createEngine().search({grid:board(15),piece:1,difficulty:'casual'});
  assert.equal(casual.budgetMs,15000);assert.equal(casual.targetDepth,2,'Entry-level ordinary search stays shallow');
  for(const difficulty of ['unknown','toString']){
    const result=await deterministicAI().createEngine().search({grid:board(15),piece:1,difficulty});
    assert.equal(result.budgetMs,15000);assert.equal(result.targetDepth,10,'Unknown levels safely use the standard full-strength policy');
  }

  const quiet=board(9,[[4,4],[5,2]],[[4,5],[2,5]]);
  const searched=await pair({grid:quiet,piece:1,maxDepth:2,useBook:false,diagnostics:true});
  assert.equal(searched.source,'SEARCH');assert.equal(searched.depth,2);assert(searched.searchNodes>0);
  assert(searched.candidateMoves.length>=14,'Standard retains expert candidate width');

  // A quiet root must survive all legal defenses before the second attacking
  // move forms two independent winning points. Equality includes the full tree.
  const shape=[[4,2],[4,5],[2,4],[5,4]],padding=[[0,0],[0,3],[3,0],[0,6]];
  const plan=await pair({grid:board(9,shape,padding),piece:1,maxDepth:2,useBook:false,diagnostics:true});
  assert.equal(plan.source,'VCT');assert(plan.vctNodes>0);assert(plan.tacticalDepth>=2);
  assert(plan.forcedLine.replies.length>1,'Both levels prove every defender reply at the quiet root');
  assert(plan.protectedCandidates>0,'Both levels preserve compound quiet threats');

  const defense=await pair({grid:board(9,padding,shape),piece:1,maxDepth:2,useBook:false,diagnostics:true});
  assert(defense.opponentThreats>=1,'Both levels actively detect the opponent quiet forcing line');
  assert(defense.protectedCandidates>0);assert(defense.refutedCandidates>0,'Certified losing candidate moves are rejected by both levels');

  const long=board(15,[[7,2],[7,3],[7,4],[7,6],[7,7],[10,3]],[[10,4],[10,5],[10,6],[10,7]]);
  const forbidden=await pair({grid:long,piece:1,rule:'renju',maxDepth:2,useBook:false,diagnostics:true});
  assert.deepEqual({r:forbidden.move.r,c:forbidden.move.c},{r:10,c:8},'Both levels reject the tempting black overline and play the unique defense');

  for(const difficulty of ['standard','sharp']){
    let checks=0;
    const result=await deterministicAI().createEngine().search({grid:quiet,piece:1,difficulty,useBook:false,cancelled:()=>++checks>5});
    assert.equal(result,null,'Both full-strength levels remain cancellable inside tactical search');
  }
  const fallback=await pair({grid:quiet,piece:1,useBook:false,budgetMs:0});
  assert.equal(fallback.depth,0);assert(fallback.searchNodes<=1,'An exhausted budget never finishes a search iteration');
  console.log('Gomoku difficulty parity passed: shared fifteen-second/ten-ply policy; deterministic full node/candidate/progress parity, recursive all-defense VCT, opponent threat/candidate protection, Renju, cancellation and zero-budget legal fallback; casual gets the same clock with its two-ply ordinary search.');
})().catch(error=>{console.error(error);process.exitCode=1;});
