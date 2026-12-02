(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MinesweeperSolver = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Deliberately accepts a public projection only. Flags are player guesses, never evidence.
  function valid(p) {
    return p && Number.isInteger(p.rows) && p.rows >= 1 && p.rows <= 24 && Number.isInteger(p.cols) && p.cols >= 1 && p.cols <= 30 && Number.isInteger(p.mineCount) && p.mineCount >= 0 && p.mineCount < p.rows * p.cols && Array.isArray(p.cells) && p.cells.length === p.rows * p.cols && Array.from(p.cells).every(c => c && typeof c.revealed === 'boolean' && typeof c.flagged === 'boolean' && !(c.revealed && c.flagged) && (c.revealed ? Number.isInteger(c.value) && c.value >= 0 && c.value <= 8 : c.value === null));
  }
  function neighbors(rows, cols, i) {
    const r = Math.floor(i / cols), c = i % cols, result = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if ((dr || dc) && r + dr >= 0 && r + dr < rows && c + dc >= 0 && c + dc < cols) result.push((r + dr) * cols + c + dc);
    return result;
  }
  function subtract(big, small) {
    if (small.length >= big.length) return null;
    let a = 0, b = 0; const difference = [];
    while (a < big.length) {
      if (b < small.length && small[b] < big[a]) return null;
      if (b < small.length && small[b] === big[a]) b++; else difference.push(big[a]);
      a++;
    }
    return b === small.length ? difference : null;
  }
  function infer(p, options = {}) {
    if (!valid(p) || p.status !== 'playing') return null;
    const deadline = Number.isFinite(options.deadline) ? options.deadline : Infinity;
    const count = p.cells.length, known = p.cells.map(c => c.revealed ? 0 : -1), proofs = Array(count).fill(null), discoveries = [];
    const location = i => `第 ${Math.floor(i / p.cols) + 1} 行第 ${i % p.cols + 1} 列`;
    const sourceNames = sources => sources.length ? sources.map(i => `${location(i)}的数字 ${p.cells[i].value}`).join('、') : '总雷数';
    const raw = [];
    for (let i = 0; i < count; i++) if (p.cells[i].revealed) raw.push({ cells: neighbors(p.rows, p.cols, i).filter(j => !p.cells[j].revealed), remaining: p.cells[i].value, sources: [i], technique: '邻格排除' });
    let comparisons = 0, nodes = 0, consistent = true, exhausted = false;
    function assign(cells, value, reason) {
      let changed = false;
      for (const i of cells) {
        if (known[i] !== -1 && known[i] !== value) { consistent = false; continue; }
        if (known[i] === -1) { known[i] = value; proofs[i] = reason; discoveries.push(i); changed = true; }
      }
      return changed;
    }
    // 穷举排除：邻格与差集规则停滞时，把相邻规则围成、未判定格不超过 12 个的区域（未知格总数也不超过 12 时连同总雷数一起）穷举所有合法布雷；只输出概率为 0 或 1 的格，仍只读取公开信息。
    function enumerateSmall(pool) {
      if (!pool.length) return false;
      const unknownCells = [];
      for (let i = 0; i < count; i++) if (known[i] === -1) unknownCells.push(i);
      const proven = known.filter(v => v === 1).length;
      let rules = pool;
      if (unknownCells.length && unknownCells.length <= 12) rules = pool.concat([{ cells: unknownCells, remaining: p.mineCount - proven, sources: [] }]);
      const byCell = new Map();
      rules.forEach((rule, index) => rule.cells.forEach(i => { if (!byCell.has(i)) byCell.set(i, []); byCell.get(i).push(index); }));
      const done = new Set();
      let progressed = false;
      for (let start = 0; start < rules.length && consistent; start++) {
        if (done.has(start)) continue;
        const group = [start];
        done.add(start);
        const cells = [], held = new Set();
        for (let head = 0; head < group.length; head++) {
          for (const cell of rules[group[head]].cells) {
            if (!held.has(cell)) { held.add(cell); cells.push(cell); }
            for (const next of byCell.get(cell)) if (!done.has(next)) { done.add(next); group.push(next); }
          }
        }
        if (group.length < 2 || cells.length > 12) continue;
        const outside = unknownCells.filter(i => !held.has(i)).length;
        const watchers = cells.map(cell => group.reduce((slots, ruleIndex, slot) => { if (rules[ruleIndex].cells.includes(cell)) slots.push(slot); return slots; }, []));
        const remaining = group.map(ruleIndex => rules[ruleIndex].remaining), slotsLeft = group.map(ruleIndex => rules[ruleIndex].cells.length);
        const minesAt = Array(cells.length).fill(0), choice = Array(cells.length).fill(0);
        let solutions = 0, over = false;
        function walk(at, used) {
          if (over) return;
          if ((nodes & 255) === 0 && Date.now() >= deadline) { over = true; exhausted = true; return; }
          if (at === cells.length) {
            const left = p.mineCount - proven - used;
            if (left >= 0 && left <= outside) { solutions++; for (let i = 0; i < cells.length; i++) minesAt[i] += choice[i]; }
            return;
          }
          if (++nodes > 100000) { over = true; exhausted = true; return; }
          for (const isMine of [0, 1]) {
            let ok = true;
            for (const slot of watchers[at]) { slotsLeft[slot]--; if (isMine) remaining[slot]--; if (remaining[slot] < 0 || remaining[slot] > slotsLeft[slot]) ok = false; }
            if (ok) { choice[at] = isMine; walk(at + 1, used + isMine); }
            for (const slot of watchers[at]) { slotsLeft[slot]++; if (isMine) remaining[slot]++; }
          }
        }
        walk(0, 0);
        if (over) break;
        if (!solutions) { consistent = false; return false; }
        const safeCells = [], mineCells = [];
        for (let i = 0; i < cells.length; i++) { if (minesAt[i] === 0) safeCells.push(cells[i]); else if (minesAt[i] === solutions) mineCells.push(cells[i]); }
        if (safeCells.length || mineCells.length) {
          const sources = [...new Set(group.flatMap(ruleIndex => rules[ruleIndex].sources))];
          const outline = `把相邻的 ${group.length} 组数字约束合在一起，对涉及的 ${cells.length} 个未判定格穷举，并保留区域外能容纳剩余雷数的情况，共 ${solutions} 种局部候选。区域外可能还有其他数字约束，但排除这些候选也不会改变以下确定结论`;
          if (safeCells.length) progressed = assign(safeCells, 0, { technique: '穷举排除', sources, explanation: `${outline}；这些格在每一种方式里都不是雷，因此必然安全。标旗没有被直接当作已证实的雷。` }) || progressed;
          if (mineCells.length) progressed = assign(mineCells, 1, { technique: '穷举排除', sources, explanation: `${outline}；这些格在每一种方式里都是雷，因此必然有雷。标旗没有被直接当作已证实的雷。` }) || progressed;
        }
      }
      return progressed;
    }
    for (let round = 0; round < 100 && consistent; round++) {
      if (Date.now() >= deadline) { exhausted = true; break; }
      let changed = false;
      const reduced = [], seen = new Map();
      for (const rule of raw) {
        const cells = rule.cells.filter(i => known[i] === -1);
        const remaining = rule.remaining - rule.cells.filter(i => known[i] === 1).length;
        if (remaining < 0 || remaining > cells.length) { consistent = false; break; }
        if (!cells.length) continue;
        const established = rule.cells.filter(i => known[i] === 1);
        const deducted = established.length ? `其中${established.map(location).join('、')}已可根据公开数字确定为雷，扣除这 ${established.length} 颗确定雷后，` : '';
        const sources = [...new Set([...rule.sources, ...established.flatMap(i => proofs[i]?.sources || [])])];
        const source = sourceNames(sources), reason = { technique: rule.technique, sources, explanation: `${source}给出的这组格子原本需要 ${rule.remaining} 颗雷。${deducted}尚未判定的 ${cells.length} 格还需 ${remaining} 颗雷。${remaining === 0 ? '所需雷数已全部排除，因此剩余格安全。' : remaining === cells.length ? '剩余格数与所需雷数相同，因此这些格全是雷。' : ''}标旗没有被直接当作已证实的雷。` };
        if (remaining === 0 || remaining === cells.length) changed = assign(cells, remaining === 0 ? 0 : 1, reason) || changed;
        else {
          const key = cells.join(',');
          if (seen.has(key)) { if (seen.get(key) !== remaining) consistent = false; }
          else { seen.set(key, remaining); reduced.push({ ...rule, cells, remaining, sources }); }
        }
      }
      if (!consistent) break;
      const unknown = [], provenMines = known.filter(v => v === 1).length;
      for (let i = 0; i < count; i++) if (known[i] === -1) unknown.push(i);
      const left = p.mineCount - provenMines;
      if (left < 0 || left > unknown.length) { consistent = false; break; }
      if (unknown.length && (left === 0 || left === unknown.length)) changed = assign(unknown, left === 0 ? 0 : 1, { technique: '总雷数排除', sources: [...new Set(proofs.flatMap((proof, i) => known[i] === 1 ? proof?.sources || [] : []))], explanation: `本盘共 ${p.mineCount} 颗雷，公开数字已确定 ${provenMines} 颗雷；剩余 ${unknown.length} 个未判定格还需 ${left} 颗雷，因此它们${left === 0 ? '全部安全' : '全部是雷'}。玩家的标旗没有作为推理前提。` }) || changed;
      if (!consistent) break;
      if (changed) continue;
      const cellIndex = new Map(), rawKeys = new Set(raw.map(rule => rule.cells.join(',') + ':' + rule.remaining));
      reduced.forEach((rule, index) => rule.cells.forEach(i => { if (!cellIndex.has(i)) cellIndex.set(i, []); cellIndex.get(i).push(index); }));
      let added = 0, forced = false;
      pairs: for (let ai = 0; ai < reduced.length; ai++) {
        const a = reduced[ai];
        for (const bi of cellIndex.get(a.cells[0]) || []) {
          const b = reduced[bi]; if (ai === bi || a.cells.length >= b.cells.length) continue;
          if (++comparisons > 100000 || ((comparisons & 255) === 0 && Date.now() >= deadline)) { exhausted = true; break pairs; }
          const cells = subtract(b.cells, a.cells); if (!cells) continue;
          const remaining = b.remaining - a.remaining;
          if (remaining < 0 || remaining > cells.length) { consistent = false; break pairs; }
          const sources = [...new Set([...a.sources, ...b.sources])];
          const key = cells.join(',') + ':' + remaining;
          if (remaining === 0 || remaining === cells.length) {
            const reason = { technique: '子集排除', sources, explanation: `综合${sourceNames(sources)}，先扣除已由数字证实的雷：一组 ${a.cells.length} 个未判定格包含在另一组 ${b.cells.length} 格中，两组所需雷数分别为 ${a.remaining} 与 ${b.remaining}。多出的 ${cells.length} 格只需 ${remaining} 颗雷，因此${remaining === 0 ? '这些格全部安全' : '这些格全部是雷'}。推理没有假定玩家标旗正确。` };
            forced = assign(cells, remaining === 0 ? 0 : 1, reason); if (forced) break pairs;
          } else if (!rawKeys.has(key) && raw.length < 1500) {
            rawKeys.add(key); raw.push({ cells, remaining, sources, technique: '子集排除' }); added++;
          }
        }
      }
      if (exhausted || !consistent) break;
      if (forced || added) continue;
      if (!enumerateSmall(reduced)) break;
    }
    return { known, proofs, discoveries, consistent, exhausted };
  }
  function getHint(p, options) {
    const result = infer(p, options); if (!result || !result.consistent) return null;
    // Offer deductions in proof order so a later safe move never silently skips a needed earlier flag.
    const index = result.discoveries.find(i => result.known[i] === 0 || result.known[i] === 1 && !p.cells[i].flagged);
    if (index === undefined) return null;
    const action = result.known[index] === 1 ? 'flag' : p.cells[index].flagged ? 'unflag' : 'reveal';
    const proof = result.proofs[index], location = `第 ${Math.floor(index / p.cols) + 1} 行第 ${index % p.cols + 1} 列`;
    const sources = [...new Set(proof.sources)];
    const constraints = [...new Set(sources.length && proof.technique !== '总雷数排除' ? sources.flatMap(i => neighbors(p.rows, p.cols, i)).filter(i => !p.cells[i].revealed) : p.cells.map((c, i) => !c.revealed ? i : -1).filter(i => i >= 0))];
    return { index, action, technique: proof.technique, sources, constraints, explanation: `${location}${action === 'flag' ? '可以确定有雷，建议标旗' : action === 'unflag' ? '可以确定安全，建议先撤下这里的旗' : '可以确定安全，建议翻开'}。${proof.explanation}` };
  }
  function getDeductions(p, options) {
    const result = infer(p, options);
    return result && result.consistent ? { safe: result.discoveries.filter(i => result.known[i] === 0), mines: result.discoveries.filter(i => result.known[i] === 1), exhausted: result.exhausted } : null;
  }
  return Object.freeze({ getHint, getDeductions });
});
