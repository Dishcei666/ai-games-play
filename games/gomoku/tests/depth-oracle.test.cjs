'use strict';
const assert=require('node:assert/strict');
const {solveDepth}=require('../benchmarks/depth-oracle.cjs');
const {cases,verifyImmutable}=require('../benchmarks/deep-forcing-20261103.cjs');
const {makeGame}=require('../benchmarks/forcing-20261102.cjs');
for(const item of require('../benchmarks/controlled-forcing-20261103.cjs').cases){
  const game=item.createGame(),answer=solveDepth(game.grid,game.turn,{rule:game.rule,maxNodes:5000000});
  assert.equal(answer.minAttackDepth,6);assert(verifyImmutable(game,game.turn,answer.proof));
  if(item.id.startsWith('controlled-race-')){
    const short=solveDepth(game.grid,game.turn,{model:'all',maxDepth:2,maxNodes:5000000});
    assert.equal(short.status,'refuted');
  }
  if(item.id.startsWith('controlled-locked-')){
    const full=solveDepth(game.grid,game.turn,{model:'all',maxDepth:6,maxNodes:50000000,timeMs:15000});
    assert.equal(full.minAttackDepth,6);assert.equal(full.shorterAlternative,false);
    assert(verifyImmutable(game,game.turn,full.proof));
  }
}
for(let i=0;i<cases.length;i++){
  const game=cases[i].createGame(),before=JSON.stringify(game);
  const answer=solveDepth(game.grid,game.turn,{maxNodes:5000000});
  assert.equal(answer.status,'proved');
  assert.equal(answer.minAttackDepth,[6,6,6,1,2][i]);
  if(i===0){
    const shorter=solveDepth(game.grid,game.turn,{model:'all',maxDepth:2,maxNodes:5000000});
    assert.equal(shorter.minAttackDepth,2);assert(verifyImmutable(game,game.turn,shorter.proof));
  }
  assert(verifyImmutable(game,game.turn,answer.proof));
  assert.equal(solveDepth(game.grid,game.turn,{maxNodes:1}).status,'unknown');
  assert.equal(solveDepth(game.grid,game.turn,{timeMs:0}).reason,'deadline');
  assert.equal(JSON.stringify(game),before);
}
const quiet=makeGame({size:9,shape:[[4,2],[4,5],[2,4],[5,4]]});
const one=solveDepth(quiet.grid,1,{model:'all',maxDepth:1,maxNodes:1000000});
assert.equal(one.status,'refuted');
const two=solveDepth(quiet.grid,1,{model:'all',maxDepth:2,maxNodes:5000000});
assert.equal(two.status,'proved');assert.equal(two.minAttackDepth,2);
assert(verifyImmutable(quiet,1,two.proof));
const counter=makeGame({size:13,shape:[[6,3],[6,4],[6,5]],other:[[2,9],[3,9],[4,9],[5,9]]});
assert.equal(solveDepth(counter.grid,1,{maxDepth:4,maxNodes:1000000}).status,'refuted');
console.log('Depth oracle: VCF minima 6/6/6/1/2, all-move quiet minimum 2, counter-win refutation, independent full defense verification and honest limits.');
