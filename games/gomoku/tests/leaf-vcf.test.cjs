'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const AI=require('../ai.js'),P=require('../proof.js');
const {searchPositions}=require('../benchmarks/strength-20261102.cjs');
function instrument(behavior='real'){
  let clock=0,calls=0,cancel=false;
  const mod={exports:{}};
  const proof={...P,async inspectForcedLineAsync(grid,p,certificate,options){
    calls++;
    if(behavior==='cancel')cancel=true;
    if(behavior==='unknown')return {status:'unknown',reason:'nodes'};
    const result=await P.inspectForcedLineAsync(grid,p,certificate,{...options,now:()=>clock});
    if(result.status==='proved')assert(P.verifyForcedLine(grid,p,certificate,{rule:options.rule,maxDepth:4}));
    return result;
  }};
  vm.compileFunction(fs.readFileSync(path.join(__dirname,'../ai.js'),'utf8'),['module','require','performance','setTimeout'])(mod,
    name=>name==='./proof.js'?proof:require('../'+name.slice(2)),{now:()=>clock+=.0001},fn=>{fn();});
  return {AI:mod.exports,calls:()=>calls,cancelled:()=>cancel};
}
(async()=>{
  const game=searchPositions.find(p=>p.id==='quiet-19-freestyle').createGame(),before=JSON.stringify(game.grid);
  const options={grid:game.grid,piece:game.turn,useBook:false,budgetMs:250,maxDepth:3,diagnostics:true,forcingOptions:{vcfMaxDepth:0,leafVcf:true}};
  const real=instrument(),result=await real.AI.createEngine().search(options);
  assert.equal(result.depth,3);assert(result.leafVcf.attempts>0);assert(result.leafVcf.proved>0);assert(real.calls()>0);
  assert.equal(JSON.stringify(game.grid),before);
  const unknown=instrument('unknown'),fallback=await unknown.AI.createEngine().search(options);
  assert(unknown.calls()>0);assert(fallback.leafVcf.unknown>0);assert.equal(fallback.leafVcf.proved,0);
  const off=await instrument().AI.createEngine().search({...options,forcingOptions:{vcfMaxDepth:0,leafVcf:false}});
  assert.equal(off.leafVcf.attempts,0);assert.equal(off.score,fallback.score,'Unverified leaves retain the original static evaluation');
  const cancel=instrument('cancel');
  assert.equal(await cancel.AI.createEngine().search({...options,cancelled:cancel.cancelled}),null);
  assert.equal(JSON.stringify(game.grid),before);
  // Opposite settings on a reused engine must not consume each other's TT values.
  const shared=real.AI.createEngine();await shared.search(options);
  const disabled=await shared.search({...options,forcingOptions:{vcfMaxDepth:0,leafVcf:false}});
  assert.equal(disabled.score,off.score);assert.equal(disabled.leafVcf.attempts,0);
  const actual=await AI.createEngine().search(options);
  assert(actual.elapsed<450);assert(actual.leafVcf.elapsedMs<70);
  console.log('Leaf VCF: incremental trigger, verified proofs, unknown static fallback, cancellation rollback, bounded shared budget and switch-separated TT.');
})().catch(error=>{console.error(error);process.exitCode=1;});
