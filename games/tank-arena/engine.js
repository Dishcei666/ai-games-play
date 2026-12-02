(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TankArenaEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RULE_VERSION = 'ricochet-survival-v4';
  const TANK_RADIUS = 15;
  const TANK_SPEED = 138;
  const REVERSE_SPEED = 95;
  const TURN_SPEED = 3.15;
  const WALL_WIDTH = 7;
  const SHELL_RADIUS = 3;
  const SHELL_SPEED = 176;
  const MUZZLE_OFFSET = 24;
  const SHOT_COOLDOWN_MS = 200;
  const MAX_SHELLS = 5;
  const SHELL_LIFE_MS = 4600;
  const MAX_SHELL_BOUNCES = 12;
  const POWER_UPS = Object.freeze({
    laser: Object.freeze({ label: '激光', charges: 1 }),
    mine: Object.freeze({ label: '地雷', charges: 3 }),
    bomb: Object.freeze({ label: '碎片炸弹', charges: 1 })
  });
  const PICKUP_TYPES = Object.keys(POWER_UPS);
  const PICKUP_RADIUS = 25;
  const PICKUP_LIFE_MS = 22000;
  const LARGE_MAP_MIN_CELLS = 80;
  const LASER_RANGE = 495;
  const LASER_BOUNCES = 4;
  const BOMB_SPEED = 156;
  const BOMB_LIFE_MS = 3000;
  const MINE_ARM_MS = 700;
  const MINE_RADIUS = 23;
  const MINE_RELEASE_MS = 155;
  const FRAGMENT_SPEED = 645;
  const FRAGMENT_RANGE = 128;
  const FRAGMENT_COUNT = 24;
  const ROUND_MS = 60000;
  const SETTLE_MS = 900;
  const STEP_MS = 1000 / 120;
  const CELL = 78;
  const SIZES = [[5, 4], [7, 7], [4, 8], [6, 4], [10, 8], [8, 5], [6, 6], [9, 4], [12, 10], [5, 7]];
  const EPS = 1e-7;
  const SEPARATION = 0.0001;
  const TAU = Math.PI * 2;

  const constants = Object.freeze({
    TANK_RADIUS, TANK_SPEED, REVERSE_SPEED, TURN_SPEED, WALL_WIDTH, SHELL_RADIUS, SHELL_SPEED,
    MUZZLE_OFFSET, SHOT_COOLDOWN_MS, MAX_SHELLS, SHELL_LIFE_MS,
    SHELL_LIFETIME_MS: SHELL_LIFE_MS, MAX_SHELL_BOUNCES, ROUND_MS, SETTLE_MS, STEP_MS,
    PICKUP_RADIUS, PICKUP_LIFE_MS, LASER_RANGE, LASER_BOUNCES, BOMB_SPEED, BOMB_LIFE_MS,
    MINE_ARM_MS, MINE_RADIUS, MINE_RELEASE_MS, FRAGMENT_RANGE
  });

  function seedValue(seed) {
    if (seed === undefined) return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
    if (Number.isSafeInteger(seed)) return seed >>> 0;
    if (typeof seed !== 'string' || seed.length === 0 || seed.length > 10000) {
      throw new RangeError('Invalid tank arena seed.');
    }
    let hash = 2166136261;
    for (const character of seed) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
    return hash >>> 0;
  }

  function generator(seed) {
    let state = seed;
    return function random() {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  }

  function shuffled(values, random) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  }

  function cellCenter(maze, cellId) {
    return {
      x: (cellId % maze.cols + 0.5) * maze.cell,
      y: (Math.floor(cellId / maze.cols) + 0.5) * maze.cell
    };
  }

  function wallBox(wall, inset) {
    return {
      minX: Math.min(wall.x1, wall.x2) - inset,
      minY: Math.min(wall.y1, wall.y2) - inset,
      maxX: Math.max(wall.x1, wall.x2) + inset,
      maxY: Math.max(wall.y1, wall.y2) + inset
    };
  }

  function makeMaze(seed, size) {
    const initialSeed = seedValue(seed);
    const [cols, rows] = size || SIZES[initialSeed % SIZES.length];
    if (![cols, rows].every(value => Number.isInteger(value) && value >= 4 && value <= 12)) {
      throw new RangeError('Invalid tank arena dimensions.');
    }
    const count = cols * rows;
    const links = Array.from({ length: count }, () => []);
    const linksByEdge = new Map();
    const edges = [];
    const parents = Array.from({ length: count }, (_, id) => id);
    const random = generator(initialSeed);
    let components = count;

    function gate(a, b, wall) {
      const edge = { a, b, wall, open: false };
      linksByEdge.set(a * count + b, edge);
      edges.push(edge);
    }

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const id = y * cols + x;
        const x1 = x * CELL;
        const y1 = y * CELL;
        const x2 = x1 + CELL;
        const y2 = y1 + CELL;
        if (x + 1 < cols) gate(id, id + 1, { x1: x2, y1, x2, y2 });
        if (y + 1 < rows) gate(id, id + cols, { x1, y1: y2, x2, y2 });
      }
    }

    function find(id) {
      while (parents[id] !== id) {
        parents[id] = parents[parents[id]];
        id = parents[id];
      }
      return id;
    }

    function open(edge) {
      if (edge.open) return;
      edge.open = true;
      links[edge.a].push(edge.b);
      links[edge.b].push(edge.a);
      const a = find(edge.a);
      const b = find(edge.b);
      if (a !== b) {
        parents[b] = a;
        components--;
      }
    }

    // Joining an edge and its opposite in the same operation keeps the arena
    // symmetric while the component check ensures that every cell is reachable.
    const pairs = edges
      .filter(edge => edge.a + edge.b <= count - 1)
      .map(edge => [edge, linksByEdge.get((count - 1 - edge.b) * count + count - 1 - edge.a)]);
    shuffled(pairs, random);
    for (const pair of pairs) {
      if (components === 1) break;
      if (pair.some(edge => find(edge.a) !== find(edge.b))) pair.forEach(open);
    }
    const shortcuts = pairs.filter(pair => !pair[0].open).slice(0, Math.max(1, Math.floor(count / 13)));
    for (const pair of shortcuts) pair.forEach(open);

    const width = cols * CELL;
    const height = rows * CELL;
    const walls = [
      { x1: 0, y1: 0, x2: width, y2: 0 },
      { x1: width, y1: 0, x2: width, y2: height },
      { x1: 0, y1: height, x2: width, y2: height },
      { x1: 0, y1: 0, x2: 0, y2: height },
      ...edges.filter(edge => !edge.open).map(edge => edge.wall)
    ];
    const tankWalls = walls.map(wall => wallBox(wall, WALL_WIDTH / 2));
    const shellWalls = walls.map(wall => wallBox(wall, WALL_WIDTH / 2 + SHELL_RADIUS));
    return { cols, rows, width, height, cell: CELL, walls, links, tankWalls, shellWalls };
  }

  function canOccupy(maze, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (x < TANK_RADIUS || y < TANK_RADIUS || x > maze.width - TANK_RADIUS || y > maze.height - TANK_RADIUS) return false;
    for (const box of maze.tankWalls || maze.walls.map(wall => wallBox(wall, WALL_WIDTH / 2))) {
      const dx = Math.max(box.minX - x, 0, x - box.maxX);
      const dy = Math.max(box.minY - y, 0, y - box.maxY);
      if (dx * dx + dy * dy < TANK_RADIUS * TANK_RADIUS - EPS) return false;
    }
    return true;
  }

  function approachingWall(maze, x, y, dx, dy, limit) {
    const endX = x + dx * limit;
    const endY = y + dy * limit;
    const minX = Math.min(x, endX);
    const minY = Math.min(y, endY);
    const maxX = Math.max(x, endX);
    const maxY = Math.max(y, endY);
    let distance = Infinity;
    let flipX = false;
    let flipY = false;

    for (const box of maze.shellWalls || maze.walls.map(wall => wallBox(wall, WALL_WIDTH / 2 + SHELL_RADIUS))) {
      if (box.maxX < minX - EPS || box.minX > maxX + EPS ||
          box.maxY < minY - EPS || box.minY > maxY + EPS) continue;

      let enterX = -Infinity;
      let enterY = -Infinity;
      let leaveX = Infinity;
      let leaveY = Infinity;
      if (Math.abs(dx) > EPS) {
        enterX = ((dx > 0 ? box.minX : box.maxX) - x) / dx;
        leaveX = ((dx > 0 ? box.maxX : box.minX) - x) / dx;
      }
      if (Math.abs(dy) > EPS) {
        enterY = ((dy > 0 ? box.minY : box.maxY) - y) / dy;
        leaveY = ((dy > 0 ? box.maxY : box.minY) - y) / dy;
      }
      const entry = Math.max(enterX, enterY);
      if (entry < -EPS || entry > distance + EPS || entry > limit + EPS ||
          entry > Math.min(leaveX, leaveY) + EPS) continue;

      const hitX = enterX >= enterY - EPS;
      const hitY = enterY >= enterX - EPS;
      if (entry < distance - EPS) {
        distance = Math.max(0, entry);
        flipX = hitX;
        flipY = hitY;
      } else {
        flipX ||= hitX;
        flipY ||= hitY;
      }
    }
    return distance < Infinity ? { distance, flipX, flipY } : null;
  }

  function approachesTank(tank, x, y, dx, dy) {
    const ox = tank.x - x;
    const oy = tank.y - y;
    const along = ox * dx + oy * dy;
    const radius = TANK_RADIUS + SHELL_RADIUS;
    const delta = along * along - ox * ox - oy * oy + radius * radius;
    if (delta < -EPS || along < 0 && ox * ox + oy * oy > radius * radius) return Infinity;
    return Math.max(0, along - Math.sqrt(Math.max(0, delta)));
  }

  function contact(state, shell, dx, dy, limit, skipTanks) {
    const wall = approachingWall(state.maze, shell.x, shell.y, dx, dy, limit);
    if (skipTanks) return wall;
    let distance = wall ? wall.distance : limit + EPS;
    let tanks = null;
    for (const tank of state.tanks) {
      // A shot may emerge inside its own hit circle when its barrel is close
      // to a wall. Once it has bounced, its owner is a target like anyone else.
      if (!tank.alive || tank.id === shell.owner && shell.bounces === 0 && shell.kind !== 'shard') continue;
      const contactDistance = approachesTank(tank, shell.x, shell.y, dx, dy);
      if (contactDistance > limit + EPS) continue;
      if (contactDistance < distance - EPS || !tanks && contactDistance <= distance + EPS) {
        distance = contactDistance;
        tanks = [tank.id];
      } else if (tanks && contactDistance <= distance + EPS) {
        tanks.push(tank.id);
      }
    }
    return tanks ? { distance, tanks } : wall;
  }

  function cellDistances(maze, first) {
    const distances = Array(maze.links.length).fill(Infinity);
    const queue = [first];
    distances[first] = 0;
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i];
      for (const neighbor of maze.links[cell]) {
        if (distances[neighbor] !== Infinity) continue;
        distances[neighbor] = distances[cell] + 1;
        queue.push(neighbor);
      }
    }
    return distances;
  }

  function visible(maze, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.hypot(dx, dy);
    return distance <= EPS || !approachingWall(maze, a.x, a.y, dx / distance, dy / distance, distance);
  }

  function isLargeMaze(maze) {
    return maze.cols * maze.rows >= LARGE_MAP_MIN_CELLS;
  }

  function chooseSpawns(maze, count, random) {
    const cells = maze.links.map((_, id) => id);
    const perimeter = shuffled(cells.filter(id => {
      const x = id % maze.cols;
      const y = Math.floor(id / maze.cols);
      return x === 0 || y === 0 || x === maze.cols - 1 || y === maze.rows - 1;
    }), random);
    const positions = cells.map(id => cellCenter(maze, id));
    const distances = perimeter.map(id => cellDistances(maze, id));
    const pairs = perimeter.map((a, i) => perimeter.map((b, j) => {
      if (i >= j) return null;
      const separated = !visible(maze, positions[a], positions[b]);
      const straight = Math.hypot(positions[a].x - positions[b].x, positions[a].y - positions[b].y);
      return { distance: distances[i][b], straight: straight / maze.cell, separated };
    }));
    const targetGap = isLargeMaze(maze) ? Math.round((maze.cols + maze.rows) * .8) : null;
    let best = -Infinity;
    let selected;
    function rate(ids, relations) {
      const unseen = relations.filter(pair => pair.separated).length;
      const shortest = Math.min(...relations.map(pair => pair.distance));
      const spread = Math.min(...relations.map(pair => pair.straight));
      let spacing = shortest * 3 + spread * 5;
      if (targetGap !== null) {
        const longest = Math.max(...relations.map(pair => pair.distance));
        // Keep cover and opposite starts, but don't reward an excessive walk to first contact.
        spacing = spread * 3 - Math.abs(shortest - targetGap) * 5 - Math.max(0, longest - targetGap - 6) * 2;
        // Balance the three routes while keeping the starts apart.
        if (count === 3) {
          const tooClose = Math.max(0, Math.round(targetGap * 2 / 3) - shortest);
          spacing -= (longest - shortest) * 8 + tooClose * 12;
        }
      }
      const score = unseen * 10000 + spacing + random();
      if (score > best) {
        best = score;
        selected = ids;
      }
    }

    for (let i = 0; i < perimeter.length; i++) {
      for (let j = i + 1; j < perimeter.length; j++) {
        if (count === 2) {
          if (perimeter[i] + perimeter[j] === cells.length - 1) rate([i, j], [pairs[i][j]]);
          continue;
        }
        for (let k = j + 1; k < perimeter.length; k++) rate([i, j, k], [pairs[i][j], pairs[i][k], pairs[j][k]]);
      }
    }
    const starts = shuffled(selected.map(index => perimeter[index]), random);
    const firstDirection = maze.links[starts[0]][Math.floor(random() * maze.links[starts[0]].length)];
    return starts.map((cell, id) => {
      const position = positions[cell];
      const exits = maze.links[cell];
      const facing = id === 0 ? firstDirection : count === 2
        ? cells.length - 1 - firstDirection : exits[Math.floor(random() * exits.length)];
      const next = positions[facing];
      return {
        id, ...position, angle: Math.atan2(next.y - position.y, next.x - position.x),
        alive: true, cooldown: 0, weapon: null, triggerHeld: false
      };
    });
  }

  function pickupRandom(state) {
    const seed = state.seed ^ Math.imul(state.round, 0x632be59b) ^ Math.imul(++state.pickupAttempt, 0x9e3779b9);
    return generator(seed >>> 0);
  }

  function pickupCell(maze, point) {
    return Math.floor(point.y / maze.cell) * maze.cols + Math.floor(point.x / maze.cell);
  }

  function chooseLargePickup(state, spaces, random) {
    const { maze } = state;
    const active = state.tanks.filter(tank => tank.alive);
    if (active.length < 2) return spaces[Math.floor(random() * spaces.length)];
    const paths = active.map(tank => cellDistances(maze, pickupCell(maze, tank)));
    const boxes = state.pickups.map(box => pickupCell(maze, box));
    const closestSupply = paths.map(path => Math.min(...boxes.map(cell => path[cell])));
    let best = Infinity;
    const ranked = spaces.map(point => {
      const cell = pickupCell(maze, point);
      const distances = paths.map(path => path[cell]);
      const [nearest, second = nearest] = distances.slice().sort((a, b) => a - b);
      let cost = Math.max(0, nearest - 8) * 1.5 + Math.max(0, 4 - nearest) * 2 +
        Math.max(0, second - nearest - 2) * 1.3;
      if (paths.length === 3) {
        // Balance each tank’s best open-box route, including the new drop.
        const available = distances.map((distance, seat) => Math.min(distance, closestSupply[seat]));
        cost += Math.max(0, Math.max(...available) - Math.min(...available) - 2) * .9;
      }
      best = Math.min(cost, best);
      return { point, cost };
    });
    const contenders = ranked.filter(entry => entry.cost <= best + 2);
    return contenders[Math.floor(random() * contenders.length)].point;
  }

  function updatePickups(state, ms) {
    if (!state.powerUps) return;
    state.pickupDelay -= ms;
    if (state.pickupDelay <= EPS) {
      const random = pickupRandom(state);
      const large = isLargeMaze(state.maze);
      // Keep the arena stocked earlier on big maps without raising the crate limit.
      const delayRoll = random();
      state.pickupDelay = large ? 4200 + Math.floor(delayRoll * 1700) : 8000 + Math.floor(delayRoll * 3300);
      const pickupLimit = large ? 3 : 2;
      if (state.pickups.length < pickupLimit) {
        const spaces = state.maze.links.map((_, cell) => cellCenter(state.maze, cell)).filter(point =>
          state.tanks.every(tank => !tank.alive || Math.hypot(tank.x - point.x, tank.y - point.y) >= state.maze.cell) &&
          state.mines.every(mine => Math.hypot(mine.x - point.x, mine.y - point.y) >= PICKUP_RADIUS * 2) &&
          state.pickups.every(box => Math.hypot(box.x - point.x, box.y - point.y) >= state.maze.cell * (large ? 1.5 : 1)));
        if (spaces.length) {
          const place = large ? chooseLargePickup(state, spaces, random) : spaces[Math.floor(random() * spaces.length)];
          const kind = PICKUP_TYPES[Math.floor(random() * PICKUP_TYPES.length)];
          state.pickups.push({ ...place, kind, age: 0 });
          state.events.push({ type: 'pickup-spawn', ...place, kind });
        }
      }
    }
    state.pickups = state.pickups.filter(box => {
      box.age += ms;
      if (box.age >= PICKUP_LIFE_MS) return false;
      // The nearer hull wins if two tanks enter at the same instant.
      const candidates = state.tanks.filter(tank => tank.alive && !tank.weapon)
        .map(tank => ({ tank, distance: Math.hypot(tank.x - box.x, tank.y - box.y) }))
        .filter(entry => entry.distance <= PICKUP_RADIUS);
      candidates.sort((a, b) => a.distance - b.distance);
      if (!candidates.length || (candidates.length > 1 && candidates[1].distance - candidates[0].distance <= EPS)) return true;
      const { tank } = candidates[0];
      tank.weapon = { kind: box.kind, charges: POWER_UPS[box.kind].charges };
      state.events.push({ type: 'pickup', owner: tank.id, kind: box.kind, x: box.x, y: box.y });
      return false;
    });
  }

  function beginRound(state) {
    const roundSeed = (state.seed ^ Math.imul(state.round, 0x85ebca6b)) >>> 0;
    const maze = makeMaze(roundSeed, SIZES[(state.seed + state.round - 1) % SIZES.length]);
    state.maze = maze;
    state.tanks = chooseSpawns(maze, state.playerCount, generator(roundSeed ^ 0x9e3779b9));
    state.shells = [];
    state.pickups = [];
    state.mines = [];
    state.pickupAttempt = 0;
    const firstPickupRoll = pickupRandom(state)();
    state.pickupDelay = isLargeMaze(maze) ? 3600 + Math.floor(firstPickupRoll * 1600)
      : 5500 + Math.floor(firstPickupRoll * 3400);
    state.timeLeft = state.roundMs;
    state.phase = 'playing';
    state.settleLeft = 0;
    state.roundWinner = null;
    state.roundOutcome = null;
    state.hits = [];
    state.events = [{ type: 'round-start', round: state.round }];
    return state;
  }

  function boundedInteger(value, fallback, min, max) {
    if (value === undefined) return fallback;
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError('Invalid tank arena setting.');
    return value;
  }

  function createGame(options = {}) {
    const playerCount = boundedInteger(options.playerCount, 2, 2, 3);
    return beginRound({
      seed: seedValue(options.seed),
      playerCount,
      targetScore: boundedInteger(options.targetScore, 5, 1, 25),
      roundMs: boundedInteger(options.roundMs, ROUND_MS, 1, 300000),
      powerUps: options.powerUps !== false,
      round: 1,
      nextShellId: 1,
      winner: null,
      scores: Array(playerCount).fill(0)
    });
  }

  function nextRound(state) {
    if (state.phase === 'between') {
      state.round++;
      beginRound(state);
    }
    return state;
  }

  function signedInput(value) {
    return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
  }

  function drivePose(maze, { x, y, angle }, input, seconds) {
    const nextAngle = (angle + signedInput(input.turn) * TURN_SPEED * seconds + TAU) % TAU;
    const throttle = signedInput(input.throttle);
    const travel = throttle * (throttle < 0 ? REVERSE_SPEED : TANK_SPEED) * seconds;
    const nextX = x + Math.cos(nextAngle) * travel;
    const nextY = y + Math.sin(nextAngle) * travel;
    if (canOccupy(maze, nextX, nextY)) return { x: nextX, y: nextY, angle: nextAngle };
    if (canOccupy(maze, nextX, y)) return { x: nextX, y, angle: nextAngle };
    if (canOccupy(maze, x, nextY)) return { x, y: nextY, angle: nextAngle };
    return { x, y, angle: nextAngle };
  }

  function moveTanks(state, inputs, seconds) {
    const moves = state.tanks.map(tank => {
      if (!tank.alive) return tank;
      const pose = drivePose(state.maze, tank, inputs[tank.id] || {}, seconds);
      tank.angle = pose.angle;
      return pose;
    });

    // Resolve hull overlaps using both proposed positions. Either player may
    // hold a corridor without the lower seat number getting to move first.
    const diameterSquared = 4 * TANK_RADIUS * TANK_RADIUS;
    for (let pass = 0; pass < moves.length; pass++) {
      for (let i = 0; i < moves.length; i++) {
        if (!state.tanks[i].alive) continue;
        for (let j = i + 1; j < moves.length; j++) {
          if (!state.tanks[j].alive) continue;
          const dx = moves[i].x - moves[j].x;
          const dy = moves[i].y - moves[j].y;
          if (dx * dx + dy * dy >= diameterSquared - EPS) continue;
          moves[i] = state.tanks[i];
          moves[j] = state.tanks[j];
        }
      }
    }
    state.tanks.forEach((tank, id) => {
      tank.x = moves[id].x;
      tank.y = moves[id].y;
    });
  }

  function muzzle(maze, tank, angle) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const wall = approachingWall(maze, tank.x, tank.y, dx, dy, MUZZLE_OFFSET);
    const distance = wall ? Math.max(0, wall.distance - SEPARATION) : MUZZLE_OFFSET;
    return {
      owner: tank.id,
      x: tank.x + distance * dx,
      y: tank.y + distance * dy,
      vx: dx * SHELL_SPEED,
      vy: dy * SHELL_SPEED,
      age: 0,
      bounces: 0
    };
  }

  function bounce(shell, collision) {
    if (collision.flipX) shell.vx = -shell.vx;
    if (collision.flipY) shell.vy = -shell.vy;
    const speed = Math.hypot(shell.vx, shell.vy);
    shell.x += shell.vx / speed * SEPARATION;
    shell.y += shell.vy / speed * SEPARATION;
    shell.bounces++;
  }

  function shellLifetime(shell) {
    if (shell.kind === 'bomb') return BOMB_LIFE_MS;
    if (shell.kind === 'shard') return FRAGMENT_RANGE / FRAGMENT_SPEED * 1000;
    return SHELL_LIFE_MS;
  }

  function traceShell(state, source, maxDistance, maxBounces = 3, skipTanks = false) {
    if (!source || ![source.x, source.y, source.vx, source.vy].every(Number.isFinite) ||
        !Number.isFinite(maxDistance) || maxDistance <= 0) return [];
    const shell = { x: source.x, y: source.y, vx: source.vx, vy: source.vy, owner: source.owner,
      age: source.age || 0, bounces: source.bounces || 0, kind: source.kind };
    const speed = Math.hypot(shell.vx, shell.vy);
    if (speed < EPS) return [];
    let distanceLeft = Math.min(maxDistance, Math.max(0, shellLifetime(shell) - shell.age) * speed / 1000);
    const stopAtBounce = Math.min(MAX_SHELL_BOUNCES, shell.bounces + Math.max(0, Math.floor(maxBounces)));
    const segments = [];
    while (distanceLeft > EPS) {
      const dx = shell.vx / speed;
      const dy = shell.vy / speed;
      const collision = contact(state, shell, dx, dy, distanceLeft, skipTanks);
      const distance = collision ? collision.distance : distanceLeft;
      const x1 = shell.x;
      const y1 = shell.y;
      shell.x += dx * distance;
      shell.y += dy * distance;
      const hitTank = collision?.tanks?.[0] ?? null;
      const wallHit = !!collision && hitTank === null;
      const segment = { x1, y1, x2: shell.x, y2: shell.y, distance, hitTank, wallHit };
      if (collision?.tanks?.length > 1) segment.hitTanks = collision.tanks;
      segments.push(segment);
      if (!wallHit || shell.kind === 'shard' || shell.bounces >= stopAtBounce) break;
      bounce(shell, collision);
      if (shell.bounces >= MAX_SHELL_BOUNCES) break;
      distanceLeft -= distance;
    }
    return segments;
  }

  function aim(state, tankId, angle = state.tanks[tankId]?.angle, maxBounces = 3) {
    const tank = state.tanks[tankId];
    if (!tank?.alive || !Number.isFinite(angle)) return [];
    return traceShell(state, muzzle(state.maze, tank, angle), SHELL_SPEED * SHELL_LIFE_MS / 1000, maxBounces);
  }

  function laserPath(state, tankId, angle = state.tanks[tankId]?.angle) {
    const tank = state.tanks[tankId];
    if (!tank?.alive || !Number.isFinite(angle)) return [];
    return traceShell(state, muzzle(state.maze, tank, angle), LASER_RANGE, LASER_BOUNCES);
  }

  function blast(state, source, kind) {
    const { x, y, owner } = source;
    const traceRays = [];
    for (let i = 0; i < FRAGMENT_COUNT; i++) {
      const angle = (i + .25) * TAU / FRAGMENT_COUNT;
      const shell = {
        id: state.nextShellId++, kind: 'shard', source: kind, x, y, owner, age: 0, bounces: 0,
        vx: Math.cos(angle) * FRAGMENT_SPEED, vy: Math.sin(angle) * FRAGMENT_SPEED
      };
      state.shells.push(shell);
      // Keep a few launch directions for smoke that ends at the same walls as the fragments.
      if (i % 4 === 0) traceRays.push({ ...shell });
    }
    state.events.push({ type: 'blast', x, y, owner, kind, traceRays });
  }

  function detonateBomb(state, bomb) {
    const tank = state.tanks[bomb.owner];
    if (tank.weapon?.projectileId === bomb.id) tank.weapon = null;
    blast(state, bomb, 'bomb');
  }

  function minePosition(maze, tank) {
    const dx = -Math.cos(tank.angle);
    const dy = -Math.sin(tank.angle);
    const wall = approachingWall(maze, tank.x, tank.y, dx, dy, 30);
    const distance = wall ? Math.max(0, wall.distance - SEPARATION) : 30;
    return { x: tank.x + dx * distance, y: tank.y + dy * distance };
  }

  function layMine(state, tank) {
    const { x, y } = minePosition(state.maze, tank);
    state.mines.push({ owner: tank.id, x, y, age: 0, ownerClear: false, triggeredBy: null, release: null });
    state.events.push({ type: 'mine-laid', owner: tank.id, x, y });
    if (--tank.weapon.charges === 0) tank.weapon = null;
  }

  function updateMines(state, ms) {
    state.mines = state.mines.filter(mine => {
      mine.age += ms;
      const touching = tank => tank.alive &&
        Math.hypot(tank.x - mine.x, tank.y - mine.y) <= MINE_RADIUS && visible(state.maze, mine, tank);
      if (!touching(state.tanks[mine.owner])) mine.ownerClear = true;
      if (mine.age < MINE_ARM_MS) return true;
      const onPlate = tank => (tank.id !== mine.owner || mine.ownerClear) && touching(tank);
      if (mine.triggeredBy === null) {
        const tank = state.tanks.find(onPlate);
        if (!tank) return true;
        mine.triggeredBy = tank.id;
        state.events.push({ type: 'mine-trigger', owner: mine.owner, tank: tank.id, x: mine.x, y: mine.y });
        return true;
      }
      if (mine.release === null && !state.tanks.some(onPlate)) mine.release = MINE_RELEASE_MS;
      if (mine.release !== null) {
        mine.release -= ms;
        if (mine.release <= EPS) {
          blast(state, mine, 'mine');
          return false;
        }
      }
      return true;
    });
  }

  function fireWeapons(state, inputs, pressed, ms) {
    const beams = [];
    for (const tank of state.tanks) {
      if (!tank.alive) continue;
      tank.cooldown = Math.max(0, tank.cooldown - ms);
      if (tank.weapon && !pressed[tank.id]) continue;
      const weapon = tank.weapon;
      if (weapon?.kind === 'laser') {
        const segments = laserPath(state, tank.id);
        beams.push({ type: 'laser', owner: tank.id, x: tank.x, y: tank.y, segments });
        tank.weapon = null;
      } else if (weapon?.kind === 'mine') {
        layMine(state, tank);
      } else if (weapon?.kind === 'bomb' && weapon.projectileId !== undefined) {
        const bomb = state.shells.find(shell => shell.id === weapon.projectileId);
        if (bomb) {
          state.shells = state.shells.filter(shell => shell !== bomb);
          detonateBomb(state, bomb);
        }
      } else {
        if (!weapon && (!inputs[tank.id]?.fire || tank.cooldown > EPS ||
            state.shells.filter(shell => !shell.kind && shell.owner === tank.id).length >= MAX_SHELLS)) continue;
        const shell = muzzle(state.maze, tank, tank.angle);
        shell.id = state.nextShellId++;
        if (weapon?.kind === 'bomb') {
          shell.kind = 'bomb';
          shell.vx *= BOMB_SPEED / SHELL_SPEED;
          shell.vy *= BOMB_SPEED / SHELL_SPEED;
          weapon.projectileId = shell.id;
          weapon.charges = 0;
        }
        state.shells.push(shell);
        state.events.push({ type: shell.kind === 'bomb' ? 'bomb-launch' : 'shot', owner: tank.id, x: shell.x, y: shell.y });
      }
      tank.cooldown = SHOT_COOLDOWN_MS;
    }
    for (const beam of beams) {
      state.events.push(beam);
      const hit = beam.segments.at(-1);
      if (hit?.hitTank == null) continue;
      for (const id of hit.hitTanks ?? [hit.hitTank]) hitTank(state, id, beam.owner, 'laser', hit.x2, hit.y2);
    }
  }

  function pendingContact(state, shell, maxTime) {
    const speed = Math.hypot(shell.vx, shell.vy);
    const lifetime = Math.max(0, shellLifetime(shell) - shell.age);
    const time = Math.min(lifetime, maxTime);
    const collision = contact(state, shell, shell.vx / speed, shell.vy / speed, speed * time / 1000, false);
    if (collision) return { shell, collision, time: collision.distance * 1000 / speed };
    return lifetime <= maxTime + EPS ? { shell, time: lifetime } : null;
  }

  function hitTank(state, id, owner, source, impactX, impactY) {
    const tank = state.tanks[id];
    if (!tank.alive) return;
    tank.alive = false;
    const event = { type: 'hit', tank: id, owner, source, x: tank.x, y: tank.y, impactX, impactY };
    if (source === 'laser' && tank.weapon) event.weapon = { ...tank.weapon };
    state.hits.push(event);
    state.events.push(event);
  }

  function advanceShells(state, ms) {
    let remaining = ms;
    while (state.shells.length && remaining > EPS) {
      const pending = state.shells.map(shell => pendingContact(state, shell, remaining)).filter(Boolean);
      const delta = pending.reduce((first, event) => Math.min(first, event.time), remaining);
      for (const shell of state.shells) {
        shell.x += shell.vx * delta / 1000;
        shell.y += shell.vy * delta / 1000;
        shell.age += delta;
      }
      remaining -= delta;
      if (!pending.length) break;

      // Compute contacts before changing any targets. Out-of-date contacts
      // against tanks that died earlier in this slice are recomputed afterward.
      const spent = new Set();
      for (const { shell, collision, time } of pending) {
        if (time > delta + EPS) continue;
        if (collision?.tanks) {
          const source = shell.source ?? (shell.kind === 'bomb' ? 'bomb-impact' :
            shell.bounces > 0 ? 'ricochet' : 'shell');
          for (const id of collision.tanks) hitTank(state, id, shell.owner, source, shell.x, shell.y);
          spent.add(shell);
        } else if (collision && shell.kind !== 'shard') {
          state.events.push({ type: 'bounce', x: shell.x, y: shell.y, owner: shell.owner });
          bounce(shell, collision);
          if (shell.bounces >= MAX_SHELL_BOUNCES || shell.age >= shellLifetime(shell) - EPS) spent.add(shell);
        } else {
          spent.add(shell);
        }
        if (spent.has(shell) && shell.kind === 'bomb') detonateBomb(state, shell);
      }
      if (spent.size) state.shells = state.shells.filter(shell => !spent.has(shell));
    }
  }

  function finishRound(state, winner, reason) {
    state.roundWinner = winner;
    state.roundOutcome = { reason, survivors: state.tanks.filter(tank => tank.alive).map(tank => tank.id) };
    state.shells = [];
    state.pickups = [];
    state.mines = [];
    for (const tank of state.tanks) tank.weapon = null;
    if (winner !== null) state.scores[winner]++;
    if (winner !== null && state.scores[winner] >= state.targetScore) {
      state.phase = 'finished';
      state.winner = winner;
    } else {
      state.phase = 'between';
    }
    state.events.push({ type: 'round-end', winner, reason });
  }

  function step(state, inputs = [], dtMs = STEP_MS) {
    state.events = [];
    if (!Number.isFinite(dtMs) || dtMs <= 0) return state;
    const pressed = state.tanks.map(tank => {
      const input = inputs[tank.id];
      const held = Boolean(input?.fire);
      const edge = input?.firePressed ?? (held && !tank.triggerHeld);
      tank.triggerHeld = held;
      return edge;
    });
    let remaining = Math.min(dtMs, 100);
    while (remaining > EPS && (state.phase === 'playing' || state.phase === 'settling')) {
      const playing = state.phase === 'playing';
      const slice = Math.min(remaining, STEP_MS, playing ? state.timeLeft : state.settleLeft);
      remaining -= slice;
      moveTanks(state, inputs, slice / 1000);
      if (playing) {
        updatePickups(state, slice);
        fireWeapons(state, inputs, pressed, slice);
        pressed.fill(false);
      }
      updateMines(state, slice);
      advanceShells(state, slice);

      const alive = state.tanks.filter(tank => tank.alive);
      if (playing) {
        state.timeLeft = Math.max(0, state.timeLeft - slice);
        if (alive.length <= 1) {
          state.phase = 'settling';
          state.settleLeft = SETTLE_MS;
        } else if (state.timeLeft <= EPS) finishRound(state, null, 'timeout');
      } else {
        state.settleLeft = Math.max(0, state.settleLeft - slice);
        const armedThreat = state.mines.some(mine => mine.triggeredBy !== null);
        if (!alive.length || (!state.shells.length && !armedThreat) || state.settleLeft <= EPS) {
          finishRound(state, alive[0]?.id ?? null, alive.length ? 'survivor' : 'mutual');
        }
      }
    }
    return state;
  }

  return Object.freeze({
    RULE_VERSION, POWER_UPS, constants, ...constants, createGame, nextRound, step, makeMaze, canOccupy, drivePose,
    cellDistances, visible, aim, laserPath, traceShell, minePosition
  });
});
