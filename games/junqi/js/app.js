(function () {
  const randomSeed = () => (Date.now() * 2654435761 ^ (Math.random() * 0xffffffff)) >>> 0;
  let state = JunqiStorage.load() || JunqiState.createState('暗棋', 'ai', 'medium', randomSeed()), aiTimer = null, tickTimer = null;
  const $ = id => document.getElementById(id), other = s => s === 'red' ? 'blue' : 'red';
  const aiTasks = JunqiAITasks.create();
  let reportImportId = 0, pendingStart = null;
  function cancelAI() { clearTimeout(aiTimer); aiTimer = null; aiTasks.cancel(); }
  let clockPausedAt = null, collectionMenuOpen = false;
  let audioContext = null;
  const modalOpen = () => $('newGameDialog').open || !$('modal').classList.contains('hidden');

  function log(text) {
    state.logs.push(`第 ${state.round} 手 · ${text}`);
    if (state.logs.length > 100) state.logs.shift();
  }

  function save() {
    syncClockPause();
    const result = JunqiStorage.save({ ...state, turnElapsedMs: Math.max(0, (clockPausedAt ?? Date.now()) - state.turnStartedAt) });
    let notice = $('storageNotice');
    if (!notice) {
      notice = document.createElement('p');
      notice.id = 'storageNotice';
      notice.setAttribute('role', 'status');
      $('messageText').after(notice);
    }
    notice.hidden = result.ok;
    notice.textContent = result.ok ? '' : '自动存档失败，本局仍可继续；可导出战报留存记录，但战报不能恢复对局。';
  }

  function render() {
    syncClockPause();
    renderTurnClock();
    if (reviewFrames) { drawReview(); return; }
    $('reviewControls').hidden = true;
    $('reviewBtn').textContent = '复盘';
    document.body.classList.toggle('handoff-hidden', state.opponent === 'local' && state.mode === '暗棋' && state.viewerSide !== state.turn && !state.result);
    syncControls();
    document.body.classList.toggle('theme-classic', state.settings?.theme === 'classic');
    document.body.classList.toggle('no-motion', state.settings?.animation === false);
    JunqiRenderer.render(state, { cellClick });
    syncPauseUI();
    const metrics = state.aiDecision;
    $('aiMetrics').textContent = metrics ? `上次 AI · 已完成 ${metrics.depth ?? 0} 层 / 上限 ${metrics.maxDepth ?? 1} · ${metrics.nodes || 0} 节点 · ${metrics.elapsedMs || 0} 毫秒${metrics.beliefSamples ? ' · '+metrics.beliefSamples+' 个公开信息假想局' : ''}${metrics.constraintsLimited ? ' · 公开历史不完整，推断受限' : ''}${metrics.source === 'fallback' ? ' · 本机兼容计算（'+(metrics.deadlineMs || JunqiConfig.aiFallbackTimeLimitMs)+'毫秒预算）' : ''}` : '';
    save();
  }

  function resetTurnClock() { state.turnStartedAt = Date.now(); clockPausedAt = null; }

  function renderTurnClock() {
    const elapsed = Math.max(0, (clockPausedAt ?? Date.now()) - state.turnStartedAt);
    const left = Math.max(0, JunqiConfig.turnTimeSeconds - Math.floor(elapsed / 1000));
    $('timerText').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
    return left;
  }

  function syncPauseUI() {
    const paused = !!state.uiPaused;
    $('pauseCover').hidden = !paused || !!state.result || !!reviewFrames || !!editorDraft;
    $('pauseBtn').textContent = paused ? '▷ 继续' : 'Ⅱ 暂停';
    $('pauseBtn').setAttribute('aria-pressed', String(paused));
    $('pauseBtn').disabled = !!state.result || !!reviewFrames || !!editorDraft;
    if (paused && !reviewFrames && !state.result) $('turnTitle').textContent = '棋局已暂停';
    const blocked = paused || !!state.result || !!reviewFrames;
    const viewer = state.opponent === 'local' ? state.viewerSide || state.turn : state.humanSide;
    $('hintBtn').disabled = blocked || state.turn !== (state.opponent === 'local' ? state.turn : state.humanSide);
    $('undoBtn').disabled = blocked || !state.history.length || state.undoLeft[viewer] <= 0;
    $('resignBtn').disabled = blocked;
  }

  function setPaused(value) {
    if (state.result || reviewFrames || editorDraft || document.hidden || collectionMenuOpen || modalOpen()) return;
    syncClockPause();
    if (value && !state.uiPaused && clockPausedAt === null && renderTurnClock() === 0) {
      finishTimeout();
      return;
    }
    cancelAI();
    state.uiPaused = !!value;
    state.selected = null;
    state.hintMove = null;
    syncClockPause();
    render();
    if (!value) afterTurn();
  }

  function syncClockPause() {
    const paused = state.uiPaused || document.hidden || collectionMenuOpen || editorDraft || reviewFrames || modalOpen();
    if (paused && clockPausedAt === null) clockPausedAt = Date.now();
    else if (!paused && clockPausedAt !== null) { state.turnStartedAt += Math.max(0, Date.now() - clockPausedAt); clockPausedAt = null; }
  }

  function finishTimeout() {
    if (state.result) return;
    cancelAI();
    state.result = { winner: other(state.turn), reason: `${state.turn === 'red' ? '红方' : '蓝方'}超时` };
    showResult(state.result);
  }

  function checkEnd() {
    const result = JunqiRules.checkVictory(state);
    if (result && !state.result) state.result = result;
    if (result) { cancelAI(); showResult(result); }
    return result;
  }

  function showResult(result) {
    render();
    if (result.draw) {
      openModal('对局和棋', `<div class="result-card"><div class="result-icon">⚖</div><h2>和棋</h2><p>${result.reason}</p><div class="result-actions"><button id="resultRestart" class="primary-btn">重新开始</button></div></div>`);
    } else {
      const winner = result.winner === 'red' ? '红方' : '蓝方';
      openModal('对局结束', `<div class="result-card"><div class="result-icon">🏆</div><h2>${winner}获胜</h2><p>${result.reason}</p><div class="result-actions"><button id="resultRestart" class="primary-btn">重新开始</button></div></div>`);
    }
    $('resultRestart').onclick = () => { closeModal(); start(); };
  }

  function start(options = state) {
    pendingStart = null;
    reportImportId++;
    reviewFrames = null;
    importedReview = false;
    editorDraft = null;
    $('modal').classList.add('hidden');
    cancelAI();
    state = JunqiState.createState(options.mode, options.opponent, options.difficulty, randomSeed());
    restoreStartControls();
    state.uiPaused = false;
    resetTurnClock();
    log(`新建${state.mode} · ${state.opponent === 'ai' ? '人机对战' : '双人同屏'}`);
    render();
    afterTurn();
  }

  function restoreStartControls() {
    $('modeSelect').value=state.mode;$('opponentSelect').value=state.opponent;$('difficultySelect').value=state.difficulty;syncControls();
  }
  function requestStart(force=false) {
    const options = {
      mode: $('modeSelect').value,
      opponent: $('opponentSelect').value,
      difficulty: $('difficultySelect').value
    };
    restoreStartControls();
    if (modalOpen() || collectionMenuOpen ||
      !force && options.mode === state.mode && options.opponent === state.opponent && options.difficulty === state.difficulty) return;
    pendingStart = options;
    const opponent = options.opponent === 'local' ? '双人同屏' : '人机对战';
    const difficulty = { easy: '入门', medium: '进阶', hard: '高手' }[options.difficulty];
    $('newGameDescription').textContent = '将开始' + options.mode + ' · ' + opponent +
      (options.opponent === 'ai' ? ' · ' + difficulty : '') + '。当前进度会被替换，已保存的阵型会保留。';
    $('newGameDialog').showModal();
    cancelAI();
    syncClockPause();
    renderTurnClock();
    save();
    $('cancelNewGameBtn').focus();
  }
  function finishStart(confirmed) {
    if (!pendingStart) return;
    const options = pendingStart;
    pendingStart = null;
    if ($('newGameDialog').open) $('newGameDialog').close();
    if (confirmed) start(options);
    else {
      syncClockPause();
      renderTurnClock();
      save();
      afterTurn();
    }
  }

  function cellClick(pos) {
    if (state.uiPaused || document.hidden || collectionMenuOpen || modalOpen() || state.result || reviewFrames || editorDraft || (state.opponent === 'local' && state.mode === '暗棋' && state.viewerSide !== state.turn)) return;
    if (state.opponent === 'ai' && state.turn === state.aiSide) return;
    if (state.mode === '翻翻棋') {
      const p = JunqiRules.at(state, pos);
      if (p && !p.revealed) { flip(pos); return; }
    }
    if (state.opponent === 'ai' && state.turn === state.aiSide) return;
    if (state.selected) {
      const selected = JunqiRules.piece(state, state.selected);
      const move = JunqiRules.legalFor(state, selected).find(m => m.to === pos);
      if (move) { play(move); return; }
    }
    const p = JunqiRules.at(state, pos);
    if (p && p.side === state.turn) { state.selected = p.id; render(); }
  }

  function flip(pos) {
    if (state.uiPaused) return;
    const before = JunqiState.snapshot(state), result = JunqiRules.flipAt(state, pos);
    if (!result.ok) return;
    cancelAI();
    state.history.push(before);
    JunqiReplay.record(state, { action: 'flip', position: pos, pieceId: result.piece.id, first: result.first });
    log(result.first ? `首枚棋子翻开：${result.piece.label}` : `${state.turn === 'red' ? '红' : '蓝'}方翻开一枚棋子：${result.piece.label}`);
    state.selected = null;
    state.moveCount++;
    state.round++;
    state.turn = other(state.turn);
    resetTurnClock();
    checkEnd();
    render();
    afterTurn();
  }

  function play(move) {
    move = JunqiRules.moves(state, state.turn).find(m => m.pieceId === move?.pieceId && m.from === move.from && m.to === move.to);
    if (!move || state.uiPaused || state.result || reviewFrames) return;
    cancelAI();
    const before = JunqiState.snapshot(state);
    state.history.push(before);
    const result = JunqiRules.apply(state, move);
    state.lastMove = { from: move.from, to: move.to };
    state.hintMove = null;
    JunqiReplay.record(state, { action: move.action, pieceId: move.pieceId, from: move.from, to: move.to, result: result.result, reason: result.reason });
    state.selected = null;
    state.moveCount++;
    const publicText = JunqiRules.publicResult(result);
    const detail = state.mode === '暗棋' || !state.settings.showCombat ? '' : `（${result.reason}）`;
    log(move.action === 'attack' ? `${move.from} → ${move.to}，${publicText}${detail}` : `${move.from} → ${move.to}`);
    beep(move.action === 'attack' ? 'attack' : 'move');
    state.round++;
    state.turn = other(state.turn);
    resetTurnClock();
    checkEnd();
    render();
    JunqiRenderer.feedback(state, move, result);
    afterTurn();
  }

  function afterTurn() {
    if (state.uiPaused || document.hidden || collectionMenuOpen || modalOpen() || state.result || reviewFrames || editorDraft) return;
    if (state.opponent === 'local' && state.mode === '暗棋' && state.viewerSide !== state.turn) {
      document.body.classList.add('handoff-hidden');
      openModal('请交给' + (state.turn === 'red' ? '红方' : '蓝方') + '玩家', '<p>棋盘已遮挡。请将设备交给下一位玩家，再点击下方按钮。</p><button id="passTurnBtn" class="primary-btn">我已准备好，显示我的棋子</button>');
      $('modalClose').hidden = true;
      $('passTurnBtn').onclick = () => { state.viewerSide = state.turn; resetTurnClock(); closeModal(); render(); };
      return;
    }
    if (state.opponent === 'ai' && state.turn === state.aiSide) {
      cancelAI();
      aiTimer = setTimeout(aiTurn, 520);
    }
  }

  function aiTurn() {
    if (state.uiPaused || document.hidden || collectionMenuOpen || modalOpen() || reviewFrames || editorDraft) return;
    if (state.result || state.turn !== state.aiSide) return;
    const current = state, turn = state.turn, count = state.moveCount;
    aiTasks.run(JunqiAI.createRequest(state, state.aiSide, state.mode === '翻翻棋'), decision => {
      if (state !== current || state.uiPaused || state.turn !== turn || state.moveCount !== count || document.hidden || collectionMenuOpen || reviewFrames || editorDraft || modalOpen() || state.result) return;
      if (decision.error) { $('messageText').textContent = 'AI 计算暂不可用，正在重新安排合法走法。'; }
      if (Number.isInteger(decision.rngState)) state.rngState = decision.rngState;
      if (decision.metrics) state.aiDecision = { ...decision.metrics, source: decision.source };
      const legal = JunqiRules.moves(state, state.aiSide);
      if (decision.flipPosition) {
        const p = JunqiRules.at(state, decision.flipPosition);
        if (state.mode === '翻翻棋' && p && !p.revealed) { flip(decision.flipPosition); return; }
      }
      const move = legal.find(m => m.pieceId === decision.move?.pieceId && m.from === decision.move.from && m.to === decision.move.to) || legal[0];
      if (move) play(move);
      else if (state.mode === '翻翻棋' && state.pieces.some(p => p.alive && !p.revealed)) flip(state.pieces.find(p => p.alive && !p.revealed).position);
      else { state.result = { winner: state.humanSide, reason: 'AI 无合法走法' }; showResult(state.result); }
    });
  }

  function undo() {
    const quotaSide = state.opponent === 'local' ? (state.viewerSide || state.turn) : state.humanSide;
    if (state.uiPaused || reviewFrames || !state.history.length || state.undoLeft[quotaSide] <= 0 || state.result) return;
    cancelAI();
    const quotas = { ...state.undoLeft }, used = quotas[quotaSide] ?? JunqiConfig.maxUndo;
    let restored = null;
    do {
      restored = JunqiState.restorePrevious(state);
    } while (state.opponent === 'ai' && restored && restored.turn !== state.humanSide && state.history.length);
    if (!restored) return;
    restored.undoLeft = { ...quotas, [quotaSide]: Math.max(0, used - 1) };
    restored.selected = null;
    state = restored;
    resetTurnClock();
    log('撤销到玩家上一步');
    render();
    afterTurn();
  }

  function resign() {
    if (state.uiPaused || reviewFrames || state.result) return;
    const resigner = state.opponent === 'local' ? state.turn : state.humanSide;
    const winner = other(resigner);
    state.result = { winner, reason: `${resigner === 'red' ? '红方' : '蓝方'}认输` };
    log(`${resigner === 'red' ? '红方' : '蓝方'}认输`);
    beep('result');
    showResult(state.result);
  }

  function hint() {
    const side = state.opponent === 'local' ? state.turn : state.humanSide;
    if (state.uiPaused || document.hidden || collectionMenuOpen || editorDraft || modalOpen() || reviewFrames || state.result || state.turn !== side) return;
    const current = state;
    aiTasks.run(JunqiAI.createRequest(state, side, false), decision => {
      if (state !== current || state.uiPaused || state.turn !== side || reviewFrames || state.result || document.hidden || collectionMenuOpen) return;
      state.hintMove = JunqiRules.moves(state, side).find(m => m.pieceId === decision.move?.pieceId && m.to === decision.move.to) || null;
      render();
      setTimeout(() => { if (state === current) { state.hintMove = null; render(); } }, 3500);
    });
  }

  function beep(kind) {
    if (!state.settings?.sound) return;
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioContext.createOscillator(), gain = audioContext.createGain();
      osc.type = 'sine';
      osc.frequency.value = kind === 'attack' ? 220 : kind === 'result' ? 660 : 420;
      gain.gain.setValueAtTime(.035, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .09);
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start();
      osc.stop(audioContext.currentTime + .09);
    } catch {}
  }

  function exportSave() {
    const blob = new Blob([JunqiReplay.exportText(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url;
    a.download = `junqi-replay-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openModal(title, html) {
    cancelAI();
    $('modalClose').hidden = false;
    $('modalContent').innerHTML = `<h2 id="modalTitle">${title}</h2>${html}`;
    $('modal').classList.remove('hidden');
    syncClockPause();
    setTimeout(() => $('modalContent').querySelector('button,input,select')?.focus(), 0);
  }

  function closeModal() {
    if (state.opponent === 'local' && state.mode === '暗棋' && state.viewerSide !== state.turn && !state.result && $('passTurnBtn')) return;
    $('modal').classList.add('hidden');
    editorDraft = null;
    syncClockPause();
    cancelAI();
    afterTurn();
  }

  function openSettings() {
    openModal('设置', '<label class="setting-line"><input id="soundSetting" type="checkbox"> 开启音效</label><label class="setting-line"><input id="animationSetting" type="checkbox"> 开启动画</label><label class="setting-line"><input id="combatSetting" type="checkbox"> 显示战斗结果</label><label class="setting-line">主题 <select id="themeSetting"><option value="classic">经典军棋</option></select></label><button id="applySettings" class="primary-btn">应用设置</button>');
    $('soundSetting').checked = state.settings.sound;
    $('animationSetting').checked = state.settings.animation;
    $('combatSetting').checked = state.settings.showCombat;
    $('themeSetting').value = 'classic';
    $('applySettings').onclick = () => {
      state.settings.sound = $('soundSetting').checked;
      state.settings.animation = $('animationSetting').checked;
      state.settings.showCombat = $('combatSetting').checked;
      state.settings.theme = $('themeSetting').value;
      closeModal();
      render();
    };
  }

  let editorDraft = null, editorSide = 'red', editorPieceId = null, editorSelectedPos = null, editorPreset = '平衡型', reviewFrames = null, reviewIndex = 0, importedReview = false;
  const presetSeeds = { 平衡型: 42, 进攻型: 1337, 龟缩防守型: 9001, 雷区前置型: 2024 };

  function openEditor() {
    if ($('modeSelect').value === '翻翻棋') {
      openModal('翻翻棋布阵', '<p>翻翻棋使用随机暗置棋子，无需手动布阵。</p>');
      return;
    }
    cancelAI();
    editorDraft = JunqiState.createState($('modeSelect').value, $('opponentSelect').value, $('difficultySelect').value, randomSeed());
    editorSide = 'red';
    editorPieceId = null;
    editorSelectedPos = null;
    drawEditor();
    openModal('布阵编辑器', '<p class="editor-guide">点击或拖动两枚棋子交换位置；也可以先选棋子，再点击合法位置。</p><div id="editorRoot"></div>');
    drawEditor();
  }

  function drawEditor() {
    const root = $('editorRoot');
    if (!root || !editorDraft) return;
    const pieces = editorDraft.pieces.filter(p => p.side === editorSide);
    root.innerHTML = `<div class="editor-toolbar"><span>编辑${editorSide === 'red' ? '红方' : '蓝方'}阵型</span><select id="editorPreset">${Object.keys(presetSeeds).map(x => `<option ${x === editorPreset ? 'selected' : ''}>${x}</option>`).join('')}</select><button id="editorSideBtn" class="mini-btn">切换阵营</button><button id="editorRandomBtn" class="mini-btn">换一批</button></div>`
      + `<div class="editor-palette">${pieces.map(p => `<button class="piece-token ${p.id === editorPieceId ? 'active' : ''}" data-piece="${p.id}">${p.short}<small>${p.label}</small></button>`).join('')}</div>`
      + `<div id="editorGrid" class="editor-grid"></div>`
      + `<div class="editor-footer"><span id="editorValidation">仅保存在当前设备</span><button id="savePresetBtn" class="mini-btn">保存阵型</button><button id="loadPresetBtn" class="mini-btn">调取阵型</button><button id="editorSaveBtn" class="primary-btn">开始对局</button></div>`;
    const grid = $('editorGrid');
    for (const n of JunqiBoard.nodes) {
      const cell = document.createElement('button');
      cell.className = `editor-cell ${n.type === 'camp' ? 'camp' : ''} ${n.type === 'headquarters' ? 'hq' : ''}`;
      const p = editorDraft.pieces.find(x => x.alive && x.position === n.id);
      cell.innerHTML = p && p.side === editorSide ? `<b>${p.short}</b><small>${p.label}</small>` : `<small>${n.id.replace('r', '').replace('c', ':')}</small>`;
      cell.onclick = () => editorCellClick(n.id);
      cell.draggable = !!(p && p.side === editorSide);
      cell.ondragstart = e => {
        editorSelectedPos = n.id;
        e.dataTransfer.setData('text/plain', n.id);
        e.dataTransfer.effectAllowed = 'move';
        grid.querySelectorAll('[data-pos]').forEach(c => c.classList.toggle('legal-drop', canSwap(n.id, c.dataset.pos)));
      };
      cell.dataset.pos = n.id;
      cell.ondragend = () => { grid.querySelectorAll('.legal-drop,.drop-target').forEach(c => c.classList.remove('legal-drop', 'drop-target')); };
      cell.ondragover = e => { if (canSwap(editorSelectedPos, n.id)) { e.preventDefault(); cell.classList.add('drop-target'); } };
      cell.ondragleave = () => cell.classList.remove('drop-target');
      cell.ondrop = e => {
        e.preventDefault();
        cell.classList.remove('drop-target');
        if (editorSelectedPos) swapEditorPieces(editorSelectedPos, n.id);
      };
      if (editorSelectedPos === n.id) cell.classList.add('selected');
      grid.append(cell);
    }
    root.querySelectorAll('[data-piece]').forEach(b => b.onclick = () => { editorPieceId = b.dataset.piece; editorSelectedPos = null; drawEditor(); });
    $('editorSideBtn').onclick = () => { editorSide = other(editorSide); editorPieceId = null; editorSelectedPos = null; drawEditor(); };
    $('editorPreset').onchange = e => { editorPreset = e.target.value; randomizeEditor(); drawEditor(); };
    $('editorRandomBtn').onclick = () => { randomizeEditor(); drawEditor(); };
    $('savePresetBtn').onclick = savePreset;
    $('loadPresetBtn').onclick = loadPreset;
    $('editorSaveBtn').onclick = saveEditor;
  }

  function editorCellClick(pos) {
    if (editorPieceId) {
      const p = editorDraft.pieces.find(x => x.id === editorPieceId);
      if (p) swapEditorPieces(p.position, pos);
      editorPieceId = null;
      return;
    }
    if (editorSelectedPos) { swapEditorPieces(editorSelectedPos, pos); editorSelectedPos = null; return; }
    const p = editorDraft.pieces.find(x => x.alive && x.position === pos && x.side === editorSide);
    if (p) { editorSelectedPos = pos; drawEditor(); return; }
    placeEditorPiece(pos);
  }

  function swapEditorPieces(from, to) {
    if (from === to) { editorSelectedPos = null; drawEditor(); return; }
    const a = editorDraft.pieces.find(x => x.alive && x.position === from), b = editorDraft.pieces.find(x => x.alive && x.position === to);
    if (!a || a.side !== editorSide || b && b.side !== editorSide) return;
    if (!JunqiState.setupAllowed(a, to) || (b && !JunqiState.setupAllowed(b, from))) {
      $('editorValidation').textContent = '交换后有棋子违反布阵限制';
      return;
    }
    a.position = to;
    if (b) b.position = from;
    editorSelectedPos = null;
    drawEditor();
  }

  function placeEditorPiece(pos) {
    if (!editorPieceId) return;
    const p = editorDraft.pieces.find(x => x.id === editorPieceId);
    if (!p || p.side !== editorSide) return;
    const occupied = editorDraft.pieces.find(x => x.alive && x.position === pos);
    if (occupied && occupied.side !== editorSide) return;
    if (!JunqiState.setupAllowed(p, pos)) {
      $('editorValidation').textContent = '该棋子不能放在这个位置';
      return;
    }
    if (occupied && occupied !== p) {
      if (!p.position) { $('editorValidation').textContent = '未放置棋子不能覆盖已有棋子'; return; }
      occupied.position = p.position;
    }
    p.position = pos;
    drawEditor();
  }

  function canSwap(from, to) {
    if (!editorDraft || !from) return false;
    const a = editorDraft.pieces.find(p => p.alive && p.position === from), b = editorDraft.pieces.find(p => p.alive && p.position === to);
    return !!(a && a.side === editorSide && (!b || b.side === editorSide) && JunqiState.setupAllowed(a, to) && (!b || JunqiState.setupAllowed(b, from)));
  }

  function randomizeEditor() {
    const fresh = JunqiState.createState(editorDraft.mode, editorDraft.opponent, editorDraft.difficulty, Date.now() >>> 0);
    editorDraft.pieces.filter(p => p.side === editorSide).forEach(p => p.position = fresh.pieces.find(q => q.id === p.id).position);
    const ps = editorDraft.pieces.filter(p => p.side === editorSide);
    const front = p => {
      const r = JunqiBoard.byId[p.position].row;
      return editorSide === 'red' ? 12 - r : r - 1;
    };
    const weight = p => editorPreset === '进攻型' ? p.rank : editorPreset === '龟缩防守型' ? -p.rank : editorPreset === '雷区前置型' ? (p.kind === 'mine' ? 30 : 0) : 0;
    const score = () => ps.reduce((v, p) => v + front(p) * weight(p), 0);
    for (let i = 0; i < 350; i++) {
      const a = ps[Math.floor(Math.random() * ps.length)], b = ps[Math.floor(Math.random() * ps.length)];
      if (!canSwap(a.position, b.position)) continue;
      const before = score();
      [a.position, b.position] = [b.position, a.position];
      if (score() < before) [a.position, b.position] = [b.position, a.position];
    }
    editorSelectedPos = null;
    editorPieceId = null;
  }

  function readPresets() {
    try {
      const value = JSON.parse(localStorage.getItem('junqi-presets-v2') || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }

  function savePreset() {
    const name = window.prompt('阵型名称', '我的阵型')?.trim();
    if (!name) return;
    const all = readPresets();
    Object.defineProperty(all, name, { value: JunqiState.serializeState(editorDraft), enumerable: true, configurable: true, writable: true });
    try {
      localStorage.setItem('junqi-presets-v2', JSON.stringify(all));
      $('editorValidation').textContent = '已保存，仅保存在当前设备';
    } catch {
      $('editorValidation').textContent = '保存失败：请检查浏览器存储空间';
    }
  }

  function loadPreset() {
    const all = readPresets(), names = Object.keys(all);
    const host = document.createElement('div');
    host.className = 'preset-list';
    host.innerHTML = '<p>本机阵型 · 调取当前阵营</p>';
    for (const name of names) {
      const row = document.createElement('div'), label = document.createElement('span'), use = document.createElement('button'), del = document.createElement('button');
      label.textContent = name;
      use.textContent = '调取';
      del.textContent = '删除';
      use.className = del.className = 'mini-btn';
      use.onclick = () => {
        try {
          const saved = JunqiState.deserializeState(all[name]), draft = JunqiState.deserializeState(JunqiState.serializeState(editorDraft));
          for (const p of draft.pieces.filter(p => p.side === editorSide)) {
            const q = saved.pieces.find(q => q.id === p.id);
            if (!q || !JunqiState.setupAllowed(p, q.position)) throw Error();
            p.position = q.position;
          }
          if (!JunqiRules.validateSetup(draft, editorSide).valid) throw Error();
          editorDraft = draft;
          drawEditor();
        } catch {
          $('editorValidation').textContent = '阵型无效，无法调取';
        }
      };
      del.onclick = () => {
        delete all[name];
        try {
          localStorage.setItem('junqi-presets-v2', JSON.stringify(all));
          row.remove();
        } catch {
          $('editorValidation').textContent = '删除失败';
        }
      };
      row.append(label, use, del);
      host.append(row);
    }
    if (!names.length) host.append('暂无保存的阵型');
    $('editorRoot').querySelector('.preset-list')?.remove();
    $('editorRoot').append(host);
  }

  function review() {
    if (reviewFrames) {
      reviewFrames = null;
      importedReview = false;
      syncClockPause();
      render();
      afterTurn();
      return;
    }
    cancelAI();
    reviewFrames = [...state.history.map(x => JunqiState.deserializeState(x)), JunqiState.deserializeState(JunqiState.serializeState(state))];
    reviewIndex = 0;
    syncClockPause();
    drawReview();
  }

  function drawReview() {
    syncPauseUI();
    const frame = reviewFrames[reviewIndex];
    JunqiRenderer.render(importedReview ? frame : { ...frame, viewerSide: state.viewerSide, humanSide: state.humanSide }, { cellClick: () => {} });
    $('messageText').textContent = (importedReview ? '导入战报复盘' : '复盘') + ' ' + reviewIndex + ' / ' + (reviewFrames.length - 1) + (importedReview && reviewFrames.length === 1 ? ' · 此旧版战报仅有最终局面' : ' · 仅显示当时可见信息') + '；退出后返回原对局';
    $('reviewPrev').disabled = reviewIndex === 0;
    $('reviewNext').disabled = reviewIndex === reviewFrames.length - 1;
    $('reviewBtn').textContent = '退出复盘';
    $('reviewControls').hidden = false;
    $('reviewStep').textContent = reviewIndex + ' / ' + (reviewFrames.length - 1);
    $('reviewFirst').disabled = reviewIndex === 0;
    $('reviewLast').disabled = reviewIndex === reviewFrames.length - 1;
    $('reviewRange').max = String(reviewFrames.length - 1);
    $('reviewRange').value = String(reviewIndex);
  }

  function importReport(text) {
    const report = JunqiReplay.importText(text);
    cancelAI();
    reviewFrames = report.frames;
    reviewIndex = 0;
    importedReview = true;
    syncClockPause();
    drawReview();
  }

  $('importReplayBtn').onclick = () => $('replayFile').click();
  $('replayFile').onchange = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    const requestId = ++reportImportId;
    try {
      if (file.size > 12000000) throw new Error('战报文件超过 12 MB');
      const text = await file.text();
      if (document.hidden || requestId !== reportImportId) return;
      importReport(text);
    } catch (error) { if (requestId === reportImportId) { openModal('战报无法导入', '<p id="replayError"></p>'); $('replayError').textContent = error.message || '战报格式无效'; } }
    event.target.value = '';
  };

  function saveEditor() {
    cancelAI();
    const a = JunqiRules.validateSetup(editorDraft, 'red'), b = JunqiRules.validateSetup(editorDraft, 'blue');
    if (!a.valid || !b.valid) {
      $('editorValidation').textContent = [...a.errors, ...b.errors].slice(0, 2).join('；');
      return;
    }
    state = editorDraft;
    editorDraft = null;
    state.phase = 'playing';
    state.turn = 'red';
    state.history = [];
    state.logs = ['已保存自定义阵型'];
    resetTurnClock();
    closeModal();
    render();
  }

  $('reviewBtn').onclick = review;
  $('reviewPrev').onclick = () => { if (reviewFrames && reviewIndex > 0) { reviewIndex--; drawReview(); } };
  $('reviewNext').onclick = () => { if (reviewFrames && reviewIndex < reviewFrames.length - 1) { reviewIndex++; drawReview(); } };
  $('reviewFirst').onclick = () => { if (reviewFrames) { reviewIndex = 0; drawReview(); } };
  $('reviewLast').onclick = () => { if (reviewFrames) { reviewIndex = reviewFrames.length - 1; drawReview(); } };
  $('reviewRange').oninput = event => { if (reviewFrames) { reviewIndex = Math.max(0, Math.min(reviewFrames.length - 1, Number(event.target.value) || 0)); drawReview(); } };
  $('setupBtn').onclick = () => { if (!reviewFrames) openEditor(); };
  $('newGameBtn').onclick = () => requestStart(true);
  $('cancelNewGameBtn').onclick = () => finishStart(false);
  $('confirmNewGameBtn').onclick = () => { if ($('newGameDialog').open) finishStart(true); };
  $('newGameDialog').addEventListener('cancel', event => { event.preventDefault(); finishStart(false); });
  $('newGameDialog').addEventListener('close', () => { if (!$('newGameDialog').open) finishStart(false); });
  $('hintBtn').onclick = hint;
  $('pauseBtn').onclick = () => setPaused(!state.uiPaused);
  $('resumeButton').onclick = () => setPaused(false);
  $('undoBtn').onclick = undo;
  $('saveBtn').onclick = exportSave;
  $('resignBtn').onclick = resign;
  $('clearLogBtn').onclick = () => { if (!reviewFrames) { state.logs = []; render(); } };
  $('modalClose').onclick = closeModal;
  $('modal').addEventListener('click', e => { if (e.target === $('modal')) closeModal(); });
  $('helpBtn').onclick = () => openModal('规则速览', '<h3>移动</h3><p>公路每次一步，铁路可以沿直线移动；工兵可以沿铁路转弯。地雷和军旗不能移动。</p><h3>战斗</h3><p>高等级吃低等级，同等级同归于尽。炸弹与任何棋子同归于尽，工兵可以排雷。</p><h3>特殊位置</h3><p>行营内棋子不能被攻击，棋子进入大本营后不能再移动。</p><h3>暂停</h3><p>点击暂停或按 P，可模糊棋盘并停止回合计时和电脑计算。点击继续后从原局面重新计算，刷新保留手动暂停。双人暗棋仍需独立确认交接。</p>');
  $('settingsBtn').onclick = openSettings;

  tickTimer = setInterval(() => {
    syncClockPause();
    if (!state.result && clockPausedAt === null) {
      const left = renderTurnClock();
      if (left === 0) finishTimeout();
    }
  }, 500);

  document.addEventListener('visibilitychange', () => { cancelAI(); syncClockPause(); save(); if (!document.hidden) afterTurn(); });
  document.addEventListener('collection-menu-change', event => { collectionMenuOpen = !!event.detail?.open; cancelAI(); syncClockPause(); if (!collectionMenuOpen) afterTurn(); });
  window.addEventListener('pagehide', () => { cancelAI(); save(); });

  function syncControls() {
    document.querySelectorAll('.game-segment').forEach(group => {
      const select = $(group.dataset.select);
      for (const button of group.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.value === select.value));
        button.disabled = group.dataset.select === 'difficultySelect' && $('opponentSelect').value === 'local';
      }
    });
  }

  document.querySelectorAll('.game-segment').forEach(group => {
    const select = $(group.dataset.select);
    for (const button of group.querySelectorAll('button')) button.onclick = () => {
      if(button.disabled||select.value===button.dataset.value)return;
      select.value = button.dataset.value;
      select.dispatchEvent(new Event('change'));
      syncControls();
    };
  });
  for(const id of ['opponentSelect','modeSelect','difficultySelect'])$(id).addEventListener('change',()=>requestStart());

  $('versionText').textContent = '规则 ' + JunqiConfig.ruleVersion;
  document.addEventListener('keydown', event => {
    if ($('newGameDialog').open) return;
    if (event.key === 'Escape' && modalOpen()) { closeModal(); return; }
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.key.toLowerCase() !== 'p') return;
    const pauseControl = ['pauseBtn', 'resumeButton'].includes(event.target?.id);
    if (!pauseControl && !event.target?.classList?.contains('cell') && event.target?.closest?.('input,select,textarea,a,button,summary')) return;
    if (!$('pauseBtn').disabled) { event.preventDefault(); setPaused(!state.uiPaused); }
  });
  $('modeSelect').value = state.mode;
  $('opponentSelect').value = state.opponent;
  $('difficultySelect').value = state.difficulty;
  render();
  afterTurn();
  if (state.result) showResult(state.result);
})();
