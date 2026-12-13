'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('✓ ' + name); }
const at = (r, c) => r * 9 + c;
function board(pieces = []) {
  const b = Array(90).fill(null); b[at(0, 4)] = 'bK'; b[at(9, 3)] = 'rK';
  for (const [piece, r, c] of pieces) b[at(r, c)] = piece;
  return b;
}
function position(pieces, turn = 'red') { return { ...E.createGame(), board: board(pieces), turn }; }
const targets = (b, r, c) => E.getLegalMovesFrom(b, at(r, c)).map(m => m.to);
function move(game, fr, fc, tr, tc) { const next = E.applyMove(game, at(fr, fc), at(tr, tc)); assert.ok(next, `${fr},${fc} → ${tr},${tc} must be legal`); return next; }
function bare(pieces, turn = 'red') {
  const b = Array(90).fill(null);
  for (const [piece, r, c] of pieces) b[at(r, c)] = piece;
  return { ...E.createGame(), board: b, turn };
}
test('标准开局：32 枚棋子、红先、44 个合法着法、独立数组', () => {
  const g = E.createGame();
  assert.equal(g.board.filter(Boolean).length, 32);
  assert.equal(g.board.filter(p => E.pieceSide(p) === 'red').length, 16);
  assert.equal(g.turn, 'red'); assert.equal(g.status, 'playing');
  assert.equal(E.getLegalMoves(g.board, 'red').length, 44);
  assert.equal(E.getLegalMoves(g.board, 'black').length, 44);
  assert.equal(E.validateGame(g), true);
  const next = E.initialBoard(); next[0] = null; assert.equal(g.board[0], 'bR');
});
test('将帅仅在九宫内走一格直线，双方方向一致', () => {
  const b = bare([['bK', 0, 4], ['rK', 7, 4], ['rP', 5, 4]]).board;
  assert.deepEqual(targets(b, 7, 4).sort((a, z) => a - z), [at(7, 3), at(7, 5), at(8, 4)]);
  assert.equal(targets(b, 0, 4).includes(at(1, 4)), true);
  assert.equal(targets(b, 0, 4).includes(at(1, 5)), false);
});
test('仕士斜走一格且不能出九宫', () => {
  const b = board([['rA', 9, 5], ['bA', 0, 3]]);
  assert.deepEqual(targets(b, 9, 5), [at(8, 4)]);
  assert.deepEqual(targets(b, 0, 3), [at(1, 4)]);
});
test('相象田字、象眼阻挡、双方均不得过河', () => {
  let b = board([['rE', 9, 2], ['rP', 8, 3]]);
  assert.deepEqual(targets(b, 9, 2), [at(7, 0)]);
  b = board([['rE', 5, 2], ['bE', 4, 6]]);
  assert.equal(targets(b, 5, 2).includes(at(3, 4)), false);
  assert.equal(targets(b, 5, 2).includes(at(7, 4)), true);
  assert.equal(targets(b, 4, 6).includes(at(6, 4)), false);
  assert.equal(targets(b, 4, 6).includes(at(2, 4)), true);
});
test('马走日字，直腿被堵会封住该方向的两条日字路线', () => {
  const b = board([['rH', 5, 4], ['rP', 4, 4], ['bP', 5, 5]]);
  const to = targets(b, 5, 4);
  assert.equal(to.includes(at(3, 3)), false); assert.equal(to.includes(at(3, 5)), false);
  assert.equal(to.includes(at(4, 6)), false); assert.equal(to.includes(at(6, 6)), false);
  assert.equal(to.includes(at(7, 3)), true); assert.equal(to.includes(at(4, 2)), true);
  assert.equal(to.includes(at(4, 4)), false);
});
test('车直走、不能穿子、可吃首个敌子且不能吃己子', () => {
  const b = board([['rR', 5, 0], ['bP', 5, 3], ['rP', 6, 0]]);
  const to = targets(b, 5, 0);
  assert.equal(to.includes(at(5, 2)), true); assert.equal(to.includes(at(5, 3)), true);
  assert.equal(to.includes(at(5, 4)), false); assert.equal(to.includes(at(6, 0)), false);
  assert.equal(to.includes(at(6, 1)), false);
});
test('炮走路不跳子、吃子恰需一个炮架、不能穿第二个子', () => {
  const b = board([['rC', 5, 0], ['rP', 5, 2], ['bH', 5, 4], ['bR', 5, 6]]);
  const to = targets(b, 5, 0);
  assert.equal(to.includes(at(5, 1)), true); assert.equal(to.includes(at(5, 2)), false);
  assert.equal(to.includes(at(5, 3)), false); assert.equal(to.includes(at(5, 4)), true);
  assert.equal(to.includes(at(5, 6)), false);
  const noScreen = board([['rC', 5, 0], ['bH', 5, 1]]);
  assert.equal(targets(noScreen, 5, 0).includes(at(5, 1)), false);
});
test('兵卒过河前仅向前、过河后可横走、始终不得后退', () => {
  let b = board([['rP', 6, 0], ['bP', 3, 8]]);
  assert.deepEqual(targets(b, 6, 0), [at(5, 0)]);
  assert.deepEqual(targets(b, 3, 8), [at(4, 8)]);
  b = board([['rP', 4, 2], ['bP', 5, 6]]);
  assert.deepEqual(targets(b, 4, 2), [at(3, 2), at(4, 1), at(4, 3)]);
  assert.deepEqual(targets(b, 5, 6), [at(6, 6), at(5, 5), at(5, 7)]);
});
test('炮将军需要一个炮架；双炮同线也能构成将军', () => {
  const g = bare([['bK', 0, 3], ['rK', 9, 4], ['bC', 2, 4]]);
  assert.equal(E.isInCheck(g.board, 'red'), false);
  g.board[at(5, 4)] = 'bC'; assert.equal(E.isInCheck(g.board, 'red'), true);
  g.board[at(4, 4)] = 'rP'; assert.equal(E.isInCheck(g.board, 'red'), false);
});
test('将帅照面为将军，牵制子不得横走暴露自己的帅', () => {
  const g = bare([['bK', 0, 4], ['rK', 9, 4], ['rR', 5, 4]]);
  assert.equal(E.isInCheck(g.board, 'red'), false);
  assert.equal(targets(g.board, 5, 4).includes(at(5, 3)), false);
  assert.equal(targets(g.board, 5, 4).includes(at(4, 4)), true);
  g.board[at(5, 4)] = null;
  assert.equal(E.isInCheck(g.board, 'red'), true); assert.equal(E.isInCheck(g.board, 'black'), true);
});
test('应将可挡、可吃；无关着法和自陷将军都被过滤', () => {
  const g = bare([['bK', 0, 3], ['rK', 9, 4], ['bR', 5, 4], ['rR', 8, 0]]);
  assert.equal(E.isInCheck(g.board, 'red'), true);
  assert.equal(targets(g.board, 8, 0).includes(at(8, 4)), true);
  assert.equal(targets(g.board, 8, 0).includes(at(8, 1)), false);
  for (const m of E.getLegalMoves(g.board, 'red')) {
    const b = g.board.slice(); b[m.to] = b[m.from]; b[m.from] = null;
    assert.equal(E.isInCheck(b, 'red'), false);
  }
  const capture = bare([['bK', 0, 3], ['rK', 9, 4], ['bR', 5, 4], ['rR', 5, 0]]);
  assert.equal(targets(capture.board, 5, 0).includes(at(5, 4)), true);
});
test('不直接吃将：将死结束，所有合法着法都不含吃将动作', () => {
  const g = bare([['bK', 0, 4], ['rK', 9, 3], ['rR', 1, 0], ['rH', 2, 6], ['rH', 2, 2]]);
  const n = move(g, 1, 0, 1, 4);
  assert.equal(n.status, 'ended'); assert.equal(n.winner, 'red'); assert.equal(n.reason, 'checkmate');
  assert.equal(n.board[at(0, 4)], 'bK'); assert.equal(E.validateGame(n), true);
  assert.equal(E.applyMove(n, at(0, 4), at(1, 4)), null);
  assert.equal(E.getLegalMoves(n.board, 'red').some(m => m.captured === 'bK'), false);
});
test('困毙不是和棋：无将军但无合法着法亦判负', () => {
  const g = bare([['bK', 0, 3], ['rK', 9, 4], ['bR', 8, 0], ['bH', 7, 4]]);
  assert.equal(E.isInCheck(g.board, 'red'), false);
  assert.equal(E.getLegalMoves(g.board, 'red').length, 0);
  assert.deepEqual(E.evaluateEnd(g.board, 'red'), { winner: 'black', reason: 'stalemate' });
});
test('落子为不可变更新；记录吃子、将军和中文棋谱', () => {
  const g = E.createGame(), before = JSON.stringify(g);
  const n = move(g, 7, 1, 0, 1);
  assert.equal(JSON.stringify(g), before); assert.equal(n.board[1], 'rC'); assert.equal(n.board[64], null);
  assert.equal(n.moves[0].captured, 'bH'); assert.equal(n.moves[0].notation, '炮八进七');
  assert.equal(n.moves[0].side, 'red'); assert.equal(typeof n.moves[0].check, 'boolean');
  assert.equal(n.halfmove, 0); assert.equal(n.turn, 'black'); assert.equal(E.validateGame(n), true);
  assert.equal(E.applyMove(g, 1, 20), null);
  assert.equal(E.applyMove(g, -1, 90), null);
});
test('多轮悔棋保留完整历史链，可悔至开局并走新分支', () => {
  let g = E.createGame();
  g = move(g, 9, 1, 7, 2); g = move(g, 0, 1, 2, 2);
  g = move(g, 6, 4, 5, 4); g = move(g, 3, 4, 4, 4);
  const before = JSON.stringify(g), u = E.undo(g, 2);
  assert.equal(u.moves.length, 2); assert.equal(u.history.length, 2); assert.equal(u.turn, 'red');
  assert.equal(E.validateGame(u), true); assert.equal(JSON.stringify(g), before);
  const u2 = E.undo(u, 2); assert.deepEqual(u2, E.createGame()); assert.equal(E.undo(u2), null);
  const branch = move(u, 6, 0, 5, 0); assert.equal(branch.moves.length, 3); assert.equal(E.validateGame(branch), true);
  assert.equal(E.undo(g, 0), null); assert.deepEqual(E.undo(g, 999), E.createGame());
});
test('同局面第三次出现自动和棋，局面键包含行棋方', () => {
  let g = E.createGame();
  for (let round = 0; round < 2; round++) {
    g = move(g, 9, 1, 7, 2); g = move(g, 0, 1, 2, 2);
    g = move(g, 7, 2, 9, 1); g = move(g, 2, 2, 0, 1);
  }
  assert.equal(g.status, 'ended'); assert.equal(g.winner, null); assert.equal(g.reason, 'repetition');
  assert.equal(E.validateGame(g), true); assert.equal(E.undo(g, 1).status, 'playing');
  assert.notEqual(E.positionKey(g.board, 'red'), E.positionKey(g.board, 'black'));
});
test('三次重复中的单方长将判长将方负，不能靠反复将军拖和', () => {
  let g = bare([['bK', 0, 4], ['rK', 9, 3], ['rR', 1, 3]]);
  g = move(g, 1, 3, 1, 4);
  for (let round = 0; round < 2; round++) {
    g = move(g, 0, 4, 0, 5); g = move(g, 1, 4, 1, 5);
    g = move(g, 0, 5, 0, 4); g = move(g, 1, 5, 1, 4);
  }
  assert.equal(g.status, 'ended'); assert.equal(g.winner, 'black'); assert.equal(g.reason, 'perpetual-check');
  assert.equal(E.validateGame(g), true);
});
test('120 半步无吃子自动和棋，吃子会清零', () => {
  let seed = 8121, g = E.createGame();
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 120; i++) {
    const quiet = E.getLegalMoves(g.board, g.turn).filter(m => !m.captured);
    const offset = Math.floor(random() * quiet.length); let next;
    for (let j = 0; j < quiet.length; j++) {
      const m = quiet[(j + offset) % quiet.length], n = E.applyMove(g, m.from, m.to);
      if (n.status === 'playing' || i === 119 && n.reason === 'no-capture') { next = n; break; }
    }
    assert.ok(next, '有可继续的无吃子路线'); g = next;
  }
  assert.equal(g.status, 'ended'); assert.equal(g.reason, 'no-capture'); assert.equal(g.winner, null);
  assert.equal(g.halfmove, 120); assert.equal(E.validateGame(g), true);
  assert.ok(JSON.stringify(g).length < 100000, '紧凑历史不重复嵌入所有早期棋谱');
});
test('JSON 恢复完整可续玩，拒绝伪造棋盘、枚举、计数、棋谱和胜负', () => {
  let g = E.createGame(); g = move(g, 7, 1, 7, 4); g = move(g, 0, 1, 2, 2);
  const restored = JSON.parse(JSON.stringify(g)); assert.equal(E.validateGame(restored), true);
  assert.equal(E.validateGame(move(restored, 6, 4, 5, 4)), true);
  const tamper = mutate => { const bad = JSON.parse(JSON.stringify(g)); mutate(bad); assert.equal(E.validateGame(bad), false); };
  tamper(x => x.board[0] = 'rDragon'); tamper(x => x.turn = 'purple'); tamper(x => x.status = 'win');
  tamper(x => x.board[at(1, 1)] = 'bK'); tamper(x => x.board[at(4, 4)] = 'rE');
  tamper(x => { x.status = 'ended'; x.winner = 'red'; x.reason = 'checkmate'; });
  tamper(x => x.history.pop()); tamper(x => x.history[0].board[0] = null);
  tamper(x => x.moves[0].check = true); tamper(x => x.moves[0].captured = 'bR');
  tamper(x => x.moves[1].from = at(0, 7)); tamper(x => x.halfmove = 111);
  tamper(x => x.history[0].ply = 1);
  for (const value of [null, {}, [], { board: Array(90).fill(null) }]) assert.equal(E.validateGame(value), false);
});
test('认输存档仅允许行棋方认输，悔棋后恢复行棋状态', () => {
  let g = move(E.createGame(), 6, 0, 5, 0);
  g = { ...g, status: 'ended', winner: 'red', reason: 'resignation' };
  assert.equal(E.validateGame(g), true); assert.equal(E.undo(g).status, 'playing');
  assert.equal(E.validateGame({ ...g, winner: 'black' }), false);
});
test('明确认输方可在AI故障等待时认输，保存恢复不误判为损坏', () => {
  const g = E.createGame();
  const resigned = { ...g, status: 'ended', winner: 'red', reason: 'resignation', resignedBy: 'black' };
  assert.equal(E.validateGame(JSON.parse(JSON.stringify(resigned))), true);
  assert.equal(E.validateGame({ ...resigned, resignedBy: 'red' }), false);
  assert.equal(E.validateGame({ ...resigned, resignedBy: 'purple' }), false);
  assert.equal(E.validateGame({ ...resigned, winner: 'black' }), false);
});

test('当前行棋方超时判负保持棋盘与历史，JSON恢复与悔棋仍合法', () => {
  for (const game of [E.createGame(), move(E.createGame(), 6, 0, 5, 0)]) {
    const before = JSON.stringify(game);
    const ended = E.forfeit(game, game.turn);
    assert.ok(ended);
    assert.equal(ended.status, 'ended');
    assert.equal(ended.reason, 'timeout');
    assert.equal(ended.forfeitedBy, game.turn);
    assert.equal(ended.winner, E.opposite(game.turn));
    assert.deepEqual(ended.board, game.board);
    assert.deepEqual(ended.moves, game.moves);
    assert.deepEqual(ended.history, game.history);
    assert.equal(JSON.stringify(game), before);
    assert.equal(E.validateGame(JSON.parse(JSON.stringify(ended))), true);
    if (game.moves.length) {
      const undone = E.undo(ended);
      assert.equal(undone.status, 'playing');
      assert.equal(undone.forfeitedBy, undefined);
      assert.equal(E.validateGame(undone), true);
    }
  }
});

test('超时存档拒绝伪造负方、胜方、状态及棋盘历史', () => {
  const ended = E.forfeit(move(E.createGame(), 6, 0, 5, 0), 'black');
  const tamper = mutate => {
    const bad = JSON.parse(JSON.stringify(ended));
    mutate(bad);
    assert.equal(E.validateGame(bad), false);
  };
  tamper(game => { delete game.forfeitedBy; });
  tamper(game => { game.forfeitedBy = 'red'; });
  tamper(game => { game.forfeitedBy = 'purple'; });
  tamper(game => { game.winner = 'black'; });
  tamper(game => { game.status = 'playing'; });
  tamper(game => { game.reason = 'resignation'; });
  tamper(game => { game.board[0] = null; });
  tamper(game => { game.history[0].board[0] = null; });
  tamper(game => { game.halfmove++; });
});

test('超时API拒绝非行棋方、非法输入与已终局棋局', () => {
  const game = E.createGame();
  assert.equal(E.forfeit(game, 'black'), null);
  assert.equal(E.forfeit(game, 'purple'), null);
  assert.equal(E.forfeit(game, 'red', 'resignation'), null);
  assert.equal(E.forfeit(null, 'red'), null);
  assert.equal(E.forfeit({ ...game, board: [] }, 'red'), null);
  const ended = E.forfeit(game, 'red');
  assert.equal(E.forfeit(ended, 'red'), null);
  const blocked = bare([['bK', 0, 3], ['rK', 9, 4], ['bR', 8, 0], ['bH', 7, 4]]);
  assert.equal(E.forfeit(blocked, 'red'), null);
  assert.equal(E.validateGame({ ...blocked, status: 'ended', winner: 'black', reason: 'timeout', forfeitedBy: 'red' }), false);
  const bareDraw = bare([['bK', 0, 3], ['rK', 9, 4]]);
  assert.equal(E.forfeit(bareDraw, 'red'), null);
});
test('搜索与实际落子共享第三次重复及单方长将裁决', () => {
  const keys = ['red:position', 'black:response', 'red:position', 'black:response', 'red:position'];
  const quiet = [{ side: 'red', check: false }, { side: 'black', check: false }, { side: 'red', check: false }, { side: 'black', check: false }];
  assert.equal(E.repetitionResult(keys.slice(0, 3), quiet.slice(0, 2)), null);
  assert.deepEqual(E.repetitionResult(keys, quiet), { winner: null, reason: 'repetition' });
  assert.deepEqual(E.repetitionResult(keys, quiet.map(m => ({ ...m, check: m.side === 'red' }))), { winner: 'black', reason: 'perpetual-check' });
  assert.deepEqual(E.repetitionResult(keys, quiet.map(m => ({ ...m, check: m.side === 'black' }))), { winner: 'red', reason: 'perpetual-check' });
});
test('随机完整合法着法序列保持双将、可恢复、无副作用', () => {
  let seed = 712;
  for (let run = 0; run < 3; run++) {
    let g = E.createGame();
    for (let ply = 0; ply < 70 && g.status === 'playing'; ply++) {
      const legal = E.getLegalMoves(g.board, g.turn);
      assert.ok(legal.length);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const m = legal[seed % legal.length], before = JSON.stringify(g);
      const next = E.applyMove(g, m.from, m.to);
      assert.equal(JSON.stringify(g), before); assert.equal(E.isInCheck(next.board, g.turn), false);
      assert.equal(next.board.filter(p => p === 'rK').length, 1); assert.equal(next.board.filter(p => p === 'bK').length, 1);
      g = next;
    }
    assert.equal(E.validateGame(JSON.parse(JSON.stringify(g))), true);
  }
});
test('异常输入返回空着法/null，不因越界或无棋子而崩溃', () => {
  const b = E.initialBoard();
  assert.deepEqual(E.getLegalMoves(null, 'red'), []); assert.deepEqual(E.getLegalMoves(b, 'unknown'), []);
  assert.deepEqual(E.getLegalMovesFrom(b, 90), []); assert.deepEqual(E.getLegalMovesFrom(b, 40), []);
  assert.equal(E.applyMove(null, 1, 2), null); assert.equal(E.undo(null), null);
  assert.equal(E.pieceSide('toString'), null); assert.equal(E.pieceSide('bH'), 'black');
  assert.equal(E.pieceLabel('rK'), '帅'); assert.equal(E.positionKey([], 'red'), '');
});
test('三枚及以上同兵种同列按前中后/一二三四区分记谱', () => {
  const g = bare([['bK', 0, 3], ['rK', 9, 4], ['rP', 2, 4], ['rP', 3, 4], ['rP', 4, 4]]);
  assert.equal(E.applyMove(g, at(2, 4), at(1, 4)).moves[0].notation, '前兵进一');
  assert.equal(E.applyMove(g, at(3, 4), at(3, 3)).moves[0].notation, '中兵平六');
  assert.equal(E.applyMove(g, at(4, 4), at(4, 5)).moves[0].notation, '后兵平四');
  const b = bare([['bK', 0, 3], ['rK', 9, 4], ['bP', 5, 4], ['bP', 6, 4], ['bP', 7, 4]], 'black');
  assert.equal(E.applyMove(b, at(7, 4), at(8, 4)).moves[0].notation, '前卒进1');
  assert.equal(E.applyMove(b, at(6, 4), at(6, 3)).moves[0].notation, '中卒平4');
  assert.equal(E.applyMove(b, at(5, 4), at(5, 5)).moves[0].notation, '后卒平6');
  const q = bare([['bK', 0, 3], ['rK', 9, 4], ['rP', 1, 4], ['rP', 2, 4], ['rP', 3, 4], ['rP', 4, 4]]);
  assert.equal(E.applyMove(q, at(1, 4), at(0, 4)).moves[0].notation, '一兵进一');
  assert.equal(E.applyMove(q, at(4, 4), at(4, 3)).moves[0].notation, '四兵平六');
  assert.equal(typeof E.notation, 'function');
  assert.equal(E.notation(g.board, { from: at(2, 4), to: at(1, 4), piece: 'rP' }), '前兵进一');
});
test('双方均无车马炮兵存活时一步后立即判和', () => {
  const g = bare([['bK', 0, 3], ['bP', 8, 4], ['rK', 9, 4], ['rA', 7, 5]]);
  assert.equal(g.status, 'playing');
  const n = move(g, 7, 5, 8, 4);
  assert.equal(n.status, 'ended'); assert.equal(n.winner, null); assert.equal(n.reason, '双方均无进攻子力');
  assert.equal(E.validateGame(n), true);
  assert.equal(E.undo(n).status, 'playing');
});
console.log(`Xiangqi engine: ${passed} groups passed.`);
