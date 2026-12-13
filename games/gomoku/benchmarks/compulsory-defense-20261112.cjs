'use strict';

const E = require('../engine.js');

// Legal seeded middlegames found in a rule-only search for preemptive blocks.
// Freeze the ledgers so later changes to opening generation cannot move a test.
// A safe point here excludes only the independent four-attack VCF model.
const fixtures = [
  {
    id: 'renju-preemptive-edge-block',
    seed: 2026111600,
    blocks: [[9, 1]],
    moves: [[7,4],[7,9],[10,4],[3,7],[4,5],[7,2],[9,8],[2,5],[2,8],[4,9],[2,10],[5,4],[10,9],[5,5],[3,10],[9,2],[10,7],[10,5],[4,4],[7,10],[6,3],[7,3]]
  },
  {
    id: 'renju-preemptive-diagonal-blocks',
    seed: 2026111612,
    blocks: [[9, 9], [8, 8]],
    moves: [[4,3],[8,6],[5,10],[2,2],[3,3],[5,9],[8,3],[6,6],[3,7],[10,10],[5,5],[3,9],[6,3],[7,3],[7,7],[3,5],[4,2],[8,7],[8,5],[7,9],[7,6],[9,10]]
  },
  {
    id: 'renju-three-counterattacks',
    seed: 2026112366,
    blocks: [],
    moves: [[5,5],[10,4],[8,3],[5,6],[8,2],[6,2],[3,5],[7,4],[9,3],[4,4],[9,8],[6,8],[3,9],[7,7],[2,9],[2,2],[2,8],[2,4],[4,2],[9,6],[9,7],[2,7]]
  }
];

const cases = fixtures.map(({ id, seed, blocks, moves }) => ({
  id, seed, blocks: blocks.map(([r,c]) => ({r,c})),
  createGame: () => E.replay(13, moves.map(([r,c], i) => ({r,c,piece:i%2+1})), 'renju')
}));

module.exports = { cases };
