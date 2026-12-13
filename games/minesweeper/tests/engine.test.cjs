'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../js/engine.js');
let passed = 0;
function test(name, run) { run(); passed++; console.log('✓ ' + name); }
const copy = value => JSON.parse(JSON.stringify(value));
const ring = [18, 19, 20, 26, 28, 34, 35, 36];

// Fixed layouts make rule outcomes independently checkable instead of relying on random outcomes.
function layout(mines = ring, open = [0], flags = []) {
  const state = E.createGame({ rows: 8, cols: 8, mines: mines.length, seed: 7 });
  state.board = Array(64).fill(0);
  for (const index of mines) state.board[index] = 1;
  state.counts = state.board.map((_, index) => {
    const row = Math.floor(index / 8), col = index % 8;
    return mines.filter(mine => mine !== index && Math.abs(Math.floor(mine / 8) - row) <= 1 && Math.abs(mine % 8 - col) <= 1).length;
  });
  for (const index of open) state.revealed[index] = true;
  for (const index of flags) state.flags[index] = true;
  state.firstIndex = 0; state.status = 'playing'; state.moves = 1 + flags.length;
  return state;
}

function freeze(state) {
  for (const field of ['board', 'counts', 'revealed', 'flags']) if (state[field]) Object.freeze(state[field]);
  return Object.freeze(state);
}

test('三种标准难度、初始无雷布局、独立数组与浏览器全局导出', () => {
  for (const [key, expected] of Object.entries({ easy: [9, 9, 10], medium: [16, 16, 40], hard: [16, 30, 99] })) {
    const game = E.createGame({ ...E.PRESETS[key], seed: 0 });
    assert.deepEqual([game.rows, game.cols, game.mineCount], expected);
    assert.equal(game.status, 'ready'); assert.equal(game.board, null); assert.equal(game.counts, null);
    assert.equal(game.moves, 0); assert.equal(game.firstIndex, null); assert.equal(game.exploded, null);
    assert.equal(E.countFlags(game), 0); assert.equal(E.countRevealed(game), 0);
    assert.equal(E.validateState(game), true); assert.equal(E.threeBV(game), null);
  }
  const first = E.createGame(), second = E.createGame();
  first.flags[0] = true; assert.equal(second.flags[0], false); assert.equal(first.revealed[0], false);
  const context = { Date, Math }; context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/engine.js'), 'utf8'), context);
  assert.equal(typeof context.MinesweeperEngine.createGame, 'function');
  assert.equal(E.PRESETS.toString, undefined);
});

test('自定义范围边界与无效配置、特殊属性名、非法种子', () => {
  for (const options of [null, [], 'easy', { rows: 7 }, { rows: 25 }, { rows: 9.5 }, { cols: 7 }, { cols: 31 }, { cols: '9' }, { mines: 0 }, { mines: 29 }, { mines: 1.1 }, { mines: NaN }, { rows: 'toString' }, { seed: {} }, { seed: Infinity }]) {
    assert.throws(() => E.createGame(options), RangeError, JSON.stringify(options));
  }
  const smallest = E.createGame({ rows: 8, cols: 8, mines: 22 });
  const largest = E.createGame({ rows: 24, cols: 30, mines: 251 });
  assert.ok(E.validateState(smallest)); assert.ok(E.validateState(largest));
  assert.throws(() => E.createGame({ rows: 24, cols: 30, mines: 253 }), RangeError);
});

test('邻格覆盖边角、中部、矩形棋盘，索引不跨行', () => {
  assert.deepEqual(E.neighbors(9, 9, 0), [1, 9, 10]);
  assert.deepEqual(E.neighbors(9, 9, 8), [7, 16, 17]);
  assert.deepEqual(E.neighbors(9, 9, 80), [70, 71, 79]);
  assert.deepEqual(E.neighbors(9, 9, 40), [30, 31, 32, 39, 41, 48, 49, 50]);
  assert.deepEqual(E.neighbors(16, 30, 29), [28, 58, 59]);
  assert.deepEqual(E.neighbors(16, 30, 479), [448, 449, 478]);
  assert.deepEqual(E.neighbors(9, 9, -1), []);
  assert.deepEqual(E.neighbors(9, 9, 81), []);
  assert.deepEqual(E.neighbors(0, 9, 0), []);
});

test('100 个种子 × 三种难度，首格及整圈邻格无雷，雷数和所有数字准确', () => {
  for (let seed = 0; seed < 100; seed++) {
    for (const preset of Object.values(E.PRESETS)) {
      const ready = E.createGame({ ...preset, seed });
      const size = ready.rows * ready.cols;
      const index = seed % 5 === 0 ? 0 : seed % 5 === 1 ? size - 1 : (seed * 71 + 43) % size;
      const game = E.reveal(ready, index);
      assert.equal(ready.board, null); assert.equal(game.firstIndex, index);
      assert.equal(game.counts[index], 0); assert.equal(game.board.reduce((sum, v) => sum + v, 0), preset.mines);
      for (const safe of [index, ...E.neighbors(game.rows, game.cols, index)]) assert.equal(game.board[safe], 0);
      for (let i = 0; i < size; i++) {
        const r = Math.floor(i / game.cols), c = i % game.cols;
        let count = 0;
        for (let rr = Math.max(0, r - 1); rr <= Math.min(game.rows - 1, r + 1); rr++) {
          for (let cc = Math.max(0, c - 1); cc <= Math.min(game.cols - 1, c + 1); cc++) if (rr !== r || cc !== c) count += game.board[rr * game.cols + cc];
        }
        assert.equal(game.counts[i], count);
      }
      assert.equal(E.validateState(game), true);
    }
  }
});

test('同种子和首步可复现，字符串种子稳定，布雷不受预插旗影响', () => {
  for (const seed of [0, 4294967295, -20, 1.5, '同一局扫雷']) {
    const first = E.reveal(E.createGame({ seed }), 40), second = E.reveal(E.createGame({ seed }), 40);
    assert.deepEqual(first, second);
    const flagged = E.reveal(E.toggleFlag(E.createGame({ seed }), 0), 40);
    assert.deepEqual(first.board, flagged.board); assert.deepEqual(first.counts, flagged.counts);
  }
  assert.notDeepEqual(E.reveal(E.createGame({ seed: 1 }), 40).board, E.reveal(E.createGame({ seed: 2 }), 40).board);
});

test('旗帜在首步前可切换、旗数可超过雷数，但不开始或布雷', () => {
  let game = E.createGame({ mines: 1, seed: 1 });
  for (let i = 0; i < 5; i++) game = E.toggleFlag(game, i);
  assert.equal(E.countFlags(game), 5); assert.equal(game.mineCount - E.countFlags(game), -4);
  assert.equal(game.status, 'ready'); assert.equal(game.board, null); assert.equal(game.moves, 0);
  assert.strictEqual(E.reveal(game, 0), game); assert.strictEqual(E.chord(game, 1), game);
  game = E.toggleFlag(game, 0); assert.equal(E.countFlags(game), 4); assert.equal(game.moves, 0);
  assert.equal(E.validateState(game), true);
});

test('BFS 展开零区和边缘数字，不越过雷环、不揭旗、不重复计步', () => {
  // A hand-checked ring traps only the center safe cell; all other safe cells share the outer opening.
  const game = E.reveal(layout(ring, [63]), 0);
  assert.equal(E.countRevealed(game), 55); assert.equal(game.revealed[27], false);
  assert.equal(game.revealed[17], true); assert.equal(game.counts[17], 2);
  assert.equal(game.status, 'playing'); assert.equal(game.moves, 2);
  for (const mine of ring) assert.equal(game.revealed[mine], false);
  const withFlag = E.reveal(layout(ring, [63], [7]), 0);
  assert.equal(withFlag.revealed[7], false); assert.equal(withFlag.flags[7], true);
  assert.equal(E.countRevealed(withFlag), 54);
});

test('非法索引、重复揭开、已揭格插旗与不满足条件的双击均原对象返回', () => {
  const game = E.reveal(E.createGame({ seed: 42 }), 40);
  for (const index of [-1, 81, 4.2, null, undefined, NaN, '40', 'toString']) {
    assert.strictEqual(E.reveal(game, index), game); assert.strictEqual(E.toggleFlag(game, index), game); assert.strictEqual(E.chord(game, index), game);
  }
  assert.strictEqual(E.reveal(game, 40), game); assert.strictEqual(E.toggleFlag(game, 40), game);
  assert.strictEqual(E.chord(game, 40), game);
  assert.strictEqual(E.chord(layout(ring, [0, 17]), 17).moves, 1);
});

test('正确数字双击同时展开全部未插旗邻格，只记一次操作', () => {
  const game = layout(ring, [0, 17], [18, 26]);
  assert.equal(game.counts[17], 2);
  const next = E.chord(game, 17);
  assert.notStrictEqual(next, game); assert.equal(next.moves, game.moves + 1);
  assert.equal(next.status, 'playing'); assert.equal(E.countRevealed(next), 55);
  assert.equal(next.revealed[27], false);
  for (const index of [8, 9, 10, 16, 24, 25]) assert.equal(next.revealed[index], true);
  assert.equal(next.flags[18], true); assert.equal(next.flags[26], true);
  assert.equal(E.validateState(next), true);
  assert.strictEqual(E.chord(next, 17), next);
});

test('旗数正确但位置错误时双击会踩雷，且安全邻格仍同时揭开', () => {
  const game = layout(ring, [0, 17], [16, 18]);
  const next = E.chord(game, 17);
  assert.equal(next.status, 'lost'); assert.equal(next.exploded, 26); assert.equal(next.revealed[26], true);
  for (const index of [8, 9, 10, 24, 25]) assert.equal(next.revealed[index], true);
  assert.equal(next.revealed[16], false); assert.equal(E.validateState(next), true);
});

test('全部安全格揭开即胜，无需插完雷；踩中雷即输；终局操作冻结', () => {
  const almost = E.reveal(layout(ring, [63]), 0);
  const won = E.reveal(almost, 27);
  assert.equal(won.status, 'won'); assert.equal(won.exploded, null); assert.equal(E.countFlags(won), 0);
  assert.equal(E.countRevealed(won), 56); assert.equal(E.validateState(won), true);
  const lost = E.reveal(almost, 18);
  assert.equal(lost.status, 'lost'); assert.equal(lost.exploded, 18); assert.equal(lost.revealed[18], true);
  assert.equal(E.validateState(lost), true);
  for (const game of [won, lost]) {
    assert.strictEqual(E.reveal(game, 27), game); assert.strictEqual(E.toggleFlag(game, 27), game); assert.strictEqual(E.chord(game, 17), game);
  }
});

test('公开视图不含布局、种子或隐藏数字，输赢后未揭格仍保持未知', () => {
  for (const game of [E.createGame({ seed: 4 }), E.reveal(layout(ring, [63]), 0), E.reveal(layout(ring, [0]), 18), E.reveal(E.reveal(layout(ring, [63]), 0), 27)]) {
    const view = E.getPublicState(game);
    assert.deepEqual(Object.keys(view).sort(), ['cells', 'cols', 'mineCount', 'rows', 'status']);
    assert.equal(view.cells.length, game.rows * game.cols);
    for (let i = 0; i < view.cells.length; i++) {
      assert.deepEqual(Object.keys(view.cells[i]).sort(), ['flagged', 'revealed', 'value']);
      assert.equal(view.cells[i].value, game.revealed[i] && game.board && !game.board[i] ? game.counts[i] : null);
    }
    view.cells[0].flagged = !view.cells[0].flagged; assert.equal(game.flags[0], false);
  }
});

test('纯函数支持冻结输入，揭开、插旗和双击不改原状态', () => {
  const ready = freeze(E.createGame({ seed: 42 })), beforeReady = JSON.stringify(ready);
  E.reveal(ready, 40); E.toggleFlag(ready, 0);
  assert.equal(JSON.stringify(ready), beforeReady);
  const game = freeze(layout(ring, [0, 17], [18, 26])), beforeGame = JSON.stringify(game);
  E.chord(game, 17); E.toggleFlag(game, 7); E.reveal(game, 27);
  E.threeBV(game); E.getPublicState(game); E.validateState(game);
  assert.equal(JSON.stringify(game), beforeGame);
});

test('JSON 存档往返及所有有效阶段可恢复，拒绝枚举、稀疏数组和损坏布局', () => {
  const playing = E.reveal(layout(ring, [63]), 0);
  for (const game of [E.createGame({ seed: 'archive' }), playing, E.reveal(playing, 27), E.reveal(playing, 18)]) {
    assert.ok(E.validateState(copy(game)));
  }
  for (const value of [null, [], {}, true, 'toString', new Date()]) assert.equal(E.validateState(value), false);
  const mutate = change => { const game = copy(playing); change(game); assert.equal(E.validateState(game), false); };
  for (const change of [
    g => { g.status = 'toString'; }, g => { g.version = 2; }, g => { g.moves = -1; }, g => { g.moves = 1.5; },
    g => { g.seed = -1; }, g => { g.seed = 4294967296; }, g => { g.firstIndex = 'toString'; },
    g => { g.firstIndex = 18; }, g => { g.firstIndex = 17; }, g => { g.revealed[0] = false; },
    g => { g.flags[0] = true; }, g => { g.flags[1] = 1; }, g => { g.revealed[1] = 0; },
    g => { delete g.flags[1]; }, g => { delete g.revealed[1]; }, g => { delete g.board[1]; }, g => { delete g.counts[1]; },
    g => { g.counts[0]++; }, g => { g.counts[0] = 9; }, g => { g.board[18] = 0; }, g => { g.board[17] = 2; },
    g => { g.mineCount++; }, g => { g.board = null; }, g => { g.counts = null; }, g => { g.flags.pop(); },
    g => { delete g.exploded; }, g => { g.exploded = 18; }, g => { g.status = 'won'; },
    g => { g.status = 'lost'; g.exploded = 17; }, g => { g.status = 'lost'; g.exploded = 18; },
    g => { g.revealed[18] = true; }, g => { g.status = 'ready'; }
  ]) mutate(change);
  const ready = E.createGame(); ready.revealed[0] = true; assert.equal(E.validateState(ready), false);
  const sparse = copy(playing); delete sparse.flags[1]; Object.setPrototypeOf(sparse.flags, { 1: false });
  assert.equal(E.validateState(sparse), false);
  const inherited = Object.create(playing); assert.equal(E.validateState(inherited), false);
  const wrongPlaying = E.reveal(playing, 27); wrongPlaying.status = 'playing'; assert.equal(E.validateState(wrongPlaying), false);
});

test('3BV：大零区为 1、雷墙分隔为 2、独立数字另计，和揭开/插旗顺序无关', () => {
  const oneOpening = layout([63]); assert.equal(E.threeBV(oneOpening), 1);
  const twoOpenings = layout([24, 25, 26, 27, 28, 29, 30, 31]); assert.equal(E.threeBV(twoOpenings), 2);
  const isolatedNumber = layout(ring); assert.equal(isolatedNumber.counts[27], 8); assert.equal(E.threeBV(isolatedNumber), 2);
  const flagged = E.toggleFlag(isolatedNumber, 7);
  assert.equal(E.threeBV(flagged), 2); assert.equal(E.threeBV(E.reveal(isolatedNumber, 27)), 2);
  assert.equal(E.threeBV(E.reveal(oneOpening, 63)), 1);
});

test('最大自定义棋盘揭开、逐格完成和验证，无递归栈或大小限制错误', () => {
  let game = E.reveal(E.createGame({ rows: 24, cols: 30, mines: 252, seed: 20261024 }), 360);
  assert.equal(game.board.filter(Boolean).length, 252); assert.equal(E.validateState(game), true);
  for (let i = 0; i < game.board.length; i++) if (!game.board[i]) game = E.reveal(game, i);
  assert.equal(game.status, 'won'); assert.equal(E.countRevealed(game), 468); assert.equal(E.validateState(game), true);
  assert.ok(E.threeBV(game) >= 1);
});

test('回归：ready 状态插旗不累计 moves，进入 playing 后插旗才计数', () => {
  let game = E.createGame({ mines: 2, seed: 3 });
  game = E.toggleFlag(game, 5); game = E.toggleFlag(game, 6); game = E.toggleFlag(game, 5);
  assert.equal(E.countFlags(game), 1); assert.equal(game.moves, 0);
  assert.equal(game.status, 'ready'); assert.equal(game.board, null);
  assert.equal(E.validateState(game), true);
  const playing = E.reveal(game, 0);
  assert.equal(playing.status, 'playing'); assert.equal(playing.moves, 1);
  assert.equal(E.validateState(playing), true);
  const covered = playing.revealed.findIndex(open => !open);
  assert.ok(covered >= 0);
  const flagged = E.toggleFlag(playing, covered);
  assert.notStrictEqual(flagged, playing); assert.equal(flagged.moves, 2); assert.equal(E.validateState(flagged), true);
  const unflagged = E.toggleFlag(flagged, covered);
  assert.equal(unflagged.moves, 3); assert.equal(E.validateState(unflagged), true);
});

console.log(`Minesweeper engine: ${passed} groups passed (300 seeded first-click safety layouts).`);
