(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SudokuEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const SIZE = 81, ALL = 0x3fe;
  const rows = Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => r * 9 + c));
  const cols = Array.from({ length: 9 }, (_, c) => Array.from({ length: 9 }, (_, r) => r * 9 + c));
  const boxes = Array.from({ length: 9 }, (_, b) => Array.from({ length: 9 }, (_, i) => (Math.floor(b / 3) * 3 + Math.floor(i / 3)) * 9 + b % 3 * 3 + i % 3));
  const units = [...rows, ...cols, ...boxes];
  const peers = Array.from({ length: SIZE }, (_, i) => [...new Set(units.filter(u => u.includes(i)).flat())].filter(j => j !== i));
  const valid = a => Array.isArray(a) && a.length === SIZE && Array.from(a).every(v => Number.isInteger(v) && v >= 0 && v <= 9);
  const boxOf = i => Math.floor(i / 27) * 3 + Math.floor(i % 9 / 3);
  const digits = mask => { const a = []; for (let d = 1; d <= 9; d++) if (mask & (1 << d)) a.push(d); return a; };
  function candidates(values, index) {
    if (!valid(values) || !Number.isInteger(index) || index < 0 || index >= SIZE || values[index]) return [];
    let mask = ALL;
    for (const i of peers[index]) mask &= ~(1 << values[i]);
    return digits(mask);
  }
  function conflicts(values) {
    if (!valid(values)) return [];
    const found = new Set();
    for (const unit of units) {
      const seen = new Map();
      for (const i of unit) {
        const d = values[i]; if (!d) continue;
        if (seen.has(d)) { found.add(i); found.add(seen.get(d)); } else seen.set(d, i);
      }
    }
    return [...found].sort((a, b) => a - b);
  }
  function search(input, limit) {
    if (!valid(input)) return { count: 0, solution: null };
    const board = input.slice(), rm = Array(9).fill(0), cm = Array(9).fill(0), bm = Array(9).fill(0);
    for (let i = 0; i < SIZE; i++) {
      if (!board[i]) continue;
      const r = Math.floor(i / 9), c = i % 9, b = boxOf(i), bit = 1 << board[i];
      if ((rm[r] | cm[c] | bm[b]) & bit) return { count: 0, solution: null };
      rm[r] |= bit; cm[c] |= bit; bm[b] |= bit;
    }
    let count = 0, solution = null;
    function visit() {
      let best = -1, mask = 0, fewest = 10;
      for (let i = 0; i < SIZE; i++) {
        if (board[i]) continue;
        const bits = ALL & ~(rm[Math.floor(i / 9)] | cm[i % 9] | bm[boxOf(i)]);
        let n = 0; for (let bitsLeft = bits; bitsLeft; bitsLeft &= bitsLeft - 1) n++;
        if (!n) return;
        if (n < fewest) { best = i; mask = bits; fewest = n; if (n === 1) break; }
      }
      if (best < 0) { count++; if (!solution) solution = board.slice(); return; }
      const r = Math.floor(best / 9), c = best % 9, b = boxOf(best);
      while (mask && count < limit) {
        const bit = mask & -mask; mask ^= bit;
        board[best] = 31 - Math.clz32(bit); rm[r] |= bit; cm[c] |= bit; bm[b] |= bit;
        visit();
        board[best] = 0; rm[r] ^= bit; cm[c] ^= bit; bm[b] ^= bit;
      }
    }
    visit(); return { count, solution };
  }
  const solve = values => search(values, 1).solution;
  const countSolutions = (values, limit = 2) => search(values, Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 2).count;
  const isComplete = values => valid(values) && !values.includes(0) && conflicts(values).length === 0;
  function validatePuzzle(puzzle, solution) {
    return valid(puzzle) && isComplete(solution) && puzzle.every((v, i) => v === 0 || v === solution[i]) && countSolutions(puzzle, 2) === 1;
  }
  function seedNumber(seed) {
    let n = 2166136261;
    for (const ch of String(seed)) { n ^= ch.charCodeAt(0); n = Math.imul(n, 16777619); }
    return n >>> 0;
  }
  function random(seed) {
    let a = seedNumber(seed);
    return () => { a |= 0; a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function randomSolution(rng) {
    const board = Array(SIZE).fill(0), rm = Array(9).fill(0), cm = Array(9).fill(0), bm = Array(9).fill(0);
    function fill(i) {
      if (i === SIZE) return true;
      const r = Math.floor(i / 9), c = i % 9, b = boxOf(i);
      for (const d of shuffle(digits(ALL & ~(rm[r] | cm[c] | bm[b])), rng)) {
        const bit = 1 << d;
        board[i] = d; rm[r] |= bit; cm[c] |= bit; bm[b] |= bit;
        if (fill(i + 1)) return true;
        board[i] = 0; rm[r] ^= bit; cm[c] ^= bit; bm[b] ^= bit;
      }
      return false;
    }
    fill(0);
    return board;
  }
  const location = i => `第 ${Math.floor(i / 9) + 1} 行第 ${i % 9 + 1} 列`;
  const unitName = u => u < 9 ? `第 ${u + 1} 行` : u < 18 ? `第 ${u - 8} 列` : `第 ${u - 17} 宫`;
  const maskOf = list => list.reduce((mask, d) => mask | 1 << d, 0);
  const bitCount = mask => { let count = 0; for (; mask; mask &= mask - 1) count++; return count; };
  function combinations(list, count) {
    const result = [];
    function visit(start, chosen) { if (chosen.length === count) { result.push(chosen); return; } for (let n = start; n <= list.length - (count - chosen.length); n++) visit(n + 1, [...chosen, list[n]]); }
    visit(0, []); return result;
  }
  function logicBoard(values) {
    if (!valid(values) || conflicts(values).length) return null;
    return { values: values.slice(), masks: values.map((v, i) => v ? 0 : maskOf(candidates(values, i))) };
  }
  function elimination(data, indices, mask) { return indices.filter(i => !data.values[i] && (data.masks[i] & mask)).map(index => ({ index, values: digits(data.masks[index] & mask) })); }
  function findStep(data) {
    const { values, masks } = data;
    for (let i = 0; i < SIZE; i++) if (!values[i] && bitCount(masks[i]) === 1) {
      const value = digits(masks[i])[0];
      return { action: 'place', index: i, value, technique: '唯一候选', techniqueId: 'naked-single', level: 1, focusCells: [i], unitCells: peers[i], explanation: `${location(i)}：排除同行、同列、同宫已有数字及前面推理排除的候选后，只剩 ${value}。` };
    }
    for (let u = 0; u < units.length; u++) for (let d = 1; d <= 9; d++) {
      if (units[u].some(i => values[i] === d)) continue;
      const cells = units[u].filter(i => masks[i] & 1 << d);
      if (cells.length === 1) return { action: 'place', index: cells[0], value: d, technique: '唯一位置', techniqueId: 'hidden-single', level: 1, focusCells: cells, unitCells: units[u], explanation: `${unitName(u)}中只有${location(cells[0])}保留候选 ${d}，因此这里可以确定为 ${d}。` };
    }
    for (let u = 0; u < units.length; u++) for (let d = 1; d <= 9; d++) {
      const cells = units[u].filter(i => masks[i] & 1 << d);
      if (cells.length < 2) continue;
      const targetUnits = u >= 18 ? [rows[Math.floor(cells[0] / 9)], cols[cells[0] % 9]] : [boxes[boxOf(cells[0])]];
      for (const target of targetUnits) if (cells.every(i => target.includes(i))) {
        const removed = elimination(data, target.filter(i => !units[u].includes(i)), 1 << d);
        if (removed.length) return { action: 'eliminate', technique: '锁定候选', techniqueId: 'locked-candidate', level: 2, focusCells: cells, unitCells: [...new Set([...units[u], ...target])], eliminations: removed,
          explanation: `${unitName(u)}中的 ${d} 都被限制在同一${u >= 18 ? (target === rows[Math.floor(cells[0] / 9)] ? '行' : '列') : '宫'}内，因此可从共同区域的其他格排除候选 ${d}：${removed.map(e => location(e.index)).join('、')}。` };
      }
    }
    for (const count of [2, 3]) for (let u = 0; u < units.length; u++) {
      const empty = units[u].filter(i => !values[i]);
      const eligible = empty.filter(i => bitCount(masks[i]) >= 2 && bitCount(masks[i]) <= count);
      for (const cells of combinations(eligible, count)) {
        const union = cells.reduce((mask, i) => mask | masks[i], 0);
        if (bitCount(union) !== count) continue;
        const removed = elimination(data, empty.filter(i => !cells.includes(i)), union);
        if (removed.length) return { action: 'eliminate', technique: count === 2 ? '显性数对' : '显性三数组', techniqueId: count === 2 ? 'naked-pair' : 'naked-triple', level: count === 2 ? 2 : 3, focusCells: cells, unitCells: units[u], eliminations: removed,
          explanation: `${unitName(u)}的${cells.map(location).join('、')}共 ${count} 格仅有候选 ${digits(union).join('、')}，这些数字必占据这 ${count} 格，可从该区域其余格排除。` };
      }
      const available = Array.from({ length: 9 }, (_, n) => n + 1).filter(d => !units[u].some(i => values[i] === d));
      for (const group of combinations(available, count)) {
        const union = maskOf(group), places = group.map(d => empty.filter(i => masks[i] & 1 << d));
        if (places.some(list => !list.length)) continue;
        const cells = [...new Set(places.flat())]; if (cells.length !== count) continue;
        const removed = cells.map(index => ({ index, values: digits(masks[index] & ~union) })).filter(item => item.values.length);
        if (removed.length) return { action: 'eliminate', technique: count === 2 ? '隐性数对' : '隐性三数组', techniqueId: count === 2 ? 'hidden-pair' : 'hidden-triple', level: count === 2 ? 2 : 3, focusCells: cells, unitCells: units[u], eliminations: removed,
          explanation: `${unitName(u)}中数字 ${group.join('、')}只能出现在${cells.map(location).join('、')}这 ${count} 格，因此这些格可排除其他候选。` };
      }
    }
    for (const [primary, cross, orientation] of [[rows, cols, '行'], [cols, rows, '列']]) for (let d = 1; d <= 9; d++) {
      const patterns = primary.map(unit => unit.filter(i => masks[i] & 1 << d));
      for (let a = 0; a < 8; a++) for (let b = a + 1; b < 9; b++) {
        if (patterns[a].length !== 2 || patterns[b].length !== 2) continue;
        const crossIndices = patterns[a].map(i => orientation === '行' ? i % 9 : Math.floor(i / 9));
        if (!patterns[b].every(i => crossIndices.includes(orientation === '行' ? i % 9 : Math.floor(i / 9)))) continue;
        const cells = [...patterns[a], ...patterns[b]], area = [...new Set(crossIndices.flatMap(i => cross[i]))];
        const removed = elimination(data, area.filter(i => !cells.includes(i)), 1 << d);
        if (removed.length) return { action: 'eliminate', technique: 'X-Wing', techniqueId: 'x-wing', level: 3, focusCells: cells, unitCells: [...new Set([...primary[a], ...primary[b], ...area])], eliminations: removed,
          explanation: `第 ${a + 1}、${b + 1} ${orientation}的候选 ${d} 仅位于同两条交叉线上，形成四角矩形。每条交叉线必有一个 ${d}，因此可以从交叉线的其他格排除 ${d}。` };
      }
    }
    return null;
  }
  function applyLogical(data, step) {
    if (step.action === 'place') { data.values[step.index] = step.value; data.masks[step.index] = 0; for (const i of peers[step.index]) data.masks[i] &= ~(1 << step.value); }
    else for (const item of step.eliminations) data.masks[item.index] &= ~maskOf(item.values);
  }
  function analyzeLogic(values, options = {}) {
    const data = logicBoard(values);
    if (!data) return { version: 'logic-v1', difficulty: 'hard', label: '无法评级', solved: false, status: 'invalid', level: 0, techniques: {}, steps: [] };
    const steps = [], techniques = {}; let level = 1, status = 'stalled';
    for (let n = 0; n < 810; n++) {
      if (!data.values.includes(0)) { status = 'solved'; break; }
      if (data.masks.some((mask, i) => !data.values[i] && !mask)) { status = 'invalid'; break; }
      const step = findStep(data); if (!step) break;
      steps.push(step); techniques[step.techniqueId] = (techniques[step.techniqueId] || 0) + 1; level = Math.max(level, step.level); applyLogical(data, step);
      if (options.firstPlacement && step.action === 'place') { status = 'placement'; break; }
    }
    const solved = status === 'solved', difficulty = !solved && !options.firstPlacement ? 'hard' : level === 1 ? 'easy' : level === 2 ? 'medium' : 'hard';
    return { version: 'logic-v1', difficulty, label: difficulty === 'easy' ? '简单 · 基础排除' : difficulty === 'medium' ? '中等 · 候选推理' : solved || options.firstPlacement ? '困难 · 高阶推理' : '困难 · 超出当前逻辑技巧', solved, status, level, techniques, stepCount: steps.length,
      ...(options.includeSteps || options.firstPlacement ? { steps } : {}) };
  }
  function generate(difficulty = 'easy', seed) {
    if (!['easy', 'medium', 'hard'].includes(difficulty)) difficulty = 'easy';
    if (seed === undefined || seed === null) seed = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    seed = String(seed);
    const rng = random(seed), target = { easy: 44, medium: 27, hard: 25 }[difficulty];
    let best = null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const solution = randomSolution(rng);
      const puzzle = solution.slice(); let clues = SIZE;
      // Remove opposite cells together first; a second pass reaches the target without giving up uniqueness.
      for (const i of shuffle(Array.from({ length: 41 }, (_, n) => n), rng)) {
        const j = 80 - i, cost = i === j ? 1 : 2;
        if (clues - cost < target) continue;
        const a = puzzle[i], b = puzzle[j]; puzzle[i] = 0; puzzle[j] = 0;
        if (countSolutions(puzzle, 2) === 1) clues -= cost; else { puzzle[i] = a; puzzle[j] = b; }
      }
      for (const i of shuffle(Array.from({ length: SIZE }, (_, n) => n), rng)) {
        if (clues <= target) break;
        if (!puzzle[i]) continue;
        const v = puzzle[i]; puzzle[i] = 0;
        if (countSolutions(puzzle, 2) === 1) clues--; else puzzle[i] = v;
      }
      const rating = analyzeLogic(puzzle), actual = ['easy','medium','hard'].indexOf(rating.difficulty), requested = ['easy','medium','hard'].indexOf(difficulty), distance = Math.abs(actual-requested)*10+(actual>requested?1:0);
      if (!best || distance < best.distance || distance === best.distance && clues < best.clues) best = { puzzle, solution, clues, rating, distance };
      if (distance === 0) break;
    }
    return { puzzle: best.puzzle, solution: best.solution, difficulty: best.rating.difficulty, requestedDifficulty: difficulty, matchedDifficulty: best.distance === 0, rating: best.rating, generatorVersion: 'logical-v1', seed };
  }
  function hint(puzzle, values) {
    if (!valid(puzzle) || !valid(values) || puzzle.some((v, i) => v && values[i] !== v)) return null;
    if (countSolutions(puzzle, 2) !== 1) return null;
    const solution = solve(puzzle); if (!solution || isComplete(values)) return null;
    const wrong = values.findIndex((v, i) => v && v !== solution[i]);
    if (wrong >= 0) return { index: wrong, value: solution[wrong], kind: 'answer', techniqueId: 'answer-correction', technique: '纠正填写', focusCells: [wrong], unitCells: peers[wrong], explanation: `${location(wrong)}填写的数字与题目唯一解不符，参考答案应为 ${solution[wrong]}。这一步使用答案辅助；不冲突的数字也可能是错误猜测。` };
    const logic = analyzeLogic(values, { firstPlacement: true }), placement = logic.steps.at(-1);
    if (placement?.action === 'place') {
      const hardest = logic.steps.reduce((best, step) => step.level > best.level ? step : best, placement);
      return { index: placement.index, value: placement.value, kind: 'logic', technique: hardest.technique, techniqueId: hardest.techniqueId,
        focusCells: [...new Set(logic.steps.flatMap(step => step.focusCells))], unitCells: [...new Set(logic.steps.flatMap(step => step.unitCells))], steps: logic.steps,
        candidates: Object.fromEntries([...new Set(logic.steps.flatMap(step => [...step.focusCells, ...(step.eliminations || []).map(e => e.index)]))].filter(i => !values[i]).map(i => [i, candidates(values, i)])),
        eliminations: logic.steps.flatMap(step => step.eliminations || []), explanation: logic.steps.map((step, i) => logic.steps.length === 1 ? step.explanation : `${i + 1}. ${step.technique}：${step.explanation}`).join('\n') };
    }
    const options = values.map((v, i) => v ? [] : candidates(values, i));
    let index = -1;
    for (let i = 0; i < SIZE; i++) if (!values[i] && (index < 0 || options[i].length < options[index].length)) index = i;
    return index < 0 ? null : { index, value: solution[index], kind: 'answer', techniqueId: 'answer-reveal', technique: '参考答案', focusCells: [index], unitCells: peers[index], explanation: `当前唯一候选、唯一位置、锁定候选、数对、三数组与 X-Wing 技巧未推出下一处填数。参考题目的唯一解，${location(index)}为 ${solution[index]}；这一步使用答案辅助，并非逻辑推导。` };
  }
  return Object.freeze({ generate, candidates, conflicts, solve, countSolutions, validatePuzzle, isComplete, hint, analyzeLogic });
});
