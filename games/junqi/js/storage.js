(function () {
  const KEY = 'junqi-ai-save-v3';

  function normalize(s, includeHistory = true) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    if (s.ruleVersion && s.ruleVersion !== JunqiConfig.ruleVersion) return null;
    if (!['明棋', '暗棋', '翻翻棋'].includes(s.mode) || !['ai', 'local'].includes(s.opponent) || !['easy', 'medium', 'hard'].includes(s.difficulty)) return null;
    if (!['red', 'blue'].includes(s.turn) || !['red', 'blue'].includes(s.humanSide) || !Array.isArray(s.pieces) || s.pieces.length !== 50) return null;
    const expected = new Map([...JunqiState.piecesFor('red'), ...JunqiState.piecesFor('blue')].map(p => [p.id, p]));
    const ids = new Set(), positions = new Set();
    for (const p of s.pieces) {
      const model = p && expected.get(p.id);
      if (!model || ids.has(p.id) || p.kind !== model.kind || p.rank !== model.rank || p.label !== model.label || p.short !== model.short || typeof p.alive !== 'boolean' || typeof p.revealed !== 'boolean') return null;
      if (!['red', 'blue', 'unassigned'].includes(p.side) || (p.side === 'unassigned' && s.mode !== '翻翻棋')) return null;
      if (s.mode === '翻翻棋') {
        if (p.flipColor !== model.side || p.side !== (s.flipAssigned ? p.flipColor === s.flipFirst ? 'red' : 'blue' : 'unassigned')) return null;
      } else if (p.side !== model.side) return null;
      if (p.alive && (!JunqiBoard.byId[p.position] || positions.has(p.position))) return null;
      if (p.alive) positions.add(p.position);
      ids.add(p.id);
    }
    if (!Number.isSafeInteger(s.round) || s.round < 1 || !Number.isSafeInteger(s.moveCount) || s.moveCount < 0) return null;
    if (s.uiPaused !== undefined && typeof s.uiPaused !== 'boolean') return null;
    s.uiPaused = s.uiPaused ?? false;
    if (s.result && !(s.result.draw === true || ['red', 'blue'].includes(s.result.winner))) return null;
    if (s.result && (typeof s.result.reason !== 'string' || s.result.reason.length > 200 || /[<>]/.test(s.result.reason))) return null;
    s.aiSide = s.aiSide || 'blue';
    if (!['red', 'blue'].includes(s.aiSide)) return null;
    s.viewerSide = ['red', 'blue'].includes(s.viewerSide) ? s.viewerSide : s.humanSide;
    s.replay = s.replay || [];
    s.captures = s.captures || { red: [], blue: [] };
    if (!['red', 'blue'].every(side => Array.isArray(s.captures[side]) && s.captures[side].every(id => ids.has(id)))) return null;
    s.logs = s.logs || [];
    s.history = s.history || [];
    if (!Array.isArray(s.replay) || !s.replay.every(e => e && ['flip', 'move', 'attack'].includes(e.action)) || !Array.isArray(s.logs) || !s.logs.every(x => typeof x === 'string') || !Array.isArray(s.history) || !s.history.every(x => typeof x === 'string')) return null;
    for (const key of ['lastMove', 'hintMove']) if (s[key] && (!JunqiBoard.byId[s[key].from] || !JunqiBoard.byId[s[key].to])) return null;
    s.settings = { sound: true, animation: true, showCombat: true, theme: 'classic', ...s.settings };
    s.undoLeft = s.undoLeft || { red: JunqiConfig.maxUndo, blue: JunqiConfig.maxUndo };
    if (!['red', 'blue'].every(side => Number.isInteger(s.undoLeft[side]) && s.undoLeft[side] >= 0 && s.undoLeft[side] <= JunqiConfig.maxUndo)) return null;
    s.noCapturePlies = s.noCapturePlies || 0;
    // 离线期间不计时；新存档保留已用时，旧存档缺省从完整回合时限恢复。
    const elapsed = Number.isFinite(s.turnElapsedMs) && s.turnElapsedMs >= 0 ? Math.min(s.turnElapsedMs, JunqiConfig.turnTimeSeconds * 1000) : 0;
    s.turnStartedAt = Date.now() - elapsed;
    if (includeHistory) s.history = s.history.map(raw => {
      const previous = JunqiState.deserializeState(raw);
      if (!previous || typeof previous !== 'object') throw new Error('Invalid history');
      previous.history = [];
      if (!normalize(previous, false)) throw new Error('Invalid history');
      return JunqiState.snapshot(previous);
    });
    return s;
  }

  function save(s) {
    try {
      localStorage.setItem(KEY, window.JunqiState.serializeState(s));
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: error.name || 'StorageError' };
    }
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data && data.schemaVersion !== undefined && data.schemaVersion !== 1) return null;
      return normalize(window.JunqiState.deserializeState(data));
    } catch {
      return null;
    }
  }

  function clear() {
    localStorage.removeItem(KEY);
  }

  function exportText(s) {
    return window.JunqiState.serializeState(s);
  }

  window.JunqiStorage = { save, load, clear, exportText };
})();
