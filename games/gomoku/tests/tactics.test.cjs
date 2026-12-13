'use strict';
const assert=require('node:assert/strict');
const {createEngine,verifyForcedLine}=require('../ai.js');
const {cases,makeGame,proveForcingMove}=require('../benchmarks/suite.cjs');
(async()=>{
  for(const fixture of cases){
    const game=fixture.createGame(),before=JSON.stringify(game);
    const result=await createEngine().search({grid:game.grid,piece:game.turn,difficulty:'sharp',budgetMs:450,useBook:false});
    assert(fixture.accept(game,result),fixture.id+' failed: '+JSON.stringify(result));
    if(['VCF','VCT'].includes(result.source))assert(verifyForcedLine(game.grid,game.turn,result.forcedLine),fixture.id+' must include a complete sound forcing certificate');
    assert.equal(JSON.stringify(game),before);assert(result.elapsed<650,'Bounded tactical/search time');
  }
  const forced=cases.find(f=>f.id==='vcf-two-stage').createGame(),proof=proveForcingMove(forced.grid,1,{r:7,c:8});assert(proof);assert(proof.child);assert(verifyForcedLine(forced.grid,1,proof));
  const bad=structuredClone(proof);bad.reply={r:0,c:0};assert(!verifyForcedLine(forced.grid,1,bad),'Incorrect forced reply must invalidate the line, even with a plausible VCF label');
  const counter=makeGame(9,[[4,2],[4,3],[4,4],[2,3],[3,4]],[[4,1],[1,6],[2,6],[3,6]]);
  assert(!verifyForcedLine(counter.grid,1,{move:{r:4,c:5},reply:{r:4,c:6},child:{move:{r:5,c:6}}}),'Every defender move includes counter-wins, not only the nominal block');
  assert(!verifyForcedLine(forced.grid,1,{move:{r:0,c:1}}));assert(!verifyForcedLine(forced.grid,1,proof,{maxNodes:1}));assert(!verifyForcedLine(null,1,proof));
  const sparse=structuredClone(forced.grid);delete sparse[0][0];assert(!verifyForcedLine(sparse,1,proof));
  let checks=0;const busy=cases.find(f=>f.id==='complex-19-defense').createGame();const cancelled=await createEngine().search({grid:busy.grid,piece:busy.turn,difficulty:'sharp',useBook:false,cancelled:()=>++checks>1});assert.equal(cancelled,null);
  const quiet=makeGame(19,[[9,9],[7,8],[10,7],[8,12],[11,11]],[[9,10],[8,8],[10,8],[7,12],[11,10]]);
  let yielded=false;setTimeout(()=>{yielded=true;},0);await createEngine().search({grid:quiet.grid,piece:quiet.turn,difficulty:'sharp',budgetMs:60,useBook:false});assert(yielded,'file:// fallback yields a real event-loop task before expensive search');
  for(const size of [9,15,19])for(let seed=1;seed<=4;seed++){
    let game=require('../engine.js').createGame(size),rng=seed;
    for(let move=0;move<24;move++){
      let next=null;for(let attempt=0;attempt<size*size;attempt++){rng=(Math.imul(rng,1664525)+1013904223)>>>0;const index=rng%(size*size);next=require('../engine.js').play(game,Math.floor(index/size),index%size);if(next&&!next.gameOver)break;next=null;}if(!next)break;game=next;
    }
    const result=await createEngine().search({grid:game.grid,piece:game.turn,difficulty:'sharp',budgetMs:50,useBook:false});
    assert(result&&result.move&&game.grid[result.move.r][result.move.c]===0);
    if(result.forcedLine)assert(verifyForcedLine(game.grid,game.turn,result.forcedLine),'Speculative placements and rollbacks must preserve exact threat windows');
  }
  console.log('Gomoku tactics: '+cases.length+' fixed positions, full forcing-line reply verification, forged/counter-win certificates, 19x19 defense, cancellation and real-task fallback yield passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
