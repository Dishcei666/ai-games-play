'use strict';

const assert = require('node:assert/strict');
const { partial } = require('./holdout-20261101.cjs');
const { createFlagOracle, publicWorlds, key } = require('./flag-horizon-8102.cjs');

const profiles = {
  worker: { timeLimitMs: 900, maxDepth: 3, beliefSamples: 4, nodeLimit: 120000 },
  fallback: { timeLimitMs: 120, maxDepth: 2, beliefSamples: 2, nodeLimit: 3000 }
};

// Frozen before running the current or previous AI on these positions. The
// constructed endgames have legal inventories and placements, with a missing
// early ledger. They are independent of the 8102 replays and not match results.
const cases = [
  {
    id: 'camp-bomb-defense', turn: 'red', moves: 40, safe: ['r10c04>r11c04'],
    pieces: [
      ['red', 'flag', 'r12c04'], ['red', 'bomb', 'r10c04'], ['red', 'engineer', 'r08c05'],
      ['blue', 'flag', 'r01c04', false], ['blue', 'commander', 'r11c04'],
      ['blue', 'regiment', 'r04c01', false], ['blue', 'battalion', 'r05c03', false]
    ]
  },
  {
    id: 'rail-flag-counterattack', turn: 'red', moves: 34, safe: ['r06c03>r02c04'],
    continuation: ['r06c03>r02c04', 'r10c04>r11c04', 'r02c04>r01c04'],
    pieces: [
      ['red', 'flag', 'r12c04'], ['red', 'engineer', 'r06c03'],
      ['blue', 'flag', 'r01c04', false], ['blue', 'commander', 'r10c04'],
      ['blue', 'regiment', 'r04c01', false], ['blue', 'battalion', 'r05c03', false]
    ]
  },
  {
    id: 'no-blue-flag-rescue', turn: 'blue', moves: 4, safe: [],
    pieces: [
      ['blue', 'flag', 'r01c02'], ['blue', 'battalion', 'r04c02'],
      ['red', 'flag', 'r12c02', false], ['red', 'commander', 'r01c03'],
      ['red', 'division', 'r09c05', false], ['red', 'company', 'r08c03', false]
    ]
  },
  {
    id: 'either-headquarters-ambiguous', turn: 'red', moves: 34, safe: [],
    safeUnion: ['r06c03>r02c02', 'r06c03>r02c04'],
    pieces: [
      ['red', 'flag', 'r12c04'], ['red', 'engineer', 'r06c03'],
      ['blue', 'flag', 'r01c02', false], ['blue', 'mine', 'r01c04', false],
      ['blue', 'commander', 'r10c04'], ['blue', 'regiment', 'r04c01']
    ]
  }
];

function createGame(spec) {
  const state = partial(spec.pieces);
  state.turn = state.aiSide = spec.turn;
  state.humanSide = state.viewerSide = spec.turn === 'red' ? 'blue' : 'red';
  state.captures = { red: [], blue: [] };
  for (const piece of state.pieces) {
    if (!piece.alive) state.captures[piece.side].push(piece.id);
  }
  return state;
}

// This projection is separate from JunqiAI.createRequest. In particular it
// does not preserve a hidden piece's true template id, rank or label.
function publicPosition(state) {
  const { mode, difficulty, turn, noCapturePlies, moveCount } = state;
  const pieces = state.pieces.map(({ id, side, kind, rank, position, alive, revealed }) => {
    if (side === turn || revealed) return { id, side, kind, rank, position, alive, revealed };
    return { id: `unknown:${side}:${position}`, side, kind: 'unknown', rank: 0, position, alive, revealed };
  });
  return { mode, difficulty, turn, noCapturePlies, moveCount, pieces, result: null,
    captures: { red: [], blue: [] }, publicEvents: [], publicHistoryComplete: false };
}

function qualifyRules(context, spec) {
  const game = createGame(spec), rules = context.JunqiRules;
  assert.equal(rules.checkVictory(structuredClone(game)), null, spec.id);
  const worlds = publicWorlds(context, publicPosition(game));
  assert.equal(worlds.length, 2, spec.id);
  const oracle = createFlagOracle(context);
  const audited = worlds.map(world => oracle.audit(world));
  const legal = audited[0].moves.map(key).sort();
  assert.equal(legal.length, spec.moves, spec.id);
  for (const audit of audited) assert.deepEqual(audit.moves.map(key).sort(), legal);
  const safe = audited[0].safe.filter(move => audited.every(audit => audit.safe.includes(move))).sort();
  const safeUnion = [...new Set(audited.flatMap(audit => audit.safe))].sort();
  assert.deepEqual(safe, spec.safe, spec.id);
  assert.deepEqual(safeUnion, spec.safeUnion || spec.safe, spec.id);
  if (spec.continuation) {
    for (const world of worlds) {
      const next = structuredClone(world);
      let side = spec.turn;
      for (const edge of spec.continuation) {
        const move = rules.moves(next, side).find(candidate => key(candidate) === edge);
        assert(move, `${spec.id}: ${edge}`);
        rules.apply(next, move);
        side = side === 'red' ? 'blue' : 'red';
      }
      assert.equal(next.result?.winner, spec.turn, spec.id);
    }
  }
  return { game, legal, safe, safeUnion, worlds: worlds.length };
}

module.exports = { cases, profiles, qualifyRules };
