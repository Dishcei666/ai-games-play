'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js');
const {cases,searchPositions,solveExact,immediateWins,SPECS}=require('../benchmarks/strength-20261102.cjs');
const key=move=>`${move.r},${move.c}`;

// A second, intentionally simple oracle applies complete immutable game states.
// It never calls production AI or the optimized oracle's in-place recursion.
function reference(game){
  const memo=new Map();
  function score(state){
    if(state.gameOver)return state.winner===0?0:state.winner===state.turn?1:-1;
    const fingerprint=state.turn+'|'+state.grid.flat().join('');
    if(memo.has(fingerprint))return memo.get(fingerprint);
    const children=[];
    for(let r=0;r<state.size;r++)for(let c=0;c<state.size;c++){
      const next=E.play(state,r,c);if(next)children.push(next);
    }
    if(!children.length){const next=E.pass(state);assert(next,'Only a forced black Renju pass can omit placements');children.push(next);}
    const result=Math.max(...children.map(next=>next.gameOver?(next.winner===0?0:next.winner===state.turn?1:-1):-score(next)));
    memo.set(fingerprint,result);return result;
  }
  const scores=[];
  for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++){
    const next=E.play(game,r,c);if(!next)continue;
    scores.push({r,c,score:next.gameOver?(next.winner===0?0:next.winner===game.turn?1:-1):-score(next)});
  }
  const best=scores.length?Math.max(...scores.map(move=>move.score)):-score(E.pass(game));
  return JSON.parse(JSON.stringify({score:best,scores,optimalMoves:scores.filter(move=>move.score===best).map(({r,c})=>({r,c}))}));
}

assert.equal(cases.length,6);
const rows=[];
for(let index=0;index<cases.length;index++){
  const item=cases[index],game=item.createGame(),before=JSON.stringify(game),answer=solveExact(game);
  assert(item.validate(game),item.id+' must have a fully legal alternating history');
  assert.deepEqual(E.replay(game.size,game.history,game.rule).grid,game.grid);
  assert.equal(game.grid.flat().filter(p=>!p).length,SPECS[index].holes);
  assert.equal(immediateWins(game).length,0,item.id+' excludes one-move wins');
  assert.equal(immediateWins(game,3-game.turn).length,0,item.id+' excludes one-move forced blocks');
  const legal=[];
  for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++)if(E.play(game,r,c))legal.push({r,c});
  assert.deepEqual(answer.scores.map(key),legal.map(key),item.id+' grades every legal root placement');
  assert(answer.optimalMoves.length>0&&answer.optimalMoves.length<legal.length,item.id+' must discriminate WDL outcomes');
  for(const move of answer.scores)assert.equal(item.accept(game,{move}),move.score===answer.score,item.id+' accepts exactly the full optimal set');
  assert.equal(item.accept(game,{move:{r:-1,c:-1}}),false);
  assert.equal(JSON.stringify(game),before,item.id+' oracle must not mutate its game');
  answer.optimalMoves.length=0;
  assert(solveExact(game).optimalMoves.length,'Callers cannot corrupt cached oracle answers');

  // Cross-check every root score in the original eight-/nine-hole endgame
  // against a separate complete game-state tree, without candidate pruning.
  const exact=solveExact(game),independent=reference(game);
  assert.deepEqual({score:exact.score,scores:exact.scores,optimalMoves:exact.optimalMoves},independent,item.id+' oracle agrees with full immutable rule-tree search');
  const result=solveExact(game);rows.push(`${item.id}: WDL ${result.score}, ${result.optimalMoves.length}/${result.scores.length} optimal`);
}
assert.throws(()=>solveExact(E.createGame()),/<=10/);
assert.equal(searchPositions.length,4);
for(const sample of searchPositions){
  const game=sample.createGame();assert(!game.gameOver&&game.history.length===8);
  assert.deepEqual(E.replay(game.size,game.history,game.rule).grid,game.grid);
  assert.equal(immediateWins(game).length,0);assert.equal(immediateWins(game,3-game.turn).length,0);
}
console.log('Frozen strength endgames: legal histories, full optimal WDL sets, independent full rule-tree agreement, isolation and quiet search samples passed.');
console.log(rows.join('\n'));
