(function (root, factory) {
  'use strict';
  const engine = typeof module === 'object' && module.exports ? require('./engine.js') : root.TankArenaEngine;
  const api = factory(engine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TankArenaAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  const THINK_MS = 72;
  const AIM_TOLERANCE = 0.055;
  const AIM_RANGE = 440;
  const DODGE_STEP_MS = 45;
  const DODGE_SAMPLES = 9;
  const WAYPOINT_RADIUS = 8;
  const GUARD_MS = 2200;
  const LEAD_SECONDS = .72;
  const LASER_LOCK_MS = 165;
  const FOLLOW_UP_MS = 340;
  const SHOT_ARRIVAL_MS = 400;
  const MINE_DEPLOY_MS = 3200;
  const RIVAL_MOVEMENT_ACTIVITY_MS = 1500;
  const RIVAL_FIRE_ACTIVITY_MS = 3300;
  const WEAPON_FIRE_EVENTS = new Set(['shot', 'laser', 'bomb-launch']);
  const IDLE = Object.freeze({ throttle: 0, turn: 0, fire: false });
  const DODGE_CONTROLS = Object.freeze([
    { throttle: 1, turn: 0, fire: false },
    { throttle: -1, turn: 0, fire: false },
    { throttle: 1, turn: -1, fire: false },
    { throttle: 1, turn: 1, fire: false },
    { throttle: -1, turn: -1, fire: false },
    { throttle: -1, turn: 1, fire: false },
    IDLE
  ].map(Object.freeze));

  function angleBetween(from, to) {
    return Math.atan2(to.y - from.y, to.x - from.x);
  }

  function angleError(from, to) {
    const difference = to - from;
    return Math.atan2(Math.sin(difference), Math.cos(difference));
  }

  function distanceBetween(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function turnToward(error, dtMs) {
    const anglePerStep = E.TURN_SPEED * dtMs / 1000;
    return Math.max(-1, Math.min(1, error / anglePerStep));
  }

  function shotContact(state, tank, angle) {
    let distance = 0;
    let bounces = 0;
    const laser = tank.weapon?.kind === 'laser';
    const segments = laser ? E.laserPath(state, tank.id, angle) : E.aim(state, tank.id, angle, 1);
    for (const segment of segments) {
      distance += segment.distance;
      if (!laser && distance > AIM_RANGE) return null;
      if (segment.hitTank != null) {
        if (segment.hitTank === tank.id || segment.hitTanks?.includes(tank.id)) return null;
        return { distance, bounces, target: segment.hitTank };
      }
      if (segment.wallHit) bounces++;
    }
    return null;
  }

  function bankAngle(tank, target, wall, range) {
    const vertical = wall.x1 === wall.x2;
    const wallNormal = vertical ? wall.x1 : wall.y1;
    const tankNormal = vertical ? tank.x : tank.y;
    const targetNormal = vertical ? target.x : target.y;
    const side = Math.sign(tankNormal - wallNormal);
    const face = wallNormal + side * (E.WALL_WIDTH / 2 + E.SHELL_RADIUS);
    if ((tankNormal - face) * (targetNormal - face) <= 0) return null;
    const reflectedNormal = 2 * face - targetNormal;
    const crossing = (face - tankNormal) / (reflectedNormal - tankNormal);
    const tankAlong = vertical ? tank.y : tank.x;
    const targetAlong = vertical ? target.y : target.x;
    const wallAlong1 = vertical ? wall.y1 : wall.x1;
    const wallAlong2 = vertical ? wall.y2 : wall.x2;
    const hitAlong = tankAlong + crossing * (targetAlong - tankAlong);
    if (hitAlong < Math.min(wallAlong1, wallAlong2) || hitAlong > Math.max(wallAlong1, wallAlong2)) return null;
    const angle = vertical
      ? Math.atan2(targetAlong - tankAlong, reflectedNormal - tankNormal)
      : Math.atan2(reflectedNormal - tankNormal, targetAlong - tankAlong);
    const fullDistance = Math.hypot(reflectedNormal - tankNormal, targetAlong - tankAlong);
    return fullDistance <= range + E.TANK_RADIUS ? angle : null;
  }

  function predictedTarget(state, tank, target, motion) {
    if (!target?.alive || !motion?.stable) return null;
    let position = target;
    let time = 0;
    // A short linear continuation is useful only until the next wall or likely turn.
    for (let i = 0; i < 3; i++) {
      const turn = Math.abs(angleError(tank.angle, angleBetween(tank, position))) / E.TURN_SPEED;
      time = Math.max(0, distanceBetween(tank, position) - E.MUZZLE_OFFSET - E.TANK_RADIUS) / E.SHELL_SPEED;
      time += Math.min(turn, .24);
      if (time < .12 || time > LEAD_SECONDS) return null;
      position = { ...target, x: target.x + motion.vx * time, y: target.y + motion.vy * time };
    }
    const middleX = (target.x + position.x) / 2;
    const middleY = (target.y + position.y) / 2;
    return E.canOccupy(state.maze, middleX, middleY) && E.canOccupy(state.maze, position.x, position.y)
      ? position : null;
  }

  function withTarget(state, target) {
    return { ...state, tanks: state.tanks.map(tank => tank.id === target.id ? target : tank) };
  }

  function findShot(state, tank, opponents, movement) {
    const angles = new Set();
    const laser = tank.weapon?.kind === 'laser';
    const range = laser ? E.LASER_RANGE : AIM_RANGE;
    for (const target of opponents) {
      if (distanceBetween(tank, target) > range) continue;
      angles.add(angleBetween(tank, target));
      for (const wall of state.maze.walls) {
        const angle = bankAngle(tank, target, wall, range);
        if (angle != null) angles.add(angle);
      }
    }

    let best = null;
    for (const angle of angles) {
      const hit = shotContact(state, tank, angle);
      if (!hit) continue;
      const turnCost = 62 * Math.abs(angleError(tank.angle, angle));
      const score = hit.distance + hit.bounces * (laser ? 23 : 54) + turnCost;
      if (!best || score < best.score) best = { angle, score, target: hit.target };
    }
    if (tank.weapon) return best;
    for (const target of opponents) {
      const lead = predictedTarget(state, tank, target, movement.get(target.id));
      if (!lead) continue;
      const angle = angleBetween(tank, lead);
      const hit = shotContact(withTarget(state, lead), tank, angle);
      if (!hit || hit.bounces || hit.target !== target.id) continue;
      const score = hit.distance + 62 * Math.abs(angleError(tank.angle, angle)) - 35;
      if (!best || score < best.score) best = { angle, score, target: target.id, leadTarget: target.id };
    }
    return best;
  }

  function waitForOwnShot(state, shot, ownShells, motion) {
    return ownShells.some(shell => {
      // A new lane can justify another shot while the first is in flight.
      if (shell.age < FOLLOW_UP_MS && shell.bounces === 0 &&
          Math.abs(angleError(Math.atan2(shell.vy, shell.vx), shot.angle)) < .14) return true;
      if (motion?.stable) return false;
      const distance = E.SHELL_SPEED * SHOT_ARRIVAL_MS / 1000;
      return E.traceShell(state, shell, distance, 1).at(-1)?.hitTank === shot.target;
    });
  }

  function cellAt(maze, position) {
    return Math.floor(position.y / maze.cell) * maze.cols + Math.floor(position.x / maze.cell);
  }

  function cellCenter(maze, cell) {
    return {
      x: (cell % maze.cols + 0.5) * maze.cell,
      y: (Math.floor(cell / maze.cols) + 0.5) * maze.cell
    };
  }

  function supplyGoal(state, from, opponents, target, distances, committedCell, activeRival) {
    const { maze } = state;
    if (state.pickups.length === 0) return undefined;
    const competitors = opponents.filter(candidate => !candidate.opponent.weapon);
    const opponentGap = distances[from][target];
    let best;
    let bestCost = Infinity;
    for (const supply of state.pickups) {
      const cell = cellAt(maze, supply);
      const travel = distances[from][cell];
      const enemyTravel = Math.min(...competitors.map(candidate => distances[candidate.cell][cell]));
      if (travel > opponentGap + 2 || travel > enemyTravel + 1) continue;
      const detour = travel + distances[cell][target] - opponentGap;
      // Collect mines along the chase route when the rival gives no reason to set an ambush.
      const quietDetourLimit = supply.kind === 'mine' ? 0 : Math.max(4, opponentGap * .45);
      if (!activeRival && detour > quietDetourLimit) continue;
      const travelMs = (travel + .3) * maze.cell / E.TANK_SPEED * 1000;
      if (E.PICKUP_LIFE_MS - supply.age < travelMs) continue;
      const cost = travel + (activeRival ? 0 : detour * .45) + (supply.kind === 'mine' ? .45 : 0) +
        (travel === enemyTravel ? .4 : 0) - (cell === committedCell ? .9 : 0);
      if (cost < bestCost) {
        best = cell;
        bestCost = cost;
      }
    }
    return best;
  }

  function nextCell(maze, from, distancesToGoal) {
    return maze.links[from].find(cell => distancesToGoal[cell] < distancesToGoal[from]) ?? from;
  }

  function guardCell(maze, from, target, distances, recentCells) {
    const toward = nextCell(maze, from, distances[target]);
    let chosen = from;
    let best = -Infinity;
    for (const [cell, exits] of maze.links.entries()) {
      const travel = distances[from][cell];
      if (travel > 3 || distances[target][cell] > distances[target][from] + 2) continue;
      const direct = nextCell(maze, from, distances[cell]) === toward;
      const turns = exits.length;
      const score = turns * 2 - travel - (direct ? 3 : 0) -
        (recentCells.includes(cell) ? 1.5 : 0) - distances[target][cell] * .45;
      if (score > best) {
        best = score;
        chosen = cell;
      }
    }
    return chosen;
  }

  function driveToward(tank, waypoint, dtMs, forwardOnly = false) {
    const distance = distanceBetween(tank, waypoint);
    if (distance <= WAYPOINT_RADIUS) return IDLE;
    const forwardError = angleError(tank.angle, angleBetween(tank, waypoint));
    const reverse = !forwardOnly && Math.abs(forwardError) > 2.25;
    const turnError = reverse ? angleError(tank.angle, angleBetween(waypoint, tank)) : forwardError;
    return {
      throttle: Math.abs(turnError) < .34 ? Math.min(1, distance / 26) * (reverse ? -1 : 1) : 0,
      turn: turnToward(turnError, dtMs),
      fire: false
    };
  }

  function shellForecasts(state, tank) {
    const tankReach = E.TANK_SPEED * DODGE_STEP_MS * DODGE_SAMPLES / 1000 + E.TANK_RADIUS * 2;
    const forecasts = Array.from({ length: DODGE_SAMPLES }, () => []);
    for (const shell of state.shells) {
      const waitForBounce = shell.owner === tank.id && !shell.kind && shell.bounces === 0;
      const distancePerSample = Math.hypot(shell.vx, shell.vy) * DODGE_STEP_MS / 1000;
      const horizon = distancePerSample * DODGE_SAMPLES;
      if (distanceBetween(shell, tank) > horizon + tankReach) continue;
      const trace = E.traceShell(state, shell, horizon, 3, true);
      let segmentIndex = 0;
      let coveredDistance = 0;
      for (let i = 0; i < forecasts.length && segmentIndex < trace.length; i++) {
        const sampleDistance = (i + 1) * distancePerSample;
        let segment = trace[segmentIndex];
        while (segment && coveredDistance + segment.distance < sampleDistance) {
          coveredDistance += segment.distance;
          segment = trace[++segmentIndex];
        }
        if (!segment || segment.distance === 0) break;
        if (waitForBounce && segmentIndex === 0) continue;
        const position = (sampleDistance - coveredDistance) / segment.distance;
        forecasts[i].push({
          x: segment.x1 + (segment.x2 - segment.x1) * position,
          y: segment.y1 + (segment.y2 - segment.y1) * position
        });
      }
    }
    return forecasts;
  }

  function mineThreats(state, tank) {
    return state.mines.filter(mine => distanceBetween(mine, tank) < 175 &&
      (mine.owner === tank.id || mine.triggeredBy !== null || mine.age < E.MINE_ARM_MS));
  }

  function futureRisk(state, tank, control, forecasts, mines) {
    let pose = tank;
    const timeStep = DODGE_STEP_MS / 1000;
    let worst = 0;
    let blocked = 0;

    for (let i = 0; i < forecasts.length; i++) {
      const next = E.drivePose(state.maze, pose, control, timeStep);
      const hitsTank = state.tanks.some(other =>
        other.alive && other.id !== tank.id && distanceBetween(other, next) < E.TANK_RADIUS * 2);
      if (control.throttle && (hitsTank || distanceBetween(next, pose) < 1)) blocked++;
      pose = hitsTank ? { ...pose, angle: next.angle } : next;
      for (const shell of forecasts[i]) {
        const overlap = E.TANK_RADIUS + E.SHELL_RADIUS + 10 - distanceBetween(shell, pose);
        worst = Math.max(worst, overlap * (1 - i / (forecasts.length * 2)));
      }
      for (const mine of mines) {
        const gap = distanceBetween(mine, pose);
        const dangerRadius = mine.release === null ? E.MINE_RADIUS + 7 : E.FRAGMENT_RANGE + E.TANK_RADIUS;
        if (gap < dangerRadius && E.visible(state.maze, mine, pose)) worst = Math.max(worst, (dangerRadius - gap) * .34);
      }
    }
    return { worst, blocked };
  }

  function timeToMine(plate, rival, motion) {
    const speed = Math.hypot(motion.vx, motion.vy);
    const dx = plate.x - rival.x;
    const dy = plate.y - rival.y;
    const along = (dx * motion.vx + dy * motion.vy) / speed;
    const offset = Math.abs(dx * motion.vy - dy * motion.vx) / speed;
    if (along <= 0 || offset >= E.MINE_RADIUS) return Infinity;
    return Math.max(0, along - Math.sqrt(E.MINE_RADIUS ** 2 - offset ** 2)) / speed * 1000;
  }

  function chooseDodge(state, tank, preferred) {
    const mines = mineThreats(state, tank);
    if (!state.shells.length && !mines.length) return null;
    const forecasts = shellForecasts(state, tank);
    const baseRisk = futureRisk(state, tank, preferred, forecasts, mines).worst;
    if (baseRisk <= 0) return null;

    let best = null;
    let bestScore = baseRisk;
    for (const action of DODGE_CONTROLS) {
      const { worst, blocked } = futureRisk(state, tank, action, forecasts, mines);
      const score = worst + blocked * 0.33 + (action.throttle === 0 ? 0.65 : 0);
      if (score < bestScore - 0.2) {
        best = action;
        bestScore = score;
      }
    }
    return best;
  }

  function mayDetonate(state, tank, opponents) {
    const bomb = state.shells.find(shell => shell.id === tank.weapon.projectileId);
    if (!bomb) return false;
    const safe = distanceBetween(bomb, tank) > E.FRAGMENT_RANGE + E.TANK_RADIUS + 10 ||
      !E.visible(state.maze, bomb, tank);
    return safe && opponents.some(opponent => distanceBetween(bomb, opponent) < E.FRAGMENT_RANGE - 9 &&
      E.visible(state.maze, bomb, opponent));
  }

  function createBot(tankId) {
    let maze;
    let round;
    let thinkAt;
    let intent;
    let waypointCell;
    let supplyCell;
    let dodge;
    let distances;
    let recentCells;
    let bestGap;
    let progressAt;
    let guardUntil;
    let guardGoal;
    let movement;
    let rivalFiredAt;
    let lastWeapon;
    let laserLock;
    let mineWaitAt;
    let minePursuitAt;

    function reset() {
      maze = null;
      round = 0;
      thinkAt = Infinity;
      intent = null;
      waypointCell = null;
      supplyCell = undefined;
      dodge = null;
      distances = null;
      recentCells = [];
      bestGap = Infinity;
      progressAt = 0;
      guardUntil = 0;
      guardGoal = null;
      movement = new Map();
      rivalFiredAt = new Map();
      lastWeapon = null;
      laserLock = null;
      mineWaitAt = 0;
      minePursuitAt = 0;
    }

    function observeMovement(state, opponents) {
      for (const { id, x, y, angle } of opponents) {
        const old = movement.get(id);
        const time = old ? (old.time - state.timeLeft) / 1000 : 0;
        const vx = time > 0 && time < .2 ? (x - old.x) / time : 0;
        const vy = time > 0 && time < .2 ? (y - old.y) / time : 0;
        const speed = Math.hypot(vx, vy);
        const stable = speed >= 35 && Math.hypot(vx - old.vx, vy - old.vy) < 45;
        const turning = time > 0 && time < .2 && Math.abs(angleError(old.angle, angle)) / time >= .45;
        const activeAt = speed >= 28 || turning ? state.timeLeft : old?.activeAt ?? Infinity;
        movement.set(id, { x, y, angle, time: state.timeLeft, vx, vy, stable, activeAt });
      }
    }

    function intentControl(state, tank, dtMs) {
      if (!intent) return IDLE;
      if (intent.waypoint) return driveToward(tank, intent.waypoint, dtMs, intent.forwardOnly);
      const error = angleError(tank.angle, intent.angle);
      if (intent.fire && tank.cooldown <= 0 && Math.abs(error) <= AIM_TOLERANCE) {
        const lead = intent.leadTarget === undefined ? null :
          predictedTarget(state, tank, state.tanks[intent.leadTarget], movement.get(intent.leadTarget));
        const hit = shotContact(lead ? withTarget(state, lead) : state, tank, tank.angle);
        if (hit && (!lead || hit.target === lead.id)) return { throttle: 0, turn: 0, fire: true, firePressed: true };
      }
      return { throttle: 0, turn: turnToward(error, dtMs), fire: false };
    }

    function isPursuing(tank, cell, { opponent: enemy, cell: enemyCell }) {
      const motion = movement.get(enemy.id);
      if (!motion?.stable || distances[cell][enemyCell] > 3) return false;
      const approach = enemyCell === cell ? tank : cellCenter(maze, nextCell(maze, enemyCell, distances[cell]));
      return (approach.x - enemy.x) * motion.vx + (approach.y - enemy.y) * motion.vy > 500;
    }

    function mineRetreat(tank, cell, target, gap) {
      const enemy = target.opponent;
      const entrances = distances[target.cell];
      const entry = target.cell === cell ? enemy : cellCenter(maze, nextCell(maze, cell, entrances));
      const away = angleBetween(entry, cellCenter(maze, cell));
      let best = null;
      let score = -Infinity;
      for (const exit of maze.links[cell]) {
        if (entrances[exit] <= gap) continue;
        const waypoint = cellCenter(maze, exit);
        const bearing = angleBetween(tank, waypoint);
        const rank = Math.cos(angleError(away, bearing)) * 2 + Math.cos(angleError(tank.angle, bearing)) +
          (maze.links[exit].length > 1 ? 2 : 0);
        if (rank > score) {
          best = { waypoint, forwardOnly: true };
          score = rank;
        }
      }
      return best;
    }

    function plan(state, tank, opponents) {
      const ownShells = state.shells.filter(shell => !shell.kind && shell.owner === tankId);
      const active = ownShells.length;
      const nearbyShells = active < 3 ? 0 : ownShells.filter(shell =>
        distanceBetween(shell, tank) < maze.cell * 1.3).length;
      const canAim = tank.weapon ? tank.weapon.kind === 'laser' ||
        (tank.weapon.kind === 'bomb' && tank.weapon.projectileId === undefined)
        : active < E.MAX_SHELLS && nearbyShells < 3;
      const shot = canAim ? findShot(state, tank, opponents, movement) : null;
      const waiting = !tank.weapon && shot !== null && waitForOwnShot(state, shot, ownShells, movement.get(shot.target));
      if (shot && !waiting) {
        progressAt = state.roundMs - state.timeLeft;
        return { ...shot, fire: true };
      }

      const cell = cellAt(maze, tank);
      const candidates = opponents.map(opponent => ({ opponent, cell: cellAt(maze, opponent) }));
      const target = candidates.reduce((nearest, candidate) =>
        distances[cell][candidate.cell] < distances[cell][nearest.cell] ? candidate : nearest);
      const elapsed = state.roundMs - state.timeLeft;
      if (recentCells.at(-1) !== cell) {
        recentCells.push(cell);
        if (recentCells.length > 7) recentCells.shift();
      }

      const gap = distances[cell][target.cell];
      if (gap < bestGap) {
        bestGap = gap;
        progressAt = elapsed;
      }
      if (guardGoal === null && elapsed - progressAt > 3000 + tankId * 1350) {
        guardGoal = guardCell(maze, cell, target.cell, distances, recentCells);
        waypointCell = null;
        guardUntil = elapsed + GUARD_MS + distances[cell][guardGoal] * 950;
      }
      if (guardGoal !== null && elapsed >= guardUntil) {
        guardGoal = null;
        bestGap = gap;
        progressAt = elapsed;
        waypointCell = null;
      }

      const pursuer = tank.weapon?.kind === 'mine' && candidates.find(candidate => isPursuing(tank, cell, candidate));
      if (pursuer) {
        minePursuitAt = state.timeLeft;
        const retreat = mineRetreat(tank, cell, pursuer, distances[cell][pursuer.cell]);
        if (retreat) {
          waypointCell = null;
          return retreat;
        }
      }
      const deploy = tank.weapon?.kind === 'mine' && minePursuitAt - state.timeLeft >= MINE_DEPLOY_MS;
      const activeRival = opponents.some(enemy => movement.get(enemy.id).activeAt - state.timeLeft < RIVAL_MOVEMENT_ACTIVITY_MS ||
        (rivalFiredAt.get(enemy.id) ?? Infinity) - state.timeLeft < RIVAL_FIRE_ACTIVITY_MS);
      supplyCell = tank.weapon ? undefined : supplyGoal(state, cell, candidates, target.cell, distances, supplyCell, activeRival);
      const goal = supplyCell ?? guardGoal ?? target.cell;
      const adjacent = waypointCell != null && (cell === waypointCell || maze.links[cell].includes(waypointCell));
      if (!adjacent || distanceBetween(tank, cellCenter(maze, waypointCell)) <= WAYPOINT_RADIUS) {
        waypointCell = nextCell(maze, cell, distances[goal]);
      }
      if (goal === cell && waypointCell === cell && distanceBetween(tank, cellCenter(maze, cell)) <= WAYPOINT_RADIUS) {
        return { angle: angleBetween(tank, target.opponent), fire: canAim && !waiting };
      }
      return { waypoint: cellCenter(maze, waypointCell), forwardOnly: deploy, deploy };
    }

    function shouldLayMine(state, tank, control, opponents) {
      if (control.throttle <= .7 || Math.abs(control.turn) >= .5) return false;
      if (tank.weapon.charges < E.POWER_UPS.mine.charges && mineWaitAt - state.timeLeft < E.MINE_ARM_MS) return false;

      const plate = E.minePosition(maze, tank);
      const ownMines = state.mines.filter(mine => mine.owner === tankId);
      if (distanceBetween(plate, tank) < E.MINE_RADIUS ||
          ownMines.some(mine => distanceBetween(mine, plate) <= maze.cell * .65)) return false;
      // Use the approach route to deploy spare mines if nobody has been pursuing.
      if (intent.deploy) return true;
      const site = cellAt(maze, plate);
      return opponents.some(opponent => {
        if (ownMines.some(mine => mine.triggeredBy === opponent.id)) return false;
        const dx = plate.x - opponent.x;
        const dy = plate.y - opponent.y;
        const behind = dx * Math.cos(tank.angle) + dy * Math.sin(tank.angle) > E.MINE_RADIUS;
        const motion = movement.get(opponent.id);
        if (!motion?.stable) return false;
        const arrival = timeToMine(plate, opponent, motion);
        if (behind && arrival >= E.MINE_ARM_MS && arrival < 2300 && E.visible(maze, opponent, plate)) {
          return !ownMines.some(mine => {
            const earlier = timeToMine(mine, opponent, motion);
            return earlier < arrival && earlier >= E.MINE_ARM_MS - mine.age && E.visible(maze, opponent, mine);
          });
        }

        if (!intent.waypoint || maze.links[site].length > 3) return false;
        const from = cellAt(maze, opponent);
        const exit = cellAt(maze, intent.waypoint);
        const gap = distances[from][site];
        if (gap < 2 || gap > 4 || exit === site ||
            distances[from][exit] !== gap + distances[site][exit]) return false;

        // When taking a turn, cover a junction only if the rival is approaching its open entrance.
        const entrances = maze.links[site].filter(cell => distances[from][cell] === gap - 1);
        if (entrances.length !== 1) return false;
        const entrance = cellCenter(maze, entrances[0]);
        const center = cellCenter(maze, site);
        const offset = Math.abs(entrance.x === center.x ? plate.x - center.x : plate.y - center.y);
        const approach = cellCenter(maze, nextCell(maze, from, distances[site]));
        const toward = (approach.x - opponent.x) * motion.vx + (approach.y - opponent.y) * motion.vy > 0;
        return offset < E.MINE_RADIUS && toward && E.visible(maze, entrance, plate);
      });
    }

    function controls(state, dtMs = E.STEP_MS * 2) {
      const stepMs = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, 100) : E.STEP_MS * 2;
      const tank = state && state.tanks[tankId];
      if (!tank || !tank.alive || (state.phase !== 'playing' && state.phase !== 'settling')) return IDLE;

      if (maze !== state.maze || round !== state.round) {
        reset();
        maze = state.maze;
        round = state.round;
        distances = maze.links.map((_, cell) => E.cellDistances(maze, cell));
      }

      if (state.phase === 'settling') return chooseDodge(state, tank, IDLE) || IDLE;

      const opponents = state.tanks.filter(other => other.id !== tankId && other.alive);
      if (!opponents.length) return IDLE;
      for (const { type, owner } of state.events) {
        if (owner !== tankId && WEAPON_FIRE_EVENTS.has(type)) rivalFiredAt.set(owner, state.timeLeft);
      }
      const weapon = tank.weapon;
      const weaponChanged = weapon !== lastWeapon || weapon?.projectileId !== undefined && intent?.fire;
      if (state.timeLeft <= thinkAt || weaponChanged) {
        if (weapon !== lastWeapon) {
          laserLock = null;
          if (weapon?.kind === 'mine') mineWaitAt = minePursuitAt = state.timeLeft;
        }
        lastWeapon = weapon;
        observeMovement(state, opponents);
        intent = plan(state, tank, opponents);
        dodge = chooseDodge(state, tank, intentControl(state, tank, stepMs));
        thinkAt = state.timeLeft - THINK_MS;
      }
      const control = dodge || intentControl(state, tank, stepMs);
      if (weapon?.kind === 'laser') {
        // Give the opponent time to see the guide settle on a valid target.
        if (!control.fire) {
          laserLock = null;
          return control;
        }
        const target = intent.target;
        if (!laserLock || laserLock.target !== target) laserLock = { target, at: state.timeLeft };
        if (laserLock.at - state.timeLeft < LASER_LOCK_MS) return IDLE;
        return control;
      }
      laserLock = null;
      if (weapon?.kind === 'bomb' && weapon.projectileId !== undefined && mayDetonate(state, tank, opponents)) {
        return { ...control, fire: true, firePressed: true };
      }
      if (!dodge && weapon?.kind === 'mine' && shouldLayMine(state, tank, control, opponents)) {
        mineWaitAt = state.timeLeft;
        return { ...control, fire: true, firePressed: true };
      }
      return control;
    }

    reset();
    return Object.freeze({ controls, reset });
  }

  return Object.freeze({ createBot });
});
