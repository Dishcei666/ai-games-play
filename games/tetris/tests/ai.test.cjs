'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const E = require('../js/engine.js'), A = require('../js/ai.js');
const clone = value => JSON.parse(JSON.stringify(value));
function freeze(value) { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value);for (const item of Object.values(value)) freeze(item); }return value; }
function replay(game, decision) {
  assert(Array.isArray(decision.actions) && decision.actions.length > 0, 'A playing position needs an executable plan');
  assert.equal(decision.actions.at(-1).type, 'hardDrop');
  assert(decision.actions.slice(0, -1).every(action => action.type !== 'hardDrop'), 'A plan places exactly one piece');
  let current = game;
  for (const action of decision.actions) {
    const before = current;
    if (action.type === 'move') { assert([-1, 1].includes(action.dx));current = E.move(current, action.dx); }
    else if (action.type === 'rotate') { assert([-1, 1].includes(action.direction));current = E.rotate(current, action.direction); }
    else if (action.type === 'softDrop') current = E.softDrop(current);
    else if (action.type === 'hold') { assert.equal(current.canHold, true);current = E.hold(current); }
    else if (action.type === 'hardDrop') {
      if (decision.landing) assert.deepEqual(E.cells(E.ghost(current)), E.cells(decision.landing), 'Reported landing must be reached by the actual path');
      current = E.hardDrop(current);
    } else assert.fail('Unknown AI action');
    assert(current, 'Engine accepts every action');
    if (action.type !== 'hardDrop') {
      assert.equal(current.pieces, game.pieces, 'Intermediate paths cannot place a different piece');
      assert.deepEqual(current.board, before.board, 'Moving or rotating cannot edit locked cells');
      if (action.type === 'hold') assert.equal(current.canHold, false);
      else assert.notDeepEqual(current.active, before.active, 'Returned paths contain no blocked/no-op input');
    }
  }
  assert.equal(current.pieces, game.pieces + 1, 'Every real plan locks exactly one current piece');
  return current;
}
let groups = 0;
function test(name, fn) { fn();groups++;console.log('✓ ' + name); }
test('UMD浏览器/Node接口一致，所有难度返回真实规则可执行的动作路径', () => {
  const context = { TetrisEngine: E, performance };context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/ai.js'), 'utf8'), context);
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const game = E.createGame({ seed: 17 }), before = JSON.stringify(game);
    const decision = A.plan(game, { difficulty, nodeLimit: 120, timeLimitMs: 100 });
    const browser = context.TetrisAI.plan(game, { difficulty, nodeLimit: 120, timeLimitMs: 100 });
    assert.deepEqual(JSON.parse(JSON.stringify(browser.actions)), decision.actions);replay(game, decision);
    assert.equal(JSON.stringify(game), before);assert.equal(decision.difficulty, difficulty);
    assert(decision.nodes <= 120 && decision.nodes >= 1);assert(Number.isFinite(decision.score));
  }
});
test('能补齐单行与四行缺口，判断依据是真实清行而非AI评分标签', () => {
  const one = E.createGame({ seed: 2 });one.active = { type: 'I', rotation: 0, x: 3, y: 2 };
  one.board[E.HEIGHT - 1] = Array.from({ length: E.WIDTH }, (_, x) => x < 6 ? 8 : 0);
  const first = replay(one, A.plan(one, { difficulty: 'medium', timeLimitMs: 100, nodeLimit: 1000 }));
  assert.equal(first.lines - one.lines, 1);
  const four = E.createGame({ seed: 2 });four.active = { type: 'I', rotation: 0, x: 3, y: 2 };
  for (let y = E.HEIGHT - 4; y < E.HEIGHT; y++) four.board[y] = Array.from({ length: E.WIDTH }, (_, x) => x === 9 ? 0 : 8);
  const cleared = replay(four, A.plan(four, { difficulty: 'hard', timeLimitMs: 100, nodeLimit: 1500 }));
  assert.equal(cleared.lines - four.lines, 4);
});
test('低位障碍隔开两侧时不穿墙或瞬移到看起来更平坦的落点', () => {
  const game = E.createGame({ seed: 3 });game.active = { type: 'O', rotation: 0, x: 1, y: 18 };
  game.canHold = false;
  for (let y = 15; y < E.HEIGHT; y++) game.board[y][5] = 8;
  for (let y = E.HEIGHT - 2; y < E.HEIGHT; y++) for (let x = 0; x < 5; x++) game.board[y][x] = 8;
  assert(E.cells(game.active).every(c => !game.board[c.y][c.x]));
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const decision = A.plan(game, { difficulty, timeLimitMs: 100, nodeLimit: 1000 }), next = replay(game, decision);
    assert(E.cells(decision.landing).every(c => c.x < 5), 'The lower O cannot pass through the solid column');
    for (const row of next.board) assert(row.slice(6).every(v => v === 0), 'The isolated right side cannot receive teleported blocks');
  }
});
test('只用公开盘面与预告，不读取真实袋、种子或对手；相同节点预算可复现', () => {
  const game = E.createGame({ seed: 81 }), expected = A.plan(game, { difficulty: 'hard', timeLimitMs: 100, nodeLimit: 100 });
  const guarded = clone(game);
  for (const key of ['seed', 'rngState', 'bag', 'opponent', 'opponentBoard']) Object.defineProperty(guarded, key, { enumerable: true, get() { throw Error('Private access: ' + key); } });
  const actual = A.plan(guarded, { difficulty: 'hard', timeLimitMs: 100, nodeLimit: 100 });
  assert.deepEqual(actual.actions, expected.actions);assert.equal(actual.score, expected.score);
  const altered = clone(game);altered.rngState = 192837;altered.bag = (E.TYPES || ['I', 'O', 'T', 'S', 'Z', 'J', 'L']).slice().reverse();
  assert.deepEqual(A.plan(altered, { difficulty: 'hard', timeLimitMs: 100, nodeLimit: 100 }).actions, expected.actions);
  const frozen = freeze(clone(game));replay(frozen, A.plan(frozen, { nodeLimit: 80, timeLimitMs: 100 }));
});
test('时间/节点受限时仍返回合法硬降保底，已结束/坏盘与取消不输出误操作', () => {
  const game = E.createGame({ seed: 5 });
  for (const options of [{ nodeLimit: 1, timeLimitMs: 100 }, { nodeLimit: 3000, timeLimitMs: 1 }]) {
    const decision = A.plan(game, options);assert(decision.elapsedMs < 500);assert(decision.nodes <= (options.nodeLimit || 450));replay(game, decision);
  }
  const aborted = new AbortController();aborted.abort();assert.deepEqual(A.plan(game, { signal: aborted.signal }).actions, []);
  assert.deepEqual(A.plan({ ...game, status: 'ended' }).actions, []);
  assert.deepEqual(A.plan({ ...game, active: { ...game.active, type: 'bad' } }).actions, []);
  assert.deepEqual(A.plan({ ...game, board: [] }).actions, []);
  assert.deepEqual(A.plan({ ...game, next: ['I'] }).actions, [], 'Missing preview is not filled from the real private bag');
});
test('稀疏棋盘、稀疏行和稀疏预告安全拒绝，不把缺格当空格或触发ghost异常', () => {
  const sparseBoard = E.createGame({ seed: 7 });delete sparseBoard.board[E.HEIGHT - 2];
  const sparseRow = E.createGame({ seed: 7 });delete sparseRow.board[E.HEIGHT - 1][0];
  const emptyRow = E.createGame({ seed: 7 });emptyRow.board[E.HEIGHT - 1] = Array(E.WIDTH);
  const sparseNext = E.createGame({ seed: 7 });delete sparseNext.next[2];
  for (const game of [sparseBoard, sparseRow, emptyRow, sparseNext]) {
    let decision;
    assert.doesNotThrow(() => { decision = A.plan(game); }, 'Validation must reject holes before engine collision/drop routines');
    assert.equal(decision.reason, 'invalid-state');assert.deepEqual(decision.actions, []);
  }
  assert.equal(E.HEIGHT - 2 in sparseBoard.board, false);assert.equal(0 in sparseRow.board[E.HEIGHT - 1], false);assert.equal(2 in sparseNext.next, false);
});
test('二十个种子三档连续落子不改输入，也不提交非法过期块', () => {
  for (let seed = 1; seed <= 20; seed++) for (const difficulty of ['easy', 'medium', 'hard']) {
    let game = E.createGame({ seed });
    for (let piece = 0; piece < 10 && game.status === 'playing'; piece++) {
      const original = game, before = JSON.stringify(game), decision = A.plan(game, { difficulty, nodeLimit: 150, timeLimitMs: 100 });
      game = replay(game, decision);assert.equal(JSON.stringify(original), before);
    }
  }
});
test('暂存与当前块共同规划，实际四消抵消待收垃圾，并在只剩单列井时求生', () => {
  const S = require('../js/session.js');
  for (const [rows, pending] of [[4, 4], [12, 8]]) {
    let state = S.start(S.create({ mode: 'versus', opponent: 'local', seed: 17 }));
    const game = state.games[0];game.active = { type: 'T', rotation: 0, x: 3, y: 3 };game.hold = 'I';game.canHold = true;
    for (let y = E.HEIGHT - rows; y < E.HEIGHT; y++) game.board[y] = Array.from({ length: E.WIDTH }, (_, x) => x === 9 ? 0 : 8);
    state.pending[0] = Array(pending).fill(9);
    const original = JSON.stringify(state);
    const decision = A.plan(game, { difficulty: 'hard', nodeLimit: 1200, timeLimitMs: 100, battle: { pendingCount: pending, opponent: { board: state.games[1].board, combo: -1, backToBack: false, pendingCount: 0 } } });
    assert.equal(JSON.stringify(state), original, 'planning cannot edit a session');
    assert.equal(decision.holdUsed, true);assert.equal(decision.cancelledRows, 4);
    assert.equal(decision.receivedRows, pending - 4);
    assert.equal(decision.strategy, pending === 8 ? 'survive' : 'cancel');
    replay(game, decision);
    for (const action of decision.actions) state = S.act(state, 0, action);
    assert.equal(state.games[0].lines, 4);assert.equal(state.games[0].status, 'playing');
    assert.equal(state.pending[0].length, 0);assert.equal(state.sent[0], 0);
    if (pending === 8) assert(state.games[0].board.slice(-4).every(row => row.filter(v => v === 8).length === 9), 'uncancelled rows really enter through the referee');
  }
});
test('公开攻防只读取数量和已锁棋盘，不读取真实洞序列、对手预告/暂存或私有袋', () => {
  const game = E.createGame({ seed: 83 });game.active = { type: 'T', rotation: 0, x: 3, y: 3 };game.hold = 'I';
  for (let y = E.HEIGHT - 4; y < E.HEIGHT; y++) game.board[y] = Array.from({ length: E.WIDTH }, (_, x) => x === 9 ? 0 : 8);
  const quietBoard = E.createGame().board, dangerousBoard = quietBoard.map(row => row.slice());
  for (let y = 8; y < E.HEIGHT; y++) dangerousBoard[y][0] = 8;
  const makeBattle = board => {
    const opponent = { board, combo: -1, backToBack: false, pendingCount: 0 };
    for (const key of ['bag', 'rngState', 'seed', 'next', 'hold', 'active', 'pending', 'holes']) Object.defineProperty(opponent, key, { get() { throw Error('Private opponent access: ' + key); } });
    const battle = { pendingCount: 0, opponent };
    for (const key of ['pending', 'holes', 'rngState', 'seed']) Object.defineProperty(battle, key, { get() { throw Error('Private garbage access: ' + key); } });
    return battle;
  };
  const options = { difficulty: 'hard', nodeLimit: 1000, timeLimitMs: 100 };
  const quiet = A.plan(game, { ...options, battle: makeBattle(quietBoard) });
  const concealed = quietBoard.map(row => row.slice());
  for (let y = 0; y < E.HIDDEN; y++) Object.defineProperty(concealed, y, { get() { throw Error('Hidden opponent row was read'); } });
  const masked = A.plan(game, { ...options, battle: makeBattle(concealed) });
  assert.equal(masked.strategy, quiet.strategy);assert.deepEqual(masked.actions, quiet.actions);assert.equal(masked.score, quiet.score);
  const danger = A.plan(game, { ...options, battle: makeBattle(dangerousBoard) });
  assert.equal(quiet.strategy, 'steady');assert.equal(danger.strategy, 'attack');
  assert(danger.score > quiet.score, 'an actual attack gains value against a visibly high opponent');
  assert.equal(danger.garbageModel, 'public-count-three-fixed-hypotheses');replay(game, danger);
  const held = E.hold(game);assert.equal(held.canHold, false);
  assert.equal(A.plan(held, options).actions.some(action => action.type === 'hold'), false, 'cannot hold twice in a single placement');
});
test('二层暂存搜索预算共用，未完成全部候选时不冒充完成深度二', () => {
  const game = E.createGame({ seed: 67 });
  const small = A.plan(game, { difficulty: 'hard', nodeLimit: 100, timeLimitMs: 100 });
  assert(small.nodes <= 100);assert.equal(small.lookahead, false);assert.equal(small.lookaheadDepth, 1);replay(game, small);
  const enough = A.plan(game, { difficulty: 'hard', nodeLimit: 1500, timeLimitMs: 100 });
  assert.equal(enough.lookahead, true);assert.equal(enough.lookaheadDepth, 2);assert(enough.nodes <= 1500);replay(game, enough);
});
console.log('Tetris AI: ' + groups + ' groups passed (reachable hold paths, real garbage cancellation/survival, count-only public battle view, shared budgets and 20-seed three-level play).');
