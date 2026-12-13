'use strict';
// Development/regression fixtures already used by the course. Not holdout data.
const assert=require('node:assert/strict');
const E=require('../engine.js'),A=require('../ai.js'),S=require('../strategy.js'),L=require('../local-solver.js');
function position(b,w){const board=Array(81).fill(0);b.forEach(i=>board[i]=1);w.forEach(i=>board[i]=2);return E.createPosition({size:9,board});}
(async()=>{
  const snap=position([3,12,21,27,28,29],[0,1,2,9,18,19,20]),original=E.serialize(snap);
  const plan=await S.planRoot(snap,{budgetMs:2000,maxPlies:3});
  const proved=plan.records.find(r=>r.verified);assert(proved,'A real multi-hand target is proved and independently replayed');
  assert.equal(proved.scope.defenseScope,'full');assert.equal(proved.scope.goal.minPlies,3);assert.equal(proved.scope.goal.minNetGain,1);
  assert(proved.plies>=3&&proved.maxPlies<=5);assert(proved.verifyNodes>0);assert(Number.isFinite(proved.frontierScore));
  const entry=plan.extensions.get(proved.move);assert(entry);assert.equal(entry.plies,proved.plies);
  assert.equal(typeof proved.minNetCaptureDelta,'number');assert(proved.minNetCaptureDelta>=1);assert.equal(typeof proved.maxOwnCaptured,'number');
  assert(await L.verify(snap,proved.goal,entry.certificate,{region:proved.scope.region,rootMoves:proved.scope.rootMoves,defenseScope:'full',maxPlies:proved.scope.maxPlies,budgetMs:2000}));
  const ai=await A.chooseMove(snap,{difficulty:'hard',budgetMs:2000,maxDepth:3,includeProofs:true,priorityPolicy:false});
  assert(ai.stats.localProofs.some(p=>p.verified));assert(ai.stats.proofContinuations>0);assert.equal(ai.stats.global,false,'Unqualified numeric global replacement is not enabled by default');
  assert(!/forced-win/.test(ai.stats.reason),'A local goal is never published as whole-board WDL');
  assert(E.play(snap,ai.move).ok);assert(ai.stats.elapsedMs<2600);assert(ai.proofs.length>0);
  const ablation=await A.chooseMove(snap,{difficulty:'hard',budgetMs:1000,maxDepth:2,localProofs:false});assert.equal(ablation.stats.localProofs.length,0);assert.equal(ablation.stats.proofContinuations,0);
  const short=await A.chooseMove(snap,{difficulty:'hard',budgetMs:50});assert.equal(short.stats.localProofs.length,0,'Short budget does not start unfinished root proofs');assert(E.play(snap,short.move).ok);
  const noBudget=await S.planRoot(snap,{budgetMs:0});assert.equal(noBudget.records.length,0);assert.equal(noBudget.extensions.size,0);
  const shared=await S.planRoot(snap,{budgetMs:1000,checkpoint:async()=>false});assert.equal(shared.extensions.size,0);
  const expired=await S.planRoot(snap,{budgetMs:1000,deadline:performance.now()-1});assert.equal(expired.records.length,0);
  const canceled=new AbortController();canceled.abort();await assert.rejects(S.planRoot(snap,{signal:canceled.signal}),{name:'AbortError'});
  await assert.rejects(S.assessPriority(snap,[],[],{signal:canceled.signal}),{name:'AbortError'});
  const capture=position([31,39,41],[40]),cp=await S.planRoot(capture,{budgetMs:1000});
  const all=require('../candidates.js').inspect(capture),offer=cp.records.find(p=>p.verified);
  const preferred=await S.assessPriority(capture,all,[offer]);assert.equal(preferred.selected,true);assert.equal(preferred.move,49);assert.equal(preferred.source,'verified-three-ply');assert.equal(preferred.scope,'generated-global-candidates');
  const limited=await S.assessPriority(capture,all,[offer],{maxEvaluations:1});assert.equal(limited.selected,false);assert.equal(limited.reason,'comparison-incomplete');
  const larger=position([31,39,41,3,11,18],[40,0,1,2,9,10]);
  const ignored=await S.assessPriority(larger,require('../candidates.js').inspect(larger),[{...offer,move:49}]);assert.equal(ignored.selected,false,'A verified small capture cannot automatically displace a clearly larger opportunity');
  const urgent=position([40],[31,39,41]),quick=await A.chooseMove(urgent,{difficulty:'hard',budgetMs:250});assert.equal(quick.move,49);assert.equal(quick.stats.reason,'reviewed-rescue-fallback');assert.equal(quick.stats.localProofs.length,0);assert.equal(quick.stats.review.status,'verified');
  const running=new AbortController(),pending=A.chooseMove(snap,{difficulty:'hard',budgetMs:10000,signal:running.signal});setTimeout(()=>running.abort(),0);await assert.rejects(pending,{name:'AbortError'});
  assert.equal(E.serialize(snap),original,'All proof/search/cancel paths leave the input history unchanged');
  console.log('Go strategy passed: shared-budget multi-ply net-capture proofs, actual proof depth, full-defense verification, certified continuation protection, global comparison, ablation and cancellation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
