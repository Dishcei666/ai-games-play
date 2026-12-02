(function () {
  function record(state, event) {
    state.replay = state.replay || [];
    state.replay.push({ ...event, ply: state.moveCount, turn: state.turn, time: Date.now() });
  }

  function publicFrame(state, fixedViewer) {
    // 仅导出明确允许的公开字段；不复制整个状态，避免新内部字段悄悄进入公开文件。
    const safe = {
      version: state.version, ruleVersion: state.ruleVersion, mode: state.mode, opponent: state.opponent,
      difficulty: state.difficulty, phase: state.phase, turn: state.turn, humanSide: state.humanSide,
      aiSide: state.aiSide, viewerSide: state.viewerSide, round: state.round, moveCount: state.moveCount,
      flipAssigned: state.flipAssigned, noCapturePlies: state.noCapturePlies, result: state.result ? { winner: state.result.winner, draw: state.result.draw, reason: state.result.reason } : null,
      settings: { sound: state.settings?.sound, animation: state.settings?.animation, showCombat: state.settings?.showCombat, theme: state.settings?.theme },
      selected: null, hintMove: null,
      lastMove: state.lastMove ? { from: state.lastMove.from, to: state.lastMove.to } : null,
      history: [], captures: { red: [], blue: [] }, pieces: [], replay: [], logs: (state.logs || []).filter(text => typeof text === 'string')
    };
    const viewer = fixedViewer || (state.opponent === 'local' ? (state.viewerSide || state.humanSide) : state.humanSide);
    safe.viewerSide = viewer;
    safe.humanSide = viewer;
    safe.aiSide = viewer === 'red' ? 'blue' : 'red';
    const isHidden = piece => state.mode === '暗棋' ? piece.side !== viewer && !piece.revealed : state.mode === '翻翻棋' && !piece.revealed;
    const hiddenIds = new Map();
    // 原数组按兵种排列；不可把该索引放进匿名ID或保留其顺序，否则可反推全部暗子。
    safe.pieces = [...state.pieces].sort((a, b) => (a.position || 'z').localeCompare(b.position || 'z') || Number(b.alive) - Number(a.alive)).map((piece, index) => {
      if (!isHidden(piece)) return { id: piece.id, side: piece.side, kind: piece.kind, label: piece.label, short: piece.short, rank: piece.rank, position: piece.position, alive: piece.alive, revealed: piece.revealed };
      const id = `hidden-${index}`;
      hiddenIds.set(piece.id, id);
      return { id, side: state.mode === '翻翻棋' ? 'unassigned' : piece.side, position: piece.position, alive: piece.alive, revealed: false, kind: 'unknown', label: '陆战', short: '陆', rank: 0 };
    });
    // Snapshots contain the full engine state. A public report must never include them.
    safe.history = [];
    const events = (state.replay || []).map(event => {
      const { action, from, to, position, result, reason, first, ply, turn, time } = event;
      const publicReason = state.mode === '暗棋' || state.settings?.showCombat === false
        ? result === 'attacker' ? '攻击胜' : result === 'defender' ? '防守胜' : result === 'both' ? '同归于尽' : action === 'move' ? '移动' : undefined
        : reason;
      return { action, from, to, position, result, reason: publicReason, first, ply, turn, time };
    });
    safe.replay = events;
    if (state.mode !== '明棋' || state.settings?.showCombat === false) safe.logs = events.map((event, index) => {
      const prefix = `第 ${event.ply ?? index + 1} 手 · `;
      if (event.action === 'flip') return prefix + (event.first ? '首翻' : '翻开') + ` ${event.position}`;
      const result = event.result === 'attacker' ? '攻击胜' : event.result === 'defender' ? '防守胜' : event.result === 'both' ? '同归于尽' : '';
      return prefix + `${event.from} → ${event.to}` + (result ? `，${result}` : '');
    });
    for (const side of ['red', 'blue']) safe.captures[side] = (state.captures?.[side] || []).map(id => hiddenIds.get(id) || id);
    return safe;
  }

  function exportText(state) {
    const viewer = state.opponent === 'local' ? (state.viewerSide || state.humanSide) : state.humanSide;
    const frames = (state.history || []).slice(-1000).map(raw => {
      const frame = publicFrame(window.JunqiState.deserializeState(raw), viewer);
      // 事件单独存一份，避免每个快照重复整个前缀造成战报体积平方增长。
      frame.replay = [];
      frame.logs = [];
      return frame;
    });
    const finalState = publicFrame(state, viewer);
    frames.push({ ...finalState, replay: [], logs: [] });
    return JSON.stringify({ type: 'junqi-replay', version: 2, ruleVersion: state.ruleVersion, mode: state.mode, viewerSide: viewer, events: finalState.replay, frames, finalState }, null, 2);
  }

  function importText(text) {
    if (typeof text !== 'string' || text.length > 12000000) throw new Error('战报过大或格式无效');
    const data = JSON.parse(text);
    if (!data || data.type !== 'junqi-replay' || ![1, 2].includes(data.version)) throw new Error('不是支持的军棋战报文件');
    if (data.ruleVersion !== window.JunqiConfig.ruleVersion) throw new Error('战报规则版本不匹配，无法可靠复盘');
    if (!['明棋', '暗棋', '翻翻棋'].includes(data.mode)) throw new Error('战报模式无效');
    const side = x => ['red', 'blue'].includes(x);
    const viewer = data.viewerSide || data.finalState?.viewerSide || data.finalState?.humanSide;
    if (!side(viewer)) throw new Error('战报查看方无效');
    const source = data.version === 2 ? data.frames : [data.finalState];
    if (!Array.isArray(source) || !source.length || source.length > 1001) throw new Error('战报帧数无效');
    const node = x => typeof x === 'string' && !!window.JunqiBoard.byId[x];
    const bounded = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
    const events = raw => {
      if (!Array.isArray(raw) || raw.length > 100000) throw new Error('战报事件无效');
      return raw.map(e => {
        if (!e || !['move', 'attack', 'flip'].includes(e.action) || !side(e.turn) || !bounded(e.ply, 100000)) throw new Error('战报事件字段无效');
        if (e.action === 'flip' ? !node(e.position) : !node(e.from) || !node(e.to) || e.from === e.to) throw new Error('战报坐标无效');
        if (e.action === 'attack' && !['attacker', 'defender', 'both'].includes(e.result)) throw new Error('战报战斗结果无效');
        return { action: e.action, position: e.action === 'flip' ? e.position : undefined, from: e.action !== 'flip' ? e.from : undefined, to: e.action !== 'flip' ? e.to : undefined, result: e.action === 'attack' ? e.result : undefined, first: e.first === true, ply: e.ply, turn: e.turn };
      });
    };
    const timeline = events(data.events || []);
    if (timeline.some((e, i) => i && e.ply < timeline[i - 1].ply)) throw new Error('战报事件次序无效');
    let eventIndex = 0;
    let lastPly = -1;
    const frames = source.map(raw => {
      if (!raw || raw.mode !== data.mode || !side(raw.turn) || !bounded(raw.moveCount, 100000) || raw.moveCount < lastPly || !Array.isArray(raw.pieces) || raw.pieces.length !== 50) throw new Error('战报棋局字段无效');
      lastPly = raw.moveCount;
      const positions = new Set();
      const pieces = raw.pieces.map((p, index) => {
        if (!p || ![true, false].includes(p.alive) || ![true, false].includes(p.revealed) || (!side(p.side) && !(data.mode === '翻翻棋' && p.side === 'unassigned')) || (p.position !== null && !node(p.position)) || (p.alive && !node(p.position))) throw new Error('战报棋子字段无效');
        if (p.alive && positions.has(p.position)) throw new Error('战报存在重复位置');
        if (p.alive) positions.add(p.position);
        const hidden = data.mode === '暗棋' ? p.side !== viewer && !p.revealed : data.mode === '翻翻棋' && !p.revealed;
        const def = window.JunqiState.template.find(t => t[0] === p.kind);
        if (!hidden && !def) throw new Error('战报存在无效公开兵种');
        return { id: `report-${index}`, side: hidden && data.mode === '翻翻棋' ? 'unassigned' : p.side, position: p.position, alive: p.alive, revealed: p.revealed, kind: hidden ? 'unknown' : def[0], label: hidden ? '陆战' : def[1], short: hidden ? '陆' : def[1], rank: hidden ? 0 : def[2] };
      });
      while (eventIndex < timeline.length && timeline[eventIndex].ply < raw.moveCount) eventIndex++;
      // 渲染只需最近战报，避免大文件把每个事件前缀重复展开到上千个帧。
      const replay = timeline.slice(Math.max(0, eventIndex - 100), eventIndex);
      const result = raw.result === null || raw.result === undefined ? null : raw.result.draw === true ? { draw: true, reason: '战报记录的和棋' } : side(raw.result.winner) ? { winner: raw.result.winner, reason: '战报记录的终局' } : null;
      if (raw.result && !result) throw new Error('战报终局无效');
      return { version: 1, ruleVersion: data.ruleVersion, mode: data.mode, opponent: 'local', humanSide: viewer, aiSide: viewer === 'red' ? 'blue' : 'red', viewerSide: viewer, turn: raw.turn, round: raw.moveCount + 1, moveCount: raw.moveCount, phase: 'playing', flipAssigned: raw.flipAssigned === true, selected: null, hintMove: null, lastMove: raw.lastMove && node(raw.lastMove.from) && node(raw.lastMove.to) ? { from: raw.lastMove.from, to: raw.lastMove.to } : null, pieces, history: [], captures: { red: [], blue: [] }, undoLeft: { red: 0, blue: 0 }, settings: { theme: 'classic', animation: false, showCombat: false, sound: false }, result, replay, logs: replay.map(e => e.action === 'flip' ? `第 ${e.ply + 1} 手 · 翻开 ${e.position}` : `第 ${e.ply + 1} 手 · ${e.from} → ${e.to}${e.result ? ' · ' + ({ attacker: '攻击胜', defender: '防守胜', both: '同归于尽' }[e.result]) : ''}`) };
    });
    return { type: 'junqi-replay', version: data.version, ruleVersion: data.ruleVersion, mode: data.mode, viewerSide: viewer, frames, finalState: frames[frames.length - 1], legacy: data.version === 1 };
  }
  window.JunqiReplay = { record, exportText, importText, publicFrame };
})();
