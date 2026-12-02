(function () {
  const B = window.JunqiBoard, C = window.JunqiConfig, S = window.JunqiState;

  function at(state, pos) {
    return state.pieces.find(p => p.alive && p.position === pos) || null;
  }

  function piece(state, id) {
    return state.pieces.find(p => p.id === id) || null;
  }

  function pathClear(state, path) {
    return path.slice(1, -1).every(pos => !at(state, pos));
  }

  function getLegalPath(state, p, to) {
    const from = B.byId[p.position], dest = B.byId[to];
    if (!from || !dest || p.position === to || !from.rail || !dest.rail) return null;
    const q = [[p.position, [p.position]]], seen = new Set([p.position]);
    while (q.length) {
      const [cur, path] = q.shift();
      if (cur === to) return path;
      for (const next of B.railNeighbors(cur)) {
        if (seen.has(next) || !B.isRail(next)) continue;
        if (at(state, next) && next !== to) continue;
        seen.add(next);
        q.push([next, [...path, next]]);
      }
    }
    return null;
  }

  function allowedTarget(state, id, target, side) {
    if (target?.side === side) return false;
    if (state.mode === '翻翻棋' && target && !target.revealed) return false;
    if (B.isCamp(id) && target && C.campSafe) return false;
    return true;
  }

  function legalFor(state, p) {
    if (!p || !p.alive || p.side === 'unassigned' || p.kind === 'flag' || p.kind === 'mine' || B.isHQ(p.position) || (state.mode === '翻翻棋' && !p.revealed)) return [];
    const out = [];
    for (const id of B.orth(p.position)) {
      const target = at(state, id);
      if (!allowedTarget(state, id, target, p.side)) continue;
      out.push({ pieceId: p.id, from: p.position, to: id, path: [p.position, id], action: target ? 'attack' : 'move' });
    }
    if (B.isRail(p.position)) {
      for (const node of B.nodes) {
        if (node.id === p.position || !node.rail) continue;
        const target = at(state, node.id);
        if (!allowedTarget(state, node.id, target, p.side)) continue;
        const from = B.byId[p.position], dest = B.byId[node.id];
        let path = null;
        if (p.kind === 'engineer') path = getLegalPath(state, p, node.id);
        else if (dest.row === from.row || dest.col === from.col) {
          const steps = [], dr = Math.sign(dest.row - from.row), dc = Math.sign(dest.col - from.col);
          let r = from.row + dr, c = from.col + dc;
          while (r !== dest.row || c !== dest.col) {
            steps.push(`r${String(r).padStart(2, '0')}c${String(c).padStart(2, '0')}`);
            r += dr;
            c += dc;
          }
          path = [p.position, ...steps, node.id];
        }
        if (!path || path.length < 2 || !pathClear(state, path) || path.some(x => !B.isRail(x)) || path.slice(1).some((x, i) => !B.railNeighbors(path[i]).includes(x))) continue;
        out.push({ pieceId: p.id, from: p.position, to: node.id, path, action: target ? 'attack' : 'move' });
      }
    }
    return out;
  }

  function moves(state, side) {
    const out = [];
    for (const p of state.pieces.filter(p => p.alive && p.side === side)) out.push(...legalFor(state, p));
    return out;
  }

  function validateSetup(state, side) {
    const errors = [], ps = state.pieces.filter(p => p.side === side), positions = new Set();
    if (ps.length !== 25) errors.push('棋子数量必须为25枚');
    if (new Set(ps.map(p => p.id)).size !== ps.length) errors.push('棋子编号重复');
    for (const [kind, label, , count] of S.template) if (ps.filter(p => p.kind === kind && p.alive).length !== count) errors.push(label + '数量不正确');
    for (const p of ps) {
      if (!S.setupAllowed(p, p.position)) errors.push(p.label + '位置不合法');
      if (positions.has(p.position)) errors.push('位置重复');
      positions.add(p.position);
    }
    return { valid: !errors.length, errors };
  }

  function resolve(a, d) {
    if (a.kind === 'bomb' || d.kind === 'bomb') return { result: 'both', reason: '炸弹同归于尽' };
    if (d.kind === 'flag') return { result: 'attacker', reason: '军旗被吃' };
    if (d.kind === 'mine') return a.kind === 'engineer' ? { result: 'attacker', reason: '工兵排雷' } : { result: 'defender', reason: '地雷反击' };
    if (a.rank === d.rank) return { result: 'both', reason: '等级相同' };
    return a.rank > d.rank ? { result: 'attacker', reason: '等级较高' } : { result: 'defender', reason: '等级较低' };
  }

  function apply(state, m) {
    const a = piece(state, m.pieceId), d = at(state, m.to);
    if (!a) return null;
    const before = { attacker: a.id, defender: d?.id || null };
    if (!d) {
      a.position = m.to;
      state.noCapturePlies++;
      return { ...before, result: 'move', reason: '移动' };
    }
    // 交战双方在结算前即互相亮明身份，无论胜负（暗棋/翻翻棋信息规则）。
    a.revealed = true;
    d.revealed = true;
    const r = resolve(a, d);
    state.noCapturePlies = 0;
    if (r.result === 'attacker') {
      d.alive = false;
      d.position = null;
      a.position = m.to;
      state.captures[d.side].push(d.id);
    } else if (r.result === 'defender') {
      a.alive = false;
      state.captures[a.side].push(a.id);
    } else {
      a.alive = false;
      d.alive = false;
      state.captures[a.side].push(a.id);
      state.captures[d.side].push(d.id);
    }
    if (d.kind === 'flag' && r.result !== 'defender') state.result = { winner: a.side, reason: '吃掉对方军旗' };
    return { ...before, ...r };
  }

  function checkVictory(state) {
    if (state.result || state.mode === '翻翻棋' && !state.flipAssigned) return state.result;
    const canFlip = state.mode === '翻翻棋' && state.pieces.some(p => p.alive && !p.revealed);
    for (const side of ['red', 'blue']) {
      const enemy = side === 'red' ? 'blue' : 'red';
      const flag = state.pieces.find(p => p.side === enemy && p.kind === 'flag' && p.alive);
      if (!flag) return state.result = { winner: side, reason: '对方军旗已被移除' };
      if (canFlip) continue;
      const movable = state.pieces.some(p => p.side === enemy && p.alive && p.kind !== 'flag' && p.kind !== 'mine' && (state.mode !== '翻翻棋' || p.revealed));
      if (!movable) return state.result = { winner: side, reason: '对方已无可移动棋子' };
      if (moves(state, enemy).length === 0) return state.result = { winner: side, reason: '对方无合法走法' };
    }
    if (state.noCapturePlies >= C.drawNoCapturePlies) return state.result = { draw: true, reason: `连续${C.drawNoCapturePlies}个半回合无吃子` };
    return null;
  }

  function flipAt(state, pos) {
    const p = at(state, pos);
    if (!p || p.revealed || state.result) return { ok: false, reason: '该位置不能翻开' };
    const first = !state.flipAssigned;
    p.revealed = true;
    if (first) S.assignFlipSides(state, p.flipColor);
    state.noCapturePlies++;
    return { ok: true, piece: p, first };
  }

  function publicResult(r) {
    return r.result === 'attacker' ? '攻击胜' : r.result === 'defender' ? '防守胜' : r.result === 'both' ? '同归于尽' : '移动';
  }

  window.JunqiRules = {
    at, piece, legalFor, getLegalPath, moves, validateSetup, resolve, apply,
    checkVictory, flipAt, publicResult,
    serializeState: S.serializeState, deserializeState: S.deserializeState
  };
})();
