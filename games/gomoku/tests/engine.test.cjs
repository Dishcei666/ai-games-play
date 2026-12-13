const assert = require('node:assert/strict');
const { createEngine } = require('../ai.js');

const empty = n => Array.from({ length: n }, () => Array(n).fill(0));
const put = (grid, moves) => moves.forEach(([r, c, piece]) => { grid[r][c] = piece; });
const legal = (grid, move) => move && grid[move.r]?.[move.c] === 0;

async function immediateWinAndBlock() {
  const engine = createEngine();
  const win = empty(9);
  put(win, [[4, 1, 1], [4, 2, 1], [4, 3, 1], [4, 4, 1]]);
  const winResult = await engine.search({ grid: win, piece: 1, difficulty: 'standard', budgetMs: 400 });
  assert.equal(winResult.source, 'TACTIC');
  assert(legal(win, winResult.move));

  const block = empty(9);
  put(block, [[4, 0, 1], [4, 1, 2], [4, 2, 2], [4, 3, 2], [4, 4, 2]]);
  const blockResult = await engine.search({ grid: block, piece: 1, difficulty: 'standard', budgetMs: 400 });
  assert.equal(blockResult.move.r, 4);
  assert.equal(blockResult.move.c, 5);
  assert.equal(blockResult.source, 'TACTIC');
}

async function forcingTactic() {
  const engine = createEngine();
  const grid = empty(9);
  put(grid, [[4, 2, 1], [4, 3, 1], [4, 4, 1]]);
  const result = await engine.search({ grid, piece: 1, difficulty: 'standard', budgetMs: 600 });
  assert(['VCF', 'VCT', 'TACTIC'].includes(result.source));
  assert(legal(grid, result.move));
}

async function openingRotationAndCancellation() {
  const engine = createEngine();
  const first = await engine.search({ grid: empty(15), piece: 1, openingIndex: 0, difficulty: 'standard' });
  assert.equal(first.source, 'BOOK');
  assert.deepEqual(first.move, { r: 7, c: 7, name: '天元起手' });

  const centered = empty(15);
  centered[7][7] = 1;
  const variationA = await engine.search({ grid: centered, piece: 2, openingIndex: 0, difficulty: 'standard' });
  const variationB = await engine.search({ grid: centered, piece: 2, openingIndex: 1, difficulty: 'standard' });
  assert.equal(variationA.source, 'BOOK');
  assert.equal(variationB.source, 'BOOK');
  assert(legal(centered, variationA.move) && legal(centered, variationB.move));
  assert.notDeepEqual([variationA.move.r, variationA.move.c], [variationB.move.r, variationB.move.c]);

  const cancelled = await engine.search({ grid: empty(15), piece: 1, useBook: false, cancelled: () => true });
  assert.equal(cancelled, null);
}

async function fourBoardSizes() {
  const engine = createEngine();
  for (const size of [9, 13, 15, 19]) {
    const grid = empty(size);
    for (let turn = 0; turn < 8; turn++) {
      const piece = turn % 2 ? 2 : 1;
      const result = await engine.search({ grid, piece, difficulty: 'casual', openingIndex: turn, budgetMs: 120 });
      assert(result && result.move, `${size}: engine did not return a move`);
      assert(legal(grid, result.move), `${size}: engine returned an occupied cell`);
      grid[result.move.r][result.move.c] = piece;
    }
  }
}

async function counterFourRefutesVcf() {
  // Black's rush four at (4,5) forces white to block at (4,6), completing white's column-six four
  // with an immediate five at (0,6). Black's counter block (5,6) only looks like a double threat:
  // white answers with the five and wins, so no VCF/VCT may be claimed.
  const engine = createEngine();
  const grid = empty(9);
  put(grid, [[4,2,1],[4,3,1],[4,4,1],[2,3,1],[3,4,1],[4,1,2],[1,6,2],[2,6,2],[3,6,2]]);
  const result = await engine.search({ grid, piece: 1, difficulty: 'standard', budgetMs: 600 });
  assert.notEqual(result.source, 'VCF');
  assert.notEqual(result.source, 'VCT');
  assert(legal(grid, result.move));
}

async function openFourLabelsVct() {
  // An open-four double threat is a VCT, not a forced VCF line; the label must say so.
  const engine = createEngine();
  const grid = empty(9);
  put(grid, [[4,2,1],[4,3,1],[4,4,1]]);
  const result = await engine.search({ grid, piece: 1, difficulty: 'standard', budgetMs: 600 });
  assert.equal(result.source, 'VCT');
  assert(legal(grid, result.move));
}

async function endgameThresholdExport() {
  // The endgame threshold is exported so the sidebar phase label and the search phase share one formula.
  const { isEndgame } = require('../ai.js');
  for (const size of [9, 13, 15, 19]) {
    const threshold = Math.max(12, size);
    assert.equal(isEndgame(threshold + 1, size), false, `${size}x${size}: ${threshold + 1} empties must not be endgame`);
    assert.equal(isEndgame(threshold, size), true, `${size}x${size}: ${threshold} empties must be endgame`);
  }
  // Search snapshots label the phase with the very same threshold the app now reuses.
  const sparse = (size, empties) => {
    const grid = empty(size); let left = empties;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) { if (left > 0 && (r * size + c) % 12 === 0) { left--; continue; } grid[r][c] = (r + c) % 2 ? 2 : 1; }
    return grid;
  };
  const engine = createEngine();
  const endgamePhase = await engine.search({ grid: sparse(15, 15), piece: 1, difficulty: 'casual', budgetMs: 400 });
  assert.equal(endgamePhase.phase, '残局');
  const midgamePhase = await engine.search({ grid: sparse(15, 18), piece: 1, difficulty: 'casual', budgetMs: 400 });
  assert.equal(midgamePhase.phase, '中盘');
}

async function tacticalBudgetAndCancellation() {
  const grid = empty(15);
  put(grid, [[7,5,1],[7,6,1],[7,7,1]]);
  const before = JSON.stringify(grid);
  const timed = await createEngine().search({ grid, piece: 1, difficulty: 'sharp', budgetMs: 0, useBook: false });
  assert.equal(timed.source, 'SEARCH', 'the tactical pre-search must obey the same exhausted budget as minimax');
  assert.equal(timed.nodes, 0);
  assert(legal(grid, timed.move), 'timeout must still return a legal fallback');
  let cancellationChecks = 0;
  const stopped = await createEngine().search({ grid, piece: 1, difficulty: 'sharp', cancelled: () => ++cancellationChecks > 1 });
  assert.equal(stopped, null, 'cancellation must be checked during the tactical pre-search');
  assert.equal(JSON.stringify(grid), before, 'cancelled or timed out tactical searches must not alter the caller board');
}

(async () => {
  await immediateWinAndBlock();
  await forcingTactic();
  await openingRotationAndCancellation();
  await fourBoardSizes();
  await counterFourRefutesVcf();
  await openFourLabelsVct();
  await endgameThresholdExport();
  await tacticalBudgetAndCancellation();
  console.log('engine tests passed: win, block, VCF/VCT, opening rotation, cancellation, 4 board sizes, legal moves, counter-four refutes VCF, VCT labeling, endgame threshold export, tactical budget/cancellation and input immutability');
})().catch(error => { console.error(error); process.exitCode = 1; });
