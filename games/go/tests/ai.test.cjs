'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js'), A = require('../ai.js');
function position(entries, turn = 1, size = 9) {
  const board = Array(size * size).fill(0);
  for (const [index, color] of entries) board[index] = color;
  return E.createPosition({ size, board, turn });
}
function legal(game, result) {
  if (result.move !== null) assert(E.play(game, result.move).ok, 'AI 返回真正合法的落点');
  else assert(E.pass(game).ok);
}
(async function () {
  const original = E.createGame({ size: 9 }), frozen = JSON.stringify(original);
  assert.equal(A.LEVELS.medium,A.LEVELS.hard,'进阶与极难共用同一最高策略');
  assert.equal(A.LEVELS.hard.ms,10000);
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const answer = await A.chooseMove(original, { difficulty, budgetMs: 2500 });
    legal(original, answer);
    assert.notEqual(answer.move, null, '空棋盘不应停手');
    assert.equal(answer.stats.depth, 1, '明确的空盘布局快返显示实际一手，不伪造搜索上限');
    assert(answer.stats.nodes > 0 && answer.stats.elapsedMs >= 0);
    assert.equal(answer.stats.difficulty, difficulty);
  }
  assert.equal(JSON.stringify(original), frozen, '搜索不修改输入棋局与历史');
  for (const difficulty of ['easy', 'medium', 'hard']) {
    // These are local objectives, not full-board best-move oracles. The strong
    // AI must read and preserve the tactic, while retaining global alternatives.
    const localPolicy={difficulty,budgetMs:2000,maxDepth:2,includeProofs:true};
    const capture = position([[40, 2], [31, 1], [39, 1], [41, 1]]);
    const taken = await A.chooseMove(capture, localPolicy);
    legal(capture,taken);
    if(difficulty==='easy')assert.equal(taken.move,49,'入门快速识别安全提子');
    else {assert(taken.stats.candidates.includes(49));assert(taken.stats.localProofs.some(p=>p.verified&&p.goal.type==='capture'&&p.move===49),'强档实际证明提子目标后仍比较全盘');}
    assert.deepEqual(E.play(capture,49).captured,[40]);
    const rescue = position([[40, 1], [31, 2], [39, 2], [41, 2]]);
    const saved = await A.chooseMove(rescue, localPolicy);
    legal(rescue,saved);
    if(difficulty==='easy')assert.equal(saved.move,49,'入门伸出唯一一气救子');
    else {assert(saved.stats.candidates.includes(49));assert(saved.stats.localProofs.some(p=>p.verified&&p.goal.type==='escape'&&p.move===49),'强档实际读出救子，而非只保留一个文字标签');}
    assert(E.groupAt(E.play(rescue,49).game.board,40,9).liberties.length>1);
  }
  const eye = position([[30, 1], [31, 1], [32, 1], [39, 1], [41, 1], [48, 1], [49, 1], [50, 1]]);
  const eyeAnswer = await A.chooseMove(eye, { difficulty: 'hard', budgetMs: 1500 });
  legal(eye, eyeAnswer); assert.notEqual(eyeAnswer.move, 40, '不主动填自己的真眼');
  for (const size of [9, 13, 19]) {
    const game = E.createGame({ size });
    const fallback = await A.chooseMove(game, { difficulty: 'hard', budgetMs: 0 });
    legal(game, fallback); assert.notEqual(fallback.move, null);
    assert.equal(fallback.stats.depth, 0); assert(fallback.stats.budgetReached);
    assert(fallback.stats.elapsedMs < 500, '零预算仍快速返回合法备用着');
  }
  const pre = new AbortController(); pre.abort();
  await assert.rejects(A.chooseMove(original, { signal: pre.signal }), { name: 'AbortError' });
  const during = new AbortController(), big = position([[60,1],[61,1],[79,1],[80,1],[288,1],[289,1],[72,2],[73,2],[91,2],[92,2],[284,2],[285,2]],1,19), before = JSON.stringify(big);
  let eventLoopResponsive = false;
  const waiting = A.chooseMove(big, { difficulty: 'hard', budgetMs: 3000, signal: during.signal });
  setTimeout(() => { eventLoopResponsive = true; during.abort(); }, 5);
  await assert.rejects(waiting, { name: 'AbortError' });
  assert(eventLoopResponsive, '搜索分片允许菜单、重开和取消事件执行');
  assert.equal(JSON.stringify(big), before, '取消搜索无残留落子');
  const progress = [];
  const short = await A.chooseMove(big, { difficulty: 'hard', budgetMs: 15, onProgress: info => progress.push(info) });
  legal(big, short); assert(short.stats.elapsedMs < 500); assert(progress.length);
  assert.equal((await A.chooseMove(E.pass(E.pass(original).game).game)).move, null, '点目阶段不继续搜索落子');

  // A fixed full-board fixture exposes true eyes as the only legal moves: the
  // AI must pass rather than erase its own territory until the board is full.
  const settledBoard = Array(81).fill(1);
  for (const index of [10, 16, 64, 70]) settledBoard[index] = 0;
  const settled = E.createPosition({ size: 9, board: settledBoard, turn: 1 });
  const pass = await A.chooseMove(settled, { difficulty: 'medium', budgetMs: 1000 });
  assert.equal(pass.move, null); assert.equal(pass.stats.reason, 'settled-position');
  // Rules-aware superko: adding the otherwise best resulting position must
  // prevent the engine from choosing it, even if its tactical value is high.
  const capture = position([[40, 2], [31, 1], [39, 1], [41, 1]]);
  const forbidden = E.play(capture, 49).game.positions.at(-1);
  const koGame = { ...capture, positions: capture.positions.concat(forbidden) };
  const koAnswer = await A.chooseMove(koGame, { difficulty: 'medium', budgetMs: 1000 });
  legal(koGame, koAnswer); assert.notEqual(koAnswer.move, 49, '完整历史同形禁优先于战术收益');
  // Small deterministic whole-game diagnostic, not a strength rating. It checks
  // that normal self-play can reach scoring before filling every intersection.
  let game = E.createGame({ size: 9 });
  for (let ply = 0; ply < 200 && game.phase === 'playing'; ply++) {
    const answer = await A.chooseMove(game, { difficulty: 'easy', budgetMs: 1000 });
    legal(game, answer);
    game = (answer.move === null ? E.pass(game) : E.play(game, answer.move)).game;
  }
  assert.equal(game.phase, 'scoring', '自对弈能够主动停手进入点目');
  assert(game.board.some(value => value === 0), '保留眼位和空地，不填满棋盘');
  assert(E.restore(E.serialize(game)), 'AI 整局走法可重放恢复');
  console.log('Go AI: shared ten-second strong strategy, capture/rescue/eyes, superko, budgets, cancellation and full-game pass checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
