'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'), P=require('../puzzles.js');
assert.equal(P.list.length,24);
const ids=new Set();
for(const puzzle of P.list){
  assert.ok(!ids.has(puzzle.id));ids.add(puzzle.id);
  const initial=P.makeGame(E,puzzle), original=JSON.stringify(initial);
  assert.equal(P.evaluate(E,puzzle,initial),false,puzzle.id+' must not start solved');
  assert.deepEqual(E.restore(E.serialize(initial)),initial,puzzle.id+' valid initial position');
  const solutions=P.solutions(E,puzzle);
  assert(solutions.length>0,puzzle.id+' has a legal accepted first move');
  for(const line of puzzle.lines){
    let game=initial;
    for(const move of line.moves){const result=move===null?E.pass(game):E.play(game,move);assert(result.ok,puzzle.id+' every authored reply is legal');game=result.game;}
    assert(P.evaluate(E,puzzle,game),puzzle.id+' a leaf must satisfy the actual goal');
  }
  assert.equal(JSON.stringify(initial),original,puzzle.id+' leaves input untouched');
  assert.equal(puzzle.proofScope,'authored-variations-and-stated-goal');
  assert.equal(puzzle.hints.length,3);assert(puzzle.source&&puzzle.license);
}
for(const chapter of P.chapters)assert.equal(P.list.filter(p=>p.chapter===chapter.id).length,6);
for(const id of ['one-liberty','edge','corner','chain','escape','connect'])assert(ids.has(id),'Old progress IDs survive');
assert(P.list.some(p=>p.lines.some(line=>line.moves.length>=5)));
assert(P.list.some(p=>p.lines.some(line=>line.grade==='valid')));
assert(P.list.some(p=>p.size===13));assert(P.list.some(p=>p.turn===2));
console.log('Go puzzles: 24 original authored exercises, four chapters, actual legal multi-hand goals, equivalent solutions, white/13-line boards and preserved legacy IDs passed.');
