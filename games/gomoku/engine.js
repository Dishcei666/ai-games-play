/* Shared freestyle / black-forbidden rules. Browser global and CommonJS; no DOM. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GomokuEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 1, RULE_VERSION = 'freestyle-v1', SIZES = Object.freeze([9, 13, 15, 19]);
  const RULE_VERSIONS = Object.freeze({ freestyle: RULE_VERSION, renju: 'renju-forbidden-v1' });
  const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];
  function checkedRule(rule = 'freestyle') {
    if (!Object.prototype.hasOwnProperty.call(RULE_VERSIONS, rule)) throw new Error('不支持的五子棋规则');
    return rule;
  }
  function createGame(size = 15, rule = 'freestyle') {
    if (!SIZES.includes(size)) throw new Error('不支持的五子棋尺寸');
    return { size, rule: checkedRule(rule), grid: Array.from({ length: size }, () => Array(size).fill(0)), turn: 1,
      history: [], lastMove: null, winningCells: [], winner: null, gameOver: false, endReason: null };
  }
  function linesThrough(grid, r, c, piece) {
    const size = grid.length;
    return DIRS.map(([dr, dc]) => {
      const line = [{ r, c }];
      for (let nr = r + dr, nc = c + dc; nr >= 0 && nr < size && nc >= 0 && nc < size && grid[nr][nc] === piece; nr += dr, nc += dc) line.push({ r: nr, c: nc });
      for (let nr = r - dr, nc = c - dc; nr >= 0 && nr < size && nc >= 0 && nc < size && grid[nr][nc] === piece; nr -= dr, nc -= dc) line.unshift({ r: nr, c: nc });
      return line;
    });
  }
  function winningLine(grid, r, c, piece, rule = 'freestyle') {
    checkedRule(rule);
    if (![1, 2].includes(piece) || grid[r]?.[c] !== piece) return null;
    return linesThrough(grid, r, c, piece).find(line => rule === 'renju' && piece === 1 ? line.length === 5 : line.length >= 5) || null;
  }
  // Counts distinct sets of four stones, so the two ends of one open four are
  // counted once, while two different fours in a single direction count twice.
  function foursThrough(board, r, c) {
    const size = board.length, fours = new Set();
    const at = (y, x) => board[y]?.[x];
    for (const [dr, dc] of DIRS) for (let offset = -4; offset <= 0; offset++) {
      const sr = r + offset * dr, sc = c + offset * dc, er = sr + 4 * dr, ec = sc + 4 * dc;
      if (sr < 0 || sr >= size || sc < 0 || sc >= size || er < 0 || er >= size || ec < 0 || ec >= size) continue;
      const stones = []; let holes = 0, blocked = false;
      for (let i = 0; i < 5; i++) {
        const y = sr + dr * i, x = sc + dc * i, p = board[y][x];
        if (p === 1) stones.push(y * size + x); else if (p === 0) holes++; else { blocked = true; break; }
      }
      if (!blocked && stones.length === 4 && holes === 1 && at(sr - dr, sc - dc) !== 1 && at(er + dr, ec + dc) !== 1) fours.add(stones.join(','));
    }
    return fours.size;
  }
  function analyzeMove(grid, r, c, piece, rule = 'freestyle') {
    checkedRule(rule);
    const invalid = (code, reason) => ({ legal: false, code, reason, winningCells: [] });
    if (![1, 2].includes(piece)) return invalid('invalid-piece', '执子不合法');
    const size = grid.length;
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= size || c < 0 || c >= size || !grid[r]) return invalid('out-of-bounds', '落点超出棋盘');
    if (grid[r][c] !== 0) return invalid('occupied', '落点已被占用');
    // The anchor is virtual here, so unrestricted checks do not allocate or
    // mutate a board for every speculative move in AI search.
    const lines = linesThrough(grid, r, c, piece);
    const won = lines.find(line => rule === 'renju' && piece === 1 ? line.length === 5 : line.length >= 5);
    // RIF 9.2 applies forbidden moves only when the move does not simultaneously
    // attain an exact five. White and freestyle have no forbidden moves.
    if (won || rule !== 'renju' || piece !== 1) return { legal: true, code: null, reason: null, winningCells: won || [] };
    if (lines.some(line => line.length > 5)) return invalid('overline', '长连禁手');
    let nearBlack = 0;
    for (const [dr, dc] of DIRS) for (let i = -4; i <= 4; i++) if (i && grid[r + i * dr]?.[c + i * dc] === 1) nearBlack++;
    // Two threes require at least four existing stones on these four lines;
    // a double four needs at least six. Long runs were already checked above.
    if (nearBlack < 4) return { legal: true, code: null, reason: null, winningCells: [] };
    const board = grid.map(row => row.slice()); board[r][c] = piece;
    const memo = new Map(), at = (y, x) => board[y]?.[x];
    function blackForbidden(y, x) {
      const lines = linesThrough(board, y, x, 1);
      if (lines.some(line => line.length === 5)) return null;
      if (lines.some(line => line.length > 5)) return 'overline';
      if (foursThrough(board, y, x) >= 2) return 'double-four';
      const key = `${y},${x}:${board.map(row => row.join('')).join('')}`;
      if (memo.has(key)) return memo.get(key);
      const threes = new Set();
      // A true three must extend to a straight four, with both endpoints able
      // to finish an exact five, by a move that is itself legal and not a win.
      // Each recursive call adds a black stone; no arbitrary recursion cutoff
      // turns a false three into a forbidden one.
      for (const [dr, dc] of DIRS) for (let offset = -3; offset <= 0; offset++) {
        const sr = y + offset * dr, sc = x + offset * dc, er = sr + 3 * dr, ec = sc + 3 * dc;
        if (at(sr - dr, sc - dc) !== 0 || at(er + dr, ec + dc) !== 0 || at(sr - 2 * dr, sc - 2 * dc) === 1 || at(er + 2 * dr, ec + 2 * dc) === 1) continue;
        const stones = []; let hole = null, blocked = false;
        for (let i = 0; i < 4; i++) {
          const nr = sr + i * dr, nc = sc + i * dc, p = at(nr, nc);
          if (p === 1) stones.push(nr * size + nc);
          else if (p === 0 && hole === null) hole = { r: nr, c: nc };
          else { blocked = true; break; }
        }
        if (blocked || stones.length !== 3 || hole === null || threes.has(stones.join(','))) continue;
        board[hole.r][hole.c] = 1;
        let trueThree;
        try { trueThree = !winningLine(board, hole.r, hole.c, 1, 'renju') && blackForbidden(hole.r, hole.c) === null; }
        finally { board[hole.r][hole.c] = 0; }
        if (trueThree) threes.add(stones.join(','));
        if (threes.size >= 2) { memo.set(key, 'double-three'); return 'double-three'; }
      }
      memo.set(key, null); return null;
    }
    const code = blackForbidden(r, c);
    return code ? invalid(code, { overline: '长连禁手', 'double-four': '四四禁手', 'double-three': '三三禁手' }[code]) : { legal: true, code: null, reason: null, winningCells: [] };
  }
  function isLegalMove(grid, r, c, piece, rule = 'freestyle') {
    return analyzeMove(grid, r, c, piece, rule).legal;
  }
  function play(game, r, c, piece = game.turn) {
    const size = game.size || game.grid.length;
    if (game.gameOver || piece !== game.turn || !Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= size || c < 0 || c >= size || game.grid[r][c]) return null;
    const rule = checkedRule(game.rule), analysis = analyzeMove(game.grid, r, c, piece, rule);
    if (!analysis.legal) return null;
    const grid = game.grid.map(row => row.slice()); grid[r][c] = piece;
    const history = [...game.history, { r, c, piece, no: game.history.length + 1 }];
    const winningCells = analysis.winningCells;
    const winner = winningCells.length ? piece : grid.every(row => row.every(p => p !== 0)) ? 0 : null;
    return { size, rule, grid, history, turn: winner === null ? 3 - piece : piece, lastMove: { r, c }, winningCells, winner, gameOver: winner !== null, endReason: null };
  }
  function replay(size, moves, rule = 'freestyle') {
    if (!Array.isArray(moves) || moves.length > 2 * size * size) throw new Error('落子记录不合法');
    let game = createGame(size, rule);
    for (const [index, move] of moves.entries()) {
      if (!move || move.piece !== game.turn || (move.no !== undefined && move.no !== index + 1)) throw new Error('落子顺序不合法');
      let next;
      if (Object.prototype.hasOwnProperty.call(move, 'pass')) {
        if (move.pass !== true || move.no !== index + 1 || Object.keys(move).some(key => !['pass', 'piece', 'no'].includes(key))) throw new Error('停着记录不合法');
        next = pass(game);
      } else next = play(game, move.r, move.c, move.piece);
      if (!next) throw new Error('落子记录含重复、越界或终局后的落子');
      game = next;
    }
    return game;
  }
  function undo(game, count = 1) {
    if (!Number.isInteger(count) || count < 1 || count > game.history.length) return null;
    return replay(game.size || game.grid.length, game.history.slice(0, -count), game.rule);
  }
  function hasLegalMove(game) {
    if (game.gameOver || ![1, 2].includes(game.turn)) return false;
    const rule = checkedRule(game.rule);
    for (let r = 0; r < game.grid.length; r++) for (let c = 0; c < game.grid.length; c++) {
      if (game.grid[r][c] === 0 && (rule !== 'renju' || game.turn === 2 || isLegalMove(game.grid, r, c, game.turn, rule))) return true;
    }
    return false;
  }
  // This client only needs a forced black pass: unlike a forbidden placement,
  // having no legal point is not a loss. Do not permit optional passes to hide
  // moves or bypass the stored turn order.
  function pass(game) {
    if (game.gameOver || checkedRule(game.rule) !== 'renju' || game.turn !== 1 || !game.grid.some(row => row.includes(0)) || hasLegalMove(game)) return null;
    return { ...game, grid: game.grid.map(row => row.slice()), history: [...game.history, { pass: true, piece: 1, no: game.history.length + 1 }],
      turn: 2, lastMove: game.lastMove ? { ...game.lastMove } : null, winningCells: [], winner: null, gameOver: false, endReason: null };
  }
  function forfeit(game, loser, reason = 'timeout') {
    if (game.gameOver || ![1, 2].includes(loser) || loser !== game.turn || reason !== 'timeout') return null;
    return { ...game, grid: game.grid.map(row => row.slice()), history: game.history.map(move => ({ ...move })),
      lastMove: game.lastMove ? { ...game.lastMove } : null, winningCells: [], winner: 3 - loser, gameOver: true, endReason: reason };
  }
  function metadata(value = {}, legacy = false) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('棋局设置或计时不合法');
    const clockVersion = value.playerClockVersion === undefined ? legacy ? 1 : 2 : value.playerClockVersion;
    const data = { mode: value.mode ?? 'ai', playerSide: value.playerSide ?? 'black', difficulty: value.difficulty ?? 'standard',
      elapsed: value.elapsed ?? 0, round: value.round ?? 1, openingIndex: value.openingIndex ?? 0,
      paused: value.paused === undefined ? false : value.paused,
      playerClockVersion: clockVersion, playerTimeouts: value.playerTimeouts === undefined ? legacy && value.endReason === 'timeout' ? 1 : 0 : value.playerTimeouts,
      playerTimeRemainingMs: value.playerTimeRemainingMs === undefined ? clockVersion === 1 ? 30000 : 15000 : value.playerTimeRemainingMs };
    if (!['ai', 'local'].includes(data.mode) || !['black', 'white'].includes(data.playerSide) || !['casual', 'standard', 'sharp'].includes(data.difficulty) ||
      typeof data.paused !== 'boolean' || !Number.isSafeInteger(data.elapsed) || data.elapsed < 0 || data.elapsed > 315360000 || !Number.isSafeInteger(data.round) || data.round < 1 ||
      !Number.isSafeInteger(data.openingIndex) || data.openingIndex < 0 || ![1, 2].includes(data.playerClockVersion) ||
      !Number.isSafeInteger(data.playerTimeouts) || data.playerTimeouts < 0 || data.playerTimeouts > (clockVersion === 1 ? 1 : 2) ||
      !Number.isSafeInteger(data.playerTimeRemainingMs) || data.playerTimeRemainingMs < 0 || data.playerTimeRemainingMs > (clockVersion === 1 ? 30000 : 15000) ||
      (data.mode !== 'ai' || data.difficulty !== 'sharp') && data.playerTimeouts !== 0) throw new Error('棋局设置或计时不合法');
    return data;
  }
  function checkClock(game, meta, legacy = false) {
    if (meta.playerClockVersion === 1 && !legacy && game.endReason !== 'timeout') throw new Error('旧版计时只可保留已结束的超时棋局');
    if (game.endReason !== 'timeout' && meta.playerTimeouts > (meta.playerClockVersion === 1 ? 0 : 1)) throw new Error('超时次数与棋局不一致');
  }
  function serializeState(game, meta) {
    const size = game.size || game.grid.length, rule = checkedRule(game.rule), data = metadata(meta);
    let verified = replay(size, game.history, rule);
    if (game.endReason === 'timeout') verified = restoreTimeout(verified, data);
    else if (game.endReason != null) throw new Error('终局原因不合法');
    checkClock(verified, data);
    if (JSON.stringify(game.grid) !== JSON.stringify(verified.grid) || game.turn !== verified.turn || game.gameOver !== verified.gameOver || game.winner !== verified.winner) throw new Error('棋盘与落子记录不一致');
    return JSON.stringify({ version: VERSION, ruleVersion: RULE_VERSIONS[rule], rule, size, moves: verified.history, endReason: verified.endReason, ...data });
  }
  function restoreTimeout(game, meta) {
    const player = meta.playerSide === 'black' ? 1 : 2;
    if (game.gameOver || meta.mode !== 'ai' || meta.difficulty !== 'sharp' || meta.playerTimeRemainingMs !== 0 || game.turn !== player || meta.playerTimeouts !== (meta.playerClockVersion === 1 ? 1 : 2)) throw new Error('超时结算与棋局不一致');
    return forfeit(game, player, 'timeout');
  }
  function deserializeState(text) {
    if (typeof text !== 'string' || text.length > 100000) throw new Error('棋局存档过大或格式错误');
    const data = JSON.parse(text);
    if (!data || data.version !== VERSION) throw new Error('棋局存档版本不兼容');
    const rule = checkedRule(data.rule);
    if (data.ruleVersion !== RULE_VERSIONS[rule]) throw new Error('棋局存档版本不兼容');
    if (['size', 'moves', 'mode', 'playerSide', 'difficulty', 'elapsed', 'round', 'openingIndex'].some(key => !Object.prototype.hasOwnProperty.call(data, key))) throw new Error('棋局存档字段不完整');
    const legacy = !Object.prototype.hasOwnProperty.call(data, 'playerClockVersion');
    if (legacy ? Object.prototype.hasOwnProperty.call(data, 'playerTimeouts') : ['playerTimeouts', 'playerTimeRemainingMs'].some(key => !Object.prototype.hasOwnProperty.call(data, key))) throw new Error('计时存档字段不完整');
    let game = replay(data.size, data.moves, rule); const meta = metadata(data, legacy);
    if (data.endReason === 'timeout') game = restoreTimeout(game, meta);
    else if (data.endReason != null) throw new Error('终局原因不合法');
    checkClock(game, meta, legacy);
    // Keep settled legacy losses intact; migrate all still-playable clocks to
    // the new ceiling without giving more time than the old save contained.
    if (legacy && game.endReason !== 'timeout') { meta.playerClockVersion = 2; meta.playerTimeouts = 0; meta.playerTimeRemainingMs = Math.min(meta.playerTimeRemainingMs, 15000); }
    return { game, meta };
  }
  return Object.freeze({ VERSION, RULE_VERSION, RULE_VERSIONS, SIZES, createGame, play, undo, replay, forfeit, hasLegalMove, pass, winningLine, analyzeMove, isLegalMove, serializeState, deserializeState });
});
