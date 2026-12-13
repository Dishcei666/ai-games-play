'use strict';
const assert=require('node:assert/strict');
const {options}=require('../scripts/benchmark-go.cjs');
const {cases,crowdedCapture}=require('../games/go/benchmarks/suite.cjs');
const E=require('../games/go/engine.js');
const {cases:goals,endgame}=require('../games/go/benchmarks/goal-cases.cjs');
assert.equal(options(['--compare','eea3f5b']).compare,'eea3f5b');
assert.equal(options(['--mode','holdout']).mode,'holdout');
assert.equal(options(['--mode','frozen']).mode,'frozen');assert.equal(options(['--mode','frozen-pairs']).mode,'frozen-pairs');
assert.equal(options(['--dataset','v2']).dataset,'v2');assert.throws(()=>options(['--dataset','v3']));
assert.deepEqual(options(['--global','off','--proofs','off','--priority','on']).currentOptions,{global:false,localProofs:false,priorityPolicy:true});assert.throws(()=>options(['--global','maybe']));
assert.throws(()=>options(['--compare','HEAD; echo unsafe']));
assert.equal(options(['--budget','10000']).budgetMs,10000);
assert.equal(options(['--node-limit','3200','--depth','3','--profile','on']).nodeLimit,3200);
assert.equal(options(['--mode','ladder4-dev']).mode,'ladder4-dev');assert.equal(options(['--mode','ladder4-holdout']).mode,'ladder4-holdout');assert.equal(options(['--mode','ladder4-pairs']).mode,'ladder4-pairs');
assert.equal(options(['--leaf-extension','2']).currentOptions.tacticalExtension,2);assert.throws(()=>options(['--leaf-extension','5']));
assert.equal(options(['--material-priority','on']).currentOptions.materialPriority,true);assert.equal(options(['--material-priority','off']).currentOptions.materialPriority,false);assert.throws(()=>options(['--material-priority','auto']));
assert.equal(options(['--depth','3']).maxDepth,3);
assert.throws(()=>options(['--node-limit','200001']));
assert.throws(()=>options(['--depth','10']));
for(const args of [['--budget','10001'],['--budget','0'],['--budget'],['--mode','invalid'],['--output','../escape.json'],['--pairs','33'],['--plies','1']])assert.throws(()=>options(args));
const g=crowdedCapture();assert.equal(g.turn,2);assert.equal(g.history.length,241);assert.equal(E.play(g,11).captured.length,6);
for(const item of cases){const game=item.createGame();assert(E.restore(E.serialize(game)),item.id+' strict restore');assert.equal(typeof item.accept(game,{move:null}),'boolean');}
for(const item of goals){const game=item.createGame();assert(E.restore(E.serialize(game)),item.id+' strict restore');assert.equal(typeof item.accept(game,{move:null}),'boolean');assert(item.scope);assert(E.legalMoves(game).some(move=>item.accept(game,{move})),item.id+' at least one legal action really meets the stated objective');}
for(const size of [9,13]){const game=endgame(size,1),before=E.score(game);assert.equal(before.neutral,3);assert.equal(require('../games/go/local-solver.js').inspectSettlement(game).canFinish,false);}
assert(cases.filter(c=>c.category==='opening-space').length===8);
(async()=>{
  // This is a measurement audit, not an AI run: a wider attack region may have
  // a real answer even where the frozen narrower region is independently refuted.
  const B=require('../scripts/benchmark-go.cjs'),V=require('../games/go/benchmarks/ladder-v3.cjs'),S=require('../games/go/strategy.js');
  const item=V.cases('dev').find(x=>x.id==='dev-nine-refuted'),game=item.createGame(),plan=await S.planRoot(game,{budgetMs:4000,maxNodes:30000,ladderMaxPlies:9,ladderNodeLimit:30000});
  const proofs=[...plan.extensions.values()].map(x=>({move:x.record.move,certificate:x.certificate})),qualified=await B.ladderQualification(item,game,{move:20,proofs});
  assert(qualified.pass);assert(qualified.broaderScopeVerifiedClaims>0,'A proof outside the frozen attack region is retained but not treated as a contradiction');assert.equal(qualified.exactScopeVerifiedClaims,0);
  console.log('Go benchmark: bounded CLI, frozen legal six-capture fixture, rotated openings, explicit goals, strict restores and exact-versus-broader proof scope passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
