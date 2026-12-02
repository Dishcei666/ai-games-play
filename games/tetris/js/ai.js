(function (root, factory) {
  'use strict';
  const engine = typeof module === 'object' && module.exports ? require('./engine.js') : root.TetrisEngine;
  const api = factory(engine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TetrisAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';
  const LEVELS = Object.freeze({
    easy: Object.freeze({ time: 6, nodes: 150, holes: 2.4, height: .32, bump: .14, danger: .25, clear: [0, 1.8, 4, 7, 11] }),
    medium: Object.freeze({ time: 12, nodes: 450, holes: 7.5, height: .48, bump: .28, danger: .7, clear: [0, 3, 7, 12, 20] }),
    hard: Object.freeze({ time: 18, nodes: 800, holes: 8.5, height: .5, bump: .3, danger: .9, clear: [0, .4, 8, 16, 34] })
  });
  const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  const key = a => a.type + ':' + a.rotation + ':' + a.x + ':' + a.y;
  const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const boardValid = board => Array.isArray(board) && board.length === E.HEIGHT && Array.from(board).every(row => Array.isArray(row) && row.length === E.WIDTH && Array.from(row).every(v => int(v, 0, 8)));
  const opponentBoard = board => {
    if (!Array.isArray(board) || board.length !== E.HEIGHT) return null;
    // The four engine-only spawn rows are outside the visible opponent board.
    const visible = Array.from({ length: E.HEIGHT }, (_, y) => y < E.HIDDEN ? Array(E.WIDTH).fill(0) : board[y]);
    return boardValid(visible) ? visible : null;
  };
  const HARD = Object.freeze({ type: 'hardDrop' });
  const SHIFTS = Object.freeze([
    Object.freeze({ type: 'move', dx: -1 }), Object.freeze({ type: 'move', dx: 1 }),
    Object.freeze({ type: 'rotate', direction: 1 }), Object.freeze({ type: 'rotate', direction: -1 })
  ]);

  // Never copy the input with spread: the real bag/RNG and future garbage holes
  // are private. Simulations refill from an unrelated bag only beyond the five
  // displayed previews. This planner evaluates at most two placements, including
  // two empty-slot holds, so it cannot reach that unrelated refill.
  function publicGame(input) {
    if (!input || input.status !== 'playing' || !input.active || !boardValid(input.board)) return null;
    if (!Array.isArray(input.next) || input.next.length !== 5 || !Array.from(input.next).every(t => E.TYPES.includes(t))) return null;
    const active = { type: input.active.type, rotation: input.active.rotation, x: input.active.x, y: input.active.y };
    if (!E.TYPES.includes(active.type) || !int(active.rotation, 0, 3) || !int(active.x, -4, E.WIDTH) || !int(active.y, 0, E.HEIGHT - 1)) return null;
    const cells = E.cells(active);
    if (cells.length !== 4 || cells.some(c => c.x < 0 || c.x >= E.WIDTH || c.y < 0 || c.y >= E.HEIGHT || input.board[c.y][c.x])) return null;
    const game = E.createGame({ seed: 1, startLevel: int(input.startLevel, 1, 20) ? input.startLevel : 1 });
    for (const name of ['score', 'lines', 'level', 'startLevel', 'pieces', 'combo', 'backToBack', 'gravityMs', 'lockMs', 'lockResets', 'eventId']) {
      if (typeof input[name] === 'number' && Number.isFinite(input[name]) || typeof input[name] === 'boolean') game[name] = input[name];
    }
    game.board = input.board.map(row => row.slice());game.active = active;game.next = input.next.slice();
    game.hold = E.TYPES.includes(input.hold) ? input.hold : null;game.canHold = input.canHold === true;game.lastEvent = null;
    return game;
  }

  function shape(board, config) {
    const heights = [];let aggregate = 0, holes = 0, covered = 0, maximum = 0;
    for (let x = 0; x < E.WIDTH; x++) {
      let first = -1, blocks = 0;
      for (let y = 0; y < E.HEIGHT; y++) {
        if (board[y][x]) { if (first < 0) first = y;blocks++; }
        else if (first >= 0) { holes++;covered += blocks; }
      }
      const height = first < 0 ? 0 : E.HEIGHT - first;heights.push(height);aggregate += height;maximum = Math.max(maximum, height);
    }
    let bump = 0, wells = 0;
    for (let x = 0; x < heights.length; x++) {
      if (x) bump += Math.abs(heights[x] - heights[x - 1]);
      const around = Math.min(x ? heights[x - 1] : E.HEIGHT, x + 1 < E.WIDTH ? heights[x + 1] : E.HEIGHT), depth = Math.max(0, around - heights[x]);
      const wellLimit = config.holes <= 2.4 ? 3 : 4;
      if (depth > wellLimit) wells += (depth - wellLimit) ** 2;
    }
    // A clean one-cell well is a concrete four-line preparation, not just a deep
    // height difference. Only consecutive almost-full bottom rows qualify; an
    // arbitrary hole or a covered cavity never receives this preparation bonus.
    let ready = 0, well = -1;
    for (let y = E.HEIGHT - 1; y >= E.HEIGHT - 4; y--) {
      const gaps = board[y].flatMap((value, x) => value ? [] : [x]);
      if (gaps.length !== 1 || well !== -1 && gaps[0] !== well) break;
      well = gaps[0];ready++;
    }
    const prepare = config.holes > 8 ? 6 : config.holes > 5 ? 4 : 0;
    return { maximum, holes, ready, score: -aggregate * config.height - holes * config.holes - covered * .12 - bump * config.bump - Math.max(0, maximum - 12) ** 2 * config.danger - wells * .12 + ready * prepare };
  }

  function battleView(input, game, config) {
    if (!input || typeof input !== 'object' || !int(input.pendingCount, 0, 40)) return null;
    const opponent = input.opponent;let pressure = 0, opponentHeight = 0;
    const visible = opponent && typeof opponent === 'object' ? opponentBoard(opponent.board) : null;
    if (visible) {
      opponentHeight = shape(visible, config).maximum;
      pressure = Math.max(0, opponentHeight - 8) * .13 + (int(opponent.pendingCount, 0, 40) ? Math.min(8, opponent.pendingCount) * .07 : 0);
      // A public continuing combo is a warning, never a prediction of hidden bags.
      if (int(opponent.combo, -1, 10000) && opponent.combo >= 2) pressure += .2;
      if (opponent.backToBack === true) pressure += .1;
    }
    const maximum = shape(game.board, config).maximum;
    const strategy = maximum + Math.min(input.pendingCount, 8) >= 18 ? 'survive' : input.pendingCount ? 'cancel' : opponentHeight >= 12 || game.combo >= 1 ? 'attack' : 'steady';
    return { pendingCount: input.pendingCount, pressure, strategy };
  }

  function allowed(ctx) { return !ctx.signal?.aborted && ctx.nodes < ctx.limit && now() < ctx.deadline; }
  function path(node) {
    const actions = [];while (node.parent) { actions.push(node.action);node = node.parent; }
    actions.reverse();actions.push({ ...HARD });return actions;
  }
  function turn(game, action) {
    if (action.type === 'move') return E.move(game, action.dx);
    if (action.type === 'rotate') return E.rotate(game, action.direction);
    return E.softDrop(game);
  }
  function better(a, b) {
    return !b || a.score > b.score + 1e-8 || Math.abs(a.score - b.score) < 1e-8 && (a.length < b.length || a.length === b.length && (a.landing.x < b.landing.x || a.landing.x === b.landing.x && a.landing.rotation < b.landing.rotation));
  }

  function evaluate(node, config, battle) {
    const landing = E.ghost(node.game), locked = E.hardDrop(node.game), cleared = Math.min(4, Math.max(0, locked.lastEvent?.cleared || 0));
    const attack = locked.lastEvent?.attack || 0, cancelled = Math.min(attack, battle?.pendingCount || 0), received = Math.min(8, Math.max(0, (battle?.pendingCount || 0) - cancelled));
    let game = locked, structure = shape(locked.board, config).score;
    if (received && locked.status === 'playing') {
      // The UI discloses a count, NOT upcoming hole columns. Three fixed public
      // hypotheses assess risk; the second ply continues from the most adverse
      // hypothesis. None is claimed to be the real future garbage sequence.
      let worst = Infinity;
      for (const hole of [0, 4, 9]) {
        const hypothetical = E.addGarbage(locked, Array(received).fill(hole));
        const value = shape(hypothetical.board, config).score - (hypothetical.status === 'ended' ? 100000 : 0);
        if (value < worst) { worst = value;game = hypothetical; }
      }
      structure = worst + (game.status === 'ended' ? 100000 : 0);
    }
    let reward = config.clear[cleared];
    if (battle) {
      const emergency = battle.strategy === 'survive', attackWeight = battle.strategy === 'attack' ? 4.2 : 2.8;
      reward += cancelled * (emergency ? 7 : 4.5) + Math.max(0, attack - cancelled) * (attackWeight + battle.pressure);
      reward -= Math.max(0, battle.pendingCount - cancelled - received) * (emergency ? 3 : 1.2);
    }
    const dead = game.status === 'ended';
    return { node, game, landing, length: node.length, structure, reward, score: dead ? -100000 + structure : structure + reward, cleared, attack, cancelled, received, pendingCount: Math.max(0, (battle?.pendingCount || 0) - cancelled - received) };
  }

  // Breadth-first at spawn height covers all reachable rotation/column choices
  // before spending work on equivalent vertical positions. Both current and hold
  // roots share one queue/budget, and all returned inputs use real engine moves.
  function enumerate(game, config, ctx, options = {}) {
    const root = { game, parent: null, length: 1 }, queue = [root], seen = new Set([key(game.active) + (game.canHold ? ':current' : ':hold')]), landed = new Set(), candidates = [];
    if (options.hold && game.canHold) {
      const held = E.hold(game);
      if (held.status === 'playing') { queue.push({ game: held, parent: root, action: { type: 'hold' }, length: 2 });seen.add(key(held.active) + ':hold'); }
    }
    let head = 0, best = null, interrupted = false;
    while (head < queue.length && allowed(ctx)) {
      const node = queue[head++];ctx.nodes++;
      const landing = E.ghost(node.game), branch = node.game.canHold ? ':current' : ':hold';
      const placeKey = key(landing) + branch;
      if (!landed.has(placeKey)) {
        landed.add(placeKey);const candidate = evaluate(node, config, options.battle);candidates.push(candidate);
        if (better(candidate, best)) best = candidate;
      }
      const shifts = options.soft ? [...SHIFTS, { type: 'softDrop' }] : SHIFTS;
      for (const action of shifts) {
        if (!allowed(ctx)) { interrupted = true;break; }
        const next = turn(node.game, action);
        if (!next || next.status !== 'playing' || !next.active || next.pieces !== game.pieces) continue;
        const position = key(next.active) + (next.canHold ? ':current' : ':hold');
        if (seen.has(position)) continue;seen.add(position);
        queue.push({ game: next, parent: node, action, length: node.length + 1 });
      }
    }
    return { best, candidates, complete: !interrupted && head === queue.length };
  }

  function plan(input, options = {}) {
    const started = now(), level = Object.hasOwn(LEVELS, options.difficulty) ? options.difficulty : 'medium', config = LEVELS[level];
    const time = Number.isFinite(options.timeLimitMs) ? Math.max(1, Math.min(100, options.timeLimitMs)) : config.time;
    const limit = Number.isInteger(options.nodeLimit) ? Math.max(1, Math.min(3000, options.nodeLimit)) : config.nodes;
    const ctx = { deadline: started + time, limit, nodes: 0, signal: options.signal };
    const result = extra => ({ actions: [], nodes: ctx.nodes, elapsedMs: Math.round((now() - started) * 100) / 100, difficulty: level, lookahead: false, lookaheadDepth: 1, ...extra });
    if (ctx.signal?.aborted) return result({ cancelled: true });
    const game = publicGame(input);if (!game) return result({ reason: input?.status === 'ended' ? 'ended' : 'invalid-state' });
    const battle = battleView(options.battle, game, config), root = { game, parent: null, length: 1 };
    let best = evaluate(root, config, battle), usedLookahead = false;
    const hold = level !== 'easy';
    // A piece already below the stack's roof may require a slide under overhangs.
    const low = game.active.y > E.HIDDEN + 2;
    const found = enumerate(game, config, ctx, { hold, soft: level === 'easy' || low, battle });
    if (found.best && better(found.best, best)) best = found.best;
    if (level === 'hard' && found.complete && allowed(ctx)) {
      const top = found.candidates.filter(c => c.game.status === 'playing').sort((a, b) => b.score - a.score || a.length - b.length || a.landing.x - b.landing.x || a.landing.rotation - b.landing.rotation).slice(0, 4);
      const expanded = [];let completed = top.length > 1;
      for (const candidate of top) {
        if (!allowed(ctx)) { completed = false;break; }
        const futureBattle = battle ? { ...battle, pendingCount: candidate.pendingCount } : null;
        const future = enumerate(candidate.game, config, ctx, { hold: true, battle: futureBattle });
        if (!future.complete || !future.best) { completed = false;break; }
        expanded.push({ ...candidate, score: candidate.reward + .9 * future.best.score });
      }
      // Do not compare a partially searched first option with unsearched peers.
      if (completed && expanded.length === top.length) { best = expanded.reduce((choice, candidate) => better(candidate, choice) ? candidate : choice, null);usedLookahead = true; }
    }
    if (ctx.signal?.aborted) return result({ cancelled: true });
    const actions = path(best.node);
    return result({ actions, score: Math.round(best.score * 100) / 100, landing: { ...best.landing }, lookahead: usedLookahead, lookaheadDepth: usedLookahead ? 2 : 1, holdUsed: actions.some(action => action.type === 'hold'), strategy: battle?.strategy || 'steady', attackRows: best.attack, cancelledRows: best.cancelled, receivedRows: best.received, garbageModel: battle ? 'public-count-three-fixed-hypotheses' : null, budgetReached: ctx.nodes >= limit || now() >= ctx.deadline });
  }
  return Object.freeze({ plan });
});
