'use strict';

const E = require('../js/engine.js');

// F 是正确标旗，W 是错旗，X 是爆雷，0 是已翻空白。
const { rows, cols, mines } = E.PRESETS.easy;
const tokens = Object.freeze([
  '1101F1000',
  'F10111011',
  '11000001F',
  '000000011',
  '000000000',
  '232211000',
  'FFF2F2100',
  'W4222F111',
  'X1001111F'
].join('').split(''));

const at = (row, col) => (row - 1) * cols + col - 1;
const wrongFlag = at(8, 1), explodedMine = at(9, 1), chordClue = at(9, 2);
const isClue = token => /^[0-8]$/.test(token);
const adjacent = (left, right) => left !== right &&
  Math.abs(Math.floor(left / cols) - Math.floor(right / cols)) <= 1 &&
  Math.abs(left % cols - right % cols) <= 1;

function makeEndgameSave() {
  const board = tokens.map(token => Number(token === 'F' || token === 'X'));
  const counts = board.map((_, index) => board.reduce((sum, mine, other) => sum + (adjacent(index, other) ? mine : 0), 0));
  // 从照片只能复原雷区和格子状态。以 R5C5 作合成首击，然后实际调用引擎翻格和插旗。
  const firstIndex = at(5, 5);
  let state = E.reveal({ ...E.createGame({ rows, cols, mines, seed: 20261103 }),
    board, counts, firstIndex, status: 'playing' }, firstIndex);
  tokens.forEach((token, index) => {
    if (isClue(token)) state = E.reveal(state, index);
    if (token === 'F') state = E.toggleFlag(state, index);
  });
  return {
    version: 1, state,
    meta: {
      id: 'screenshot-endgame-20261103', difficulty: 'easy', elapsed: 21000,
      paused: false, assisted: false, generationMode: 'normal', generationStatus: 'normal'
    },
    settings: {
      difficulty: 'easy', custom: { rows: 16, cols: 16, mines: 40 },
      clickMode: 'reveal', cellSize: 44, generationMode: 'normal'
    }
  };
}

module.exports = Object.freeze({ tokens, at, adjacent, isClue, wrongFlag, explodedMine, chordClue, makeEndgameSave });
