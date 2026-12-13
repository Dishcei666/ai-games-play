'use strict';

const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const {seededOpening, position, VALUE} = require('../benchmarks/suite.cjs');
const {auditMaterial} = require('../benchmarks/material-exchange.cjs');

function replay(game, line) {
  return line.reduce((before, step) => {
    const next = E.applyMove(before,step.from,step.to);
    assert(next);
    const actual = next.moves.at(-1);
    assert.equal(actual.check,step.check);
    assert.equal(actual.captured,step.captured);
    if (E.isInCheck(before.board,before.turn)) assert(!E.isInCheck(next.board,before.turn));
    return next;
  },game);
}

function exhaustive(game, side, left) {
  if (game.status === 'ended') return game.winner === null ? 0 : game.winner === side ? 1000000 : -1000000;
  if (!left) {
    let balance = 0;
    for (const piece of game.board.filter(Boolean)) balance += VALUE[piece[1]] * (E.pieceSide(piece) === side ? 1 : -1);
    return balance;
  }
  const values = E.getLegalMoves(game.board,game.turn).map(move => exhaustive(E.applyMove(game,move.from,move.to),side,left-1));
  return game.turn === side ? Math.max(...values) : Math.min(...values);
}

for (const fixture of [
  {seed:112, openingPlies:29, moves:[[39,66],[39,75]], scores:[[100,250],[320,100]]},
  {seed:1091, openingPlies:47, moves:[[71,67],[18,63]], scores:[[200,550],[420,390]]}
]) {
  const game = seededOpening(fixture.seed,fixture.openingPlies);
  const before = JSON.stringify(game);
  for (const [index,[from,to]] of fixture.moves.entries()) {
    const root = {from,to};
    const short = auditMaterial(game,root,{plies:3});
    const deep = auditMaterial(game,root,{plies:5});
    assert.equal(short.status,'complete');
    assert.equal(deep.status,'complete');
    assert.deepEqual([short.score,deep.score],fixture.scores[index]);
    assert.equal(short.score,exhaustive(E.applyMove(game,from,to),game.turn,2));
    assert.equal(deep.score,exhaustive(replay(game,deep.line),game.turn,0));
    if (fixture.seed === 1091 && index === 0) {
      const [attack,counter,evasion] = deep.line;
      assert(attack.check && attack.captured === 'rE');
      assert(counter.check && counter.captured === null);
      assert(evasion && !evasion.check && evasion.captured === null);
    }
  }
  const limited = auditMaterial(game,{from:fixture.moves[0][0],to:fixture.moves[0][1]},{maxNodes:1});
  assert.equal(limited.status,'unknown');
  assert.equal(limited.reason,'node-limit');
  assert.equal(limited.score,undefined);
  assert.equal(limited.line,undefined);
  assert.equal(JSON.stringify(game),before);
}

const mate = position([[4,'bK'],[84,'rK'],[9,'rR'],[24,'rH'],[20,'rH']]);
const winning = E.getLegalMoves(mate.board,mate.turn).find(({from,to}) => E.applyMove(mate,from,to)?.reason === 'checkmate');
const settled = auditMaterial(mate,winning,{plies:5});
assert.equal(settled.score,1000000);
assert.deepEqual(settled.leaf.terminal,{winner:'red',reason:'checkmate'});
assert.equal(settled.line.length,1);
assert.equal(auditMaterial(mate,winning,{plies:7}).score,1000000);
assert.throws(()=>auditMaterial(mate,winning,{plies:8}),RangeError);
assert.equal(auditMaterial(mate,{from:0,to:1}).status,'illegal');
console.log('Xiangqi material audit: exhaustive 3-ply agreement, 5-ply score reversals, legal countercheck and evasion, terminal scoring, and node-limited unknown passed.');
