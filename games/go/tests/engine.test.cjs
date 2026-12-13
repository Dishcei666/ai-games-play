'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js');
let passed = 0;
function test(name, run) { run(); passed++; console.log('ok ' + name); }
const at = (row, col) => row * 9 + col;
function position(black = [], white = [], turn = E.BLACK, komi = 6.5) {
  const board = Array(81).fill(0);
  for (const [row, col] of black) board[at(row, col)] = E.BLACK;
  for (const [row, col] of white) board[at(row, col)] = E.WHITE;
  return E.createPosition({ size: 9, board, turn, komi });
}
function play(game, index) { const result = E.play(game, index); assert.equal(result.ok, true, result.error); return result.game; }
function pass(game) { const result = E.pass(game); assert.equal(result.ok, true); return result.game; }
function confirmed(game, dead = []) {
  const proposal = E.proposeDead(game, dead); assert.equal(proposal.ok, true); game = proposal.game;
  game = E.confirmScore(game, E.BLACK).game; return E.confirmScore(game, E.WHITE).game;
}
function koPosition() {
  return position([[0, 1], [1, 0], [2, 1]], [[1, 1], [0, 2], [2, 2], [1, 3]]);
}
test('9 / 13 / 19 路均可开局，黑先，默认白贴 6.5', () => {
  for (const size of E.SIZES) {
    const game = E.createGame({ size });
    assert.equal(game.board.length, size * size); assert.equal(game.turn, E.BLACK);
    assert.equal(game.komi, 6.5); assert.equal(E.legalMoves(game).length, size * size);
    assert.equal(E.restore(E.serialize(game)).size, size);
  }
  assert.throws(() => E.createGame({ size: 11 }));
  assert.throws(() => E.createGame({ komi: NaN }));
  assert.throws(() => E.createGame({ komi: 6.2 }));
});
test('直角相连才算一块，边界不跨行，气去重', () => {
  const game = position([[0, 0], [0, 1], [1, 0], [1, 2], [8, 8]]);
  const group = E.groupAt(game.board, 0, 9);
  assert.deepEqual(group.stones.slice().sort((a, b) => a - b), [0, 1, 9]);
  assert.equal(group.liberties.length, 3);
  assert.deepEqual(E.neighbors(8, 9).sort((a, b) => a - b), [7, 17]);
  assert.deepEqual(E.groupAt(game.board, -1, 9), { stones: [], liberties: [] });
});
test('提掉同一手断气的两个独立敌块，且先提子后判断自杀', () => {
  const game = position([[0, 2], [1, 1], [2, 0]], [[0, 1], [1, 0]]), before = E.serialize(game);
  const result = E.play(game, at(0, 0));
  assert.equal(result.ok, true); assert.deepEqual(result.captured.slice().sort((a, b) => a - b), [1, 9]);
  assert.equal(result.game.captures[1], 2); assert.equal(result.game.board[0], 1);
  assert.equal(E.serialize(game), before); assert.equal(result.game.turn, 2);
  assert.equal(E.groupAt(result.game.board, 0, 9).liberties.length, 2);
});
test('一块多子共用末气时整块提掉，不重复计俘虏', () => {
  const game = position([[0, 1], [0, 2], [1, 0], [1, 3], [2, 1]], [[1, 1], [1, 2]]);
  const result = E.play(game, at(2, 2));
  assert.equal(result.ok, true); assert.equal(result.captured.length, 2);
  assert.equal(result.game.board[at(1, 1)], 0); assert.equal(result.game.board[at(1, 2)], 0);
});
test('占位、越界、自杀均拒绝，不改状态或换手', () => {
  const game = position([], [[0, 1], [1, 0], [1, 2], [2, 1]]), before = E.serialize(game);
  assert.equal(E.play(game, at(1, 1)).code, 'suicide');
  assert.equal(E.play(game, at(0, 1)).code, 'occupied');
  for (const point of [-1, 81, 0.5, null]) assert.equal(E.play(game, point).code, 'bounds');
  assert.equal(E.serialize(game), before);
});
test('劫不能立即回提；停手和恢复行棋也不能清除全局同形历史', () => {
  const start = koPosition(), captured = play(start, at(1, 2));
  assert.equal(captured.captures[1], 1);
  assert.equal(E.play(captured, at(1, 1)).code, 'superko');
  const scoring = pass(pass(captured)); assert.equal(scoring.phase, 'scoring');
  const resumed = E.resume(scoring); assert.equal(resumed.ok, true);
  assert.equal(resumed.game.turn, E.WHITE); assert.equal(resumed.game.passes, 0);
  assert.equal(E.play(resumed.game, at(1, 1)).code, 'superko');
});
test('劫争先在别处交换后，局面不同即可合法回提', () => {
  let game = play(koPosition(), at(1, 2));
  game = play(game, at(8, 8)); game = play(game, at(8, 7));
  const result = E.play(game, at(1, 1));
  assert.equal(result.ok, true); assert.deepEqual(result.captured, [at(1, 2)]);
  assert.equal(result.game.captures[2], 1);
});
test('三劫循环的第六手回到整局初盘，即使不是立即回提也禁止', () => {
  const board = Array(81).fill(0);
  function ko(row, col, attacker) {
    for (const [dr, dc] of [[-1, 0], [0, -1], [1, 0]]) board[at(row + dr, col + dc)] = attacker;
    for (const [dr, dc] of [[0, 0], [-1, 1], [1, 1], [0, 2]]) board[at(row + dr, col + dc)] = 3 - attacker;
  }
  ko(1, 1, E.BLACK); ko(4, 4, E.WHITE); ko(7, 6, E.BLACK);
  let game = E.createPosition({ size: 9, board });
  for (const [row, col] of [[1, 2], [4, 5], [7, 7], [1, 1], [4, 4]]) game = play(game, at(row, col));
  // The local capture is legal and returns to the initial board, but the actual
  // move must examine all positions rather than only the preceding two boards.
  const local = E.analyzeMove(game.board, at(7, 6), E.WHITE, 9);
  assert.equal(local.ok, true); assert.deepEqual(local.board, board);
  assert.equal(E.play(game, at(7, 6)).code, 'superko');
  assert.equal(E.play(E.restore(E.serialize(game)), at(7, 6)).code, 'superko');
});
test('两次连续停手进入确认点目，普通落子会重置连续停手', () => {
  let game = pass(E.createGame()); assert.equal(game.phase, 'playing'); assert.equal(game.passes, 1);
  game = play(game, 0); assert.equal(game.passes, 0);
  game = pass(pass(game)); assert.equal(game.phase, 'scoring');
  assert.equal(E.play(game, 1).code, 'phase'); assert.equal(E.pass(game).code, 'phase');
  assert.equal(E.finish(E.createGame()).ok, false);
  assert.equal(E.finish(game).code, 'confirmation');
  const result = E.finish(confirmed(game)); assert.equal(result.ok, true); assert.equal(result.game.phase, 'finished');
  assert.equal(result.game.reason, 'score'); assert.equal(E.resume(result.game).ok, false);
});
test('面积计分：空域边界双方共有则中立，贴目加给白方，俘虏不重复计分', () => {
  const black = [], white = [];
  for (let row = 0; row < 9; row++) { black.push([row, 3]); white.push([row, 5]); }
  const game = position(black, white), before = E.serialize(game), result = E.score(game);
  assert.equal(result.blackStones, 9); assert.equal(result.whiteStones, 9);
  assert.equal(result.blackTerritory, 27); assert.equal(result.whiteTerritory, 27);
  assert.equal(result.neutral, 9); assert.equal(result.black, 36); assert.equal(result.white, 42.5);
  assert.equal(result.winner, E.WHITE); assert.equal(result.margin, 6.5);
  assert.equal(result.ownership[at(4, 4)], 0); assert.equal(E.serialize(game), before);
});
test('死子选择扩展整块，计分只在副本移除，可撤销确认继续行棋', () => {
  const game = pass(pass(position([[0, 0], [0, 1]], [[4, 4], [4, 5]])));
  const result = E.score(game, [0]); assert.deepEqual(result.dead, [0, 1]);
  assert.equal(result.blackStones, 0); assert.equal(result.whiteStones, 2);
  assert.equal(game.board[0], E.BLACK); assert.throws(() => E.score(game, [3]));
  const finished = E.finish(confirmed(game, [0])).game;
  assert.equal(finished.phase, 'finished'); assert.deepEqual(finished.dead, [0, 1]);
  assert.equal(E.undo(finished).phase, 'scoring'); assert.equal(E.resume(E.undo(finished)).ok, true);
});
test('认输正确判给对手，终局不再允许走棋或重复认输', () => {
  const game = E.resign(E.createGame()).game;
  assert.equal(game.winner, E.WHITE); assert.equal(game.reason, 'resign');
  assert.equal(E.play(game, 0).ok, false); assert.equal(E.resign(game).ok, false);
  assert.equal(E.undo(game).phase, 'playing');
});
test('多次悔棋保留前序链，提子、停手、确认点目均可准确回退', () => {
  const initial = koPosition(), captured = play(initial, at(1, 2)), passed = pass(captured), scoring = pass(passed);
  const blackConfirmed = E.confirmScore(scoring, E.BLACK).game, bothConfirmed = E.confirmScore(blackConfirmed, E.WHITE).game;
  let game = E.finish(bothConfirmed).game;
  for (const expected of [bothConfirmed, blackConfirmed, scoring, passed, captured, initial]) { game = E.undo(game); assert.deepEqual(game, expected); }
  assert.equal(E.undo(game), null);
});
test('完整记录重放恢复初盘、劫历史、点目死子及终局，不信任存档派生字段', () => {
  let game = play(koPosition(), at(1, 2)); game = pass(pass(game)); game = E.finish(confirmed(game, [at(1, 2)])).game;
  assert.deepEqual(E.restore(E.serialize(game)), game);
  const changes = [
    x => x.board[0] = 2, x => x.turn = 1, x => x.captures[1]++, x => x.positions.pop(),
    x => x.history[0].captured = [], x => x.history[1].player = 1,
    x => x.winner = 1, x => x.result.white++, x => x.initial.board[0] = 2,
    x => x.ruleVersion = 'other', x => x.history.push({ type: 'bogus', player: x.turn }),
    x => delete x.size, x => delete x.komi, x => delete x.initial.turn
  ];
  for (const mutate of changes) { const bad = JSON.parse(E.serialize(game)); mutate(bad); assert.equal(E.restore(bad), null); }
  assert.equal(E.restore('{'), null); assert.equal(E.restore(null), null);
});
test('初盘拒绝无气棋块及损坏输入；合法落点集合不包含自杀或劫点', () => {
  const board = Array(81).fill(0); board[0] = 1; board[1] = board[9] = 2;
  assert.throws(() => E.createPosition({ size: 9, board }));
  assert.throws(() => E.createPosition({ size: 9, board: Array(80).fill(0) }));
  assert.throws(() => E.createPosition({ size: 9, board: Array(81) }));
  const game = play(koPosition(), at(1, 2));
  assert.equal(E.legalMoves(game).includes(at(1, 1)), false);
  assert.equal(E.legalMoves(game).every(point => E.play(game, point).ok), true);
});
test('固定种子长局所有保留棋块有气、提子守恒、存档恢复与回退可逆', () => {
  for (const size of E.SIZES) {
    let seed = 20261106 + size, game = E.createGame({ size });
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
    for (let ply = 0; ply < Math.min(160, size * size); ply++) {
      const legal = E.legalMoves(game); if (!legal.length) break;
      const before = game; game = play(game, legal[random() % legal.length]);
      assert.deepEqual(E.undo(game), before);
      const checked = new Set();
      for (let point = 0; point < game.board.length; point++) if (game.board[point] && !checked.has(point)) {
        const group = E.groupAt(game.board, point, size); assert.ok(group.liberties.length > 0);
        group.stones.forEach(stone => checked.add(stone));
      }
      assert.equal(game.board.filter(Boolean).length + game.captures[1] + game.captures[2], ply + 1);
    }
    assert.deepEqual(E.restore(E.serialize(game)), game);
  }
});
console.log(passed + ' Go engine groups passed.');
