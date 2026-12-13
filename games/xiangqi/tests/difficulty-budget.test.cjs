'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../js/engine.js');
const A = require('../js/ai.js');

function workerFixture({ ticking = false } = {}) {
  const workers = [], timers = new Map();
  let clock = 0, nextTimer = 0;
  class WorkerStub {
    constructor() { this.dead = false; workers.push(this); }
    postMessage(message) { this.message = message; }
    terminate() { this.dead = true; }
  }
  const context = vm.createContext({
    XiangqiEngine: E,
    document: { currentScript: { src: 'https://local.test/games/xiangqi/js/ai.js' } },
    URL,
    Worker: WorkerStub,
    performance: { now: () => ticking ? clock++ : clock },
    setTimeout(callback, delay) { timers.set(++nextTimer, { callback, delay }); return nextTimer; },
    clearTimeout(id) { timers.delete(id); }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/ai.js'), 'utf8'), context);
  return {
    ai: context.XiangqiAI,
    workers,
    timers,
    setClock(value) { clock = value; },
    fail() { workers.at(-1).onerror({ preventDefault() {} }); }
  };
}

function comparable(result) {
  const { difficulty, elapsedMs, ...rest } = result;
  return rest;
}

(async () => {
  const game = E.createGame(), before = JSON.stringify(game);
  for (const thinkingTime of ['normal', 'deep']) {
    const results = [];
    for (const difficulty of ['medium', 'hard']) {
      results.push(await A.search(game, { difficulty, thinkingTime, nodeLimit: 1, cooperative: false }));
    }
    assert.deepEqual(comparable(results[0]), comparable(results[1]));
    assert.equal(results[0].requestedTimeMs, 10000);
    assert.equal(results[0].maxDepth, 8);
    assert.equal(results[0].useRootPvs, true);
  }
  const easy = await A.search(game, { difficulty: 'easy', nodeLimit: 1 });
  assert.equal(easy.requestedTimeMs, 90); assert.equal(easy.maxDepth, 1);
  assert.equal(easy.useRootPvs, false);
  const capped = await A.search(game, {difficulty:'hard', timeLimitMs:10001, nodeLimit:1});
  assert.equal(capped.requestedTimeMs, 10000);
  const longWorker = workerFixture();
  const longFallback = longWorker.ai.chooseMove(game, {difficulty:'hard', nodeLimit:1});
  assert.equal([...longWorker.timers.values()][0].delay, 11500);
  longWorker.setClock(2500); longWorker.fail();
  const longResult = await longFallback;
  assert.equal(longResult.requestedTimeMs, 10000);
  assert.equal(longResult.fallbackTimeMs, 7500);
  const options = { timeLimitMs: 2000, maxDepth: 2, nodeLimit: 500000, cooperative: false };
  const medium = await A.search(game, { ...options, difficulty: 'medium' });
  const hard = await A.search(game, { ...options, difficulty: 'hard' });
  assert.deepEqual(comparable(medium), comparable(hard), 'Both strong difficulties execute the same completed search');
  assert.equal(medium.depth, 2);
  const puzzle = { ...game, board: Array(90).fill(null) };
  for (const [index, piece] of [[4, 'bK'], [84, 'rK'], [9, 'rR'], [24, 'rH'], [20, 'rH']]) puzzle.board[index] = piece;
  const proofs = await Promise.all(['medium', 'hard'].map(difficulty => A.search(puzzle, { difficulty, timeLimitMs: 1000, cooperative: false })));
  assert(proofs[0].forcedWin); assert(proofs[1].forcedWin);
  assert.deepEqual(proofs[0].mateProof, proofs[1].mateProof);

  const partial = workerFixture();
  const fallback = partial.ai.chooseMove(game, { difficulty: 'hard', timeLimitMs: 120, nodeLimit: 1, useRootPvs: true, ttPolicy: 'two-slot', ttCapacity: 8 });
  assert.equal(partial.workers[0].message.options.useRootPvs, true);
  assert.equal(partial.workers[0].message.options.ttPolicy, 'two-slot');
  assert.equal(partial.workers[0].message.options.ttCapacity, 8);
  const stale = partial.workers[0].onmessage;
  partial.setClock(40); partial.fail();
  stale({ data: { move: { from: 54, to: 45 }, nodes: 9999, depth: 99 } });
  const result = await fallback;
  assert.equal(result.requestedTimeMs, 120); assert.equal(result.fallbackTimeMs, 80);
  assert.equal(result.elapsedMs, 40); assert.equal(result.nodes, 1);
  assert.equal(result.stopReason, 'node-limit');
  assert.equal(result.useRootPvs, true); assert.equal(result.ttPolicy, 'two-slot');
  assert(partial.workers[0].dead); assert.equal(partial.timers.size, 0);

  const watchdog = workerFixture();
  const expired = watchdog.ai.chooseMove(game, { difficulty: 'hard', timeLimitMs: 120 });
  const task = [...watchdog.timers.values()][0];
  assert.equal(task.delay, 1620);
  watchdog.setClock(1620); task.callback();
  const noTime = await expired;
  assert.equal(noTime.fallbackTimeMs, 0); assert.equal(noTime.requestedTimeMs, 120);
  assert.equal(noTime.depth, 0); assert.equal(noTime.nodes, 0); assert(noTime.budgetReached);
  assert(E.getLegalMoves(game.board, game.turn).some(m => m.from === noTime.move.from && m.to === noTime.move.to));

  const cancelled = workerFixture({ ticking: true }), controller = new AbortController();
  const pending = cancelled.ai.chooseMove(game, { difficulty: 'hard', timeLimitMs: 200, signal: controller.signal });
  cancelled.fail();
  for (let turn = 0; turn < 1000 && cancelled.timers.size === 0; turn++) await Promise.resolve();
  assert(cancelled.timers.size > 0, 'Fallback yields to the main event loop');
  controller.abort();
  for (const { callback } of [...cancelled.timers.values()]) callback();
  assert.equal((await pending).cancelled, true);
  assert.equal(JSON.stringify(game), before);
  console.log('Xiangqi difficulty/budget passed: shared strong search and proof policy, locked maximum budgets, remaining-only worker fallback, stale message isolation, zero-budget legal delivery and cooperative cancellation.');
})().catch(error => { console.error(error); process.exitCode = 1; });
