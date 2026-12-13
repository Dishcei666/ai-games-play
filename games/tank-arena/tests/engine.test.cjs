'use strict';

const assert = require('node:assert/strict');
const E = require('../engine.js');

const {MAX_SHELLS, SHELL_LIFE_MS, SHELL_SPEED, SHELL_RADIUS, TANK_RADIUS, WALL_WIDTH} = E.constants;
const CELL = E.makeMaze(1).cell;
const frame = 1000 / 60;

function advance(state, duration, inputs = []) {
  const events = [];
  for (let left = duration; left > 1e-7; left -= frame) {
    E.step(state, inputs, Math.min(frame, left));
    events.push(...state.events);
  }
  return events;
}

function arena(poses, walls = []) {
  const state = E.createGame({seed: 9, playerCount: poses.length});
  const width = 6 * CELL;
  const height = 4 * CELL;
  state.maze = {
    width, height, cols: 6, rows: 4, cell: CELL, links: [],
    walls: [
      {x1: 0, y1: 0, x2: width, y2: 0},
      {x1: width, y1: 0, x2: width, y2: height},
      {x1: 0, y1: height, x2: width, y2: height},
      {x1: 0, y1: 0, x2: 0, y2: height},
      ...walls
    ]
  };
  for (const [index, [x, y, angle]] of poses.entries()) Object.assign(state.tanks[index], {x, y, angle});
  return state;
}

function shell(id, owner, x, y, vx, vy) {
  return {id, owner, x, y, vx, vy, age: 0, bounces: 0};
}

{
  const dimensions = new Set();
  for (let seed = 0; seed < 48; seed++) {
    const maze = E.makeMaze(seed);
    assert.deepEqual(E.makeMaze(seed), maze);
    dimensions.add(maze.cols + 'x' + maze.rows);
    const size = maze.cols * maze.rows;
    const open = new Set([0]);
    for (const cell of open) {
      for (const next of maze.links[cell]) {
        assert(maze.links[next].includes(cell), 'Corridors must be reciprocal.');
        assert(maze.links[size - 1 - cell].includes(size - 1 - next), 'Corridors must rotate 180 degrees.');
        open.add(next);
      }
    }
    assert.equal(open.size, size, 'A generated maze must never isolate a tile.');

    const duel = E.createGame({seed});
    assert.equal(duel.tanks[0].x + duel.tanks[1].x, duel.maze.width);
    assert.equal(duel.tanks[0].y + duel.tanks[1].y, duel.maze.height);
    const trio = E.createGame({seed, playerCount: 3});
    assert.equal(new Set(trio.tanks.map(tank => [tank.x, tank.y].join(','))).size, 3);
    assert(trio.tanks.every(tank => E.canOccupy(trio.maze, tank.x, tank.y)));
  }
  assert(dimensions.has('10x8') && dimensions.has('12x10'), 'Both large maze shapes must be generated.');
  assert.throws(() => E.createGame({playerCount: 4}), RangeError);
}

{
  const fixtures = [104, 108, 148, 1724, 2144, 218, 388, 638, 1688];
  for (const seed of fixtures) {
    const state = E.createGame({seed, playerCount: 3});
    const {maze, tanks} = state;
    const cellAt = ({x, y}) => Math.floor(y / maze.cell) * maze.cols + Math.floor(x / maze.cell);
    const paths = tanks.map(tank => E.cellDistances(maze, cellAt(tank)));
    const pairRoutes = tanks.flatMap((a, index) => tanks.slice(index + 1).map(b => {
      assert(!E.visible(maze, a, b), 'Three-way starts do not expose tanks to an opening shot.');
      return paths[index][cellAt(b)];
    }));
    assert(Math.min(...pairRoutes) >= 9, 'Even routes leave a few corridors between the starts.');
    assert(Math.max(...pairRoutes) - Math.min(...pairRoutes) <= 10,
      'None of the three pairs should dominate the others by a long detour.');

    const spawned = advance(state, 17100).filter(event => event.type === 'pickup-spawn');
    assert.equal(spawned.length, 3, 'Large maps can naturally fill their three slots in the opening.');
    for (let first = 0; first < spawned.length; first++) {
      for (const other of spawned.slice(first + 1)) {
        const box = spawned[first];
        assert(Math.hypot(box.x - other.x, box.y - other.y) >= maze.cell * 1.5,
          'First-wave crates occupy different pockets of the arena.');
      }
    }
    const arrivals = paths.map(path => Math.min(...spawned.map(box => path[cellAt(box)])));
    assert(Math.max(...arrivals) - Math.min(...arrivals) <= 6,
      'Each seat has a reasonably comparable route to at least one early crate.');
  }

  const small = E.createGame({seed: 162});
  assert(small.pickupDelay >= 5500 && small.pickupDelay < 8900);
  assert(advance(small, 17100).filter(event => event.type === 'pickup-spawn').length <= 2);
}

{
  const rotation = E.createGame({seed: 0, roundMs: 1});
  const shapes = [];
  for (let round = 0; round < 10; round++) {
    const {cols, rows} = rotation.maze;
    shapes.push(cols + 'x' + rows);
    E.step(rotation, [], 1);
    E.nextRound(rotation);
  }
  assert.equal(new Set(shapes).size, 10, 'Normal rounds rotate through both new maps and the smaller maps.');
  assert.equal(shapes.filter(shape => ['10x8', '12x10'].includes(shape)).length, 2);
  assert.equal(rotation.maze.cols + 'x' + rotation.maze.rows, shapes[0]);
}

{
  const wallX = 3 * CELL;
  const state = arena([[160, 130, 0], [395, 250, Math.PI]], [{x1: wallX, y1: 0, x2: wallX, y2: 270}]);
  advance(state, 900, [{throttle: 1}]);
  const player = state.tanks[0];
  assert(player.x > 200 && player.x <= wallX - WALL_WIDTH / 2 - TANK_RADIUS + .01);
  const wallStop = player.x;
  advance(state, 280, [{throttle: -1}]);
  assert(player.x < wallStop - 20);
  const initialAngle = player.angle;
  advance(state, 180, [{turn: 1}]);
  assert(Math.abs(player.angle - initialAngle) > .3);

  const narrow = arena([[140, 130, 0], [220, 130, Math.PI]]);
  advance(narrow, 800, [{throttle: 1}]);
  assert(Math.hypot(narrow.tanks[0].x - narrow.tanks[1].x, narrow.tanks[0].y - narrow.tanks[1].y) >= 2 * TANK_RADIUS - .01,
    'Tanks may collide without passing through each other.');
}

{
  const speedTrial = arena([[80, 95, 0], [390, 230, Math.PI]]);
  advance(speedTrial, frame, [{fire: true}]);
  const startX = speedTrial.shells[0].x;
  advance(speedTrial, 400);
  const distanceInCells = (speedTrial.shells[0].x - startX) / CELL;
  assert(distanceInCells > .86 && distanceInCells < .95,
    'A projectile should cross roughly nine tenths of a tile in 400ms, as measured from the reference clip.');
}

{
  const wallX = 3 * CELL;
  const state = arena([[100, 210, 0], [390, 230, Math.PI]], [{x1: wallX, y1: 0, x2: wallX, y2: 285}]);
  const projectile = shell(1, 0, wallX - 17, 89, SHELL_SPEED, 0);
  const predicted = E.traceShell(state, projectile, 100, 1);
  assert(predicted[0].wallHit && predicted[1].x2 < predicted[1].x1);
  state.shells.push(projectile);
  const impacts = advance(state, 95);
  assert(impacts.some(event => event.type === 'bounce'));
  assert.equal(state.shells[0].vx, -SHELL_SPEED, 'Reflection reverses velocity without changing the tuned speed.');
  assert(state.shells[0].x < wallX - SHELL_RADIUS - WALL_WIDTH / 2);

  const corner = arena([[100, 215, 0], [302, 132, 0]]);
  const diagonal = SHELL_SPEED / Math.SQRT2;
  corner.shells.push(shell(1, 1, corner.maze.width - 15, corner.maze.height - 15, diagonal, diagonal));
  advance(corner, 90);
  assert(corner.shells[0].vx < 0 && corner.shells[0].vy < 0, 'Corner impacts must reflect on both faces.');
}

{
  const state = arena([[405, 112, 0], [70, 252, 0]]);
  const events = advance(state, 1750, [{fire: true}]);
  assert(events.some(event => event.type === 'hit' && event.owner === 0 && event.tank === 0));
  assert.equal(state.tanks[1].alive, true);
  assert.deepEqual(state.scores, [0, 1]);
  assert.equal(state.phase, 'between');
  const previousMaze = state.maze;
  E.nextRound(state);
  assert.equal(state.round, 2);
  assert.notDeepEqual(state.maze.walls, previousMaze.walls);
  assert.equal(state.phase, 'playing');
  assert.deepEqual(state.scores, [0, 1]);
  assert(state.tanks.every(tank => tank.alive));
}

{
  const state = arena([[100, 155, 0], [300, 155, Math.PI]]);
  state.shells.push(shell(1, 0, 272, 155, SHELL_SPEED, 0));
  state.shells.push(shell(2, 1, 152, 155, -SHELL_SPEED, 0));
  const hit = advance(state, 100).filter(event => event.type === 'hit');
  assert.deepEqual(hit.map(event => event.tank), [1]);
  assert.equal(state.phase, 'settling');
  advance(state, 200);
  assert.equal(state.phase, 'between');
  assert.equal(state.roundWinner, null);
  assert.deepEqual(state.roundOutcome, {reason: 'mutual', survivors: []});
  assert.deepEqual(state.hits.map(hit => hit.tank), [1, 0]);
  assert.deepEqual(state.scores, [0, 0], 'A shell fired before elimination can still force a draw.');

  const equal = arena([[100, 155, 0], [300, 155, Math.PI]]);
  equal.shells.push(shell(1, 0, 272, 155, SHELL_SPEED, 0), shell(2, 1, 128, 155, -SHELL_SPEED, 0));
  advance(equal, 100);
  assert.equal(equal.roundWinner, null);
  assert.deepEqual(equal.tanks.map(tank => tank.alive), [false, false]);
  assert.deepEqual(equal.scores, [0, 0], 'Same instant hits cannot depend on tank iteration order.');
}

{
  const state = arena([[100, 160, 0], [220, 160, 0], [350, 230, Math.PI]]);
  state.shells.push(shell(1, 2, 200, 160, SHELL_SPEED, 0));
  advance(state, 80);
  assert.equal(state.phase, 'playing', 'The first casualty of a trio must not end the round.');
  assert.deepEqual(state.tanks.map(tank => tank.alive), [true, false, true]);
  state.scores[2] = 4;
  state.shells.push(shell(2, 2, 125, 160, -SHELL_SPEED, 0));
  advance(state, 200);
  assert.equal(state.phase, 'finished');
  assert.equal(state.winner, 2);
  assert.deepEqual(state.scores, [0, 0, 5]);
  E.nextRound(state);
  advance(state, 300);
  assert.equal(state.round, 1);
  assert.deepEqual(state.scores, [0, 0, 5]);
}

{
  const state = arena([[40, 40, 0], [350, 230, Math.PI]]);
  const launches = advance(state, 990, [{fire: true}]).filter(event => event.type === 'shot');
  assert.equal(launches.length, MAX_SHELLS);
  assert.equal(state.shells.length, MAX_SHELLS);
  advance(state, 220, [{fire: true}]);
  assert.equal(state.shells.length, MAX_SHELLS);
  const aging = shell(90, 0, 130, 78, SHELL_SPEED, 0);
  aging.age = SHELL_LIFE_MS - 12;
  state.shells = [aging];
  advance(state, 26);
  assert.equal(state.shells.length, 0);

  const timeout = E.createGame({seed: 2, roundMs: 175});
  advance(timeout, 300);
  assert.equal(timeout.phase, 'between');
  assert.equal(timeout.timeLeft, 0);
  assert.deepEqual(timeout.scores, [0, 0]);
  assert.deepEqual(timeout.roundOutcome, {reason: 'timeout', survivors: [0, 1]});
  E.nextRound(timeout);
  assert.equal(timeout.timeLeft, 175);
}

{
  const supplied = E.createGame({seed: 162});
  const replayed = structuredClone(supplied);
  const drops = advance(supplied, 26000).filter(event => event.type === 'pickup-spawn');
  assert.deepEqual(advance(replayed, 26000).filter(event => event.type === 'pickup-spawn'), drops);
  assert(drops.length >= 2 && supplied.pickups.length <= 2);
  assert(drops.every(drop => E.POWER_UPS[drop.kind] && E.canOccupy(supplied.maze, drop.x, drop.y)));
  const quiet = E.createGame({seed: 162, powerUps: false});
  assert(advance(quiet, 26000).every(event => event.type !== 'pickup-spawn'));

  for (const [seed, expected] of [[162, 2], [104, 3], [108, 3]]) {
    const state = E.createGame({seed});
    let peak = 0;
    for (let time = 0; time < 57000; time += 80) {
      E.step(state, [], 80);
      peak = Math.max(peak, state.pickups.length);
      assert.equal(new Set(state.pickups.map(box => box.x + ',' + box.y)).size, state.pickups.length);
    }
    assert.equal(peak, expected, 'The live drop timer fills the supply slots without stacking boxes.');
    advance(state, 3200);
    E.nextRound(state);
    assert.equal(state.pickups.length, 0);
  }
}

{
  const state = arena([[117, 153, 0], [351, 153, 0]], [{x1: 234, y1: 78, x2: 234, y2: 234}]);
  state.pickups.push({kind: 'laser', x: 117, y: 153, age: 0});
  assert(advance(state, frame).some(event => event.type === 'pickup'));
  assert.equal(state.tanks[0].weapon.kind, 'laser');
  const wallFace = SHELL_RADIUS + WALL_WIDTH / 2;
  state.tanks[0].angle = Math.atan2(2 * wallFace - 306, 234);
  const trace = E.laserPath(state, 0);
  assert(trace[0].wallHit);
  state.tanks[1].weapon = {kind: 'mine', charges: 2};
  assert.equal(trace.at(-1).hitTank, 1);
  const pulse = advance(state, frame, [{fire: true}]).find(event => event.type === 'laser');
  assert.equal(pulse.segments.length, trace.length);
  for (const [index, expected] of trace.entries()) {
    const fired = pulse.segments[index];
    assert.equal(fired.hitTank, expected.hitTank);
    assert.equal(fired.wallHit, expected.wallHit);
    for (const key of ['x1', 'y1', 'x2', 'y2', 'distance']) {
      assert(Math.abs(fired[key] - expected[key]) < 1e-7, 'The beam follows its aiming guide.');
    }
  }
  assert.equal(state.tanks[0].weapon, null);
  assert.equal(state.tanks[1].alive, false);
  assert.deepEqual(state.hits[0].weapon, {kind: 'mine', charges: 2});
  assert.deepEqual(state.hits.map(({source, owner, tank}) => [source, owner, tank]), [['laser', 0, 1]]);

  const simultaneous = arena([[100, 152, 0], [249, 152, Math.PI]]);
  for (const tank of simultaneous.tanks) tank.weapon = {kind: 'laser', charges: 1};
  advance(simultaneous, 70, [{fire: true}, {fire: true}]);
  assert.equal(simultaneous.roundOutcome.reason, 'mutual');
  assert.deepEqual(simultaneous.scores, [0, 0]);

  const shared = arena([[100, 152, 0], [249, 137, 0], [249, 167, 0]]);
  shared.tanks[0].weapon = {kind: 'laser', charges: 1};
  assert.deepEqual(E.laserPath(shared, 0).at(-1).hitTanks, [1, 2]);
  advance(shared, 70, [{fire: true}]);
  assert.deepEqual(shared.scores, [1, 0, 0], 'A beam can hit both equidistant hulls in a trio.');
}

{
  const state = arena([[180, 140, 0], [74, 140, 0], [390, 250, 0]]);
  state.tanks[0].weapon = {kind: 'mine', charges: 3};
  advance(state, 450, [{throttle: 1, fire: true}]);
  assert.equal(state.mines.length, 1, 'Holding the key must lay only one mine.');
  assert.equal(state.tanks[0].weapon.charges, 2);
  const mine = state.mines[0];
  assert(mine.x < 155);
  const stepping = advance(state, 500, [{throttle: 1}, {throttle: 1}]);
  assert(stepping.some(event => event.type === 'mine-trigger' && event.tank === 1 && event.x === mine.x && event.y === mine.y));
  assert.equal(mine.triggeredBy, 1);
  assert(advance(state, 320).every(event => event.type !== 'blast'), 'A tank can stay on the trigger.');
  const leaving = advance(state, 380, [{}, {throttle: -1}]);
  assert(leaving.some(event => event.type === 'blast' && event.kind === 'mine'));
  assert(state.hits.some(event => event.source === 'mine' && event.tank === 1));
  assert.equal(state.mines.length, 0);
  advance(state, frame, [{fire: true}]);
  advance(state, frame);
  advance(state, frame, [{fire: true}]);
  assert.equal(state.tanks[0].weapon, null);
  assert.equal(state.mines.length, 2);

  const shared = arena([[180, 140, 0], [149, 124, 0], [149, 156, 0]]);
  shared.tanks[0].weapon = {kind: 'mine', charges: 3};
  const placed = advance(shared, E.MINE_ARM_MS + 50, [{throttle: 1, fire: true}]);
  assert(placed.some(event => event.type === 'mine-trigger'));
  const oneLeft = advance(shared, 325, [{}, {throttle: -1}]);
  assert(!oneLeft.some(event => event.type === 'blast'), 'A mine stays down while a second tank holds its plate.');
  const allLeft = advance(shared, 325, [{}, {}, {throttle: -1}]);
  assert(allLeft.some(event => event.type === 'blast'));
}

{
  const cover = [{x1: 180, y1: 165, x2: 465, y2: 165}];
  const state = arena([[65, 126, 0], [315, 126, 0], [292, 204, 0]], cover);
  state.tanks[0].weapon = {kind: 'bomb', charges: 1};
  const held = advance(state, 835, [{fire: true}]);
  assert.equal(held.filter(event => event.type === 'bomb-launch').length, 1);
  assert(held.every(event => event.type !== 'blast'), 'Holding fire does not detonate the bomb.');
  advance(state, 25);
  const detonation = advance(state, 260, [{fire: true}]);
  const explosion = detonation.find(event => event.type === 'blast' && event.kind === 'bomb');
  assert(explosion && explosion.traceRays.length === 6, 'Blast emits a bounded sample of fragment paths for the renderer.');
  assert(explosion.traceRays.every(ray => ray.x === explosion.x && ray.y === explosion.y &&
    ray.owner === explosion.owner && ray.kind === 'shard' && ray.age === 0 && ray.bounces === 0),
  'Fragment launch positions remain at the blast origin after the engine advances.');
  assert.deepEqual(state.tanks.map(tank => tank.alive), [true, false, true], 'Walls stop fragments.');
  assert.equal(state.hits[0].source, 'bomb');
  assert.equal(state.tanks[0].weapon, null);
  assert(!state.shells.some(shell => shell.kind === 'shard'), 'Fragments have limited range and lifetime.');

  const impact = arena([[110, 180, 0], [280, 180, 0], [400, 280, 0]]);
  impact.tanks[0].weapon = {kind: 'bomb', charges: 1};
  const direct = advance(impact, 1150, [{fire: true}]);
  assert(direct.some(event => event.type === 'blast' && event.kind === 'bomb'));
  assert.equal(impact.hits[0].source, 'bomb-impact');
  assert.equal(impact.hits[0].tank, 1);

  const close = arena([[133, 180, 0], [206, 180, 0]]);
  close.tanks[0].weapon = {kind: 'bomb', charges: 1};
  advance(close, 50, [{fire: true}]);
  advance(close, 45);
  advance(close, 240, [{fire: true}]);
  assert.equal(close.roundOutcome.reason, 'mutual', 'A nearby blast can destroy its owner.');
  assert.deepEqual(close.scores, [0, 0]);
  E.nextRound(close);
  assert.equal(close.hits.length + close.pickups.length + close.shells.length + close.mines.length, 0);
  assert(close.tanks.every(tank => !tank.weapon));

  const timer = arena([[70, 140, 0], [349, 253, 0]]);
  timer.tanks[0].weapon = {kind: 'bomb', charges: 1};
  advance(timer, frame, [{fire: true}]);
  assert(advance(timer, E.BOMB_LIFE_MS + 40).some(event => event.type === 'blast'));
  assert.equal(timer.tanks[0].weapon, null, 'The timed fuse frees the equipment slot.');
}

console.log('Tank arena rules passed: seeded connected symmetric mazes, driving, measured projectile speed, tank and swept wall collisions, corner ricochet, self-hit, late and simultaneous draws, three-way scoring, ammo lifetime, seeded supplies, reflected and simultaneous lasers, pressure mines, blast cover, timed fuse and self-damage.');
