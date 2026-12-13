'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),A=require('../ai.js'),V4=require('../benchmarks/ladder-v4.cjs');
(async()=>{
  const game=V4.cases('dev').find(x=>x.id==='dev-new-nine').createGame(),before=E.serialize(game);
  const options={difficulty:'hard',budgetMs:10000,maxDepth:7,nodeLimit:60000,ladderMaxPlies:9,ladderNodeLimit:30000,proofRollout:true,proofRolloutNodeLimit:4000,priorityPolicy:false};
  const stable=await A.chooseMove(game,{...options,proofRollout:false,tacticalExtension:1});
  const extended=await A.chooseMove(game,{...options,tacticalExtension:2});
  assert.equal(stable.stats.tacticalExtension,1);assert.equal(stable.stats.proofRolloutAttempts,0,'The stable one-ply gate cannot admit a nine-ply proof at nominal depth seven');
  assert.equal(extended.stats.tacticalExtension,2);assert.equal(extended.stats.strategy,'leaf-extension-experiment-v1');
  assert.equal(extended.stats.depth,7);assert(extended.stats.extensions>stable.stats.extensions,'The final iteration really extends unsettled leaves');
  const ladder=extended.stats.localProofs.find(x=>x.kind==='ladder'&&x.verified);assert(ladder);assert.equal(ladder.maxPlies,9);assert.equal(ladder.rollout.status,'below-alternative');assert.equal(ladder.rollout.depth,7);assert.equal(ladder.rollout.proofPlies,9);assert.equal(ladder.rollout.leafExtension,2);assert(Number.isFinite(ladder.rollout.ordinaryValue));
  assert.equal(extended.stats.proofRolloutAttempts,1);assert.equal(extended.stats.proofRolloutCompleted,0);assert(E.play(game,extended.move).ok);assert.equal(E.serialize(game),before,'Extended proof traversal never mutates the input');
  const zero=await A.chooseMove(game,{...options,proofRollout:true,tacticalExtension:0});assert.equal(zero.stats.proofRolloutAttempts,0,'Disabling leaf extension cannot smuggle in an over-horizon proof');
  const real=V4.cases('dev').find(x=>x.id==='dev-real-short-five').createGame(),realResult=await A.chooseMove(real,{difficulty:'hard',budgetMs:10000,maxDepth:7,ladderMaxPlies:9,tacticalExtension:2,proofRollout:true});assert.equal(realResult.move,51);assert(realResult.stats.localProofs.some(x=>x.verified&&x.move===51));
  const running=new AbortController(),pending=A.chooseMove(game,{...options,tacticalExtension:2,signal:running.signal});setTimeout(()=>running.abort(),0);await assert.rejects(pending,{name:'AbortError'});
  const fallback=await A.chooseMove(E.createGame(9),{difficulty:'hard',budgetMs:0});assert.equal(fallback.stats.strategy,'proof-guided-stable-v6');assert.equal(fallback.stats.tacticalExtension,1);assert.equal(fallback.stats.ladderMaxPlies,0);assert.equal(fallback.stats.proofRollout,false);
  console.log('Go tactical leaf extension: shared final-iteration budget, nine-ply proof-depth accounting, alternative rejection, zero/stable gates, real DEV control, cancellation and input immutability passed. HOLDOUT not run.');
})().catch(error=>{console.error(error);process.exitCode=1;});
