'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const E = require('../js/engine.js'), A = require('../js/ai.js');
const board = entries => { const b = Array(90).fill(null); for (const [index, piece] of entries) b[index] = piece; return b; };
const gameOf = (b, turn = 'red') => ({ board: b, turn, status: 'playing' });
const legal = (g, result) => { assert(result.move); assert(E.getLegalMoves(g.board, g.turn).some(m => m.from === result.move.from && m.to === result.move.to)); };
(async function () {
  const original = E.createGame(), before = JSON.stringify(original);
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const r = await A.chooseMove(original, { difficulty, timeLimitMs: 250, useWorker: false });
    legal(original, r); assert(r.nodes > 0); assert(r.depth >= 1); assert(r.elapsedMs >= 0 && r.elapsedMs < 1500); assert.equal(r.difficulty, difficulty);
  }
  assert.equal(JSON.stringify(original), before, 'AI must not mutate game or history');
  const wonMaterial = gameOf(board([[4,'bK'],[85,'rK'],[49,'rP'],[54,'rR'],[45,'bR']]));
  const material = await A.chooseMove(wonMaterial, { difficulty: 'medium', maxDepth: 2, timeLimitMs: 1500, useWorker: false });
  legal(wonMaterial, material); assert.deepEqual(material.move, { from: 54, to: 45 }, '应吃掉无保护的车');
  const mating = gameOf(board([[4,'bK'],[84,'rK'],[9,'rR'],[24,'rH'],[20,'rH']]));
  const mate = await A.chooseMove(mating, { difficulty: 'hard', maxDepth: 2, timeLimitMs: 1500, useWorker: false });
  legal(mating, mate);
  const afterMate = mating.board.slice(); afterMate[mate.move.to] = afterMate[mate.move.from]; afterMate[mate.move.from] = null;
  const end = E.evaluateEnd(afterMate, 'black'); assert(end && end.winner === 'red', '优先选择一步将死');
  const black = gameOf(E.initialBoard(), 'black'), blackResult = await A.chooseMove(black, { difficulty:'easy', useWorker:false }); legal(black, blackResult);
  const checked = gameOf(board([[4,'bK'],[85,'rK'],[49,'rP'],[67,'bR'],[81,'rR']]));
  assert(E.isInCheck(checked.board,'red')); const evasion = await A.chooseMove(checked,{difficulty:'medium',maxDepth:2,timeLimitMs:1500,useWorker:false}); legal(checked,evasion);
  const defended = checked.board.slice(); defended[evasion.move.to]=defended[evasion.move.from]; defended[evasion.move.from]=null; assert(!E.isInCheck(defended,'red'));
  const exhausted = await A.chooseMove(original, { difficulty:'hard', nodeLimit:1, useWorker:false }); legal(original, exhausted); assert.equal(exhausted.depth,0); assert(exhausted.budgetReached);
  const controller = new AbortController(); controller.abort(); const pre = await A.chooseMove(original, { signal:controller.signal }); assert(pre.cancelled); assert.equal(pre.move,null);
  const during = new AbortController(); const pending = A.chooseMove(original,{difficulty:'hard',timeLimitMs:3000,signal:during.signal,useWorker:false}); setTimeout(()=>during.abort(),5); const cancelled = await pending; assert(cancelled.cancelled); assert.equal(cancelled.move,null); assert(cancelled.elapsedMs<500);
  assert.equal((await A.chooseMove({...original,status:'ended'})).move,null);
  const noMoves = gameOf(afterMate,'black');
  assert.equal(E.getLegalMoves(noMoves.board,'black').length,0); assert.equal((await A.chooseMove(noMoves)).move,null);
  const first = await A.chooseMove(wonMaterial,{difficulty:'medium',maxDepth:2,timeLimitMs:1500,useWorker:false}); assert.deepEqual(first.move,material.move,'相同局面及完成深度可复现');
  let current=E.createGame();
  for(let i=0;i<12 && current.status==='playing';i++){ const result=await A.chooseMove(current,{difficulty:'easy',timeLimitMs:60,useWorker:false}); legal(current,result); const next=E.applyMove(current,result.move.from,result.move.to); assert(next); current=next; }
  assert(E.validateGame(current));
  let looping={...E.createGame(),board:board([[4,'bK'],[84,'rK'],[12,'rR']])};
  for(const [from,to] of [[12,13],[4,5],[13,14],[5,4],[14,13],[4,5],[13,14],[5,4]]){looping=E.applyMove(looping,from,to);assert(looping);}
  assert.equal(E.applyMove(looping,14,13).reason,'perpetual-check');
  const avoid=await A.chooseMove(looping,{difficulty:'medium',maxDepth:2,timeLimitMs:1500,useWorker:false});legal(looping,avoid);
  const outcome=E.applyMove(looping,avoid.move.from,avoid.move.to);assert(!(outcome.status==='ended'&&outcome.winner==='black'),'有其他走法时不应主动长将判负');
  // 回归【中1】：子树感知第三次重复局面（搜索路径携带局面键历史）。
  {
    const repBoard = board([[4,'bK'],[84,'rK'],[45,'rR']]);
    const repGame = { board: repBoard, turn: 'red', status: 'playing', moves: [], halfmove: 0, history: [] };
    const repPlies = [];
    for (const m of E.getLegalMoves(repBoard, 'red')) {
      const b1 = repBoard.slice(); b1[m.to] = b1[m.from]; b1[m.from] = null;
      for (const r of E.getLegalMoves(b1, 'black')) {
        const b2 = b1.slice(); b2[r.to] = b2[r.from]; b2[r.from] = null;
        repPlies.push({ board: b2, turn: 'red' });
      }
    }
    repGame.history = repPlies.concat(repPlies); // 每个孙局面在路径中各出现两次：任何走法都会构成第三次重复
    const repDraw = await A.chooseMove(repGame, { difficulty: 'hard', maxDepth: 3, timeLimitMs: 1500, useWorker: false });
    legal(repGame, repDraw);
    assert.equal(repDraw.score, 0, '子树中的第三次重复局面应按和棋（0 分）计分，而不是按子力估值');
  }
  // 回归【中1】：子树感知 120 半步无吃子限着。
  {
    const quietBoard = board([[3,'bK'],[13,'bA'],[84,'rK'],[76,'rA'],[0,'rP']]);
    const quietGame = { board: quietBoard, turn: 'red', status: 'playing', moves: [], halfmove: 118, history: Array.from({ length: 118 }, () => ({ board: quietBoard, turn: 'red' })) };
    for (const m of E.getLegalMoves(quietBoard, 'red')) assert(!m.captured, '构造的局面两步内不应有吃子');
    const quietDraw = await A.chooseMove(quietGame, { difficulty: 'hard', maxDepth: 3, timeLimitMs: 1500, useWorker: false });
    legal(quietGame, quietDraw);
    assert.equal(quietDraw.score, 0, '子树中 halfmove 达到 120 应按和棋（0 分）计分');
    const leafDraw = await A.chooseMove(quietGame, { difficulty: 'hard', maxDepth: 2, timeLimitMs: 1500, useWorker: false });
    assert.equal(leafDraw.depth, 2);
    assert.equal(leafDraw.score, 0, '120 半步发生在 depth=0 的静搜入口也必须判和');
  }
  // 回归【中3】：置换表将杀分做 ply 平移后，两步杀（第 3 ply 结束）应精确报 MATE-3，不虚报更近的将杀。
  {
    const mateTwo = gameOf(board([[3,'bK'],[27,'rR'],[32,'rH'],[86,'rK']]));
    const mateTwoResult = await A.chooseMove(mateTwo, { difficulty: 'hard', maxDepth: 3, timeLimitMs: 2000, useWorker: false });
    legal(mateTwo, mateTwoResult);
    assert.equal(mateTwoResult.score, 1000000 - 3, '将杀分数应精确反映将杀距离（MATE-3），不得因置换表缺 ply 校正而虚报');
  }
  // 回归【中4】：静搜预算极小时，被将军的一方仍须完整展开应着并给出解将走法。
  {
    const lowBudget = await A.chooseMove(checked, { difficulty: 'easy', maxDepth: 1, timeLimitMs: 300, useWorker: false });
    legal(checked, lowBudget);
    const lowBoard = checked.board.slice(); lowBoard[lowBudget.move.to] = lowBoard[lowBudget.move.from]; lowBoard[lowBudget.move.from] = null;
    assert(!E.isInCheck(lowBoard, 'red'), '静搜层数耗尽时被将军节点仍应搜索全部应着而非粗估计分');
  }
  // Worker reuse must not let a concurrent request replace another request's
  // handler, and cancelling one request must not terminate another's worker.
  {
    const workers = [];
    class WorkerStub {
      constructor() { this.dead = false; workers.push(this); }
      postMessage(message) { this.message = message; }
      terminate() { this.dead = true; }
      respond() { assert(!this.dead); this.onmessage({ data: { move: { from: 54, to: 45 }, depth: 1, nodes: 4 } }); }
    }
    const scope = vm.createContext({ XiangqiEngine: E, document: { currentScript: { src: 'https://local.test/games/xiangqi/js/ai.js' } }, URL, Worker: WorkerStub, performance, setTimeout,clearTimeout });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/ai.js'), 'utf8'), scope);
    const workerAI = scope.XiangqiAI;
    const firstRequest = workerAI.chooseMove(original); assert.equal(workers.length, 1); workers[0].respond(); legal(original, await firstRequest);
    const abort = new AbortController(), secondRequest = workerAI.chooseMove(original, { signal: abort.signal }); assert.equal(workers.length, 1, 'idle worker is reused');
    const concurrent = workerAI.chooseMove(original); assert.equal(workers.length, 2, 'concurrent work gets an isolated worker');
    abort.abort(); assert.equal((await secondRequest).cancelled, true); assert.equal(workers[0].dead, true); assert.equal(workers[1].dead, false);
    workers[1].respond(); legal(original, await concurrent);
    const reuse = workerAI.chooseMove(original); assert.equal(workers.length, 2); workers[1].respond(); legal(original, await reuse);
    const error = workerAI.chooseMove(original, { difficulty: 'easy', timeLimitMs: 10 });
    workers[1].onerror({ preventDefault() {} }); legal(original, await error); assert.equal(workers[1].dead, true, 'failed worker is discarded before main-thread fallback');
    const afterError = workerAI.chooseMove(original); assert.equal(workers.length, 3); workers[2].respond(); legal(original, await afterError);
    const rootMove={from:54,to:45},restrictedWorker=workerAI.chooseMove(original,{rootMove,maxDepth:2});assert.equal(JSON.stringify(workers[2].message.options.rootMove),JSON.stringify(rootMove));assert.equal(workers[2].message.options.maxDepth,2);workers[2].respond();legal(original,await restrictedWorker);
  }
  console.log('Xiangqi AI passed: three levels, legal red/black moves, material, one-move mate, check evasion, budget fallback, cancellation, deterministic completed search, 12-ply self-play, perpetual-check avoidance and unchanged inputs.');
})().catch(error=>{console.error(error);process.exitCode=1;});
