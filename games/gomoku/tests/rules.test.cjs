'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js');
const moves = [[0,0],[1,0],[0,1],[1,1],[0,2],[1,2],[0,3],[1,3],[0,4]];
for (const size of E.SIZES) {
  let game = E.createGame(size);
  const initial = JSON.stringify(game);
  const first = E.play(game,0,0);
  assert.equal(JSON.stringify(game),initial,'play must not mutate the previous board');
  assert.equal(first.turn,2);assert.equal(E.play(first,0,0),null);assert.equal(E.play(first,0,1,1),null);
  assert.equal(E.play(first,-1,0),null);assert.equal(E.play(first,size,0),null);
  for (const [r,c] of moves) game = E.play(game,r,c);
  assert.equal(game.winner,1);assert.equal(game.gameOver,true);assert.equal(game.winningCells.length,5);
  assert.equal(E.play(game,2,0),null);
  const restored=E.deserializeState(E.serializeState(game,{mode:'local',playerSide:'white',difficulty:'sharp',elapsed:138,round:4,openingIndex:6}));
  assert.deepEqual(restored.game,game);assert.equal(restored.meta.elapsed,138);
  const undone=E.undo(game,2);assert.equal(undone.history.length,7);assert.equal(undone.gameOver,false);assert.equal(undone.turn,2);
  assert.equal(E.undo(game,0),null);assert.equal(E.undo(game,10),null);
  for(const mutate of [d=>d.moves.push({r:2,c:0,piece:2}),d=>d.moves[1].piece=1,d=>d.moves[1].r=0,d=>d.moves[2].no=90,d=>d.size=11,d=>d.version=2,d=>d.ruleVersion='other',d=>d.elapsed=-1,d=>d.elapsed=1.5,d=>d.mode='invalid',d=>d.round=0]) {
    const data=JSON.parse(E.serializeState(game));mutate(data);assert.throws(()=>E.deserializeState(JSON.stringify(data)));
  }
  assert.throws(()=>E.serializeState({...game,turn:2}));
  const forged=game.grid.map(row=>row.slice());forged[2][2]=2;assert.throws(()=>E.serializeState({...game,grid:forged}));
}
for(const [dr,dc] of [[0,1],[1,0],[1,1],[1,-1]]){
  const grid=E.createGame(9).grid;
  for(let i=0;i<6;i++)grid[dr*i+1][dc*i+(dc<0?7:1)]=2;
  assert.equal(E.winningLine(grid,dr*2+1,dc*2+(dc<0?7:1),2).length,6,'freestyle overline wins in all directions');
}
assert.throws(()=>E.deserializeState('x'.repeat(100001)));
console.log('Gomoku rules passed: 4 sizes, immutable legal moves, five/overline, undo, replay-validated saves, settings/time validation, malformed and post-win ledger rejection.');
