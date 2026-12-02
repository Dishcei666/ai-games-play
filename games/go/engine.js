/* Offline Go rules: area scoring, no suicide, positional superko. No DOM. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GoEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const BLACK = 1, WHITE = 2, VERSION = 2, RULE_VERSION = 'go-area-positional-superko-v1';
  const SIZES = Object.freeze([9, 13, 19]), MAX_ACTIONS = 10000;
  const opponent = color => 3 - color;
  const key = board => board.join('');
  function neighbors(index, size) {
    const row = Math.floor(index / size), col = index % size, result = [];
    if (row > 0) result.push(index - size);
    if (row < size - 1) result.push(index + size);
    if (col > 0) result.push(index - 1);
    if (col < size - 1) result.push(index + 1);
    return result;
  }
  function groupAt(board, index, size) {
    if (!Number.isInteger(index) || index < 0 || index >= size * size || !board[index]) return { stones: [], liberties: [] };
    const color = board[index], seen = new Set([index]), liberties = new Set(), stack = [index], stones = [];
    while (stack.length) {
      const point = stack.pop(); stones.push(point);
      for (const next of neighbors(point, size)) {
        if (board[next] === 0) liberties.add(next);
        else if (board[next] === color && !seen.has(next)) { seen.add(next); stack.push(next); }
      }
    }
    return { stones, liberties: Array.from(liberties) };
  }
  function validBoard(board, size) {
    return Array.isArray(board) && board.length === size * size && Array.from(board).every(value => value === 0 || value === BLACK || value === WHITE);
  }
  function createPosition(options = {}) {
    const size = options.size === undefined ? 9 : options.size;
    const komi = options.komi === undefined ? 6.5 : options.komi;
    const turn = options.turn === undefined ? BLACK : options.turn;
    if (!SIZES.includes(size)) throw new Error('围棋棋盘仅支持 9、13、19 路。');
    if (!Number.isFinite(komi) || Math.abs(komi) > 100 || !Number.isInteger(komi * 2)) throw new Error('贴目必须是 -100 至 100 的整数或半目。');
    if (turn !== BLACK && turn !== WHITE) throw new Error('无效的行棋方。');
    const board = options.board === undefined ? Array(size * size).fill(0) : options.board.slice();
    if (!validBoard(board, size)) throw new Error('无效的初始棋盘。');
    const checked = new Set();
    for (let point = 0; point < board.length; point++) if (board[point] && !checked.has(point)) {
      const group = groupAt(board, point, size);
      if (!group.liberties.length) throw new Error('初始棋盘包含无气棋块。');
      for (const stone of group.stones) checked.add(stone);
    }
    return { version: VERSION, originVersion: VERSION, ruleVersion: RULE_VERSION, size, komi, board, turn,
      initial: { board: board.slice(), turn }, history: [], positions: [key(board)],
      phase: 'playing', passes: 0, captures: { 1: 0, 2: 0 }, lastMove: null,
      winner: null, reason: null, result: null, dead: [], proposal: null,
      forfeitedBy: null, legacyResult: false };
  }
  function createGame(options = {}) { return createPosition({ size: options.size, komi: options.komi }); }
  function failure(game, error, code) { return { ok: false, game, error, code, captured: [] }; }
  function analyzeMove(board, index, color, size) {
    if (!Number.isInteger(index) || index < 0 || index >= size * size) return { ok: false, error: '请在棋盘交叉点落子。', code: 'bounds' };
    if (color !== BLACK && color !== WHITE) return { ok: false, error: '无效的行棋方。', code: 'turn' };
    if (board[index] !== 0) return { ok: false, error: '此处已有棋子。', code: 'occupied' };
    const nextBoard = board.slice(), captured = [], visited = new Set();
    nextBoard[index] = color;
    for (const point of neighbors(index, size)) if (nextBoard[point] === opponent(color) && !visited.has(point)) {
      const group = groupAt(nextBoard, point, size);
      for (const stone of group.stones) visited.add(stone);
      if (!group.liberties.length) for (const stone of group.stones) { captured.push(stone); nextBoard[stone] = 0; }
    }
    const group = groupAt(nextBoard, index, size);
    if (!group.liberties.length) return { ok: false, error: '禁自杀：落子后棋块必须有气。', code: 'suicide' };
    return { ok: true, board: nextBoard, captured, group };
  }
  function play(game, index) {
    if (game.phase !== 'playing') return failure(game, '当前不在落子阶段。', 'phase');
    const move = analyzeMove(game.board, index, game.turn, game.size);
    if (!move.ok) return failure(game, move.error, move.code);
    const position = key(move.board);
    if (game.positions.includes(position)) return failure(game, '全局同形禁：不能重现本局已经出现的棋盘，请先在别处落子。', 'superko');
    const captures = { ...game.captures, [game.turn]: game.captures[game.turn] + move.captured.length };
    const event = { type: 'play', player: game.turn, index, captured: move.captured.slice() };
    const next = { ...game, board: move.board, turn: opponent(game.turn), passes: 0, captures,
      lastMove: index, history: game.history.concat(event), positions: game.positions.concat(position) };
    return { ok: true, game: next, captured: move.captured.slice(), error: null };
  }
  function pass(game) {
    if (game.phase !== 'playing') return failure(game, '当前不在落子阶段。', 'phase');
    const passes = game.passes + 1;
    return { ok: true, captured: [], error: null, game: { ...game, turn: opponent(game.turn), passes,
      phase: passes >= 2 ? 'scoring' : 'playing', lastMove: null,
      proposal: passes >= 2 ? { dead: [], revision: 0, accepted: { 1: false, 2: false } } : null,
      history: game.history.concat({ type: 'pass', player: game.turn }) } };
  }
  function resume(game) {
    if (game.phase !== 'scoring') return failure(game, '只有点目阶段可以继续行棋。', 'phase');
    return { ok: true, captured: [], error: null, game: { ...game, phase: 'playing', passes: 0, proposal: null, dead: [],
      history: game.history.concat({ type: 'resume', player: game.turn }) } };
  }
  function resign(game) {
    if (game.phase === 'finished') return failure(game, '本局已经结束。', 'phase');
    return { ok: true, captured: [], error: null, game: { ...game, phase: 'finished', winner: opponent(game.turn),
      reason: 'resign', legacyResult: false, history: game.history.concat({ type: 'resign', player: game.turn }) } };
  }
  function forfeit(game, loser, reason = 'timeout') {
    if (game.phase !== 'playing' || loser !== game.turn || reason !== 'timeout') return failure(game, '超时只可结算当前行棋方。', 'forfeit');
    return { ok: true, captured: [], error: null, game: { ...game, phase: 'finished', winner: opponent(loser),
      reason, forfeitedBy: loser, legacyResult: false, history: game.history.concat({ type: 'forfeit', player: loser, reason }) } };
  }
  function expandDead(game, dead) {
    if (!Array.isArray(dead) || dead.some(point => !Number.isInteger(point) || point < 0 || point >= game.board.length || !game.board[point])) throw new Error('死子标记必须指向棋盘上的棋子。');
    const expanded = new Set();
    for (const point of dead) if (!expanded.has(point)) for (const stone of groupAt(game.board, point, game.size).stones) expanded.add(stone);
    return Array.from(expanded).sort((a, b) => a - b);
  }
  function score(game, dead = []) {
    const removed = expandDead(game, dead), board = game.board.slice();
    for (const point of removed) board[point] = 0;
    const ownership = board.slice(), seen = new Set();
    let blackStones = 0, whiteStones = 0, blackTerritory = 0, whiteTerritory = 0, neutral = 0;
    for (let point = 0; point < board.length; point++) {
      if (board[point] === BLACK) { blackStones++; continue; }
      if (board[point] === WHITE) { whiteStones++; continue; }
      if (seen.has(point)) continue;
      const region = [], borders = new Set(), stack = [point]; seen.add(point);
      while (stack.length) {
        const empty = stack.pop(); region.push(empty);
        for (const next of neighbors(empty, game.size)) {
          if (board[next]) borders.add(board[next]);
          else if (!seen.has(next)) { seen.add(next); stack.push(next); }
        }
      }
      const owner = borders.size === 1 ? borders.values().next().value : 0;
      for (const empty of region) ownership[empty] = owner;
      if (owner === BLACK) blackTerritory += region.length;
      else if (owner === WHITE) whiteTerritory += region.length;
      else neutral += region.length;
    }
    const black = blackStones + blackTerritory, white = whiteStones + whiteTerritory + game.komi;
    return { black, white, blackStones, whiteStones, blackTerritory, whiteTerritory, neutral,
      komi: game.komi, winner: black === white ? 0 : black > white ? BLACK : WHITE,
      margin: Math.abs(black - white), ownership, dead: removed };
  }
  function proposeDead(game, dead = []) {
    if (game.phase !== 'scoring') return failure(game, '只有点目阶段可以提出死子标记。', 'phase');
    let expanded;
    try { expanded = expandDead(game, dead); } catch (error) { return failure(game, error.message, 'dead'); }
    if (JSON.stringify(expanded) === JSON.stringify(game.proposal.dead)) return { ok: true, game, captured: [], error: null };
    const revision = game.proposal.revision + 1;
    return { ok: true, captured: [], error: null, game: { ...game,
      proposal: { dead: expanded, revision, accepted: { 1: false, 2: false } },
      history: game.history.concat({ type: 'propose', player: game.turn, dead: expanded, revision }) } };
  }
  function confirmScore(game, color) {
    if (game.phase !== 'scoring') return failure(game, '当前不在点目阶段。', 'phase');
    if (color !== BLACK && color !== WHITE) return failure(game, '确认方无效。', 'color');
    if (game.proposal.accepted[color]) return { ok: true, game, captured: [], error: null };
    return { ok: true, captured: [], error: null, game: { ...game,
      proposal: { ...game.proposal, accepted: { ...game.proposal.accepted, [color]: true } },
      history: game.history.concat({ type: 'confirm', player: color, revision: game.proposal.revision }) } };
  }
  function finish(game, dead) {
    if (game.phase !== 'scoring') return failure(game, '请双方连续停一手后再确认点目。', 'phase');
    if (!game.proposal || !game.proposal.accepted[BLACK] || !game.proposal.accepted[WHITE]) return failure(game, '黑白双方须确认同一份死子提案后才能结算。', 'confirmation');
    if (dead !== undefined) {
      try { if (JSON.stringify(expandDead(game, dead)) !== JSON.stringify(game.proposal.dead)) return failure(game, '死子标记已变更，请重新确认。', 'proposal'); }
      catch (error) { return failure(game, error.message, 'dead'); }
    }
    let result;
    try { result = score(game, game.proposal.dead); } catch (error) { return failure(game, error.message, 'dead'); }
    return { ok: true, captured: [], error: null, game: { ...game, phase: 'finished', winner: result.winner,
      reason: 'score', result, dead: result.dead, legacyResult: false,
      history: game.history.concat({ type: 'finish', player: game.turn, dead: result.dead, revision: game.proposal.revision }) } };
  }
  function legalMoves(game) {
    if (game.phase !== 'playing') return [];
    const result = [];
    for (let index = 0; index < game.board.length; index++) if (!game.board[index] && play(game, index).ok) result.push(index);
    return result;
  }
  function legacyFinish(game, dead) {
    if (game.phase !== 'scoring') return failure(game, '旧版终局记录的阶段无效。', 'phase');
    let result;
    try { result = score(game, dead); } catch (error) { return failure(game, error.message, 'dead'); }
    return { ok: true, game: { ...game, phase: 'finished', reason: 'score', winner: result.winner, result,
      dead: result.dead, proposal: null, legacyResult: true,
      history: game.history.concat({ type: 'legacy-finish', player: game.turn, dead: result.dead, sourceVersion: 1 }) } };
  }
  function replay(initial, size, komi, events, originVersion = VERSION, migrating = false) {
    let game = createPosition({ size, komi, board: initial.board, turn: initial.turn });
    game.originVersion = originVersion;
    for (const event of events) {
      if (!event || (event.type !== 'confirm' && event.player !== game.turn)) throw new Error('行棋记录的行棋方无效。');
      let transition;
      if (event.type === 'play') transition = play(game, event.index);
      else if (event.type === 'pass') transition = pass(game);
      else if (event.type === 'resign') transition = resign(game);
      else if (event.type === 'resume') transition = resume(game);
      else if (event.type === 'propose' && !migrating) transition = proposeDead(game, event.dead);
      else if (event.type === 'confirm' && !migrating) transition = confirmScore(game, event.player);
      else if (event.type === 'forfeit' && !migrating) transition = forfeit(game, event.player, event.reason);
      else if (event.type === 'finish') transition = migrating ? legacyFinish(game, event.dead) : finish(game, event.dead);
      else if (event.type === 'legacy-finish' && originVersion === 1 && !migrating) transition = legacyFinish(game, event.dead);
      else if (event.type === 'legacy-resign' && originVersion === 1 && !migrating) {
        transition = resign(game);
        if (transition.ok) transition.game = { ...transition.game, legacyResult: true,
          history: game.history.concat({ type: 'legacy-resign', player: game.turn, sourceVersion: 1 }) };
      }
      else throw new Error('未知行棋记录。');
      if (!transition.ok) throw new Error(transition.error);
      if (transition.game.history.length !== game.history.length + 1) throw new Error('行棋记录包含无效的重复确认或提案。');
      let actual = transition.game.history.at(-1);
      if (migrating && event.type === 'finish') actual = { type: 'finish', player: actual.player, dead: actual.dead };
      if (JSON.stringify(actual) !== JSON.stringify(event)) throw new Error('行棋记录与规则计算不符。');
      game = transition.game;
      if (migrating && event.type === 'resign') game = { ...game, legacyResult: true,
        history: game.history.slice(0, -1).concat({ type: 'legacy-resign', player: event.player, sourceVersion: 1 }) };
    }
    return game;
  }
  function undo(game) {
    if (!game.history.length) return null;
    return replay(game.initial, game.size, game.komi, game.history.slice(0, -1), game.originVersion);
  }
  function restore(input) {
    try {
      if (typeof input === 'string' && input.length > 4000000) return null;
      const stored = typeof input === 'string' ? JSON.parse(input) : input;
      if (!stored || ![1, VERSION].includes(stored.version) || stored.ruleVersion !== RULE_VERSION || !SIZES.includes(stored.size)
        || !Number.isFinite(stored.komi) || !stored.initial || !validBoard(stored.initial.board, stored.size)
        || (stored.initial.turn !== BLACK && stored.initial.turn !== WHITE)
        || !Array.isArray(stored.history) || stored.history.length > MAX_ACTIONS) return null;
      const migrating = stored.version === 1;
      const originVersion = migrating ? 1 : stored.originVersion;
      if (![1, VERSION].includes(originVersion)) return null;
      const game = replay(stored.initial, stored.size, stored.komi, stored.history, originVersion, migrating);
      for (const field of ['board', 'turn', 'phase', 'passes', 'captures', 'lastMove', 'winner', 'reason', 'result', 'dead', 'positions']) {
        if (JSON.stringify(stored[field]) !== JSON.stringify(game[field])) return null;
      }
      if (!migrating) for (const field of ['proposal', 'forfeitedBy', 'legacyResult']) {
        if (JSON.stringify(stored[field]) !== JSON.stringify(game[field])) return null;
      }
      return game;
    } catch (_) { return null; }
  }
  function serialize(game) { return JSON.stringify(game); }
  return Object.freeze({ BLACK, WHITE, VERSION, RULE_VERSION, SIZES, opponent, neighbors, createGame, createPosition,
    groupAt, analyzeMove, play, pass, resume, resign, forfeit, score, proposeDead, confirmScore, finish, legalMoves, undo, restore, serialize });
});
