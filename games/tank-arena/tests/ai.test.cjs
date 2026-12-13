'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const E = require('../engine.js');
const A = require('../ai.js');

const FRAME_MS = 1000 / 60;
const IDLE = Object.freeze({ throttle: 0, turn: 0, fire: false });

function arena(players, innerWalls = []) {
  const maze = {
    cols: 6, rows: 4, cell: 78, width: 468, height: 312,
    walls: [
      { x1: 0, y1: 0, x2: 468, y2: 0 },
      { x1: 468, y1: 0, x2: 468, y2: 312 },
      { x1: 0, y1: 312, x2: 468, y2: 312 },
      { x1: 0, y1: 0, x2: 0, y2: 312 },
      ...innerWalls
    ],
    links: Array.from({ length: 24 }, (_, cell) => {
      const x = cell % 6;
      const y = Math.floor(cell / 6);
      return [x > 0 ? cell - 1 : null, x < 5 ? cell + 1 : null,
        y > 0 ? cell - 6 : null, y < 3 ? cell + 6 : null].filter(value => value != null);
    })
  };
  const boxes = inset => maze.walls.map(wall => ({
    minX: Math.min(wall.x1, wall.x2) - inset,
    minY: Math.min(wall.y1, wall.y2) - inset,
    maxX: Math.max(wall.x1, wall.x2) + inset,
    maxY: Math.max(wall.y1, wall.y2) + inset
  }));
  maze.tankWalls = boxes(E.WALL_WIDTH / 2);
  maze.shellWalls = boxes(E.WALL_WIDTH / 2 + E.SHELL_RADIUS);
  const state = E.createGame({ seed: 1, playerCount: players.length, targetScore: 1 });
  return { ...state, maze, tanks: state.tanks.map((tank, index) => ({ ...tank, ...players[index] })) };
}

function simulate(state, tankId, limit, done = current => current.phase !== 'playing') {
  state = structuredClone(state);
  const bot = A.createBot(tankId);
  let firstShot = null;
  let moved = false;
  const initial = { ...state.tanks[tankId] };
  for (let frame = 0; frame < limit && !done(state); frame++) {
    const action = bot.controls(state);
    assert(action.throttle >= -1 && action.throttle <= 1);
    assert(action.turn >= -1 && action.turn <= 1);
    assert.equal(typeof action.fire, 'boolean');
    if (action.fire && !firstShot) firstShot = { state: structuredClone(state), angle: state.tanks[tankId].angle };
    const inputs = state.tanks.map(tank => tank.id === tankId ? action : IDLE);
    state = E.step(state, inputs, FRAME_MS);
    const tank = state.tanks[tankId];
    if (Math.hypot(initial.x - tank.x, initial.y - tank.y) >= 25) moved = true;
  }
  return { state, firstShot, moved };
}

{
  const source = fs.readFileSync(require.resolve('../ai.js'), 'utf8');
  const context = { TankArenaEngine: E };
  vm.runInNewContext(source, context);
  assert.equal(typeof context.TankArenaAI.createBot(1).controls, 'function');
}

{
  const state = arena([
    { x: 327, y: 153, angle: Math.PI },
    { x: 140, y: 153, angle: 0 }
  ]);
  const before = JSON.stringify(state);
  A.createBot(1).controls(state);
  assert.equal(JSON.stringify(state), before, 'The controller must not mutate its input.');
  const result = simulate(state, 1, 114);
  assert(result.firstShot, 'Bot should fire when lined up with a clear opponent.');
  assert(!result.state.tanks[0].alive, 'A direct shot should remove the passive opponent.');
}

{
  const state = arena([
    { x: 351, y: 153, angle: Math.PI },
    { x: 117, y: 153, angle: -0.6 }
  ], [{ x1: 234, y1: 78, x2: 234, y2: 234 }]);
  assert(E.aim(state, 1, 0, 0).every(segment => segment.hitTank !== 0), 'Cover should block a direct shot.');
  const result = simulate(state, 1, 180);
  assert(result.firstShot, 'Bot should find a shot around the central screen.');
  const { state: aimed, angle } = result.firstShot;
  const trajectory = E.aim(aimed, 1, angle, 1);
  assert(trajectory[0].wallHit && trajectory.some(segment => segment.hitTank === 0),
    'Bot should use a verified reflection rather than shooting blind.');
  assert(!result.state.tanks[0].alive, 'The bank shot should remove the passive opponent.');
}

{
  const state = arena([
    { x: 423, y: 257, angle: Math.PI },
    { x: 207, y: 156, angle: Math.PI / 2 }
  ]);
  state.shells = [{ id: 99, owner: 0, x: 105, y: 156, vx: E.SHELL_SPEED, vy: 0, age: 400, bounces: 0 }];
  const idleState = structuredClone(state);
  const distanceToHit = state.tanks[1].x - state.shells[0].x - E.TANK_RADIUS - E.SHELL_RADIUS;
  const frames = Math.ceil((distanceToHit / E.SHELL_SPEED * 1000 + 125) / FRAME_MS);
  for (let frame = 0; frame < frames; frame++) E.step(idleState, [IDLE, IDLE], FRAME_MS);
  assert(!idleState.tanks[1].alive, 'The incoming shell should hit a stationary tank.');
  const result = simulate(state, 1, frames);
  assert(result.moved && result.state.tanks[1].alive, 'The same shell should miss the dodging bot.');
}

{
  const state = arena([
    { x: 260, y: 240, angle: 0, alive: false },
    { x: 319, y: 145, angle: Math.PI },
    { x: 132, y: 145, angle: 0 }
  ]);
  const result = simulate(state, 2, 110);
  assert(result.firstShot && !result.state.tanks[1].alive, 'Third seat can target the surviving second seat.');
}

{
  const state = E.createGame({ seed: 1729, targetScore: 1 });
  const result = simulate(state, 1, 900);
  assert(result.moved, 'Opponent should leave its starting cell to approach a blocked target.');
  assert(result.firstShot, 'It should find a shooting lane after driving through the maze.');
  const repeat = simulate(state, 1, 900);
  assert.deepEqual(repeat, result, 'The same seed and inputs should produce the same opponent behavior.');

  const bot = A.createBot(1);
  const firstControl = bot.controls(state);
  bot.controls(result.state);
  bot.reset();
  assert.deepEqual(bot.controls(state), firstControl);
  assert.deepEqual(bot.controls({ ...state, phase: 'between' }), IDLE);
}

{
  for (const seed of [4, 10, 11, 12, 16, 19, 26, 28]) {
    const state = E.createGame({seed, targetScore: 1, powerUps: false});
    const bots = state.tanks.map(tank => A.createBot(tank.id));
    let shots = 0;
    for (let frame = 0; frame < 60 * 30 && state.phase === 'playing' && shots === 0; frame++) {
      E.step(state, bots.map(bot => bot.controls(state, FRAME_MS)), FRAME_MS);
      shots += state.events.filter(event => event.type === 'shot').length;
    }
    assert(shots > 0, 'Bots must break the no-shot stalemate on map ' + seed);
  }
}

{
  const state = arena([
    {x: 167, y: 48, angle: Math.PI / 2},
    {x: 100, y: 125, angle: 0, cooldown: 130}
  ]);
  const bot = A.createBot(1);
  let fired = 0;
  for (let frame = 0; frame < 45 && state.tanks[0].alive; frame++) {
    E.step(state, [{throttle: .65}, bot.controls(state, FRAME_MS)], FRAME_MS);
    fired += state.events.filter(event => event.type === 'shot').length;
  }
  assert.equal(fired, 1, 'The bot should lead a steadily moving target and hit with the first shell.');
  assert.equal(state.tanks[0].alive, false);
}

{
  const state = arena([{x: 300, y: 120, angle: 0}, {x: 110, y: 120, angle: 0}]);
  state.tanks[1].weapon = {kind: 'laser', charges: 1};
  assert.equal(simulate(state, 1, 8).firstShot, null, 'The laser guide gives the opponent time to react.');
  const battle = simulate(state, 1, 18);
  assert.equal(battle.state.hits[0]?.source, 'laser', 'An equipped bot should use a stable, verified beam.');
}

{
  const state = arena([{x: 320, y: 120, angle: 0}, {x: 100, y: 120, angle: 0}]);
  const bot = A.createBot(1);
  state.tanks[1].weapon = {kind: 'bomb', charges: 0, projectileId: 55};
  state.shells.push({id: 55, owner: 1, kind: 'bomb', age: 700, bounces: 0, x: 170, y: 120, vx: E.BOMB_SPEED, vy: 0});
  assert.equal(bot.controls(state).fire, false, 'The bot must avoid its own blast near the cannon.');
  state.shells[0].x = 262;
  assert.equal(bot.controls(state).firePressed, true, 'A clear safe detonation uses the second press.');
}

{
  const state = arena([{x: 249, y: 117, angle: Math.PI}, {x: 117, y: 117, angle: 0}]);
  const bot = A.createBot(1);
  let bullets = 0;
  while (state.tanks[0].alive && state.timeLeft > state.roundMs - 1300) {
    E.step(state, [IDLE, bot.controls(state, FRAME_MS)], FRAME_MS);
    bullets += state.events.filter(event => event.type === 'shot').length;
  }
  assert.equal(state.tanks[0].alive, false);
  assert.equal(bullets, 1, 'Do not spend more ammunition when an existing clear shot is about to hit.');
}

{
  const state = arena([{x: 381, y: 234, angle: 0}, {x: 117, y: 117, angle: 0}]);
  const hidden = structuredClone(state);
  hidden.mines.push({ owner: 0, x: 146, y: 117, age: E.MINE_ARM_MS + 100, ownerClear: true,
    triggeredBy: null, release: null });
  assert.deepEqual(A.createBot(1).controls(hidden), A.createBot(1).controls(state),
    'An armed enemy mine must not inform the bot until it is revealed.');
}

{
  function mineTrial(throttle, barrier = false) {
    const wall = {x1: 156, y1: 78, x2: 156, y2: 156};
    const state = arena([
      {x: barrier ? 65 : 50, y: 117, angle: 0},
      {x: 227, y: 117, angle: 0, weapon: {kind: 'mine', charges: 3}}
    ], barrier ? [wall] : []);
    if (barrier) {
      state.maze.links[7] = state.maze.links[7].filter(cell => cell !== 8);
      state.maze.links[8] = state.maze.links[8].filter(cell => cell !== 7);
    }
    const bot = A.createBot(1);
    const events = [];
    for (let frame = 0; frame < 180 && state.phase === 'playing'; frame++) {
      E.step(state, [{throttle}, bot.controls(state, FRAME_MS)], FRAME_MS);
      events.push(...state.events);
    }
    return events;
  }

  const pursuit = mineTrial(.55);
  assert.equal(pursuit.filter(event => event.type === 'mine-laid').length, 1,
    'A known trap already covers the pursuing tank; the bot should not spend all three charges.');
  assert(pursuit.some(event => event.type === 'mine-trigger' && event.tank === 0));
  assert(pursuit.some(event => event.type === 'hit' && event.source === 'mine' && event.owner === 1 && event.tank === 0));
  assert(!mineTrial(-.45).some(event => event.type === 'mine-laid'), 'Do not drop a mine for an opponent moving away.');
  assert(!mineTrial(.55, true).some(event => event.type === 'mine-laid'), 'An opponent across a wall does not approach a plate.');
}


{
  // Seed 258 on the 12x10 maze, with the bot placed where it picked up the mine.
  // Begin equipped so changes to supply scheduling cannot mask the stall.
  const state = E.createGame({seed: 258, targetScore: 1, powerUps: false});
  Object.assign(state.tanks[1], {x: 482.833, y: 273, angle: Math.PI, weapon: {kind: 'mine', charges: 3}});
  assert.equal(state.maze.cols, 12);
  assert.equal(state.maze.rows, 10);
  const bot = A.createBot(1);
  const mines = [];
  let firstShot;
  for (let frame = 1; frame <= 600 && state.phase === 'playing'; frame++) {
    E.step(state, [IDLE, bot.controls(state, FRAME_MS)], FRAME_MS);
    for (const event of state.events) {
      if (event.type === 'mine-laid') mines.push(event);
      if (event.type === 'shot' && firstShot === undefined) firstShot = frame * FRAME_MS;
    }
  }
  assert(firstShot < 10000, 'A fully equipped bot should resume firing within 10 seconds against this idle rival.');
  assert.equal(mines.length, 3);
  for (const [index, mine] of mines.entries()) {
    for (const earlier of mines.slice(0, index)) {
      assert(Math.hypot(mine.x - earlier.x, mine.y - earlier.y) > state.maze.cell * .6,
        'The bot should leave spaced mines along the route.');
    }
  }
  assert(state.tanks[1].alive && !state.tanks[0].alive);
}

{
  function turnAtJunction(fire, frames) {
    const state = arena([
      {x: 273, y: 195, angle: .65},
      {x: 117, y: 273, angle: 0}
    ], [{x1: 156, y1: 78, x2: 156, y2: 312}]);
    state.powerUps = false;
    for (let row = 1; row < state.maze.rows; row++) {
      const left = row * state.maze.cols + 1;
      const right = left + 1;
      state.maze.links[left] = state.maze.links[left].filter(cell => cell !== right);
      state.maze.links[right] = state.maze.links[right].filter(cell => cell !== left);
    }
    const bot = A.createBot(1);
    E.step(state, [{fire}, IDLE], FRAME_MS);
    assert.equal(state.events.some(event => event.type === 'shot' && event.owner === 0), fire);
    assert(bot.controls(state, FRAME_MS).turn < 0);
    for (let frame = 0; frame < frames; frame++) E.step(state, [IDLE, IDLE], FRAME_MS);
    assert(state.tanks.every(tank => tank.alive));
    // Sample again at the next junction. The opponent has stayed in place,
    // and moving south for the crate means taking a detour.
    state.tanks[1].y = 195;
    state.pickups.push({x: 117, y: 273, kind: 'mine', age: 0});
    return bot.controls(state, FRAME_MS).turn;
  }

  assert(turnAtJunction(false, 165) < 0, 'Keep approaching the quiet stationary opponent.');
  assert(turnAtJunction(true, 165) > 0, 'A stationary shooter stays active between paced shots.');
  assert(turnAtJunction(true, 214) < 0, 'The activity from one shot must expire.');
}

console.log('Tank arena AI passed: legal input, original-state immutability, direct shot, verified bank shot, dodge, third seat, maze pursuit, deterministic reset, stalled maps, moving target, telegraphed laser, efficient follow-up, mine placement versus pursuers, idle fallback, stationary shooter recognition, hidden mine and bomb detonation.');
