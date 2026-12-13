'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const E = require('../js/engine.js'), S = require('../js/solver.js'), G = require('../js/generation.js');
let passed = 0; function test(name, fn) { fn(); console.log('✓ ' + name); passed++; }
test('标准盘无猜候选保持首格安全，成功标记均能独立再次推理到终局', () => {
  let verified = 0;
  for (const [difficulty, p] of Object.entries(E.PRESETS)) {
    let verifiedInPreset = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const firstIndex = Math.floor(p.rows * p.cols / 2), result = G.generate({ ...p, seed, firstIndex, maxTimeMs: 500, maxAttempts: 4 });
      assert(E.validateState(result.state)); assert.equal(result.state.firstIndex, firstIndex);
      for (const i of [firstIndex, ...E.neighbors(p.rows, p.cols, firstIndex)]) assert.equal(result.state.board[i], 0);
      assert(result.attempts >= 0 && result.attempts <= 4);
      if (result.verified) {
        verified++;
        verifiedInPreset++;
        assert.equal(G.verify(result.state, { maxTimeMs: 1500 }).verified, true);
      } else {
        assert.equal(result.state.seed, seed);
        assert.deepEqual(result.state.board, E.reveal(E.createGame({ ...p, seed }), firstIndex).board);
      }
    }
    assert(verifiedInPreset > 0, `应有已通过整盘验证的 ${difficulty} 局`);
  }
  assert(verified >= 12);
});
test('真实种子生成截图同型二选一，拒绝无猜认证，继续尝试可换成已验证新盘', () => {
  const { at, wrongFlag, explodedMine, chordClue } = require('./screenshot-20261103.fixture.cjs');
  // 使用可复现的普通随机盘。原截图的种子和操作顺序未知。
  const options = { ...E.PRESETS.easy, seed: 2822, firstIndex: at(5, 5), maxTimeMs: 1500 };
  const original = E.reveal(E.createGame(options), options.firstIndex);
  assert.equal(original.board[wrongFlag], 0);
  assert.equal(original.board[explodedMine], 1);
  // 只与 R8C1 相邻的另外两个格子是雷，开不了数字来区分这对未知格。
  assert.equal(original.board[at(7, 1)], 1);
  assert.equal(original.board[at(7, 2)], 1);
  assert.equal(original.counts[at(8, 2)], 4);
  assert.equal(original.counts[chordClue], 1);
  for (const i of [options.firstIndex, ...E.neighbors(9, 9, options.firstIndex)]) assert.equal(original.board[i], 0);
  const proof = G.verify(original, { maxTimeMs: options.maxTimeMs });
  assert.equal(proof.verified, false);
  assert.equal(proof.reason, 'stuck');
  const fallback = G.generate({ ...options, maxAttempts: 1 });
  assert.equal(fallback.verified, false);
  assert.equal(fallback.reason, 'stuck');
  assert.deepEqual(fallback.state, original);
  const retry = G.generate({ ...options, maxAttempts: 2 });
  assert.equal(retry.verified, true);
  assert.equal(retry.attempts, 2);
  assert.equal(retry.state.firstIndex, options.firstIndex);
  assert.notDeepEqual(retry.state.board, original.board);
  assert.equal(G.verify(retry.state).verified, true);
});
test('硬盘明确卡住时达到尝试上限就返回普通盘，不把部分推导当完整证明', () => {
  const result = G.generate({ ...E.PRESETS.hard, seed: 1, firstIndex: 240, maxAttempts: 1, maxTimeMs: 1000 });
  assert.equal(result.verified, false); assert.equal(result.reason, 'stuck'); assert.equal(result.attempts, 1);
  assert.equal(result.state.moves, 1); assert.equal(result.state.status, 'playing'); assert.equal(result.state.seed, 1);
});
test('总时间预算到达可以零尝试退出，并保留有效普通首击局面', () => {
  const original = Date.now; let time = 0;
  try { Date.now = () => time += 100; const result = G.generate({ ...E.PRESETS.easy, seed: 2, firstIndex: 40, maxTimeMs: 1 }); assert.equal(result.verified, false); assert.equal(result.reason, 'time-limit'); assert.equal(result.attempts, 0); assert(E.validateState(result.state)); }
  finally { Date.now = original; }
});
test('自定义盘和无效首次点击不接受无猜请求', () => {
  assert.throws(() => G.generate({ rows: 10, cols: 10, mines: 15, firstIndex: 3 }));
  for (const firstIndex of [-1, 81, null, '40']) assert.throws(() => G.generate({ ...E.PRESETS.easy, seed: 1, firstIndex }));
});
test('存档无猜复验不相信标签和已完成状态，始终从真正首击局面重算', () => {
  const stuck = E.reveal(E.createGame({ ...E.PRESETS.hard, seed: 1 }), 240);
  let won = stuck;
  for (let i = 0; i < won.board.length; i++) if (!won.board[i]) won = E.reveal(won, i);
  assert.equal(won.status, 'won'); assert.equal(G.verify({ ...won, verified: true, generationStatus: 'verified' }).verified, false);
  const another = E.reveal(E.createGame({ ...E.PRESETS.hard, seed: 2 }), 240), forged = { ...stuck, board: another.board, counts: another.counts, revealed: another.revealed };
  assert(E.validateState(forged)); assert.equal(G.verify(forged).reason, 'layout-mismatch');
});
test('批量确定推导只读公开信息、建议全部正确且不改变输入', () => {
  let deductions = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const game = E.reveal(E.createGame({ ...E.PRESETS.medium, seed }), 128), p = E.getPublicState(game), before = JSON.stringify(p);
    const guarded = new Proxy(p, { get(target, key) { if (['board', 'seed', 'counts', 'firstIndex'].includes(key)) throw Error('private'); return target[key]; } });
    const result = S.getDeductions(guarded); assert(result);
    result.safe.forEach(i => assert.equal(game.board[i], 0)); result.mines.forEach(i => assert.equal(game.board[i], 1)); deductions += result.safe.length + result.mines.length;
    assert.equal(JSON.stringify(p), before);
  }
  assert(deductions > 100);
});
test('教学提示返回可见数字依据和未知约束范围，超时不返回猜测', () => {
  const p = { rows: 3, cols: 3, mineCount: 1, status: 'playing', cells: Array.from({ length: 9 }, (_, i) => ({ revealed: i === 0, flagged: false, value: i === 0 ? 0 : null })) };
  const hint = S.getHint(p); assert.deepEqual(hint.sources, [0]); assert(hint.constraints.includes(hint.index));
  assert(hint.sources.every(i => p.cells[i].revealed)); assert(hint.constraints.every(i => !p.cells[i].revealed));
  assert.equal(S.getHint(p, { deadline: 0 }), null);
});
test('Worker 协议实载引擎和公开求解器，验证与生成返回正常结果', () => {
  const base = path.resolve(__dirname, '../js'), replies = [], ctx = { console, Date, Math, JSON, postMessage: result => replies.push(result) };
  ctx.self = ctx; vm.createContext(ctx);
  ctx.importScripts = (...files) => files.forEach(file => vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), ctx, { filename: file }));
  vm.runInContext(fs.readFileSync(path.join(base, 'compute-worker.js'), 'utf8'), ctx);
  ctx.onmessage({ data: { id: 9, payload: { type: 'generate', options: { ...E.PRESETS.easy, seed: 1, firstIndex: 40 } } } });
  assert.equal(replies[0].id, 9); assert.equal(replies[0].value.verified, true);
  const state = replies[0].value.state;
  ctx.onmessage({ data: { id: 10, payload: { type: 'verify', state } } }); assert.equal(replies[1].value.verified, true);
  ctx.onmessage({ data: { id: 11, payload: { type: 'unknown' } } }); assert.equal(replies[2].error, true);
});
console.log(`Minesweeper generation: ${passed} groups passed (36 generated layouts, proof replay, limits, public deductions, worker protocol).`);
