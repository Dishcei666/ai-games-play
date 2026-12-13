'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js');
const empty = () => E.createGame(15).grid;
const put = (grid, stones, piece = 1) => stones.forEach(([r, c]) => { grid[r][c] = piece; });
const transformed = ([r, c], symmetry) => {
  let y = r - 7, x = c - 7;
  if (symmetry >= 4) x = -x;
  for (let k = 0; k < symmetry % 4; k++) [y, x] = [x, -y];
  return [y + 7, x + 7];
};
const cross = [[7, 6], [7, 8], [6, 7], [8, 7]];
const cases = [
  { name: 'crossing true threes', stones: cross, code: 'double-three' },
  { name: 'crossing fours', stones: [[7, 4], [7, 5], [7, 6], [4, 7], [5, 7], [6, 7]], code: 'double-four' },
  { name: 'two different fours on the same line', stones: [[7, 3], [7, 5], [7, 6], [7, 9]], code: 'double-four' },
  { name: 'open four has two winning ends but is only one four', stones: [[7, 5], [7, 6], [7, 8]], code: null },
  { name: 'false three: either extension creates a double four', stones: [...cross, [4, 5], [5, 5], [6, 5], [4, 9], [5, 9], [6, 9]], code: null },
  { name: 'recursive false three: either extension creates a forbidden double three', stones: [...cross, [6, 5], [8, 5], [6, 4], [8, 6], [6, 9], [8, 9], [6, 10], [8, 8]], code: null },
  { name: 'false three: both extensions also make an exact five elsewhere', stones: [...cross, [3, 5], [4, 5], [5, 5], [6, 5], [3, 9], [4, 9], [5, 9], [6, 9]], code: null },
  { name: 'false open four: finishing one end would be an overline', stones: [...cross, [7, 3], [7, 11]], code: null },
  { name: 'black overline', stones: [[7, 2], [7, 3], [7, 4], [7, 5], [7, 6]], code: 'overline' }
];
for (const fixture of cases) for (let symmetry = 0; symmetry < 8; symmetry++) {
  const grid = empty(); put(grid, fixture.stones.map(p => transformed(p, symmetry)));
  const frozen = JSON.stringify(grid), result = E.analyzeMove(grid, 7, 7, 1, 'renju');
  assert.equal(result.code, fixture.code, `${fixture.name}, symmetry ${symmetry}`);
  assert.equal(result.legal, fixture.code === null, fixture.name);
  assert.equal(E.isLegalMove(grid, 7, 7, 1, 'renju'), result.legal);
  assert.equal(JSON.stringify(grid), frozen, 'hypothetical branches must roll back');
  assert.equal(E.analyzeMove(grid, 7, 7, 1, 'freestyle').legal, true, 'toggle off restores freestyle');
  const white = grid.map(row => row.map(p => p === 1 ? 2 : p));
  assert.equal(E.analyzeMove(white, 7, 7, 2, 'renju').legal, true, 'white is never forbidden');
}

// Check the recursive counterexample's children explicitly, rather than only
// accepting a top-level legal result which could hide a broken recognizer.
{
  const grid = empty(); put(grid, cases[5].stones); grid[7][7] = 1;
  assert.equal(E.analyzeMove(grid, 7, 5, 1, 'renju').code, 'double-three');
  assert.equal(E.analyzeMove(grid, 7, 9, 1, 'renju').code, 'double-three');
}
{
  const grid = empty(); put(grid, cross); grid[7][5] = 2;
  assert.equal(E.analyzeMove(grid, 7, 7, 1, 'renju').legal, true, 'blocked threes do not count');
  const edge = empty(); put(edge, [[1, 0], [1, 2], [0, 1], [2, 1]]);
  assert.equal(E.analyzeMove(edge, 1, 1, 1, 'renju').legal, true, 'the board edge is not an open endpoint');
}
for (let symmetry = 0; symmetry < 8; symmetry++) {
  for (const extra of [
    [[4, 7], [5, 7], [6, 7], [4, 4], [5, 5], [6, 6]], // two extra fours
    [[2, 7], [3, 7], [4, 7], [5, 7], [6, 7]] // simultaneous other-direction overline
  ]) {
    const grid = empty(); put(grid, [[7, 3], [7, 4], [7, 5], [7, 6], ...extra].map(p => transformed(p, symmetry)));
    const result = E.analyzeMove(grid, 7, 7, 1, 'renju');
    assert.equal(result.legal, true, 'RIF 9.2 exact five takes priority');
    assert.equal(result.winningCells.length, 5);
    grid[7][7] = 1; assert.equal(E.winningLine(grid, 7, 7, 1, 'renju').length, 5);
  }
}
{
  const white = empty(); put(white, cases[8].stones, 2);
  assert.equal(E.analyzeMove(white, 7, 7, 2, 'renju').winningCells.length, 6, 'white overline wins');
  const black = empty(); put(black, cases[8].stones); black[7][7] = 1;
  assert.equal(E.winningLine(black, 7, 7, 1, 'renju'), null, 'black overline alone never wins');
  assert.equal(E.winningLine(black, 7, 7, 1).length, 6, 'legacy default is freestyle');
}
let renju = E.createGame(15, 'renju');
const setup = [[7, 6], [0, 0], [7, 8], [0, 2], [6, 7], [0, 4], [8, 7], [0, 6]];
for (const [r, c] of setup) renju = E.play(renju, r, c);
assert.equal(E.play(renju, 7, 7), null, 'forbidden user move is rejected without losing a turn');
assert.equal(renju.turn, 1); assert.equal(renju.history.length, 8);
assert.equal(E.analyzeMove(renju.grid, -1, 0, 1, 'renju').code, 'out-of-bounds');
assert.equal(E.analyzeMove(renju.grid, 0, 0, 1, 'renju').code, 'occupied');
assert.equal(E.analyzeMove(renju.grid, 1, 1, 3, 'renju').code, 'invalid-piece');
const stored = E.serializeState(renju, { mode: 'ai', difficulty: 'sharp', playerTimeRemainingMs: 12345 });
assert.deepEqual(E.deserializeState(stored).game, renju);
assert.equal(E.deserializeState(stored).meta.playerTimeRemainingMs, 12345);
assert.equal(E.undo(renju, 2).rule, 'renju'); assert.equal(E.undo(renju, 2).endReason, null);
assert.equal(E.replay(15, renju.history, 'renju').rule, 'renju');
for (const mutate of [
  d => d.rule = 'other', d => d.ruleVersion = 'freestyle-v1', d => delete d.rule,
  d => d.moves.push({ r: 7, c: 7, piece: 1, no: 9 }),
  d => d.playerTimeRemainingMs = -1, d => d.playerTimeRemainingMs = 15001,
  d => d.playerTimeRemainingMs = 1.5, d => d.playerTimeRemainingMs = '10', d => d.playerTimeRemainingMs = null,
  d => d.endReason = 'fabricated'
]) { const d = JSON.parse(stored); mutate(d); assert.throws(() => E.deserializeState(JSON.stringify(d))); }
{
  const legacy = JSON.parse(E.serializeState(E.createGame()));
  delete legacy.rule; delete legacy.endReason; delete legacy.playerTimeRemainingMs; delete legacy.playerClockVersion; delete legacy.playerTimeouts;
  const restored = E.deserializeState(JSON.stringify(legacy));
  assert.equal(restored.game.rule, 'freestyle'); assert.equal(restored.game.endReason, null);
  assert.equal(restored.meta.playerTimeRemainingMs, 15000);
}
for (const playerSide of ['black', 'white']) {
  let game = E.createGame(15, 'renju'); const player = playerSide === 'black' ? 1 : 2;
  if (player === 2) game = E.play(game, 7, 7);
  const before = JSON.stringify(game), ended = E.forfeit(game, player, 'timeout');
  assert.equal(JSON.stringify(game), before);
  assert.equal(ended.winner, 3 - player); assert.equal(ended.endReason, 'timeout');
  assert.equal(ended.gameOver, true); assert.equal(E.play(ended, 6, 6), null);
  assert.equal(E.forfeit(ended, player), null); assert.equal(E.forfeit(game, 3 - player), null);
  const meta = { mode: 'ai', difficulty: 'sharp', playerSide, playerTimeRemainingMs: 0, playerTimeouts: 2 };
  const text = E.serializeState(ended, meta);
  assert.deepEqual(E.deserializeState(text).game, ended);
  for (const mutate of [d => d.mode = 'local', d => d.difficulty = 'standard', d => d.playerSide = playerSide === 'black' ? 'white' : 'black', d => d.playerTimeRemainingMs = 1, d => delete d.playerTimeRemainingMs]) {
    const d = JSON.parse(text); mutate(d); assert.throws(() => E.deserializeState(JSON.stringify(d)));
  }
  assert.throws(() => E.serializeState(ended, { ...meta, difficulty: 'standard' }));
  if (game.history.length) { const undone = E.undo(ended); assert.equal(undone.gameOver, false); assert.equal(undone.endReason, null); }
}
assert.throws(() => E.createGame(15, 'other'));
assert.throws(() => E.serializeState({ ...renju, rule: 'freestyle', winner: 2 }));
{
  // Every setup move is checked by the engine. This reachable position has
  // one empty point: playing there would give black an eight-stone overline.
  // Passing is necessary, after which white can fill it for a genuine draw.
  const indices = [19, 2, 54, 5, 6, 16, 58, 70, 46, 73, 49, 78, 51, 29, 74, 62, 42, 25, 75, 23, 72, 27, 20, 34, 12, 60, 43, 55, 53, 63, 80, 67, 7, 28, 31, 26, 30, 66, 79, 61, 45, 59, 9, 47, 44, 22, 41, 0, 8, 48, 18, 21, 65, 11, 13, 50, 10, 35, 38, 68, 64, 36, 71, 52, 24, 14, 37, 15, 33, 76, 77, 56, 39, 17, 69, 57, 1, 32, 4, 3];
  let game = E.createGame(9, 'renju');
  for (const index of indices) {
    const next = E.play(game, Math.floor(index / 9), index % 9);
    assert(next, `reachable setup move ${game.history.length + 1}`); game = next;
  }
  assert.equal(game.gameOver, false); assert.equal(game.turn, 1);
  assert.equal(E.hasLegalMove(game), false); assert.equal(game.grid[4][4], 0);
  assert.equal(E.analyzeMove(game.grid, 4, 4, 1, 'renju').code, 'overline');
  const before = JSON.stringify(game), passed = E.pass(game);
  assert.equal(JSON.stringify(game), before, 'pass is immutable');
  assert.equal(passed.turn, 2); assert.equal(passed.gameOver, false); assert.equal(passed.endReason, null);
  assert.deepEqual(passed.history.at(-1), { pass: true, piece: 1, no: 81 });
  assert.deepEqual(passed.lastMove, game.lastMove); assert.deepEqual(passed.grid, game.grid);
  assert.equal(E.hasLegalMove(passed), true); assert.equal(E.pass(passed), null);
  assert.deepEqual(E.replay(9, passed.history, 'renju'), passed);
  assert.deepEqual(E.deserializeState(E.serializeState(passed)).game, passed);
  assert.deepEqual(E.undo(passed), game);
  const full = E.play(passed, 4, 4);
  assert.equal(full.history.length, 82, 'a pass is a turn, not a placed stone');
  assert.equal(full.winner, 0); assert.equal(full.gameOver, true);
  assert.equal(E.hasLegalMove(full), false); assert.equal(E.pass(full), null);
  assert.deepEqual(E.deserializeState(E.serializeState(full)).game, full);
  assert.deepEqual(E.undo(full, 2), game);
  for (const mutate of [
    move => move.piece = 2, move => move.pass = false, move => delete move.no,
    move => move.r = 4, move => move.c = 4, move => move.no = 80
  ]) {
    const moves = passed.history.map(move => ({ ...move })); mutate(moves.at(-1));
    assert.throws(() => E.replay(9, moves, 'renju'), 'forged pass ledger rejected');
  }
  assert.equal(E.pass(E.createGame(9, 'renju')), null, 'no voluntary pass when a legal move exists');
  assert.equal(E.pass(E.createGame(9)), null, 'no freestyle pass');
  assert.throws(() => E.replay(9, [{ pass: true, piece: 1, no: 1 }], 'renju'));
  assert.throws(() => E.replay(9, [{ pass: true, piece: 1, no: 1 }], 'freestyle'));
}
console.log('Gomoku forbidden rules passed: 8 symmetries, true/recursive false threes, same-line double fours, open-four deduplication, overlines, exact-five priority, white exemption, legal play/undo, legacy/new saves, replay validation, sharp-player timeout integrity and necessary black-pass/full-board adjudication.');
