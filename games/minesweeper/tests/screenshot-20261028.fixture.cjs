'use strict';

// Board transcription using 1-based rows/columns.
// # covered safe cell; M mine shown after defeat; F correctly flagged mine;
// X exploded mine; . revealed blank; 1–8 revealed number.
const tokens = Object.freeze([
  '# M # # # # M 1 . . . 1 F 1 . .',
  'M # M # # # # 1 . . . 1 1 1 . .',
  '# # # # # # # 1 1 . . . . . . .',
  '# # M # # # # M 1 . . 1 1 1 . .',
  '# # # # M 2 1 1 1 . . 1 F 1 . .',
  '# # # # M 3 . . . . . 1 1 1 . .',
  '# # M # M 2 . . . . 1 1 1 . . .',
  '# # # # # 1 . . 1 1 2 F 2 1 2 1',
  '# # # # # 1 . 1 2 F # # # M # M',
  '# M # # M 1 . 1 F 4 X # # # # M',
  '# # # # 1 1 . 1 1 3 F # # # # #',
  '# M # # 1 . . . . 1 1 2 M M # #',
  '# # # M 3 1 . . . . . 2 # # M #',
  'M M M M M 2 1 1 . . . 1 M # # #',
  '# # # # # # M 2 1 . . 2 # M M #',
  '# M # M # # # M 1 . . 1 M # # #'
].map(row => Object.freeze(row.split(' '))));

function makeSave() {
  const rows = 16, cols = 16, flat = tokens.flat();
  const board = flat.map(token => ['M', 'F', 'X'].includes(token) ? 1 : 0);
  // Independently count geometric neighbors, without the production engine helper.
  const counts = board.map((_, index) => {
    const row = Math.floor(index / cols), col = index % cols;
    let total = 0;
    for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
      for (let c = Math.max(0, col - 1); c <= Math.min(cols - 1, col + 1); c++) {
        if (r !== row || c !== col) total += board[r * cols + c];
      }
    }
    return total;
  });
  // This is a synthetic screenshot reconstruction, not the original saved game.
  // The picture cannot recover its seed, actual first click, or operation history.
  // r1c10 is a revealed zero with a mine-free first-click neighborhood.
  const state = {
    version: 1, rows, cols, mineCount: 40, seed: 20261028,
    board, counts,
    revealed: flat.map(token => token === '.' || /^[1-8]$/.test(token) || token === 'X'),
    flags: flat.map(token => token === 'F'),
    status: 'lost', firstIndex: 9, exploded: flat.indexOf('X'), moves: 16
  };
  return {
    version: 1, state,
    meta: {
      id: 'screenshot-reconstruction-20261028', difficulty: 'medium', elapsed: 19000,
      paused: false, assisted: false, generationMode: 'normal', generationStatus: 'normal'
    },
    settings: {
      difficulty: 'medium', custom: { rows: 16, cols: 16, mines: 40 },
      clickMode: 'reveal', cellSize: 44, generationMode: 'normal'
    }
  };
}

module.exports = Object.freeze({ tokens, makeSave });
