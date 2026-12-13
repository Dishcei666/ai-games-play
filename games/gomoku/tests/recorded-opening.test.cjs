'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../engine.js');
const {MOVES,position,immediateWins,counterplan,verifyImmutable}=require('../benchmarks/recorded-opening-20261109.cjs');
const {cases:compulsoryDefense}=require('../benchmarks/compulsory-defense-20261112.cjs');
const {solveDepth}=require('../benchmarks/depth-oracle.cjs');

// Complete a bounded depth, instead of asserting a hardware-dependent move
// reached just before a wall-clock timeout. Forcing node caps still apply.
function deterministicAI(){
  const module={exports:{}},filename=path.join(__dirname,'../ai.js');
  const run=vm.compileFunction(fs.readFileSync(filename,'utf8'),['module','exports','require','performance','setTimeout','globalThis'],{filename});
  run(module,module.exports,id=>require('../'+id.slice(2)),{now:()=>0},done=>{done();return 0;},{});
  return module.exports;
}
(async()=>{
  for(const [i,point]of MOVES.entries()){
    const before=position(i),after=E.play(before,...point);
    assert(after);assert.equal(after.history.length,i+1);
    assert.equal(after.grid.flat().filter(Boolean).length,i+1);
    assert.equal(after.turn,3-before.turn);
    assert.equal(E.play(after,0,0,before.turn),null,'The same side cannot immediately place another stone');
  }
  const three=position(6),four=position(8),sealed=position(9);
  assert.equal(immediateWins(three,2).length,0,'Three in a row is not already five');
  assert.deepEqual(immediateWins(four,2),[{r:6,c:11}],'The forcing fourth stone leaves one compulsory endpoint');
  assert.equal(immediateWins(sealed,2).length,0,'After both ends are blocked, this line is no longer a winning threat');

  for(const size of [13,15,19]){
    const game=position(9,size),before=JSON.stringify(game),proof=counterplan(game);
    assert(proof,'The recorded quiet three-attack black plan must be constructive');
    assert(verifyImmutable(game,1,proof),'A second independent rule-tree verifier must accept every white reply');
    assert(!verifyImmutable(game,1,proof,{maxDepth:2}),'This particular certificate needs three attacks');
    const bad=position(10,size);
    assert(verifyImmutable(bad,1,counterplan(bad)),'The recorded sideways continuation really allows the black counterplan');

    const AI=deterministicAI();
    const decision=await AI.createEngine().search({grid:game.grid,piece:game.turn,difficulty:'standard',useBook:false,maxDepth:2,diagnostics:true});
    const stage=decision.forcingStages.find(item=>item.stage==='opponent-vct');
    assert.equal(stage.status,'proved');assert.equal(stage.depth,3);assert.equal(stage.verification.status,'proved');
    assert(decision.opponentThreats>=2,'Stopping the first line must not hide a second independent fork start');assert(decision.refutedCandidates>0);
    for(const line of [decision.opponentThreat.proof,...decision.opponentThreat.additionalProofs])assert(verifyImmutable(game,1,line),'Every additional threat must have full independent reply coverage');
    const next=E.play(game,decision.move.r,decision.move.c);assert(next);
    assert(!verifyImmutable(next,1,proof),'The chosen defense must invalidate the original complete counterplan');
    assert(!counterplan(next),'Rebuilding the declared counterplan must also fail; invalidating only an old branch is insufficient');
    assert.equal(JSON.stringify(game),before,'Proving and rejecting variations must preserve the live board');

    if(size===19){
      const sharp=await deterministicAI().createEngine().search({grid:game.grid,piece:game.turn,difficulty:'sharp',useBook:false,maxDepth:2,diagnostics:true});
      assert.deepEqual(sharp,decision,'Advanced and extreme retain exactly the same AI policy');
      const oldHorizon=await AI.createEngine().search({grid:game.grid,piece:game.turn,difficulty:'standard',useBook:false,maxDepth:2,forcingOptions:{opponentVctMaxDepth:2}});
      assert.equal(oldHorizon.opponentThreats,0,'The old two-attack horizon reproduces the coverage gap');
    }
  }
  const renju=position(9,19,'renju'),result=await deterministicAI().createEngine().search({grid:renju.grid,piece:2,rule:'renju',difficulty:'standard',maxDepth:2});
  assert(E.isLegalMove(renju.grid,result.move.r,result.move.c,2,'renju'));
  if(result.opponentThreat)assert(deterministicAI().verifyForcedLine(renju.grid,1,result.opponentThreat.proof,{rule:'renju',maxDepth:3,maxNodes:100000}));

  // Two independent straight threes provide four certified fork starts. The
  // root cap may leave a known fourth outside the returned coverage, whereas
  // the single three's two starts let the bounded VCT model finish.
  const black=[[1,1],[2,3],[4,1],[2,7],[11,3],[6,2]],white=[[8,4],[8,5],[8,6],[4,10],[5,10],[6,10]];
  const threats=count=>E.replay(13,black.slice(0,count).flatMap((move,i)=>[move,white[i]]).map(([r,c],i)=>({r,c,piece:i%2+1})));
  const detect=(game,maxNodes)=>deterministicAI().createEngine().search({grid:game.grid,piece:game.turn,maxDepth:1,maxNodes,useBook:false});
  const single=threats(3),complete=await detect(single);
  assert.equal(complete.opponentThreats,2);
  assert.equal(complete.opponentSearch.completed,true);
  assert.equal(complete.opponentSearch.stopReason,'bounded-vct-complete');
  assert.equal(complete.opponentSearch.lastStatus,'refuted');
  assert(complete.defenseSearch.completed);
  assert.equal(complete.defenseSearch.checkedCandidates,complete.defenseSearch.totalCandidates);
  const firstProofNodes=complete.forcingStages.slice(0,3).reduce((sum,stage)=>sum+stage.nodes,0);
  const interrupted=await detect(single,firstProofNodes);
  assert.equal(interrupted.opponentThreats,1,'The first verified proof survives an interrupted alternative search');
  assert.equal(interrupted.opponentSearch.lastStatus,'unknown');
  assert.equal(interrupted.opponentSearch.stopReason,'node-limit');
  assert.equal(interrupted.opponentSearch.completed,false);
  assert.equal(interrupted.defenseSearch.completed,false);
  assert.equal(interrupted.defenseSearch.checkedCandidates,0);
  const crowded=threats(6),capped=await detect(crowded);
  assert.equal(capped.opponentThreats,3);
  assert.equal(capped.opponentSearch.completed,false);
  assert.equal(capped.opponentSearch.stopReason,'root-cap');
  assert.equal(capped.opponentSearch.lastStatus,'proved');
  assert.equal(new Set(capped.opponentSearch.excludedRoots.map(({r,c})=>r*13+c)).size,3);
  const fourth=[{r:3,c:10},{r:7,c:10},{r:8,c:3},{r:8,c:7}].find(move=>!capped.opponentSearch.excludedRoots.some(point=>point.r===move.r&&point.c===move.c));
  assert(verifyImmutable(crowded,2,{move:fourth}),'An unsearched fourth root still has a proof');

  for(const item of compulsoryDefense.filter(item=>item.blocks.length)){
    const game=item.createGame(),before=JSON.stringify(game);
    const options={grid:game.grid,piece:game.turn,rule:game.rule,useBook:false,diagnostics:true};
    const initial=await deterministicAI().createEngine().search({...options,maxDepth:0,maxNodes:0});
    const defended=await deterministicAI().createEngine().search({...options,maxDepth:2,maxNodes:30000});
    const proof=defended.opponentThreat?.proof;
    assert(proof&&verifyImmutable(game,2,proof),`${item.id}: independent opponent certificate`);
    for(const block of item.blocks){
      const hasBlock=points=>points.some(point=>point.r===block.r&&point.c===block.c);
      assert(!hasBlock(initial.candidateMoves),`${item.id}: ordinary width misses this block`);
      assert(hasBlock(defended.candidateMoves),`${item.id}: retain the compulsory block for ordinary search`);
      const next=E.play(game,block.r,block.c);
      assert(next,`${item.id}: the block is legal for black under Renju`);
      const audit=solveDepth(next.grid,next.turn,{rule:next.rule,model:'vcf',maxDepth:4,maxNodes:400000,timeMs:5000});
      assert.equal(audit.status,'refuted',`${item.id}: the block defeats the bounded VCF model`);
      assert.equal(audit.completedDepth,4);
    }
    assert.equal(JSON.stringify(game),before);
  }
  // Known lines stop replaying after the old defense, but White can rebuild
  // a three-attack continuation from the same root on the changed board.
  const crowdedRenju=compulsoryDefense.find(item=>item.id==='renju-three-counterattacks').createGame();
  const input=JSON.stringify(crowdedRenju);
  const opts={grid:crowdedRenju.grid,piece:crowdedRenju.turn,rule:'renju',useBook:false,maxDepth:2};
  const baseline=await deterministicAI().createEngine().search({...opts,forcingOptions:{defenseVcf:false}});
  const repaired=await deterministicAI().createEngine().search(opts);
  function counterattack(decision){
    const next=E.play(crowdedRenju,decision.move.r,decision.move.c);
    assert(next,'The chosen black defense must be legal under Renju');
    return solveDepth(next.grid,next.turn,{rule:'renju',maxDepth:4,maxNodes:400000,timeMs:5000});
  }
  const counter=counterattack(baseline);
  assert.equal(counter.status,'proved');
  assert.equal(counter.minAttackDepth,3);
  assert(verifyImmutable(E.play(crowdedRenju,baseline.move.r,baseline.move.c),2,counter.proof));
  assert(repaired.defenseSearch.freshVcf.verified>0);
  assert.equal(counterattack(repaired).status,'refuted');
  assert.equal(JSON.stringify(crowdedRenju),input);
  // Independent rule-generated 19x19 ledger (seed 885), not a human recording.
  const endpoints=[[9,10],[11,9],[6,8],[10,9],[7,12],[6,7],[5,6],[6,12],[6,11],[9,11],[12,8],[8,9],[6,9],[7,8],[12,6],[10,8],[10,11],[5,7],[9,9],[8,6],[12,13],[7,6],[9,7],[9,6]];
  const fork=E.replay(19,endpoints.map(([r,c],i)=>({r,c,piece:i%2+1})));
  const forkOpts={grid:fork.grid,piece:fork.turn,rule:fork.rule,maxDepth:2,diagnostics:true,useBook:false};
  const oldFork=await deterministicAI().createEngine().search({...forkOpts,forcingOptions:{defenseVcf:false}});
  const newFork=await deterministicAI().createEngine().search(forkOpts);
  assert.equal(newFork.opponentThreats,1);
  assert.equal(newFork.defenseSearch.freshVcf.verified,2);
  for(const r of [6,11]){
    const present=decision=>decision.candidateMoves.some(m=>m.r===r&&m.c===6);
    assert(present(oldFork)&&!present(newFork));
    const next=E.play(fork,r,6);
    const loss=solveDepth(next.grid,next.turn,{maxDepth:4,maxNodes:400000,timeMs:5000});
    assert.equal(loss.status,'proved');
    assert(verifyImmutable(next,next.turn,loss.proof));
  }
  const defense=E.play(fork,newFork.move.r,newFork.move.c);
  assert.equal(solveDepth(defense.grid,defense.turn,{maxDepth:4,maxNodes:400000,timeMs:5000}).status,'refuted');
  console.log('Recorded Gomoku opening: alternating turns, live three/blocked four, independent three-attack counterplan, 13/15/19 defenses, old-horizon ablation, difficulty parity and Renju passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
