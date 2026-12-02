(function () {
  const B = window.JunqiBoard, S = window.JunqiState;

  function viewer(state) {
    return state.opponent === 'local' ? (state.viewerSide || state.humanSide) : state.humanSide;
  }

  function hiddenFor(state, p) {
    return (state.mode === '暗棋' && p.side !== viewer(state) && !p.revealed) || (state.mode === '翻翻棋' && !p.revealed);
  }

  function displayLabel(state, p) {
    return hiddenFor(state, p) ? '陆战' : p.label;
  }

  function point(id) {
    const n = B.byId[id];
    return [60 + (n.col - 1) * 120, 50 + (n.row - 1) * 94 + (n.row > 6 ? 24 : 0)];
  }

  function preview(board, move) {
    const layer = board.querySelector('.path-preview'), note = document.getElementById('pathPreview');
    if (!layer) return;
    layer.innerHTML = move ? '<polyline points="' + move.path.map(id => point(id).join(',')).join(' ') + '"/>'
      + move.path.map(id => { const [x, y] = point(id); return `<circle cx="${x}" cy="${y}" r="7"/>`; }).join('') : '';
    if (note) note.textContent = move ? `${move.path.length > 2 ? '铁路路径' : '行进路线'} · ${move.from} → ${move.to} · ${move.action === 'attack' ? '交叉标记为攻击目标' : '圆点为可走目标'}` : '点选己方棋子，将指针或键盘焦点移到落点可预览路线。';
  }

  function renderArmy(state, side, id) {
    const grid = document.getElementById(id);
    if (!grid) return;
    const unknown = (state.mode === '暗棋' && side !== viewer(state)) || (state.mode === '翻翻棋' && (!state.flipAssigned || state.pieces.some(p => p.side === side && !p.revealed)));
    if (unknown) {
      const alive = state.mode === '翻翻棋' && !state.flipAssigned ? 25 : state.pieces.filter(p => p.side === side && p.alive).length;
      const tokens = Array.from({ length: 25 }, (_, i) => `<span class="army-token ${i >= alive ? 'lost' : ''}">${i < alive ? '' : '×'}</span>`).join('');
      grid.innerHTML = `<div class="army-row unknown-army"><span class="army-name">未公开兵种</span><span class="army-tokens">${tokens}</span><b>${alive}</b></div>`;
      return;
    }
    grid.innerHTML = S.template.map(([kind, label, , count]) => {
      const all = state.pieces.filter(p => p.side === side && p.kind === kind);
      const alive = all.filter(p => p.alive).length;
      const tokens = Array.from({ length: count }, (_, i) => `<span class="army-token ${i >= alive ? 'lost' : ''}" title="${label}">${i < alive ? '' : '×'}</span>`).join('');
      return `<div class="army-row"><span class="army-name">${label}</span><span class="army-tokens">${tokens}</span><b>${alive}</b></div>`;
    }).join('');
  }

  function boardArt(state) {
    const line = ([a, b], cls) => {
      const [x, y] = point(a), [xx, yy] = point(b);
      return '<line class="' + cls + '" x1="' + x + '" y1="' + y + '" x2="' + xx + '" y2="' + yy + '"/>';
    };
    let svg = '<svg class="board-art" viewBox="0 0 600 1158" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="moveArrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6Z" fill="#62bbdb"/></marker></defs>'
      + B.edges.map(e => line(e, 'road')).join('')
      + B.railEdges.map(e => line(e, 'track') + line(e, 'sleepers') + line(e, 'track-inner')).join('');
    for (const n of B.nodes) {
      const [x, y] = point(n.id);
      if (n.type === 'camp') {
        svg += '<rect class="camp-shape" x="' + (x - 26) + '" y="' + (y - 26) + '" width="52" height="52" rx="6" transform="rotate(45 ' + x + ' ' + y + ')"/>'
          + '<text class="camp-label" x="' + x + '" y="' + (y + 10) + '">营</text>';
      } else {
        svg += '<rect class="station" x="' + (x - 13) + '" y="' + (y - 10) + '" width="26" height="20" rx="3"/>';
      }
    }
    svg += '<text class="border-label" x="300" y="585">山界　 ✦　 战区</text>';
    if (state.lastMove?.from && state.lastMove?.to) svg += line([state.lastMove.from, state.lastMove.to], 'move-line');
    return svg + '<g class="path-preview"></g></svg>';
  }

  function render(state, api) {
    const board = document.getElementById('board');
    board.innerHTML = boardArt(state);
    preview(board, null);
    const selectedPiece = state.selected ? JunqiRules.piece(state, state.selected) : null;
    const legal = selectedPiece ? JunqiRules.legalFor(state, selectedPiece) : [];
    for (const n of B.nodes) {
      const cell = document.createElement('button');
      const p = state.pieces.find(x => x.alive && x.position === n.id);
      cell.className = `cell ${n.type === 'camp' ? 'camp' : ''} ${n.type === 'headquarters' ? 'hq' : ''} ${n.rail ? 'rail' : ''}`;
      if (selectedPiece?.position === n.id) cell.classList.add('selected');
      if (state.lastMove?.from === n.id) cell.classList.add('last-from');
      if (state.lastMove?.to === n.id) cell.classList.add('last-to');
      if (state.hintMove?.from === n.id || state.hintMove?.to === n.id) cell.classList.add('hint-cell');
      const m = legal.find(x => x.to === n.id);
      if (m) cell.classList.add(m.action === 'attack' ? 'attackable' : 'legal');
      cell.style.left = ((60 + (n.col - 1) * 120) / 600 * 100) + '%';
      cell.style.top = ((50 + (n.row - 1) * 94 + (n.row > 6 ? 24 : 0)) / 1158 * 100) + '%';
      cell.dataset.pos = n.id;
      cell.setAttribute('aria-label', `${n.id}${p && !hiddenFor(state, p) ? p.label : ''}${m ? m.action === 'attack' ? '，可攻击' : '，可移动' : ''}`);
      if (state.lastMove?.to === n.id) {
        const arrow = document.createElement('span');
        arrow.className = 'last-arrow';
        arrow.textContent = '●';
        cell.append(arrow);
      }
      const coord = document.createElement('span');
      coord.className = 'cell-coord';
      coord.textContent = n.id.replace('r', '').replace('c', ':');
      cell.append(coord);
      if (p) {
        const piece = document.createElement('span');
        const hidden = hiddenFor(state, p);
        piece.className = `piece ${hidden ? 'hidden-piece' : p.side + (p.revealed ? ' revealed-piece' : '')}`;
        piece.textContent = displayLabel(state, p);
        const rank = document.createElement('small');
        rank.className = 'piece-rank';
        rank.textContent = hidden ? '未知' : p.label;
        piece.append(rank);
        cell.append(piece);
      }
      cell.addEventListener('click', () => api.cellClick(n.id));
      if (m) {
        cell.addEventListener('pointerenter', () => preview(board, m));
        cell.addEventListener('focus', () => preview(board, m));
        cell.addEventListener('pointerleave', () => preview(board, null));
        cell.addEventListener('blur', () => preview(board, null));
      }
      board.append(cell);
    }
    const active = state.turn === 'red' ? '红方' : '蓝方';
    const redAlive = state.pieces.filter(p => p.side === 'red' && p.alive).length;
    const blueAlive = state.pieces.filter(p => p.side === 'blue' && p.alive).length;
    document.getElementById('turnTitle').textContent = state.result
      ? `${state.result.draw ? '和棋' : state.result.winner === 'red' ? '红方' : '蓝方'}${state.result.draw ? '' : '获胜'}`
      : state.opponent === 'ai' && state.turn === state.aiSide ? 'AI 正在思考' : state.turn === state.humanSide ? '轮到你行动' : `${active}回合`;
    const badge = document.getElementById('turnBadge');
    badge.textContent = state.result ? '对局结束' : `${active}回合`;
    badge.className = `turn-badge ${state.turn}`;
    document.getElementById('roundText').textContent = `第 ${state.round} 手`;
    document.getElementById('piecesLeft').textContent = `红方 ${redAlive} · 蓝方 ${blueAlive}`;
    document.getElementById('redArmySummary').textContent = `红方剩余 ${redAlive}`;
    document.getElementById('blueArmySummary').textContent = `蓝方剩余 ${blueAlive}`;
    renderArmy(state, 'red', 'redArmyGrid');
    renderArmy(state, 'blue', 'blueArmyGrid');
    document.getElementById('progressBar').style.width = `${Math.min(100, (state.moveCount % 20) / 20 * 100 + 5)}%`;
    document.getElementById('undoCount').textContent = state.undoLeft[viewer(state)];
    document.getElementById('messageText').textContent = state.result
      ? state.result.reason
      : state.mode === '翻翻棋' && !state.flipAssigned ? '翻开一枚棋子，第一枚棋子的颜色决定阵营。'
        : state.hintMove ? '提示已标出建议走法。'
          : state.selected ? '选择高亮位置完成移动或攻击。'
            : state.turn === state.humanSide ? '选择己方棋子开始行动。' : 'AI 正在思考。';
    const log = document.getElementById('logList');
    log.replaceChildren();
    for (const text of state.logs.slice(-30).reverse()) {
      const item = document.createElement('div');
      item.className = 'log-item';
      item.textContent = text;
      log.append(item);
    }
  }

  // Feedback reads only the post-resolution public state. Never put an unknown rank into a transient layer.
  function feedback(state, move, result) {
    if (move.action !== 'attack' || state.settings?.animation === false || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const board = document.getElementById('board'), target = Array.from(board.querySelectorAll('.cell')).find(cell => cell.dataset.pos === move.to);
    if (!target) return;
    const badge = document.createElement('span');
    badge.className = 'combat-feedback';
    badge.setAttribute('aria-hidden', 'true');
    const parts = [result.attacker, result.defender].map(id => JunqiRules.piece(state, id));
    for (let i = 0; i < parts.length; i++) {
      const chip = document.createElement('span');
      chip.className = 'combat-chip ' + (i ? 'defending' : 'attacking');
      chip.textContent = state.settings.showCombat && parts[i] && !hiddenFor(state, parts[i]) ? displayLabel(state, parts[i]) : i ? '防守' : '进攻';
      badge.append(chip);
    }
    const outcome = document.createElement('strong');
    outcome.textContent = JunqiRules.publicResult(result);
    badge.append(outcome);
    badge.style.left = `clamp(94px, ${target.style.left}, calc(100% - 94px))`;
    badge.style.top = target.style.top;
    board.append(badge);
    setTimeout(() => badge.remove(), 340);
  }

  window.JunqiRenderer = { render, hiddenFor, feedback };
})();
