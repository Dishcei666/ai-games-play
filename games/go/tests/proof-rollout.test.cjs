'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),A=require('../ai.js'),S=require('../strategy.js'),L=require('../local-solver.js');
const V2=require('../benchmarks/ladder-v2.cjs'),V3=require('../benchmarks/ladder-v3.cjs');
(async()=>{
  const board=Array(81).fill(1);for(const i of [30,32])board[i]=2;for(const i of [31,39,40,41])board[i]=0;
  const small=E.createPosition({size:9,board}),before=E.serialize(small);
  assert(!S.objectives(small).some(x=>x.kind==='short-forcing'),'Default objective generation has no short forcing experiment');
  const complete=await A.chooseMove(small,{difficulty:'hard',budgetMs:3000,maxDepth:3,priorityPolicy:false,proofRollout:true,proofRolloutAudit:true,proofRolloutNodeLimit:4000});
  assert.equal(complete.move,31);assert.equal(complete.stats.proofRolloutAttempts,1);assert.equal(complete.stats.proofRolloutCompleted,1);
  const exact=complete.stats.localProofs.find(x=>x.rollout?.status==='complete');assert(exact);assert.equal(exact.rollout.depth,3);assert(Math.abs(exact.rollout.value-exact.rollout.ordinaryValue)<1e-9,'A small complete tree agrees with ordinary search at the same depth');
  assert.equal(E.serialize(small),before,'Proof rollout never mutates the input');
  const shallow=await A.chooseMove(small,{difficulty:'hard',budgetMs:3000,maxDepth:2,priorityPolicy:false,proofRollout:true,proofRolloutAudit:true});
  assert.equal(shallow.stats.proofRolloutAttempts,0,'A deeper certificate cannot claim a shallower same-depth comparison');

  const item=V2.cases('dev').find(x=>x.id==='dev-double-atari-control'),game=item.createGame(),original=E.serialize(game);
  const options={difficulty:'hard',budgetMs:10000,maxDepth:4,ladderMaxPlies:7,ladderNodeLimit:12000,priorityPolicy:false,includeProofs:true};
  const ordinary=await A.chooseMove(game,{...options,proofRollout:false});
  const audited=await A.chooseMove(game,{...options,proofRollout:true,proofRolloutAudit:true,proofRolloutNodeLimit:20000});
  const extended=audited.stats.localProofs.find(x=>x.rollout?.status==='complete');assert(extended,'Early capture leaves are extended to the same total depth');
  assert.equal(extended.rollout.depth,4);assert(Number.isFinite(extended.rollout.value));assert(extended.rollout.value<extended.rollout.ordinaryValue,'Full-defense continuation exposes compensation hidden by the ordinary line');
  assert.equal(audited.move,ordinary.move);assert.equal(audited.stats.score,ordinary.stats.score,'A lower proof value never drags down or replaces the ordinary value');
  const capped=await A.chooseMove(game,{...options,proofRollout:true,proofRolloutAudit:true,proofRolloutNodeLimit:100});
  assert.equal(capped.stats.proofRolloutCompleted,0);assert(capped.stats.localProofs.some(x=>x.rollout?.status==='node-limit'));assert.equal(capped.move,ordinary.move,'An incomplete rollout cannot alter the selected root');
  const plain3=await A.chooseMove(game,{...options,maxDepth:3,proofRollout:false});
  const bounded=await A.chooseMove(game,{...options,maxDepth:3,proofRollout:true,proofRolloutNodeLimit:4000});
  assert.equal(bounded.stats.proofRolloutCompleted,0);assert(bounded.stats.localProofs.some(x=>x.rollout?.status==='below-alternative'));assert.equal(bounded.move,plain3.move,'A defense below the current alternative rejects the proof without fake completion');
  assert.equal(E.serialize(game),original);

  const large=V3.cases('dev').find(x=>x.id==='dev-large-double-atari'),largeGame=large.createGame();
  const short=await S.planRoot(largeGame,{budgetMs:2000,maxNodes:6000,maxPlies:3,shortForcing:true});
  const record=short.records.find(x=>x.kind==='short-forcing'&&x.verified);assert(record);assert.equal(record.move,84);assert.equal(record.scope.attackPolicy,'target-liberties-atari-v1');
  const certificate=short.extensions.get(record.move)?.certificate;assert(certificate);assert(await L.verify(largeGame,record.goal,certificate,{region:record.scope.region,rootMoves:record.scope.rootMoves,maxPlies:3,defenseScope:'full',attackPolicy:'target-liberties-atari-v1',budgetMs:10000,maxNodes:100000}));
  const controlled=await A.chooseMove(largeGame,{difficulty:'hard',budgetMs:10000,maxDepth:3,shortForcing:true,proofRollout:true,priorityPolicy:false});
  assert(E.play(largeGame,controlled.move).ok);assert(controlled.stats.localProofs.some(x=>x.kind==='short-forcing'&&x.rollout?.status==='below-alternative'),'A verified short capture still respects a larger whole-board alternative');
  const immediate=V3.cases('dev').find(x=>x.id==='dev-large-immediate-control').createGame();
  const one=await S.planRoot(immediate,{budgetMs:2000,maxNodes:6000,maxPlies:3,shortForcing:true}),shortest=one.records.find(x=>x.kind==='short-forcing'&&x.verified);
  assert(shortest,'An atari generates an explicit short forcing target');assert.equal(shortest.goal.minPlies,undefined);assert.equal(shortest.move,97);assert.equal(shortest.plies,1);assert.equal(shortest.maxPlies,1,'A real capture is not delayed to an artificial third ply');

  const stable=await A.chooseMove(E.createGame(9),{difficulty:'hard',budgetMs:0});assert.equal(stable.stats.strategy,'proof-guided-stable-v6');assert.equal(stable.stats.proofRollout,false);assert.equal(stable.stats.shortForcing,false);assert.equal(stable.stats.proofRolloutAttempts,0);
  const running=new AbortController(),pending=A.chooseMove(game,{...options,proofRollout:true,proofRolloutAudit:true,signal:running.signal});setTimeout(()=>running.abort(),0);await assert.rejects(pending,{name:'AbortError'});
  console.log('Go proof rollout: exact-depth complete/early-leaf accounting, alternative bounds, node caps, depth gates, 13-line short forcing, cancellation and stable defaults passed. HOLDOUT not run.');
})().catch(error=>{console.error(error);process.exitCode=1;});
