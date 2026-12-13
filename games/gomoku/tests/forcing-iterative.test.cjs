'use strict';
const assert=require('node:assert/strict'),E=require('../engine.js'),AI=require('../ai.js'),P=require('../proof.js'),T=require('../threats.js'),F=require('../forcing.js');
const fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
const {cases,certificate,SPECS,verifyImmutable}=require('../benchmarks/deep-forcing-20261103.cjs');
const {cases:forcingCases}=require('../benchmarks/forcing-20261102.cjs');
function deterministicSearch(){
  const module={exports:{}},filename=require.resolve('../ai.js');
  const load=vm.compileFunction(fs.readFileSync(filename,'utf8'),['module','require','performance','setTimeout'],{filename});
  load(module,createRequire(filename),{now:()=>0},done=>{done();return 0;});
  return module.exports;
}
async function checkPrefilterParity(){
  const AI=deterministicSearch(),quietDefense=forcingCases.find(item=>item.id==='forcing-renju-quiet-defense');
  for(const item of [cases[0],quietDefense]){
    const game=item.createGame(),before=JSON.stringify(game);
    const options={grid:game.grid,piece:game.turn,rule:game.rule,difficulty:'sharp',useBook:false,maxDepth:2,maxNodes:40000,diagnostics:true};
    const scan=await AI.createEngine().search({...options,forcingOptions:{windowPrefilter:false}});
    const fullUpdates=await AI.createEngine().search({...options,forcingOptions:{geometryOnly:false}});
    const filtered=await AI.createEngine().search(options);
    for(const field of ['source','move','score','depth','tacticalDepth','forcedLine','opponentThreat','nodes','searchNodes','tacticalNodes','vctNodes','tacticalCandidates','candidateMoves','opponentSearch','defenseSearch','staticScore']){
      assert.deepEqual(filtered[field],fullUpdates[field],`${item.id}: geometry-only probes changed ${field}`);
      assert.deepEqual(filtered[field],scan[field],`${item.id}: the window prefilter changed ${field}`);
    }
    assert(filtered.tacticalCandidates.length>0,'The comparison must exercise threat generation');
    assert(E.play(game,filtered.move.r,filtered.move.c),'The compared move must be legal');
    if(item===quietDefense){
      assert.equal(filtered.depth,2,'The Renju case must reach the ordinary search after defense');
      assert(filtered.defenseSearch.completed);
      const {attacker,proof,additionalProofs}=filtered.opponentThreat;
      assert(additionalProofs.length>0,'The Renju case must cover alternative opponent roots');
      for(const line of [proof,...additionalProofs])assert(verifyImmutable(game,attacker,line,{maxNodes:1000000}));
      assert(item.accept(game,filtered),'The independent rule oracle must accept the defense');
    }else{
      assert(filtered.tacticalDepth>4,'The freestyle case must prove a long attack');
      assert(verifyImmutable(game,game.turn,filtered.forcedLine));
    }
    assert.equal(JSON.stringify(game),before,'Both variants must preserve the input position');
  }
}
function adapter(grid,rule='freestyle'){
  const board=grid.map(row=>row.slice()),initial=JSON.stringify(board);let checks=0,stop=Infinity,cancelPlaced=false;
  const a={board,rule,legal:(r,c,p)=>E.isLegalMove(board,r,c,p,rule),place:(r,c,p)=>{board[r][c]=p;},winAt:(r,c,p)=>!!E.winningLine(board,r,c,p,rule),
    immediateWinningMoves:p=>board.flatMap((row,r)=>row.flatMap((v,c)=>!v&&E.analyzeMove(board,r,c,p,rule).winningCells.length?[{r,c}]:[])),
    positionKey:()=>JSON.stringify(board),pointValue:()=>0,changeEmpty(){},empty:()=>board.flat().filter(p=>!p).length,
    checkpoint:async()=>{if(++checks>stop||cancelPlaced&&JSON.stringify(board)!==initial)throw 'cancel';},cancelWithPlacedStone:()=>{cancelPlaced=true;},resume:()=>{stop=Infinity;cancelPlaced=false;}};
  a.threats=T.createThreatGenerator(a);return a;
}
(async()=>{
  // Verification-only ladder, generated from geometric rules (seed 246891).
  // It MUST reach attack ten, beyond the former hard-coded eight-ply index.
  const longSpec={shape:[[9,5],[9,6],[9,7],[8,9],[6,11],[7,11],[7,12],[8,14],[10,16],[10,14],[12,12],[11,12],[11,11],[12,9],[13,8],[14,8],[14,10],[15,8],[16,7],[17,5],[17,4]],other:[[9,4],[10,7],[7,9],[6,12],[8,16],[11,14],[10,11],[14,6],[13,10]],moves:[[9,8],[7,10],[7,13],[9,15],[11,13],[11,10],[14,7],[14,9],[17,6],[17,3]],replies:[[9,9],[5,12],[7,14],[11,17],[13,11],[11,9],[15,6],[14,11],[18,5]]};
  const longGame=require('../benchmarks/forcing-20261102.cjs').makeGame({size:19,...longSpec}),longProof=certificate(longSpec);
  assert(verifyImmutable(longGame,1,longProof));
  assert.equal(P.inspectForcedLine(longGame.grid,1,longProof,{maxDepth:9}).reason,'depth');
  assert.equal(P.inspectForcedLine(longGame.grid,1,longProof,{maxDepth:10}).status,'proved');
  for(let i=0;i<cases.length;i++){
    const game=cases[i].createGame(),before=JSON.stringify(game),proof=certificate(SPECS[i]);
    assert(cases[i].validate(game));assert.deepEqual(E.replay(19,game.history).grid,game.grid);
    assert.equal(P.inspectForcedLine(game.grid,1,proof,{maxDepth:3}).status,'unknown');
    assert.equal(P.inspectForcedLine(game.grid,1,proof,{maxDepth:6}).status,'proved');
    assert.equal(P.inspectForcedLine(game.grid,1,proof,{maxNodes:1}).reason,'nodes');
    const result=await AI.createEngine().search({grid:game.grid,piece:1,difficulty:'sharp',budgetMs:2000,useBook:false});
    if(cases[i].partition==='development')assert(result.tacticalDepth>4,cases[i].id+' must actually prove beyond the old four-attack ceiling');
    assert(verifyImmutable(game,1,result.forcedLine));assert.equal(result.forcingStages[0].verification.status,'proved');
    assert.equal(JSON.stringify(game),before);
  }
  const game=cases[0].createGame(),a=adapter(game.grid),forcing=F.createForcingSearch(a),before=JSON.stringify(a.board);
  assert.equal((await forcing.deepenVcf(1,{maxDepth:NaN})).reason,'invalid-limits');
  const shallow=await forcing.deepenVcf(1,{maxDepth:4});assert.equal(shallow.status,'refuted','Only the specified VCF model/depth is refuted');
  const limited=await forcing.deepenVcf(1,{maxDepth:6,maxNodes:1});assert.equal(limited.status,'unknown');assert.equal(limited.reason,'nodes');assert.equal(JSON.stringify(a.board),before);
  const deep=await forcing.deepenVcf(1,{maxDepth:6});assert.equal(deep.status,'proved');assert(deep.cacheHits>0);assert(verifyImmutable(game,1,deep.proof));
  const cached=await forcing.deepenVcf(1,{maxDepth:6});assert.equal(cached.status,'proved');assert(cached.nodes<deep.nodes);
  forcing.clear();a.cancelWithPlacedStone();await assert.rejects(forcing.deepenVcf(1,{maxDepth:6}),e=>e==='cancel');assert.equal(JSON.stringify(a.board),before);a.resume();
  assert.equal((await forcing.deepenVcf(1,{maxDepth:6})).status,'proved','Interrupted branches must not become cached refutations');
  let ticks=0;const aborted=await P.inspectForcedLineAsync(game.grid,1,deep.proof,{maxDepth:6,cancelled:()=>ticks>3,checkpoint:async()=>{ticks++;}});
  assert.equal(aborted.status,'unknown');assert.equal(aborted.reason,'cancelled');assert.equal(JSON.stringify(game.grid),before);
  const expired=P.inspectForcedLine(game.grid,1,deep.proof,{now:()=>10,deadline:10});assert.equal(expired.status,'unknown');assert.equal(expired.reason,'deadline');
  const quiet=E.replay(9,[[4,2],[0,0],[4,5],[0,8],[2,4],[8,0],[5,4],[8,8]].map(([r,c],i)=>({r,c,piece:i%2+1}))),uncachedAdapter=adapter(quiet.grid);
  uncachedAdapter.cache=false;const uncached=F.createForcingSearch(uncachedAdapter),quietProof=await uncached.proveVct(1,{maxDepth:2});
  assert.equal(quietProof.status,'proved');assert.equal(uncached.metrics().entries,0,'The no-cache ablation must not retain quiet AND/OR proofs either');
  assert(verifyImmutable(quiet,1,quietProof.proof));
  const iterativeAdapter=adapter(game.grid),iterations=[];
  iterativeAdapter.onIteration=info=>iterations.push(info);
  const iterative=F.createForcingSearch(iterativeAdapter);
  const bounded=await iterative.proveVct(1,{maxDepth:4,maxNodes:1});
  assert.equal(bounded.status,'unknown');
  assert.equal(JSON.stringify(iterativeAdapter.board),JSON.stringify(game.grid));
  assert.equal(iterations[0].model,'VCT');assert.equal(iterations[0].attackDepth,2);
  // A quiet two-attack certificate can be reused at a higher iterative limit.
  const sharedAdapter=adapter(quiet.grid),shared=F.createForcingSearch(sharedAdapter);
  const first=await shared.proveVct(1,{maxDepth:2});
  const reused=await shared.proveVct(1,{maxDepth:4});
  assert.equal(reused.status,'proved');assert(reused.nodes<first.nodes);
  assert(verifyImmutable(quiet,1,reused.proof));
  const excluded=await shared.proveVct(1,{maxDepth:3,excludeRoots:[first.move]});
  if(excluded.status==='proved'){
    assert.notDeepEqual({r:excluded.move.r,c:excluded.move.c},{r:first.move.r,c:first.move.c},'A cached proof cannot bypass the root exclusion');
    assert(verifyImmutable(quiet,1,excluded.proof));
  }
  const unrestricted=await shared.proveVct(1,{maxDepth:2});
  assert.deepEqual(unrestricted.proof,first.proof,'Root filters must not poison unrestricted cache entries');
  assert.equal((await shared.proveVct(1,{maxDepth:3,excludeRoots:[{r:-1,c:0}]})).reason,'invalid-root-filter');
  assert.equal((await shared.proveVct(1,{maxDepth:3,excludeRoots:'all'})).status,'unknown');
  assert.equal(JSON.stringify(sharedAdapter.board),JSON.stringify(quiet.grid));
  const blankAdapter=adapter(E.createGame(9).grid),depths=[];
  blankAdapter.onIteration=info=>depths.push(info.attackDepth);
  assert.equal((await F.createForcingSearch(blankAdapter).proveVct(1,{maxDepth:4})).status,'refuted');
  assert.deepEqual(depths,[2,3,4]);
  await checkPrefilterParity();
  console.log('Iterative forcing passed: independent six-attack full-defense certificates, depth/node/deadline unknown, shallow refutation, cache reuse, cancellation rollback, no poisoned failures and window prefilter parity.');
})().catch(error=>{console.error(error);process.exitCode=1;});
