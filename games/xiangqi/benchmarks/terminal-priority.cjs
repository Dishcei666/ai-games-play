'use strict';

const { position, mirrored } = require('./suite.cjs');

// Three rule-constructed formations found before changing the AI. The extra
// pieces keep each position in the checking-only proof scope. Color swaps
// exercise symmetry and are not additional independent formations.
const home = [[86, 'rK'], [83, 'rE'], [87, 'rE'], [84, 'rA'], [76, 'rA'], [54, 'rP'], [56, 'rP']];
const formations = [
  { id: 'horse-blockade', pieces: [[4, 'bK'], [46, 'rR'], [39, 'rH'], [60, 'rC']], win: [39, 20] },
  { id: 'corner-horse', pieces: [[21, 'bK'], [43, 'rR'], [0, 'rH'], [9, 'rC']], win: [0, 11] },
  { id: 'rook-blockade', pieces: [[4, 'bK'], [9, 'rR'], [40, 'rH'], [27, 'rC']], win: [9, 12] }
];

const cases = formations.flatMap(({ id, pieces, win }) => ['red', 'black'].map(side => {
  const entries = pieces.concat(home);
  const [from, to] = side === 'red' ? win : win.map(index => 89 - index);
  return { id: `${id}-${side}`, move: { from, to }, createGame: () => position(side === 'red' ? entries : mirrored(entries), side) };
}));

module.exports = { cases };
