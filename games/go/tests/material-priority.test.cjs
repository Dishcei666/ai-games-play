'use strict';
const assert=require('node:assert/strict'),E=require('../engine.js'),C=require('../candidates.js'),S=require('../strategy.js'),A=require('../ai.js'),D=require('../benchmarks/material-v1.cjs');
(async()=>{
  for(const [suffix,expected,net]of [['2',46,3],['4',78,4]]){
    const item=D.cases.find(x=>x.id==='dev-stair-three-three-vs-'+suffix);assert(item);const game=item.createGame(),before=E.serialize(game);
    const plan=await S.planRoot(game,{budgetMs:4000,maxNodes:30000,ladderMaxPlies:9,ladderNodeLimit:30000}),long=plan.records.find(x=>x.kind==='ladder'&&x.verified);
    assert(long);assert.equal(long.move,46);assert.equal(long.maxPlies,9);assert.equal(long.minNetCaptureDelta,3);assert.equal(long.maxOwnCaptured,0);
    const moves=C.inspect(game),offers=[...plan.extensions.values()].map(x=>x.record),old=await S.assessPriority(game,moves,offers),calibrated=await S.assessPriority(game,moves,offers,{materialPriority:true});
    assert.equal(old.move,78,'The original heuristic favors the immediate capture on this DEV pair');
    assert.equal(calibrated.move,expected);assert.equal(calibrated.minNetCaptureDelta,net);assert.equal(calibrated.source,'bounded-material-guarantee-v1');assert.equal(calibrated.certainty,'bounded-material-not-wdl');assert.equal(calibrated.uncertaintyAllowance,null);
    assert(calibrated.materialGuarantees.some(x=>x.move===78&&x.minNetCaptureDelta===Number(suffix)));
    const actual=await A.chooseMove(game,{difficulty:'hard',budgetMs:10000,ladderMaxPlies:9,materialPriority:true});
    assert.equal(actual.move,expected);assert.equal(actual.stats.strategy,'material-priority-experiment-v1');assert.equal(actual.stats.materialPriority,true);assert.equal(actual.stats.priorityPolicy.reason,'verified-material-priority');
    assert.equal(E.serialize(game),before,'Material comparison never mutates the input game');
  }
  for(const [suffix,expected]of [['2',19],['4',78]]){
    const item=D.cases.find(x=>x.id==='dev-hook-three-three-vs-'+suffix),game=item.createGame(),before=E.serialize(game);
    const original=await S.planRoot(game,{budgetMs:4000,maxNodes:30000,ladderMaxPlies:9,ladderNodeLimit:30000});
    assert(original.records.some(x=>x.kind==='ladder'&&x.verified&&x.move===29&&x.maxPlies===3));assert(!original.records.some(x=>x.kind==='ladder'&&x.verified&&x.maxPlies>3),'Without enumeration the first short root hides the long sibling');
    const plan=await S.planRoot(game,{budgetMs:4000,maxNodes:30000,ladderMaxPlies:9,ladderNodeLimit:30000,enumerateLadderRoots:true});
    assert(plan.records.some(x=>x.kind==='ladder'&&x.verified&&x.move===29&&x.maxPlies===3));assert(plan.records.some(x=>x.kind==='ladder'&&x.verified&&x.move===19&&x.maxPlies===9&&x.minNetCaptureDelta===3));
    const actual=await A.chooseMove(game,{difficulty:'hard',budgetMs:10000,ladderMaxPlies:9,materialPriority:true});
    assert.equal(actual.move,expected);assert.equal(actual.stats.materialPriority,true);assert(actual.stats.localProofs.some(x=>x.kind==='ladder'&&x.verified&&x.move===19&&x.maxPlies===9));assert.equal(E.serialize(game),before);
  }
  const item=D.cases.find(x=>x.id==='dev-stair-three-three-vs-2'),game=item.createGame();
  const stable=await A.chooseMove(game,{difficulty:'hard',budgetMs:10000});assert.equal(stable.move,78);assert.equal(stable.stats.strategy,'proof-guided-stable-v6');assert.equal(stable.stats.materialPriority,false);assert.equal(stable.stats.tacticalExtension,1);assert.equal(stable.stats.ladderMaxPlies,0);
  const noLong=await S.planRoot(game,{budgetMs:1800,maxNodes:2800}),old=await S.assessPriority(game,C.inspect(game),[...noLong.extensions.values()].map(x=>x.record)),unchanged=await S.assessPriority(game,C.inspect(game),[...noLong.extensions.values()].map(x=>x.record),{materialPriority:true});
  assert.equal(unchanged.move,old.move,'Without a long certificate the experiment falls back to the old policy');
  console.log('Go material priority: net-three long proof beats immediate two, immediate four still wins, common-unit policy metadata, real AI path, no-long fallback and stable defaults passed. DEV only; HOLDOUT not run.');
})().catch(error=>{console.error(error);process.exitCode=1;});
