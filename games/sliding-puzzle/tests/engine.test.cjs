'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../js/engine.js');
let groups = 0;
function test(name, run) { run(); groups++; console.log('✓ ' + name); }
const copy = value => JSON.parse(JSON.stringify(value));
const freeze = state => { Object.freeze(state.board); Object.freeze(state.initial); return Object.freeze(state); };
const applyAll = (state, steps) => { let current = state; for (const tile of steps) current = E.moveTile(current, tile); return current; };
const nearSolved = size => {
  // 只差最后一步的局面：把空格左侧的方块推入右下角。
  const board = [];
  for (let i = 0; i < size * size - 2; i++) board.push(i + 1);
  board.push(0, size * size - 1);
  const game = copy(E.createGame({ size, seed: 5 }));
  game.board = board; game.initial = copy(board); game.moves = 2;
  return game;
};

test('3/4/5/6 初始局面：满排列、非复原、字段完备且独立数组', () => {
  for (const size of E.SIZES) {
    const state = E.createGame({ size, seed: 1 });
    assert.equal(state.board.length, size * size);
    assert.equal(state.moves, 0);
    assert.equal(state.status, 'playing');
    assert.deepEqual([...state.board].sort((a, b) => a - b), Array.from({ length: size * size }, (_, i) => i));
    assert(!E.isSolved(state));
    assert(E.validateState(state));
    assert.notEqual(state.board, state.initial);
    const other = E.createGame({ size, seed: 1 });
    assert.deepEqual(state.board, other.board);
    assert.notEqual(state.board, other.initial);
  }
  const browser = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/engine.js'), 'utf8'), browser);
  assert.equal(JSON.stringify(browser.SlidingPuzzleEngine.createGame({ seed: 2 })), JSON.stringify(E.createGame({ seed: 2 })));
});

test('非法尺寸与种子严格拒绝，数值及日期字符串种子可复现且互不相同', () => {
  for (const size of [0, 2, 7, 4.5, '4', null, NaN, Infinity]) assert.throws(() => E.createGame({ size }), RangeError);
  for (const options of [null, [], true, 1]) assert.throws(() => E.createGame(options), RangeError);
  for (const seed of [null, {}, [], NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => E.createGame({ seed }), RangeError);
  for (const seed of [0, 123, -1, 'sliding-daily-v1:2026-10-25']) assert.deepEqual(E.createGame({ seed }), E.createGame({ seed }));
  assert.notDeepEqual(E.createGame({ seed: 'sliding-daily-v1:2026-10-25' }).board, E.createGame({ seed: 'sliding-daily-v1:2026-10-26' }).board);
});

test('打乱由构造保证可解：各尺寸 40 种子均可复原且不等于已解', () => {
  for (const size of E.SIZES) for (let seed = 1; seed <= 40; seed++) {
    const state = E.createGame({ size, seed });
    const steps = E.solution(state);
    assert(steps && steps.length > 0, '应可解: size ' + size + ' seed ' + seed);
    const done = applyAll(state, steps);
    assert.equal(done.status, 'solved');
    assert(E.validateState(done));
  }
});

test('相邻方块才能移动：移动交换空格并计步，非法输入与不相邻返回原对象', () => {
  const state = freeze(E.createGame({ size: 4, seed: 9 }));
  const blank = state.board.indexOf(0);
  const movable = E.availableMoves(state);
  assert(movable.length >= 2 && movable.length <= 4);
  assert.deepEqual(copy(movable), E.availableMoves(copy(state)));
  const before = JSON.stringify(state);
  const row = Math.floor(blank / 4), col = blank % 4;
  const far = row < 2 && col < 2 ? blank + 2 * 4 + 2 : blank - 2 * 4 - 2;
  for (const index of [far, -1, 99, 0.5, null, '1']) assert.equal(E.moveTile(state, index), state);
  const next = E.moveTile(state, movable[0]);
  assert.notEqual(next, state);
  assert.equal(next.board[movable[0]], 0);
  assert.equal(next.board[blank], state.board[movable[0]]);
  assert.equal(next.moves, 1);
  assert.equal(JSON.stringify(state), before);
  assert(E.validateState(next));
});

test('方向语义：方向指方块滑动方向，空格反侧邻块入位，贴边方向不可移动', () => {
  const size = 4;
  for (let seed = 1; seed <= 20; seed++) {
    const state = E.createGame({ size, seed });
    const blank = state.board.indexOf(0), row = Math.floor(blank / size), col = blank % size;
    const expectations = { up: row < size - 1 ? blank + size : -1, down: row > 0 ? blank - size : -1, left: col < size - 1 ? blank + 1 : -1, right: col > 0 ? blank - 1 : -1 };
    for (const [direction, index] of Object.entries(expectations)) {
      assert.equal(E.directionTile(state, direction), index, direction);
      if (index < 0) assert.equal(E.moveDirection(state, direction), state);
      else {
        const next = E.moveDirection(state, direction);
        assert.equal(next.board[index], 0);
        assert.equal(next.moves, 1);
      }
    }
    assert.equal(E.directionTile(state, 'diagonal'), -1);
    assert.equal(E.moveDirection(state, 'diagonal'), state);
  }
});

test('最后一步触发复原判定，复原局拒绝继续移动', () => {
  for (const size of [3, 4]) {
    const near = nearSolved(size);
    assert(E.validateState(near));
    const done = E.moveTile(near, size * size - 1);
    assert.equal(done.status, 'solved');
    assert(E.isSolved(done));
    assert.equal(E.moveTile(done, done.board.indexOf(0) - 1), done);
    assert.deepEqual(E.availableMoves(done), []);
  }
});

test('重置本局回到初始打乱并清零步数，此后仍可正常游玩', () => {
  const state = E.createGame({ size: 4, seed: 21 });
  let moved = state;
  for (let i = 0; i < 6; i++) moved = E.moveTile(moved, E.availableMoves(moved)[0]);
  assert.equal(moved.moves, 6);
  const reset = E.resetShuffle(moved);
  assert.deepEqual(reset.board, state.initial);
  assert.equal(reset.moves, 0);
  assert.equal(reset.status, 'playing');
  assert.deepEqual(reset.initial, state.initial);
  assert(E.validateState(reset));
  const again = E.moveTile(reset, E.availableMoves(reset)[0]);
  assert.equal(again.moves, 1);
  assert(E.validateState(again));
  assert.equal(E.resetShuffle(42), 42);
});

test('存档严格拒绝：字段缺失、枚举越界、重复数值、状态矛盾与不可解盘面', () => {
  const state = E.createGame({ size: 4, seed: 7 });
  for (const bad of [null, {}, [], 42, 'x', { ...state, version: 2 }, { ...state, size: 5 }, { ...state, size: '4' }]) assert.equal(E.validateState(bad), false);
  for (const field of ['version', 'size', 'board', 'initial', 'moves', 'seed', 'status']) assert.equal(E.validateState({ ...state, [field]: undefined }), false);
  for (const value of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '3']) assert.equal(E.validateState({ ...state, moves: value }), false);
  for (const value of [-1, 0x100000000, 0.5, '42', null]) assert.equal(E.validateState({ ...state, seed: value }), false);
  for (const status of ['won', 'playing2', 'toString', null, 1]) assert.equal(E.validateState({ ...state, status }), false);
  const dup = copy(state); dup.board[0] = dup.board[1]; assert.equal(E.validateState(dup), false);
  const short = copy(state); short.board = short.board.slice(0, 15); assert.equal(E.validateState(short), false);
  const float = copy(state); float.board[0] = 1.5; assert.equal(E.validateState(float), false);
  const wrongSolved = { ...state, status: 'solved' }; assert.equal(E.validateState(wrongSolved), false);
  const solvedLayout = copy(state); solvedLayout.board = Array.from({ length: 16 }, (_, i) => i === 15 ? 0 : i + 1); const initialBlank=state.initial.indexOf(0);solvedLayout.moves=100+(Math.abs(3-Math.floor(initialBlank/4))+Math.abs(3-initialBlank%4))%2;
  assert.equal(E.validateState({ ...solvedLayout, status: 'playing' }), false);
  assert.equal(E.validateState({ ...solvedLayout, status: 'solved' }), true);
  const tamperedInitial = copy(state); tamperedInitial.initial[0] = 99; assert.equal(E.validateState(tamperedInitial), false);
  const unsolvableInitial = copy(state);
  unsolvableInitial.initial = copy(unsolvableInitial.initial);
  const first = unsolvableInitial.initial.findIndex(v => v !== 0), second = first + 1 < unsolvableInitial.initial.length && unsolvableInitial.initial[first + 1] !== 0 ? first + 1 : first + 2;
  [unsolvableInitial.initial[first], unsolvableInitial.initial[second]] = [unsolvableInitial.initial[second], unsolvableInitial.initial[first]];
  unsolvableInitial.board = copy(unsolvableInitial.initial);
  assert.equal(E.validateState(unsolvableInitial), false);
  const zeroMovesChanged = copy(state); zeroMovesChanged.board = applyAll(state, [E.availableMoves(state)[0]]).board; assert.equal(E.validateState(zeroMovesChanged), false);
  const inherited = Object.create(state); assert.equal(E.validateState(inherited), false);
});

test('提示指向当前可移动方块，解序列确定且首步与提示一致', () => {
  for (const size of E.SIZES) for (let seed = 1; seed <= 10; seed++) {
    const state = E.createGame({ size, seed });
    const hint = E.hint(state);
    assert(hint, 'hint 应存在: ' + size + '/' + seed);
    assert(E.availableMoves(state).includes(hint.index));
    assert.equal(hint.value, state.board[hint.index]);
    const steps = E.solution(state);
    assert.equal(steps[0], hint.index);
    assert.deepEqual(E.solution(state), steps);
    const near = nearSolved(size);
    const lastHint = E.hint(near);
    assert.equal(lastHint.index, size * size - 1);
    assert.equal(E.hint(E.moveTile(near, size * size - 1)), null);
    assert.equal(E.hint(42), null);
    assert.equal(E.solution(42), null);
  }
});

test('求解步数有界且全程合法：每步均为当前可移动方块', () => {
  const limits = { 3: 120, 4: 300, 5: 520, 6: 900 };
  for (const size of E.SIZES) for (let seed = 1; seed <= 25; seed++) {
    const state = E.createGame({ size, seed });
    const steps = E.solution(state);
    assert(steps.length <= limits[size], size + '×' + size + ' 解过长: ' + steps.length);
    let current = state;
    for (const tile of steps) {
      assert(E.availableMoves(current).includes(tile), '非法步骤');
      current = E.moveTile(current, tile);
      assert(E.validateState(current));
    }
    assert.equal(current.status, 'solved');
  }
});

test('同行同列连续滑动等于逐块移动，每一块计一步且不修改输入', () => {
  for (const size of E.SIZES) for (let seed = 0; seed < 10; seed++) {
    const state = freeze(E.createGame({size, seed})), before = JSON.stringify(state), blank = state.board.indexOf(0);
    const slides = E.availableSlides(state);
    assert.equal(slides.length, 2 * (size - 1));
    for (const index of slides) {
      const step = Math.floor(index / size) === Math.floor(blank / size) ? Math.sign(index - blank) : Math.sign(index - blank) * size;
      let expected = state;
      for (let moved = blank + step;; moved += step) { expected = E.moveTile(expected, moved); if (moved === index) break; }
      const actual = E.slideTile(state,index);
      assert.deepEqual(actual,expected);assert(E.validateState(actual));
    }
    const diagonal = state.board.findIndex((value,index)=>value && !slides.includes(index));
    for (const index of [blank,diagonal,-1,state.board.length,0.5,null,'1']) assert.equal(E.slideTile(state,index),state);
    assert.equal(JSON.stringify(state),before);
  }
});

test('安全步数边界拒绝溢出，存档验证初始距离下界及空格色差奇偶', () => {
  const initial = E.createGame({size:4,seed:15}), once = E.moveTile(initial,E.availableMoves(initial)[0]);
  const capped = {...once,moves:Number.MAX_SAFE_INTEGER};assert(E.validateState(capped));
  assert.equal(E.moveTile(capped,E.availableMoves(once)[0]),capped);
  assert.equal(E.slideTile(capped,E.availableSlides(once)[0]),capped);
  assert.deepEqual(E.availableMoves(capped),[]);assert.deepEqual(E.availableSlides(capped),[]);assert.equal(E.directionTile(capped,'left'),-1);assert.equal(E.hint(capped),null);
  const room = {...initial,moves:Number.MAX_SAFE_INTEGER-1};assert(E.validateState(room));
  const blank=room.board.indexOf(0),far=E.availableSlides(initial).find(index=>Math.abs(Math.floor(index/4)-Math.floor(blank/4))+Math.abs(index%4-blank%4)>=2);
  assert.equal(E.slideTile(room,far),room);
  assert.equal(E.validateState({...once,moves:2}),false);
  let moved=initial;
  for(let i=0;i<8;i++){const slide=E.availableSlides(moved).find(index=>index!==moved.initial.indexOf(0))??E.availableSlides(moved)[0];moved=E.slideTile(moved,slide);}
  const impossible={...moved,moves:0};assert.equal(E.validateState(impossible),false);
});

test('求解所有阶段共用时间/节点预算，可取消且不会返回部分或非法解', () => {
  const state=freeze(E.createGame({size:6,seed:72})),before=JSON.stringify(state);
  assert.equal(E.analyzeSolution(state,{maxNodes:0}).status,'node-limit');
  assert.equal(E.analyzeSolution(state,{timeLimitMs:0}).status,'timeout');
  assert.equal(E.analyzeSolution(state,{signal:{aborted:true}}).status,'cancelled');
  let checks=0;const cancelled=E.analyzeSolution(state,{shouldCancel:()=>++checks>4});assert.equal(cancelled.status,'cancelled');assert(cancelled.nodes<=4);assert.equal(cancelled.steps,null);
  let time=0;const timeout=E.analyzeSolution(state,{timeLimitMs:5,now:()=>time++});assert.equal(timeout.status,'timeout');assert.equal(timeout.elapsedMs,5);assert.equal(timeout.steps,null);
  assert.equal(E.solution(state,{maxNodes:0}),null);assert.equal(E.hint(state,{maxMs:0}),null);
  for(const options of [null,[],{timeLimitMs:-1},{timeLimitMs:Infinity},{maxNodes:-1},{maxNodes:1.5},{shouldCancel:1},{now:1}])assert.equal(E.analyzeSolution(state,options).status,'invalid');
  assert.equal(JSON.stringify(state),before);
});

test('3阶A*与独立浅层BFS最短距离相符，4至6阶只声明非最优解', () => {
  const goal=[1,2,3,4,5,6,7,8,0],queue=[{board:goal,depth:0}],seen=new Set([goal.join(',')]);
  for(let head=0;head<queue.length;head++) {
    const node=queue[head];if(node.depth===7)continue;const blank=node.board.indexOf(0),r=Math.floor(blank/3),c=blank%3;
    for(const index of [r>0?blank-3:-1,r<2?blank+3:-1,c>0?blank-1:-1,c<2?blank+1:-1].filter(i=>i>=0)) {
      const board=node.board.slice();[board[blank],board[index]]=[board[index],board[blank]];const key=board.join(',');if(seen.has(key))continue;seen.add(key);queue.push({board,depth:node.depth+1});
    }
  }
  for(let i=1;i<queue.length;i+=5) {
    const {board,depth}=queue[i],state={...E.createGame({size:3,seed:i}),board:board.slice(),initial:board.slice(),moves:0};freeze(state);
    const result=E.analyzeSolution(state);assert.equal(result.status,'solved');assert.equal(result.method,'a-star');assert.equal(result.optimal,true);assert.equal(result.steps.length,depth);assert.equal(applyAll(state,result.steps).status,'solved');
  }
  for(const size of [4,5,6]) {const state=freeze(E.createGame({size,seed:6})),result=E.analyzeSolution(state);assert.equal(result.status,'solved');assert.equal(result.optimal,false);assert.equal(result.method,'layered');assert.equal(applyAll(state,result.steps).status,'solved');}
  const near=nearSolved(3),done=E.moveTile(near,8),result=E.analyzeSolution(done);assert.equal(result.status,'already-solved');assert.deepEqual(result.steps,[]);assert.equal(E.solution(done),null);assert.equal(E.hint(done),null);
});

test('入门与标准打乱跨尺寸独立、种子可复现，逆行过程不立即反向且保留旧挑战算法', () => {
  for (const size of E.SIZES) for (let seed = 0; seed < 40; seed++) for (const difficulty of E.DIFFICULTIES) {
    const state=E.createGame({size,seed,difficulty});assert(E.validateState(state));assert(E.validateInitial(state));assert.deepEqual(state,E.createGame({size,seed,difficulty}));
    if(difficulty==='challenge'){assert.deepEqual(state.board,E.createGame({size,seed}).board);assert.equal(state.shuffleSteps,null);continue;}
    // 独立重放生成协议，检查无立即撤销，且盘面确实来自指定数量的合法逆行。
    let rng=seed>>>0,blank=size*size-1,previous=-1;
    const board=Array.from({length:size*size},(_,i)=>(i+1)%(size*size));
    for(let step=0;step<state.shuffleSteps;step++){
      const r=Math.floor(blank/size),c=blank%size;
      const choices=[r>0?blank-size:-1,r<size-1?blank+size:-1,c>0?blank-1:-1,c<size-1?blank+1:-1].filter(i=>i>=0&&i!==previous);
      rng=(Math.imul(rng,1664525)+1013904223)>>>0;const next=choices[Math.floor(rng/0x100000000*choices.length)];
      assert.notEqual(next,previous);[board[blank],board[next]]=[board[next],board[blank]];previous=blank;blank=next;
    }
    assert.deepEqual(state.board,board);assert(state.shuffleSteps<=(difficulty==='easy'?26:162));
    if(size===3&&difficulty==='easy')assert(E.solution(state).length<=state.shuffleSteps);
  }
  assert.throws(()=>E.createGame({difficulty:'unknown'}));
});

test('难度存档校验拒绝伪造种子、打乱步数及难度，旧存档和每日初始盘面保持兼容',()=>{
  const easy=E.createGame({size:6,seed:17,difficulty:'easy'}),played=E.moveTile(easy,E.availableMoves(easy)[0]);
  assert(E.validateInitial(played));assert(!E.validateInitial({...easy,seed:18}));assert(!E.validateInitial({...easy,difficulty:'standard'}));assert(!E.validateInitial({...easy,shuffleSteps:easy.shuffleSteps+1}));assert(!E.validateState({...easy,difficulty:'unknown'}));
  assert(E.validateInitial(E.createGame({size:4,seed:'sliding-daily-v1:2026-10-26'})));
});

console.log(`数字华容道引擎: ${groups} 组断言通过，含旧算法与 480 个难度种子局回归。`);
