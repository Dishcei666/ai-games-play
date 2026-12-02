(function () {
  'use strict';
  const E = window.CheckersEngine, AI = window.CheckersAI;
  const $ = id => document.getElementById(id);
  const KEY = 'ai-collection.chinese-checkers.game.v1';
  const STATS = 'ai-collection.chinese-checkers.stats.v1';
  const LEVELS = ['easy', 'medium', 'hard', 'master'];
  const RESULT_KEYS = ['wins', 'losses', 'draws'];
  const cells = [], legalTargets = new Map();
  let game = E.createGame({ first: 2 });
  let config = { mode: 'ai', playerSide: 2, difficulty: 'medium', first: 'human' };
  let meta = { id: makeId(), elapsed: 0, paused: false }, stats = emptyStats();
  let selectedFrom = null, hintMove = null, previewMove = null;
  let reviewPly = null, reviewBoard = null, moving = null;
  let thinking = null, taskRevision = 0, menuOpen = false, pageAway = false;
  let clockActive = false, lastTick = performance.now(), ticks = 0, pending = null;
  let message = '选择己方棋子，点亮一条通往对面的路线。', decision = null;
  let focused = E.home(2)[0];

  function makeId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function emptyStats() {
    return { version: 1, ...Object.fromEntries(LEVELS.map(level => [level, { wins: 0, losses: 0, draws: 0 }])), counted: [] };
  }
  const sideName = side => side === 1 ? '珊瑚方' : '蓝方';
  const sideClass = side => side === 1 ? 'red' : 'blue';
  const time = ms => {
    const seconds = Math.floor(ms / 1000);
    return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  };
  const humanTurn = () => config.mode === 'local' || game.turn === config.playerSide;
  const hasDialog = () => !!document.querySelector('dialog[open]');
  const available = () => game.status === 'playing' && !meta.paused && reviewPly === null &&
    !menuOpen && !pageAway && !document.hidden && !hasDialog();
  const canSelect = () => available() && humanTurn() && !thinking && !moving;
  const lowerSide = () => config.mode === 'ai' ? config.playerSide :
    game.ruleVersion === E.LEGACY_RULE_VERSION ? 1 : 2;
  function displayPoint(id) {
    const n = E.nodes[id];
    return lowerSide() === 2 ? { x: 800 - n.x, y: 832 - n.y } : n;
  }
  function settleClock() {
    const current = performance.now();
    if (clockActive) meta.elapsed += Math.max(0, current - lastTick);
    lastTick = current;
    clockActive = available();
  }
  function cancelCompute() {
    taskRevision++;
    thinking = null;
    if (moving) {
      const animation = moving.animation;
      moving = null;
      animation.cancel();
    }
  }
  function clearPath() {
    selectedFrom = null;
    hintMove = null;
    previewMove = null;
  }
  function save() {
    settleClock();
    let saved = true;
    try {
      localStorage.setItem(KEY, E.serializeState(game, {
        ...config, id: meta.id, elapsed: Math.floor(meta.elapsed), paused: meta.paused
      }));
      localStorage.setItem(STATS, JSON.stringify(stats));
    } catch (_) {
      saved = false;
    }
    $('saveStatus').textContent = saved ? '棋局与战绩自动保存在当前浏览器。' : '当前浏览器暂不允许保存，本局仍可继续。';
  }
  function restore() {
    try {
      const raw = localStorage.getItem(STATS);
      if (raw) {
        const data = JSON.parse(raw);
        const validBucket = bucket => bucket && RESULT_KEYS.every(key => Number.isSafeInteger(bucket[key]) && bucket[key] >= 0);
        if (data.version !== 1 || !LEVELS.slice(0, 3).every(level => validBucket(data[level])) ||
          (data.master !== undefined && !validBucket(data.master)) || !Array.isArray(data.counted) || data.counted.length > 200) throw Error('stats');
        for (const level of LEVELS) {
          if (data[level]) for (const key of RESULT_KEYS) stats[level][key] = data[level][key];
        }
        stats.counted = data.counted.filter(row => row && typeof row.id === 'string' &&
          LEVELS.includes(row.level) && RESULT_KEYS.includes(row.result)).slice(-100);
      }
    } catch (_) {
      stats = emptyStats();
      message = '本机战绩无法读取，已重置战绩。';
    }
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const restored = E.deserializeState(raw);
      game = restored.game;
      const saved = restored.meta;
      config = { mode: saved.mode, playerSide: saved.playerSide, difficulty: saved.difficulty, first: game.first === saved.playerSide ? 'human' : 'ai' };
      meta = { id: saved.id, elapsed: saved.elapsed, paused: game.status === 'playing' };
      message = meta.paused ? '已恢复上次棋局，点击“继续棋局”接手。' : '已恢复上一局结束的棋盘。';
    } catch (_) {
      message = '棋局存档损坏或不兼容，已准备新局。正常战绩保留。';
    }
  }
  function createBoard() {
    $('boardArt').innerHTML = `
      <defs>
        <linearGradient id="boardBevel" x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox">
          <stop stop-color="#654930"/><stop offset=".52" stop-color="#38261a"/><stop offset="1" stop-color="#4a3222"/>
        </linearGradient>
        <linearGradient id="boardTimber" x1="0" y1="0" x2=".7" y2="1" gradientUnits="objectBoundingBox">
          <stop stop-color="#ead4ab"/><stop offset=".54" stop-color="#d5b584"/><stop offset="1" stop-color="#e8cda1"/>
        </linearGradient>
        <pattern id="boardGrain" width="800" height="76" patternUnits="userSpaceOnUse">
          <path d="M0 8C170 5 221 19 390 14S648 3 800 9M0 34C180 45 292 21 472 32S706 39 800 35M0 66C115 53 288 70 451 62S655 68 800 61" fill="none" stroke="#8b623b" stroke-opacity=".14" stroke-width="2"/>
          <path d="M0 23Q210 12 400 23T800 20M0 50Q212 61 405 49T800 49" fill="none" stroke="#fff1cf" stroke-opacity=".36" stroke-width="4"/>
        </pattern>
      </defs>
      <polygon class="board-rim" points="400,16 746,216 746,616 400,816 54,616 54,216" fill="url(#boardBevel)"/>
      <polygon class="board-wood" points="400,30 733,223 733,609 400,802 67,609 67,223" fill="url(#boardTimber)"/>
      <polygon class="board-grain" points="400,30 733,223 733,609 400,802 67,609 67,223" fill="url(#boardGrain)"/>`;
    const host = $('checkersBoard');
    for (const n of E.nodes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.index = String(n.id);
      button.setAttribute('role', 'gridcell');
      button.addEventListener('click', () => selectCell(n.id));
      button.addEventListener('pointerenter', () => previewDestination(n.id));
      button.addEventListener('pointerleave', clearPreview);
      button.addEventListener('focus', () => { focused = n.id; previewDestination(n.id); });
      button.addEventListener('blur', clearPreview);
      button.addEventListener('keydown', event => boardKey(event, n.id));
      host.append(button);
      cells.push(button);
    }
  }
  function renderPath() {
    const path = (previewMove || hintMove || (reviewPly === null ? null : game.moves[reviewPly - 1]))?.path;
    const points = path?.map(displayPoint);
    $('pathOverlay').innerHTML = points?.length > 1
      ? `<polyline class="route-line" points="${points.map(p => `${p.x},${p.y}`).join(' ')}"/>` +
        points.map(p => `<circle class="route-dot" cx="${p.x}" cy="${p.y}" r="5"/>`).join('')
      : '';
    $('pathSteps').textContent = reviewPly !== null ? `回看第 ${reviewPly} 手` :
      previewMove ? `路线预览 · ${previewMove.path.length - 1} 段` :
      hintMove ? `建议路线 · ${hintMove.path.length - 1} 段` :
      selectedFrom !== null ? `${legalTargets.size} 个可落孔` : '先选择一枚棋子';
  }
  function previewDestination(id) {
    if (!canSelect()) return;
    previewMove = legalTargets.get(id) || null;
    renderPath();
  }
  function clearPreview() {
    if (!previewMove) return;
    previewMove = null;
    renderPath();
  }
  function renderBoard() {
    const canAct = canSelect(), view = reviewBoard || game.board;
    const previous = reviewPly === null ? game.lastMove : game.moves[reviewPly - 1];
    legalTargets.clear();
    if (canAct && selectedFrom !== null) {
      for (const move of E.getLegalMovesFrom(game.board, selectedFrom, game.turn, game.ruleVersion)) legalTargets.set(move.to, move);
    }
    $('checkersBoard').className = 'checkers-board' + (reviewPly === null ? '' : ' is-reviewing');
    for (const n of E.nodes) {
      const cell = cells[n.id], point = displayPoint(n.id), piece = view[n.id];
      const selected = selectedFrom === n.id, legal = legalTargets.has(n.id);
      cell.style.left = point.x / 8 + '%';
      cell.style.top = point.y / 8.32 + '%';
      cell.className = 'hole' + (piece ? ' piece-' + sideClass(piece) : '') +
        (legal ? ' legal' : '') + (selected ? ' selected' : '') +
        (legal && hintMove?.to === n.id ? ' suggested' : '') +
        (selectedFrom === null && previous?.from === n.id ? ' last-from' : '') +
        (selectedFrom === null && previous?.to === n.id ? ' last-to' : '') +
        (moving?.to === n.id ? ' moving' : '');
      cell.setAttribute('aria-selected', String(selected));
      cell.setAttribute('aria-label', `${n.q},${n.r}，${piece ? sideName(piece) + '棋子' : '空孔'}${legal ? '，可落点' : ''}`);
      cell.tabIndex = n.id === focused ? 0 : -1;
      cell.disabled = !canAct;
      const color = piece ? sideClass(piece) : '';
      if (cell.dataset.color !== color) {
        cell.innerHTML = color ? `<span class="marble ${color}" aria-hidden="true"></span>` : '';
        cell.dataset.color = color;
      }
    }
    $('cancelPathButton').hidden = selectedFrom === null;
    $('cancelPathButton').disabled = !canAct;
    renderPath();
  }
  function renderReplay() {
    const total = game.moves.length, ply = reviewPly ?? total, range = $('replayRange');
    range.max = String(total);
    range.value = String(ply);
    range.disabled = !total;
    range.setAttribute('aria-valuetext', ply === total ? `最新棋局，共 ${total} 手` : `第 ${ply} 手，共 ${total} 手`);
    $('replayStatus').textContent = reviewPly === null ? `${total} 手` : `${ply} / ${total} 手`;
    $('replayNote').textContent = reviewPly === null ? '拖动滑块回看本局。' : '回看中，计时已停。返回最后一手继续。';
    $('replayFirst').disabled = $('replayPrevious').disabled = ply === 0;
    $('replayNext').disabled = $('replayLast').disabled = ply === total;
  }
  function resultText() {
    return {
      goal: '十枚棋子已全部入营', 'anti-block': '对面营区十孔已占满，按防卡位规则获胜',
      resign: '对手认输', repetition: '三次重复局面', blocked: '下一方无合法着法',
      'move-limit': '达到本局手数上限'
    }[game.reason] || '本局已结束';
  }
  function render() {
    renderBoard();
    renderReplay();
    const aiTurn = config.mode === 'ai' && !humanTurn(), over = game.status !== 'playing';
    const reviewing = reviewPly !== null, view = reviewBoard || game.board;
    $('turnTitle').textContent = reviewing ? '回看棋局' : over ? (game.status === 'draw' ? '本局和棋' : sideName(game.winner) + '获胜') :
      thinking === 'hint' ? '正在寻找路线' : thinking ? '电脑正在思考' : meta.paused ? '棋局已暂停' :
      aiTurn ? '等待电脑行动' : config.mode === 'local' ? sideName(game.turn) + '行棋' : '轮到你行动';
    $('turnDetail').textContent = reviewing ? `第 ${reviewPly} 手 · ${reviewPly ? sideName(game.moves[reviewPly - 1].side) + '落子后' : '开局'}` :
      over ? resultText() : sideName(game.turn) + ' · ' + (aiTurn ? '电脑' : config.mode === 'local' ? '本地玩家' : '你');
    $('turnMark').className = 'turn-mark ' + sideClass(game.turn);
    $('elapsedValue').textContent = time(meta.elapsed);
    $('movesValue').textContent = game.moves.length + ' 手';
    const coral = E.goal(1).filter(i => view[i] === 1).length, blue = E.goal(2).filter(i => view[i] === 2).length;
    $('progressValue').textContent = `蓝 ${blue} / 10 · 珊瑚 ${coral} / 10`;
    const lower = lowerSide();
    $('goalProgress').textContent = `已入目标 ${lower === 1 ? coral : blue} / 10`;
    $('bottomLegend').textContent = sideName(lower) + (config.mode === 'ai' ? ' · 你' : ' · 下方');
    $('topLegend').textContent = sideName(3 - lower) + (config.mode === 'ai' ? ' · 电脑' : ' · 上方');
    $('gameMessage').textContent = message;
    $('undoButton').disabled = reviewing || !game.moves.length || menuOpen || hasDialog() || document.hidden ||
      (config.mode === 'ai' && !game.moves.some(m => m.side === config.playerSide));
    $('hintButton').disabled = !canSelect();
    $('pauseButton').disabled = over || reviewing;
    $('pauseButton').textContent = meta.paused ? '▷ 继续' : 'Ⅱ 暂停';
    $('pauseButton').setAttribute('aria-pressed', String(meta.paused));
    $('resignButton').disabled = !canSelect();
    $('pauseCover').hidden = !meta.paused || over || reviewing || menuOpen || hasDialog();
    $('modeSelect').value = config.mode;
    $('sideSelect').value = String(config.playerSide);
    $('difficultySelect').value = config.difficulty;
    $('firstSelect').value = config.first;
    $('aiSettings').hidden = config.mode === 'local';
    $('legacyRuleNote').hidden = game.ruleVersion !== E.LEGACY_RULE_VERSION;
    const bucket = stats[config.difficulty];
    $('winsValue').textContent = bucket.wins;
    $('lossesValue').textContent = bucket.losses;
    $('drawsValue').textContent = bucket.draws;
    $('aiDetails').textContent = decision
      ? `本机分片搜索 · 完成 ${decision.depth} / ${decision.targetDepth} 层 · ${decision.nodes} 节点 · ${decision.elapsedMs} ms · 预算 ${decision.budgetMs} ms`
      : '电脑结合目标距离、入营与让路进行有限搜索，可随时取消。';
  }
  function animateMove(move) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    const target = cells[move.to].querySelector('.marble');
    if (!target?.animate) return false;
    const end = displayPoint(move.to), rect = $('checkersBoard').getBoundingClientRect();
    const frames = move.path.map((id, i) => {
      const p = displayPoint(id);
      return { transform: `translate(${(p.x - end.x) * rect.width / 800}px, ${(p.y - end.y) * rect.height / 832}px)`,
        offset: i / (move.path.length - 1), easing: 'ease-in-out' };
    });
    const animation = target.animate(frames, { duration: Math.min(950, 145 * (move.path.length - 1)) });
    moving = { to: move.to, animation };
    animation.onfinish = () => {
      if (moving?.animation !== animation) return;
      moving = null;
      render();
      queueAI();
    };
    return true;
  }
  function countResult() {
    if (config.mode !== 'ai' || game.status === 'playing' || stats.counted.some(row => row.id === meta.id)) return;
    const result = game.winner === 0 ? 'draws' : game.winner === config.playerSide ? 'wins' : 'losses';
    stats[config.difficulty][result]++;
    stats.counted.push({ id: meta.id, level: config.difficulty, result });
    stats.counted = stats.counted.slice(-100);
  }
  function removeResult() {
    const entry = stats.counted.find(row => row.id === meta.id);
    if (!entry) return;
    stats[entry.level][entry.result] = Math.max(0, stats[entry.level][entry.result] - 1);
    stats.counted = stats.counted.filter(row => row.id !== meta.id);
  }
  function playMove(move) {
    if (!available() || moving) return false;
    const next = E.play(game, move);
    if (!next) return false;
    settleClock();
    cancelCompute();
    game = next;
    clearPath();
    focused = move.to;
    message = game.status === 'playing' ? (move.path.length > 2 ? `已完成 ${move.path.length - 1} 段连跳。` : '已落子。') :
      game.status === 'draw' ? `本局和棋。${resultText()}。` : `${sideName(game.winner)}获胜。${resultText()}。`;
    countResult();
    settleClock();
    render();
    const animating = animateMove(move);
    if (animating) render();
    save();
    if (!animating) queueAI();
    return true;
  }
  function selectCell(id) {
    if (!canSelect()) return;
    if (game.board[id] === game.turn) {
      const same = selectedFrom === id;
      clearPath();
      if (!same) selectedFrom = id;
      message = same ? '已取消选择。' : '点击亮圈落孔。悬停可先看路线。';
      render();
      return;
    }
    const next = legalTargets.get(id);
    if (next) playMove(next);
  }
  async function queueAI() {
    if (!available() || humanTurn() || thinking || moving) return;
    const token = ++taskRevision;
    const cancelled = () => token !== taskRevision || !available();
    thinking = 'move';
    render();
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (cancelled()) return;
      const result = await AI.search({ game, difficulty: config.difficulty, cancelled });
      if (cancelled()) return;
      thinking = null;
      if (result?.move) {
        decision = result;
        if (!playMove(result.move)) throw Error('电脑返回了非法走法');
      } else {
        message = '电脑暂未找到路线，可暂停、悔棋或重开。';
        render();
      }
    } catch (error) {
      if (cancelled() || error.name === 'AbortError') return;
      thinking = null;
      const legal = E.legalMoves(game.board, game.turn, game.ruleVersion)[0];
      if (legal) playMove(legal);
      else render();
    }
  }
  async function hint() {
    if (!canSelect()) return;
    const token = ++taskRevision;
    const cancelled = () => token !== taskRevision || !available();
    thinking = 'hint';
    render();
    try {
      const result = await AI.search({ game, difficulty: 'medium', maxDepth: 1, budgetMs: 160, cancelled });
      if (cancelled()) return;
      thinking = null;
      if (result?.move) {
        decision = result;
        clearPath();
        hintMove = result.move;
        selectedFrom = result.move.from;
        message = '已标出建议落孔。点击亮圈后才会落子。';
      }
      render();
    } catch (_) {
      if (cancelled()) return;
      thinking = null;
      message = '提示暂不可用，可以自己继续。';
      render();
    }
  }
  function showPly(ply) {
    const count = game.moves.length;
    if (!Number.isInteger(ply) || ply < 0 || ply > count || ply === (reviewPly ?? count)) return;
    settleClock();
    cancelCompute();
    clearPath();
    reviewPly = ply === count ? null : ply;
    reviewBoard = null;
    if (reviewPly !== null) {
      reviewBoard = E.createGame({ first: game.first, ruleVersion: game.ruleVersion }).board;
      for (let i = 0; i < reviewPly; i++) reviewBoard = E.applyBoard(reviewBoard, game.moves[i]);
    }
    settleClock();
    render();
    save();
    queueAI();
  }
  function undo() {
    if ($('undoButton').disabled) return;
    settleClock();
    cancelCompute();
    removeResult();
    let count = 1;
    if (config.mode === 'ai') count = game.moves.length - game.moves.findLastIndex(m => m.side === config.playerSide);
    game = E.undo(game, count);
    meta.paused = false;
    clearPath();
    message = '已悔棋，可以重新选择路线。';
    settleClock();
    render();
    save();
    queueAI();
  }
  function setPaused(value) {
    if (game.status !== 'playing' || reviewPly !== null) return;
    settleClock();
    cancelCompute();
    clearPath();
    meta.paused = value;
    message = value ? '棋局已暂停，返回后继续。' : '继续向目标营地出发。';
    settleClock();
    render();
    save();
    if (value) $('resumeButton').focus();
    else queueAI();
  }
  function openDialog(id) {
    settleClock();
    cancelCompute();
    clearPath();
    $(id).showModal();
    settleClock();
    render();
  }
  function closeDialog(id) {
    if(id==='confirmDialog')pending=null;
    $(id).close();
    settleClock();
    render();
    queueAI();
  }
  function startGame(next) {
    settleClock();
    cancelCompute();
    clearPath();
    reviewPly = reviewBoard = null;
    config = { ...next };
    game = E.createGame({ first: config.mode === 'local' ? 2 : config.first === 'human' ? config.playerSide : 3 - config.playerSide });
    focused = E.home(lowerSide())[0];
    meta = { id: makeId(), elapsed: 0, paused: false };
    decision = null;
    pending = null;
    for (const dialog of document.querySelectorAll('dialog')) if (dialog.open) dialog.close();
    message = '新棋局已准备好，先把自己的棋子送向对面。';
    settleClock();
    render();
    save();
    queueAI();
  }
  function requestNew(next = { ...config }) {
    if(hasDialog()){render();return;}
    pending = { type: 'new', config: {...next} };
    $('confirmTitle').textContent = '开始新对局？';
    $('confirmDescription').textContent = '当前棋局会被替换，本机战绩保留。';
    $('confirmActionButton').textContent = '确认开始';
    openDialog('confirmDialog');
  }
  function settingsChanged() {
    const next={ mode: $('modeSelect').value, playerSide: Number($('sideSelect').value),
      difficulty: $('difficultySelect').value, first: $('firstSelect').value };
    if(Object.keys(next).every(key=>next[key]===config[key]))return;
    requestNew(next);
  }
  function resign() {
    if (!canSelect()) return;
    pending = { type: 'resign' };
    $('confirmTitle').textContent = '确认认输？';
    $('confirmDescription').textContent = sideName(game.turn) + '将认输，对手获胜。';
    $('confirmActionButton').textContent = '确认认输';
    openDialog('confirmDialog');
  }
  function boardKey(event, id) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || !canSelect()) return;
    event.preventDefault();
    const sign = lowerSide() === 2 ? -1 : 1, n = E.nodes[id];
    const next = E.at(n.q + sign * step[0], n.r + sign * step[1]);
    if (next === undefined) return;
    focused = next;
    renderBoard();
    cells[next].focus();
  }

  restore();
  focused = E.home(lowerSide())[0];
  createBoard();
  settleClock();
  render();
  save();
  $('cancelPathButton').addEventListener('click', () => { clearPath(); message = '已取消选择。'; render(); });
  $('replayRange').addEventListener('input', event => showPly(Number(event.target.value)));
  $('replayFirst').addEventListener('click', () => showPly(0));
  $('replayPrevious').addEventListener('click', () => showPly((reviewPly ?? game.moves.length) - 1));
  $('replayNext').addEventListener('click', () => showPly((reviewPly ?? game.moves.length) + 1));
  $('replayLast').addEventListener('click', () => showPly(game.moves.length));
  $('newGameButton').addEventListener('click', () => requestNew());
  $('undoButton').addEventListener('click', undo);
  $('hintButton').addEventListener('click', hint);
  $('pauseButton').addEventListener('click', () => setPaused(!meta.paused));
  $('resumeButton').addEventListener('click', () => setPaused(false));
  $('resignButton').addEventListener('click', resign);
  $('rulesButton').addEventListener('click', () => openDialog('rulesDialog'));
  for (const id of ['modeSelect', 'sideSelect', 'difficultySelect', 'firstSelect']) $(id).addEventListener('change', settingsChanged);
  $('confirmActionButton').addEventListener('click', () => {
    if (!$('confirmDialog').open || !pending) return;
    const choice = pending;
    pending = null;
    if (choice.type === 'new') { startGame(choice.config); return; }
    closeDialog('confirmDialog');
    cancelCompute();
    game = E.forfeit(game);
    clearPath();
    countResult();
    message = sideName(game.winner) + '获胜，对手已认输。';
    settleClock();
    render();
    save();
  });
  for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => closeDialog(button.dataset.close));
  for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', () => {
    if (dialog.open) return;
    if (dialog.getAttribute('id') === 'confirmDialog') pending = null;
    settleClock();
    render();
    queueAI();
  });
  document.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey || menuOpen || hasDialog() || document.hidden) return;
    const key = event.key.toLowerCase(), target = event.target;
    if (key === 'escape') {
      if (reviewPly !== null) showPly(game.moves.length);
      else { clearPath(); render(); }
      return;
    }
    if (target?.closest?.('summary,input,select,textarea,a,button') && !target.closest('.hole')) return;
    const action = { p: () => setPaused(!meta.paused), u: undo, h: hint, r: () => requestNew() }[key];
    if (action) { event.preventDefault(); action(); }
  });
  document.addEventListener('collection-menu-change', event => {
    settleClock();
    cancelCompute();
    clearPath();
    menuOpen = !!event.detail?.open;
    settleClock();
    render();
    if (!menuOpen) queueAI();
  });
  document.addEventListener('visibilitychange', () => {
    settleClock();
    cancelCompute();
    clearPath();
    settleClock();
    render();
    save();
    if (!document.hidden) queueAI();
  });
  window.addEventListener('pagehide', () => { settleClock(); cancelCompute(); pageAway = true; clockActive = false; save(); });
  window.addEventListener('pageshow', () => { pageAway = false; lastTick = performance.now(); settleClock(); render(); queueAI(); });
  setInterval(() => { settleClock(); $('elapsedValue').textContent = time(meta.elapsed); if (++ticks % 5 === 0) save(); }, 1000);
  queueAI();
})();
