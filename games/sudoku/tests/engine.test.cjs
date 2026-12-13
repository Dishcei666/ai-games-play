'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const grid = s => [...s.replace(/\s/g, '')].map(Number);
const puzzle = grid('530070000 600195000 098000060 800060003 400803001 700020006 060000280 000419005 000080079');
const answer = grid('534678912 672195348 198342567 859761423 426853791 713924856 961537284 287419635 345286179');
let groups = 0;
function test(name, fn) { fn(); groups++; console.log('✓ ' + name); }
test('经典题求解、唯一解与完整判定', () => {
  assert.deepEqual(E.solve(puzzle), answer); assert.equal(E.countSolutions(puzzle), 1);
  assert(E.validatePuzzle(puzzle, answer)); assert(E.isComplete(answer)); assert(!E.isComplete(puzzle));
});
test('候选排除行、列与宫，给定格不可填写', () => {
  assert.deepEqual(E.candidates(puzzle, 2), [1, 2, 4]);
  assert.deepEqual(E.candidates(puzzle, 0), []);
  const a = Array(81).fill(0); a[0] = 1; a[10] = 2; a[28] = 3;
  assert(!E.candidates(a, 1).some(n => [1, 2, 3].includes(n)));
});
test('冲突包含每一个重复格，且不报告空格', () => {
  const a = Array(81).fill(0); a[0] = a[1] = a[2] = a[27] = 5; a[40] = 7;
  assert.deepEqual(E.conflicts(a), [0, 1, 2, 27]);
  assert.deepEqual(E.conflicts(Array(81).fill(0)), []);
});
test('重复数字、非法输入、无解和多解不会误判唯一', () => {
  const duplicate = puzzle.slice(); duplicate[2] = 5;
  assert.equal(E.solve(duplicate), null); assert.equal(E.countSolutions(duplicate), 0);
  const impossible = puzzle.slice(); impossible[2] = 1; impossible[3] = 2;
  assert.equal(E.conflicts(impossible).length, 0); assert.equal(E.countSolutions(impossible), 0);
  assert.equal(E.countSolutions(Array(81).fill(0), 2), 2);
  assert.equal(E.countSolutions(Array(81).fill(0), 1), 1);
  for (const invalid of [null, [], Array(81), Array(81).fill(-1), Array(81).fill('1'), Array(81).fill(10), Array(80).fill(0)]) {
    assert.equal(E.solve(invalid), null); assert.equal(E.countSolutions(invalid), 0); assert(!E.isComplete(invalid));
  }
  assert(!E.validatePuzzle(Array(81).fill(0), answer));
  assert(!E.validatePuzzle(puzzle, answer.map((n, i) => i === 0 ? 1 : n)));
});
test('生成器三档各40种子均唯一解，难度来自实际逻辑分析，未匹配如实标明', () => {
  const levels = ['easy','medium','hard'], seen = new Set();let mismatches=0;
  for (const level of levels) for (let seed = 0; seed < 40; seed++) {
    const item = E.generate(level, 'regression-' + seed);
    assert.equal(item.requestedDifficulty, level); assert.equal(item.seed, 'regression-' + seed);
    assert.equal(item.difficulty,E.analyzeLogic(item.puzzle).difficulty);assert.equal(item.matchedDifficulty,item.difficulty===level);if(!item.matchedDifficulty)mismatches++;
    assert(E.validatePuzzle(item.puzzle, item.solution));
    assert(item.puzzle.filter(Boolean).length>=17);assert.equal(item.rating.version,'logic-v1');
    if(item.difficulty==='easy'||item.difficulty==='medium')assert.equal(item.rating.solved,true);
    assert.deepEqual(E.solve(item.puzzle), item.solution);
    seen.add(item.puzzle.join(''));
  }
  assert(seen.size > 110, '生成题目应有足够变化');
  assert(mismatches>0,'固定测试种子包含有界择题未匹配的情况');
});
test('相同种子可复现，不同种子有变化，未知难度安全回退', () => {
  assert.deepEqual(E.generate('hard', 42), E.generate('hard', 42));
  assert.notDeepEqual(E.generate('medium', 'a').puzzle, E.generate('medium', 'b').puzzle);
  assert.equal(E.generate('unknown', 42).difficulty, 'easy');
});
test('提示先给可解释的唯一候选，且不修改输入', () => {
  const values = answer.slice(); values[80] = 0;
  const before = values.slice(), p = values.slice(), h = E.hint(p, values);
  assert.equal(h.index, 80); assert.equal(h.value, 9); assert.equal(h.technique, '唯一候选');
  assert(h.explanation.includes('排除')); assert.deepEqual(values, before); assert.deepEqual(p, before);
});
test('提示识别错误猜测，提供答案辅助时明确说明', () => {
  const values = puzzle.slice(); values[2] = 1;
  const h = E.hint(puzzle, values); assert.equal(h.index, 2); assert.equal(h.value, 4);
  assert.equal(h.technique, '纠正填写'); assert(h.explanation.includes('参考答案'));
  assert.equal(E.hint(puzzle, answer), null);
  const changedGiven = puzzle.slice(); changedGiven[0] = 1; assert.equal(E.hint(puzzle, changedGiven), null);
});
test('唯一位置与答案参考两条提示路径均可达', () => {
  const p = grid('100007090 030020008 009600500 005300900 010080002 600004000 300000010 040000007 007000300');
  assert.equal(E.countSolutions(p), 1);
  const hidden = E.hint(p, p); assert.equal(hidden.technique, '唯一位置');
  const next = p.slice(); next[hidden.index] = hidden.value;
  const reference = E.hint(p, next); assert.equal(reference.technique, '参考答案');
  assert(reference.explanation.includes('使用答案辅助'));
});
test('全部纯规则 API 不修改调用者数组', () => {
  const p = Object.freeze(puzzle.slice()), a = Object.freeze(answer.slice());
  E.solve(p); E.countSolutions(p); E.conflicts(p); E.candidates(p, 2); E.hint(p, p); E.validatePuzzle(p, a);
  assert.deepEqual(p, puzzle); assert.deepEqual(a, answer);
});
test('终盘由随机回溯生成：两种子题面与终盘互不相同且各自唯一解', () => {
  const puzzles = new Set(), solutions = new Set();
  for (const seed of ['rand-1', 'rand-2', 'rand-3', 'rand-4', 'rand-5', 'rand-6']) {
    const item = E.generate('hard', seed);
    assert.deepEqual(E.generate('hard', seed).puzzle, item.puzzle);
    assert(E.validatePuzzle(item.puzzle, item.solution));
    assert.equal(E.countSolutions(item.puzzle), 1);
    puzzles.add(item.puzzle.join('')); solutions.add(item.solution.join(''));
  }
  assert.equal(puzzles.size, 6, '不同种子应生成不同题面'); assert.equal(solutions.size, 6, '不同种子应生成不同终盘');
});
test('终盘不再共享同构基底：同宫行对之间不存在统一数字置换', () => {
  const bandRowsLinked = solution => {
    const shift = new Map();
    for (let c = 0; c < 9; c++) shift.set(solution[c], solution[9 + c]);
    return [[27, 36], [63, 72]].every(([a, b]) => { for (let c = 0; c < 9; c++) if (shift.get(solution[a + c]) !== solution[b + c]) return false; return true; });
  };
  for (const seed of ['base-1', 'base-2', 'base-3', 'base-4', 'base-5', 'base-6'])
    assert(!bandRowsLinked(E.generate('easy', seed).solution), '种子 ' + seed + ' 的终盘疑似仍由同一基底图案变换而来');
});
console.log(`Sudoku engine: ${groups} groups passed, including 120 unique puzzles with genuine logical grading and explicit bounded-generation fallback.`);
