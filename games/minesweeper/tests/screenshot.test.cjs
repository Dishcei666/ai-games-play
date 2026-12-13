'use strict';

const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const Solver = require('../js/solver.js');
const { fixture } = require('./ui-fixture.cjs');
const { tokens, makeSave } = require('./screenshot-20261028.fixture.cjs');
const endgame = require('./screenshot-20261103.fixture.cjs');
const KEY = 'ai-collection.minesweeper.game.v1';
const at = (row, col) => (row - 1) * 16 + col - 1;
let passed = 0;
function test(name, run) { run(); passed++; console.log('✓ ' + name); }
function restored(save) { return fixture(new Map([[KEY, JSON.stringify(save)]])); }

test('截图逐格转录：40 雷、6 旗、62 个数字和 60 个已翻空白全部一致', () => {
  assert.equal(tokens.length, 16);
  assert.ok(tokens.every(row => row.length === 16));
  assert.ok(tokens.flat().every(token => /^(?:#|M|F|X|\.|[1-8])$/.test(token)));
  const mines = [];
  tokens.forEach((row, r) => row.forEach((token, c) => {
    if (['M', 'F', 'X'].includes(token)) mines.push({ row: r, col: c });
  }));
  let numbered = 0, blank = 0;
  tokens.forEach((row, r) => row.forEach((token, c) => {
    if (token !== '.' && !/^[1-8]$/.test(token)) return;
    // Compare the transcribed visible text with coordinate distances, independently
    // of both makeSave's count builder and the production neighbor implementation.
    const adjacent = mines.filter(mine =>
      Math.abs(mine.row - r) <= 1 && Math.abs(mine.col - c) <= 1 &&
      (mine.row !== r || mine.col !== c)).length;
    assert.equal(adjacent, token === '.' ? 0 : Number(token), `r${r + 1}c${c + 1}`);
    if (token === '.') blank++; else numbered++;
  }));
  assert.equal(mines.length, 40);
  assert.equal(tokens.flat().filter(token => token === 'F').length, 6);
  assert.equal(tokens.flat().filter(token => token === 'X').length, 1);
  assert.equal(numbered, 62);
  assert.equal(blank, 60);
  assert.equal(numbered + blank, 122);
});

test('争议位置按实际行列核对：r5c6=2、r5c7=1、r5c9=1、r5c10=空白', () => {
  const save = makeSave();
  for (const [col, expected] of [[6, 2], [7, 1], [9, 1], [10, 0]]) {
    assert.equal(save.state.counts[at(5, col)], expected);
    assert.equal(tokens[4][col - 1], expected ? String(expected) : '.');
  }
  assert.equal(save.state.board[at(5, 5)], 1);
  assert.equal(save.state.board[at(6, 5)], 1);
  assert.equal(save.state.board[at(4, 8)], 1);
  assert.equal(E.validateState(save.state), true);
  const second = makeSave();
  save.state.counts[at(5, 6)] = 8;
  assert.equal(second.state.counts[at(5, 6)], 2, 'each fixture call owns its mutable state');
});

test('UI 恢复截图合成局面后，256 格、034/019 计数器和 122/216 进度均准确', () => {
  const f = restored(makeSave());
  assert.equal(f.api.state.status, 'lost');
  assert.equal(f.api.cellButtons.length, 256);
  assert.equal(f.document.getElementById('mineCounter').textContent, '034');
  assert.equal(f.document.getElementById('timerCounter').textContent, '019');
  assert.equal(f.document.getElementById('boardSpec').textContent, '16 × 16 · 40 颗雷');
  assert.equal(f.document.getElementById('boardProgress').textContent, '已翻开 122 / 216');
  assert.equal(f.document.getElementById('resultDialog').open, false);
  tokens.flat().forEach((token, index) => {
    const button = f.api.cellButtons[index];
    const classes = button.className.split(/\s+/);
    const label = `r${Math.floor(index / 16) + 1}c${index % 16 + 1}`;
    const content = token === 'F' ? '⚑' : token === 'M' || token === 'X' ? '✹' : /^[1-8]$/.test(token) ? token : '';
    assert.equal(button.textContent, content, label);
    assert.ok(button.getAttribute('aria-label').startsWith(`${Math.floor(index / 16) + 1} 行 ${index % 16 + 1} 列，`), label);
    assert.equal(classes.includes('revealed'), token !== '#' && token !== 'F', label);
    assert.equal(classes.includes('mine'), token === 'M' || token === 'X', label);
    assert.equal(classes.includes('flagged'), token === 'F', label);
    assert.equal(classes.includes('exploded'), token === 'X', label);
    if (token === '.' || /^[1-8]$/.test(token)) assert.ok(classes.includes('n' + (token === '.' ? 0 : token)), label);
  });
});

test('数字伪改与挪雷保留旧数字都被状态校验及 UI 存档恢复拒绝', () => {
  const mutations = [
    ['数字 2 伪改为 3', save => { save.state.counts[at(5, 6)] = 3; }],
    ['空白伪改为 1', save => { save.state.counts[at(5, 10)] = 1; }],
    ['挪雷而保留全部旧数字', save => {
      const counts = save.state.counts.slice();
      assert.equal(save.state.board[at(5, 5)], 1);
      assert.equal(save.state.board[at(5, 4)], 0);
      save.state.board[at(5, 5)] = 0;
      save.state.board[at(5, 4)] = 1;
      assert.equal(save.state.board.reduce((sum, value) => sum + value, 0), 40);
      assert.deepEqual(save.state.counts, counts);
    }]
  ];
  for (const [name, mutate] of mutations) {
    const save = makeSave();
    mutate(save);
    assert.equal(E.validateState(save.state), false, name);
    const f = restored(save);
    assert.equal(f.api.state.status, 'ready', name);
    assert.equal(f.api.state.board, null, name);
    assert.match(f.document.getElementById('gameMessage').textContent, /完整性检查未通过/, name);
    assert.equal(E.validateState(JSON.parse(JSON.stringify(f.api.state))), true, name);
  }
});

test('9×9 截图 70 个公开格与总雷数约束恰有两个布局，提示不使用错旗猜测', () => {
  const { state } = endgame.makeEndgameSave();
  assert(E.validateState(state));
  assert.equal(E.countRevealed(state), 70);
  assert.equal(E.countFlags(state), 9);
  const hidden = endgame.tokens.flatMap((token, index) => endgame.isClue(token) ? [] : [index]);
  assert.equal(hidden.length, 11);
  // 11 个未知格有 10 颗雷，独立枚举每一种唯一安全格，再逐一核对截图数字。
  const possibleSafe = hidden.filter(safe => endgame.tokens.every((token, index) =>
    !endgame.isClue(token) || hidden.filter(mine => mine !== safe && endgame.adjacent(index, mine)).length === Number(token)));
  assert.deepEqual(possibleSafe, [endgame.wrongFlag, endgame.explodedMine]);
  assert.equal(state.counts[endgame.at(8, 2)], 4);
  assert.equal(state.counts[endgame.chordClue], 1);
  endgame.tokens.forEach((token, index) => {
    if (endgame.isClue(token)) assert.equal(state.counts[index], Number(token));
  });
  for (const before of [state, E.toggleFlag(state, endgame.wrongFlag)]) {
    const publicState = E.getPublicState(before);
    const deductions = Solver.getDeductions(publicState);
    assert.deepEqual(deductions.safe, []);
    assert.deepEqual(deductions.mines.slice().sort((a, b) => a - b),
      hidden.filter(index => !possibleSafe.includes(index)));
    assert.equal(Solver.getHint(publicState), null);
  }
});

test('真实插错旗后直接踩雷或点击 1 展开，均重现截图；标对则可完成', () => {
  const { state } = endgame.makeEndgameSave();
  assert.strictEqual(E.chord(state, endgame.chordClue), state);
  const flagged = E.toggleFlag(state, endgame.wrongFlag);
  assert.equal(flagged.mineCount - E.countFlags(flagged), 0);
  assert.strictEqual(E.reveal(flagged, endgame.wrongFlag), flagged);
  const lost = E.reveal(flagged, endgame.explodedMine);
  assert.deepEqual(E.chord(flagged, endgame.chordClue), lost);
  assert(E.validateState(lost));
  assert.equal(lost.exploded, endgame.explodedMine);
  assert.equal(lost.status, 'lost');
  assert.equal(lost.revealed[endgame.wrongFlag], false);
  assert.equal(lost.revealed.filter((open, index) => open && !lost.board[index]).length, 70);
  const correctlyFlagged = E.toggleFlag(state, endgame.explodedMine);
  const won = E.chord(correctlyFlagged, endgame.chordClue);
  assert.equal(won.status, 'won');
  assert.equal(won.revealed[endgame.wrongFlag], true);
  assert.equal(E.countRevealed(won), 71);
});

test('9×9 UI 实际右键插旗与点击数字，错旗、爆雷、计数、全盘字符和终局存档一致', () => {
  const save = endgame.makeEndgameSave();
  const f = restored(save);
  const get = id => f.document.getElementById(id);
  assert.equal(get('mineCounter').textContent, '001');
  assert.match(get('generationStatus').textContent, /普通随机.*不保证无猜/);
  f.api.cellButtons[endgame.wrongFlag].fire('contextmenu');
  assert.equal(get('mineCounter').textContent, '000');
  assert.equal(f.api.cellButtons[endgame.wrongFlag].textContent, '⚑');
  assert.equal(f.api.cellButtons[endgame.explodedMine].textContent, '');
  f.api.cellButtons[endgame.chordClue].fire('click');
  assert.equal(get('resultDialog').open, true);
  const verifyLoss = view => {
    assert.equal(view.api.state.status, 'lost');
    assert.equal(view.document.getElementById('boardProgress').textContent, '已翻开 70 / 71');
    assert.equal(view.document.getElementById('mineCounter').textContent, '000');
    assert.equal(view.document.getElementById('timerCounter').textContent, '021');
    assert.equal(view.document.getElementById('lossesCount').textContent, '1');
    assert.equal(view.api.cellButtons[endgame.wrongFlag].getAttribute('aria-label'), '8 行 1 列，错误标旗，此处没有雷');
    assert.match(view.api.cellButtons[endgame.explodedMine].className, /\bexploded\b/);
    const expected = endgame.tokens.map(token => ({ F: '⚑', W: '×', X: '✹', 0: '' })[token] ?? token);
    assert.deepEqual(Array.from(view.api.cellButtons, button => button.textContent), expected);
  };
  verifyLoss(f);
  const resumed = fixture(f.storage);
  verifyLoss(resumed);
  assert.equal(resumed.document.getElementById('resultDialog').open, false);
});

console.log(`Minesweeper screenshot regression: ${passed} groups passed (16×16 count audit, exact 9×9 endgame, true flag/chord loss, save integrity).`);
