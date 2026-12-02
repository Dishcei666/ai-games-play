(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.TankArenaRenderer = factory(root.TankArenaEngine);
})(globalThis, function (engine) {
  'use strict';

  const { TANK_RADIUS, SHELL_RADIUS, WALL_WIDTH } = engine.constants;
  const PAD = 14;
  const SUPPLY_ACCENT = { laser: '#4e958a', mine: '#8a79a3', bomb: '#c2864f' };
  const CRATE_APPEAR_MS = 215;
  const CRATE_SETTLE_MS = 360;
  const LASER_MAX_TRAVEL_MS = 112;
  const LASER_TRAIL_MS = 74;
  const BLAST_REACH = Math.max(64, engine.FRAGMENT_RANGE + 12);
  const EFFECT_MS = {
    bounce: 105, shot: 85, laser: 235, blast: 1840, pickup: 145, 'mine-laid': 230, 'bomb-launch': 105,
  };
  const COLORS = [
    { light: '#e47b65', paint: '#ad4234', dark: '#6c271e', ring: '#ac4c3d' },
    { light: '#a6ce73', paint: '#5f8d42', dark: '#385629', ring: '#4f853d' },
    { light: '#8db9d3', paint: '#4e7797', dark: '#28485d', ring: '#486f8a' },
  ];
  const CPU_COLOR = { light: '#989b9d', paint: '#575a5d', dark: '#35383a', ring: '#5b5e63' };

  function seatColor(id, aiIndex) {
    return id === aiIndex ? CPU_COLOR : COLORS[id] || CPU_COLOR;
  }

  function box(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
  }

  function ellipse(ctx, x, y, rx, ry, color) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function walls(ctx, list, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (const wall of list) {
      ctx.moveTo(wall.x1, wall.y1);
      ctx.lineTo(wall.x2, wall.y2);
    }
    ctx.stroke();
  }

  function makeField(document, maze, width, height, scale) {
    const backing = document.createElement('canvas');
    backing.width = width;
    backing.height = height;
    const ctx = backing.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#f8f7f1';
    ctx.fillRect(0, 0, maze.width + PAD * 2, maze.height + PAD * 2);
    ctx.translate(PAD, PAD);
    ctx.fillStyle = '#e9e8e2';
    ctx.fillRect(0, 0, maze.width, maze.height);
    ctx.lineWidth = 1.15;
    ctx.strokeStyle = '#8f9288';
    ctx.beginPath();
    for (let col = 1; col < maze.cols; col++) {
      const x = col * maze.cell + .5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, maze.height);
    }
    for (let row = 1; row < maze.rows; row++) {
      const y = row * maze.cell + .5;
      ctx.moveTo(0, y);
      ctx.lineTo(maze.width, y);
    }
    ctx.stroke();
    walls(ctx, maze.walls, WALL_WIDTH, '#4a4e48');
    return backing;
  }

  function drawTank(ctx, tank, color, age) {
    const { x, y, angle } = tank;
    if (age < 550) {
      ctx.globalAlpha = .65 * (1 - age / 550);
      ctx.strokeStyle = color.ring;
      ctx.lineWidth = 1.7;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(x, y, TANK_RADIUS + 8 + age / 75, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    ellipse(ctx, x + 1, y + 3, TANK_RADIUS + 3, TANK_RADIUS - 2, '#30312a29');
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    for (const track of [-12, 6]) {
      box(ctx, -14, track, 27, 6, 2.6);
      ctx.fillStyle = '#242827';
      ctx.fill();
      ctx.strokeStyle = '#6d7069';
      ctx.lineWidth = .75;
      ctx.beginPath();
      for (let tread = -10; tread <= 10; tread += 4) {
        ctx.moveTo(tread, track + 1);
        ctx.lineTo(tread, track + 5);
      }
      ctx.stroke();
    }
    const armor = ctx.createLinearGradient(0, -9, 0, 9);
    armor.addColorStop(0, color.light);
    armor.addColorStop(.32, color.paint);
    armor.addColorStop(1, color.dark);
    box(ctx, -13, -9, 24, 18, 4);
    ctx.fillStyle = armor;
    ctx.strokeStyle = color.dark;
    ctx.lineWidth = 1.05;
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = color.dark;
    ctx.beginPath();
    ctx.moveTo(-10, -6.5);
    ctx.lineTo(-10, 6.5);
    ctx.stroke();
    box(ctx, 2, -2.5, 17, 5, 1.3);
    ctx.fillStyle = color.dark;
    ctx.fill();
    box(ctx, 6, -1.5, 12, 2, .8);
    ctx.fillStyle = color.light;
    ctx.fill();
    box(ctx, 16, -3.5, 4.5, 7, 1.1);
    ctx.fillStyle = '#363834';
    ctx.fill();
    ellipse(ctx, 0, 0, 7.3, 6.4, color.dark);
    ellipse(ctx, -.8, -.5, 5.6, 4.9, color.paint);
    ellipse(ctx, -2, -1.6, 2.2, 1.4, color.light);
    if (tank.weapon?.kind === 'laser') {
      for (const side of [-1, 1]) {
        box(ctx, 12.5, side * 4 - 1.2, 7, 2.4, .65);
        ctx.fillStyle = color.dark;
        ctx.fill();
        ctx.fillStyle = color.light;
        ctx.fillRect(14, side * 4 - .65, 3.6, 1.3);
      }
    } else if (tank.weapon?.kind === 'mine') {
      box(ctx, -18, -7, 7.5, 14, 1.7);
      ctx.fillStyle = '#3a343c';
      ctx.strokeStyle = '#29282a';
      ctx.lineWidth = .9;
      ctx.fill();
      ctx.stroke();
      for (let charge = 0; charge < tank.weapon.charges; charge++) {
        ellipse(ctx, -14.3, (charge - 1) * 4.1, 2.15, 1.35, '#c8b6d8');
      }
    } else if (tank.weapon?.kind === 'bomb') {
      if (tank.weapon.projectileId === undefined) {
        box(ctx, 7, -5.3, 13.5, 10.6, 2);
        ctx.fillStyle = '#272926';
        ctx.fill();
        ctx.fillStyle = '#8e7663';
        ctx.fillRect(9, -3.8, 8, 1.8);
        ellipse(ctx, 18.6, 0, 2, 3.35, '#171c17');
      } else {
        box(ctx, -5.8, -4.8, 9, 7, 1.6);
        ctx.fillStyle = '#342a23';
        ctx.fill();
        ctx.fillStyle = '#ffc077';
        ctx.fillRect(-4.2, -3.1, 5.7, 3);
      }
    }
    ctx.restore();
  }

  function drawCrate(ctx, kind) {
    box(ctx, -11, -11, 22, 22, 1.6);
    ctx.fillStyle = '#a0a39c';
    ctx.strokeStyle = '#737772';
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
    box(ctx, -9.2, -9.3, 18.4, 18.6, .9);
    ctx.fillStyle = '#bec1ba';
    ctx.fill();

    // Two shallow bevels keep the symbol readable even on narrow boards.
    ctx.beginPath();
    ctx.moveTo(-9.8, 8);
    ctx.lineTo(-9.8, -9.8);
    ctx.lineTo(8.3, -9.8);
    ctx.strokeStyle = '#e6e7e1';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(9.8, -8);
    ctx.lineTo(9.8, 9.8);
    ctx.lineTo(-8.3, 9.8);
    ctx.strokeStyle = '#7f837b';
    ctx.stroke();

    const mark = '#505550';
    ctx.strokeStyle = ctx.fillStyle = mark;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    if (kind === 'laser') {
      ctx.beginPath();
      ctx.moveTo(-6.2, 3.9);
      ctx.lineTo(-2.2, -4.2);
      ctx.lineTo(1.3, 1.8);
      ctx.lineTo(5.9, -5.3);
      ctx.stroke();
    } else if (kind === 'mine') {
      ellipse(ctx, 0, 2, 5.9, 3.1, mark);
      ellipse(ctx, 0, -1.7, 3.05, 2.35, mark);
      ellipse(ctx, -.8, -2, .95, .85, '#e6e7e1');
    } else {
      ctx.beginPath();
      ctx.moveTo(-3, -2);
      ctx.lineTo(3, -4.4);
      ctx.lineTo(2.5, 1.8);
      ctx.closePath();
      ctx.fill();
      ellipse(ctx, -5.5, -5, 1.4, 1.3, mark);
      ellipse(ctx, 5.4, .7, 1.4, 1.3, mark);
      ellipse(ctx, -.5, 4.35, 1.5, 1.4, mark);
      ellipse(ctx, -5.1, 2.85, 1.05, 1.05, mark);
    }
    ctx.fillStyle = SUPPLY_ACCENT[kind];
    ctx.fillRect(-3.25, 7.05, 6.5, 1.25);
  }

  function drawCrateDust(ctx, x, y, progress, radius) {
    ctx.save();
    ctx.globalAlpha = 1 - progress;
    for (let i = 0; i < 4; i++) {
      const angle = i * 2.4 + .4;
      const distance = 5 + progress * radius;
      ellipse(ctx, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance * .72,
        2.5 + progress * 2, 1.7 + progress, '#888b7959');
    }
    ctx.restore();
  }

  function drawSupply(ctx, pickup, reduced) {
    const { x, y, kind, age } = pickup;
    const entry = Math.min(1, age / CRATE_APPEAR_MS);
    const settle = Math.max(0, Math.min(1, (age - CRATE_APPEAR_MS) / (CRATE_SETTLE_MS - CRATE_APPEAR_MS)));
    const pop = Math.sin(Math.PI * settle) * (1 - settle) * .12;
    const size = reduced ? 1 : .32 + .68 * (1 - (1 - entry) ** 2) + pop;
    if (!reduced && age >= CRATE_APPEAR_MS && age < CRATE_SETTLE_MS) drawCrateDust(ctx, x, y, settle, 13);

    ctx.save();
    ctx.translate(x, y);
    ellipse(ctx, 1, 3, 12.8 * size, 10.6 * size, '#3438302b');
    ctx.rotate(Math.sin(x * .29 + y * .1) * .42);
    ctx.scale(size, size);
    drawCrate(ctx, kind);
    ctx.restore();
  }

  function drawMine(ctx, mine, color, reduced) {
    const revealed = mine.triggeredBy !== null;
    if (!revealed && mine.age >= engine.constants.MINE_ARM_MS) return;
    ctx.save();
    ctx.globalAlpha = revealed || reduced ? 1 : 1 - mine.age / engine.constants.MINE_ARM_MS;
    ctx.translate(mine.x, mine.y);
    ellipse(ctx, 0, 3.4, 7.9, 5, '#30332a4e');
    ctx.beginPath();
    ctx.moveTo(-7.5, -1);
    ctx.lineTo(-4.6, -5.9);
    ctx.lineTo(4.3, -5.75);
    ctx.lineTo(7.6, -1.25);
    ctx.lineTo(5.15, 4.9);
    ctx.lineTo(-4.7, 5.45);
    ctx.closePath();
    ctx.fillStyle = color.paint;
    ctx.strokeStyle = color.dark;
    ctx.lineWidth = 1.25;
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, -.7, -.7, 3.35, 2.85, revealed ? '#ad5a37' : color.light);
    ellipse(ctx, -.9, -1.4, revealed ? 1.85 : 1.3, 1.1, '#faebbc');
    ctx.restore();
  }

  function drawMineRim(ctx, mine, reduced) {
    if (mine.triggeredBy === null) return;
    const releasing = mine.release != null;
    const radius = releasing ? 11 : 13.5;
    const span = releasing ? 1 : .67;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = releasing && !reduced ? .7 + .3 * Math.max(0, mine.release) / engine.MINE_RELEASE_MS : 1;
    ctx.beginPath();
    for (const side of [0, Math.PI]) {
      ctx.moveTo(mine.x + Math.cos(side - span) * radius, mine.y + Math.sin(side - span) * radius);
      ctx.arc(mine.x, mine.y, radius, side - span, side + span);
    }
    ctx.strokeStyle = '#473526';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = releasing ? '#ffc286' : '#ffe2a6';
    ctx.lineWidth = 2.15;
    ctx.stroke();
    ctx.restore();
  }

  function tracePulse(ctx, segments, start, end) {
    let offset = 0;
    for (const { x1, y1, x2, y2, distance } of segments) {
      if (distance < .0001) continue;
      const from = Math.max(0, (start - offset) / distance);
      const to = Math.min(1, (end - offset) / distance);
      offset += distance;
      if (to <= from) continue;
      ctx.moveTo(x1 + (x2 - x1) * from, y1 + (y2 - y1) * from);
      ctx.lineTo(x1 + (x2 - x1) * to, y1 + (y2 - y1) * to);
    }
  }

  function drawLaserGuide(ctx, segments, color, age, reduced) {
    if (!segments.length) return;
    ctx.save();
    ctx.globalAlpha = .87;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = color.ring;
    ctx.setLineDash([7, 5, 1.5, 4]);
    if (!reduced) ctx.lineDashOffset = -age / 34 % 17.5;
    ctx.beginPath();
    ctx.moveTo(segments[0].x1, segments[0].y1);
    for (const segment of segments) ctx.lineTo(segment.x2, segment.y2);
    ctx.stroke();
    ctx.restore();
  }

  function drawLaserPulse(ctx, { segments, length, travel, age }, color, reduced) {
    const fade = 1 - age / EFFECT_MS.laser;
    const initial = Math.min(8, length);
    const front = reduced || age >= travel ? length : initial + (length - initial) * age / travel;
    const tail = reduced ? 0 : Math.max(0, front - length * .73) +
      length * .73 * Math.max(0, age - travel) / LASER_TRAIL_MS;
    if (front <= tail) return;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2 + fade * 1.4;
    ctx.strokeStyle = color.ring;
    ctx.beginPath();
    tracePulse(ctx, segments, tail, front);
    ctx.stroke();
    ctx.lineWidth = 1.05;
    ctx.strokeStyle = color.light;
    ctx.stroke();
    if (!reduced) {
      ctx.globalAlpha = fade * .8;
      let offset = 0;
      for (const segment of segments) {
        offset += segment.distance;
        if (offset <= front && offset >= tail && (segment.wallHit || segment.hitTank != null)) {
          ellipse(ctx, segment.x2, segment.y2, 2.35, 2.35, color.light);
        }
      }
    }
    ctx.restore();
  }

  function drawShell(ctx, shell, reduced) {
    if (shell.kind === 'shard') {
      const tail = Math.min(9, Math.hypot(shell.vx, shell.vy) * shell.age / 1000);
      ctx.save();
      ctx.translate(shell.x, shell.y);
      ctx.rotate(Math.atan2(shell.vy, shell.vx));
      ctx.beginPath();
      ctx.moveTo(3.5, 0);
      ctx.lineTo(-3.5, 2);
      ctx.lineTo(-2, -2);
      ctx.closePath();
      ctx.fillStyle = '#2d2f2b';
      ctx.fill();
      if (!reduced) {
        ctx.strokeStyle = '#48484162';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-2, 0);
        ctx.lineTo(-tail, 0);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (shell.kind === 'bomb') {
      const hurry = shell.age > engine.constants.BOMB_LIFE_MS - 500;
      const flash = hurry && !reduced && Math.floor(shell.age / 115) % 2 === 1;
      ellipse(ctx, shell.x + .9, shell.y + 1.1, 6.8, 6.8, '#33352c38');
      ellipse(ctx, shell.x, shell.y, 6.3, 6.3, '#252722');
      ellipse(ctx, shell.x - 1, shell.y - 1.45, 3.5, 2.45, '#73776d');
      ellipse(ctx, shell.x - .35, shell.y - .95, 1.8, 1.5, flash ? '#ffe4ab' : '#d39756');
      return;
    }
    if (!reduced) {
      const speed = Math.hypot(shell.vx, shell.vy) || 1;
      for (let i = 3; i > 0; i--) {
        const tail = Math.min(6 + i * 4, shell.age * speed / 1000);
        const x = shell.x - shell.vx * tail / speed;
        const y = shell.y - shell.vy * tail / speed;
        ctx.globalAlpha = .21 - i * .04;
        ellipse(ctx, x, y, 1.35 + i * .55, 1.35 + i * .55, '#666862');
      }
      ctx.globalAlpha = 1;
    }
    ellipse(ctx, shell.x + .5, shell.y + 1, SHELL_RADIUS + 1, SHELL_RADIUS + 1, '#44433c24');
    ellipse(ctx, shell.x, shell.y, SHELL_RADIUS, SHELL_RADIUS, '#2d302d');
    ellipse(ctx, shell.x - .7, shell.y - .7, .85, .85, '#afb0a7');
  }

  const HIT_ANIMATION_MS = 3700;
  const CLOUD_MS = 2230;
  // Angle, distance, travel time, size and curve for each armor shard.
  const SHARD_PATHS = [
    [.06, 66, 1210, 5.4, 15],
    [.93, 78, 1530, 5.3, -11],
    [2.03, 61, 1140, 5.6, 12],
    [3.11, 76, 1460, 5.9, -14],
    [4.49, 57, 1080, 4.4, 7],
    [5.39, 63, 1270, 5.1, -14]
  ];

  function makeSmokeBrush(document) {
    const brush = document.createElement('canvas');
    brush.width = brush.height = 48;
    const ctx = brush.getContext('2d');
    const gradient = ctx.createRadialGradient(20, 22, 2, 24, 24, 23);
    gradient.addColorStop(0, '#2f312fee');
    gradient.addColorStop(.34, '#383a37dc');
    gradient.addColorStop(.66, '#474943ad');
    gradient.addColorStop(.87, '#54554e47');
    gradient.addColorStop(1, '#56574e00');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 48, 48);
    return brush;
  }

  function smokePuff(ctx, brush, x, y, radius, alpha) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(brush, x - radius, y - radius, radius * 2, radius * 2);
  }

  function blastWallShadows(maze, { x, y }) {
    const shadows = [];
    const halfWall = WALL_WIDTH / 2;
    for (const { x1, y1, x2, y2 } of maze.walls) {
      const left = Math.min(x1, x2) - halfWall;
      const right = Math.max(x1, x2) + halfWall;
      const top = Math.min(y1, y2) - halfWall;
      const bottom = Math.max(y1, y2) + halfWall;
      const nearX = Math.min(right, Math.max(left, x));
      const nearY = Math.min(bottom, Math.max(top, y));
      const distance = Math.hypot(nearX - x, nearY - y);
      if (distance === 0 || distance > BLAST_REACH) continue;

      // Extend each face visible from the blast past the furthest smoke puff.
      // Finite faces leave open corridors around wall ends.
      const extension = BLAST_REACH / distance + 1;
      const shadow = (ax, ay, bx, by) => [
        ax, ay, bx, by,
        x + (bx - x) * extension, y + (by - y) * extension,
        x + (ax - x) * extension, y + (ay - y) * extension
      ];
      if (nearX !== x) shadows.push(shadow(nearX, top, nearX, bottom));
      if (nearY !== y) shadows.push(shadow(left, nearY, right, nearY));
    }
    return shadows;
  }

  function clipWallShadows(ctx, maze, shadows) {
    for (const [ax, ay, bx, by, cx, cy, dx, dy] of shadows) {
      ctx.beginPath();
      ctx.rect(0, 0, maze.width, maze.height);
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx, cy);
      ctx.lineTo(dx, dy);
      ctx.closePath();
      ctx.clip('evenodd');
    }
  }

  function makeImpact(event, aiIndex, delay) {
    const hasPoint = Number.isFinite(event.impactX) && Number.isFinite(event.impactY);
    const aim = hasPoint ? Math.atan2(event.y - event.impactY, event.x - event.impactX) : 0;
    const direction = aim + (event.x - event.y) * .012;
    return {
      ...event,
      age: -delay,
      duration: HIT_ANIMATION_MS,
      color: seatColor(event.tank, aiIndex),
      direction,
      shards: SHARD_PATHS.map(([angle, distance, time, size, curve]) => ({
        angle: angle + direction, distance, time, size, curve
      }))
    };
  }

  function shardPoint(effect, shard, age) {
    const progress = Math.min(1, age / shard.time);
    const travel = 1 - (1 - progress) ** 1.48;
    const side = shard.curve * progress * progress;
    const distance = 4 + travel * shard.distance;
    const cos = Math.cos(shard.angle), sin = Math.sin(shard.angle);
    return {
      x: effect.x + distance * cos - side * sin,
      y: effect.y + distance * sin + side * cos
    };
  }

  function drawShard(ctx, effect, shard, index) {
    const { x, y } = shardPoint(effect, shard, effect.age);
    const size = shard.size;
    const alpha = Math.max(0, 1 - Math.max(0, effect.age - shard.time) / 390);
    if (!alpha) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(shard.angle + effect.age * (index % 2 ? -.006 : .005));
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(size, .15 * size);
    ctx.lineTo(-.7 * size, -.54 * size);
    ctx.lineTo(-.35 * size, .57 * size);
    ctx.closePath();
    ctx.fillStyle = effect.color[index % 3 === 0 ? 'dark' : index % 3 === 1 ? 'light' : 'paint'];
    ctx.strokeStyle = '#2f302b';
    ctx.lineWidth = .85;
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = alpha * .62;
    ctx.beginPath();
    ctx.moveTo(-.3 * size, -.25 * size);
    ctx.lineTo(.4 * size, .05 * size);
    ctx.strokeStyle = effect.color.light;
    ctx.stroke();
    ctx.restore();
  }

  function drawImpact(ctx, effect, brush, reduced, maze) {
    const { age, x, y } = effect;
    if (age < 0) return;
    ctx.save();
    if (!reduced) {
      if (effect.shadows) clipWallShadows(ctx, maze, effect.shadows);
      for (const [index, shard] of effect.shards.entries()) {
        if (index % 3 === 2) continue;
        for (let release = 38; release < shard.time && release < age; release += 105) {
          const life = 1450 + release * .36;
          const progress = (age - release) / life;
          if (progress >= 1) continue;
          const anchor = shardPoint(effect, shard, release);
          const swell = 3.2 + (index % 2) + progress * 4.6 + release / 450;
          smokePuff(ctx, brush, anchor.x + progress * (index - 2), anchor.y - progress * 10,
            swell, (.64 - index * .041) * (1 - progress) ** 1.15);
        }
      }

      if (age < CLOUD_MS) {
        const expand = 1 - Math.exp(-age / 270);
        const fade = (1 - age / CLOUD_MS) ** .94;
        const lift = age / 300;
        for (let index = 0; index < 9; index++) {
          const angle = index * 2.39996 + effect.direction;
          const distance = (4 + (index * 7) % 17) * (.57 + expand * .56);
          const radius = (11.4 + index % 4 * 2.2) * (.81 + expand * .47);
          smokePuff(ctx, brush, x + Math.cos(angle) * distance + lift * .42,
            y + Math.sin(angle) * distance - lift, radius, fade * (.86 - index * .036));
        }
      }
      for (const [index, shard] of effect.shards.entries()) drawShard(ctx, effect, shard, index);
    }

    if (age < 90) {
      const flash = 1 - age / 90;
      ctx.globalAlpha = flash ** 1.7 * .52;
      const impactX = Number.isFinite(effect.impactX) ? effect.impactX : x;
      const impactY = Number.isFinite(effect.impactY) ? effect.impactY : y;
      const flashX = x + (impactX - x) * .42;
      const flashY = y + (impactY - y) * .42;
      ellipse(ctx, flashX, flashY, reduced ? 10 : 6 + (1 - flash) * 3, reduced ? 9 : 5, '#dbad72');
      ellipse(ctx, flashX, flashY, 3, 2, '#fff0c9');
    }
    ctx.restore();
  }

  function blastTrails(state, traceRays) {
    return traceRays.flatMap(ray => {
      const segment = engine.traceShell(state, ray, engine.FRAGMENT_RANGE, 0, true)[0];
      return segment && segment.distance >= 12 ? [{ ...segment, vx: ray.vx, vy: ray.vy }] : [];
    });
  }

  function drawRemainingFragments(ctx, { trails, age }) {
    // The engine clears the arena when the last tank dies. Finish these short visual paths.
    for (const ray of trails) {
      const progress = Math.hypot(ray.vx, ray.vy) * age / 1000 / ray.distance;
      if (progress >= 1) continue;
      drawShell(ctx, {
        kind: 'shard', age, vx: ray.vx, vy: ray.vy,
        x: ray.x1 + (ray.x2 - ray.x1) * progress,
        y: ray.y1 + (ray.y2 - ray.y1) * progress,
      }, true);
    }
  }

  function drawBlast(ctx, effect, brush, reduced, maze) {
    const { age, kind, duration, x, y, trails, shadows } = effect;
    const scale = kind === 'bomb' ? 1.2 : .84;
    ctx.save();
    if (!reduced) {
      clipWallShadows(ctx, maze, shadows);
      for (const ray of trails) {
        for (const fraction of [.24, .44, .64, .85]) {
          const delay = fraction * 185;
          if (age < delay) continue;
          const life = (age - delay) / (duration - delay);
          const radius = (3.5 + fraction * 1.6 + life * 3) * scale;
          smokePuff(ctx, brush, x + (ray.x2 - x) * fraction, y + (ray.y2 - y) * fraction,
            radius, .54 * (1 - life) ** 1.35);
        }
      }
      const cloudMs = kind === 'bomb' ? 1210 : 980;
      if (age < cloudMs) {
        const spread = 1 - Math.exp(-age / 245);
        const fade = (1 - age / cloudMs) ** 1.38 * (.46 + .54 * Math.min(1, age / 135));
        for (let i = 0; i < 8; i++) {
          const angle = i * 2.39996 + x * .01;
          const radius = (11 + (i % 4) * 3) * (.65 + spread * .51) * scale;
          const travel = (4 + (i * 7 % 18) * spread) * scale;
          smokePuff(ctx, brush, x + Math.cos(angle) * travel, y + Math.sin(angle) * travel - age / 255,
            radius, fade * (.89 - .05 * (i % 4)));
        }
      }
    }
    if (age < 65) {
      ctx.globalAlpha = (1 - age / 65) * (reduced ? .85 : .52);
      const glint = (reduced ? 8 : 4.8) * scale;
      ellipse(ctx, x, y, glint, glint * .78, '#ad8158');
      ellipse(ctx, x, y, glint * .43, glint * .39, '#fff1c4');
    }
    ctx.restore();
  }

  function drawEffect(ctx, effect, reduced) {
    const progress = effect.age / effect.duration;
    const alpha = 1 - progress;
    const { x, y } = effect;
    if (effect.type === 'mine-laid') {
      if (!reduced) {
        ctx.globalAlpha = alpha;
        ellipse(ctx, x - progress * 5, y + 2, 5 + progress * 4, 3.6, '#7c827866');
        ellipse(ctx, x + progress * 5, y + 1, 3.5 + progress * 3, 2.8, '#989a8060');
      }
    } else if (effect.type === 'bounce') {
      ctx.globalAlpha = alpha * .6;
      ellipse(ctx, x, y, 2 + progress * 5, 2 + progress * 5, '#8c7651');
    } else {
      ctx.globalAlpha = alpha * .75;
      ellipse(ctx, x, y, 3 + progress * 4, 3 + progress * 4, '#cf964b');
    }
    ctx.globalAlpha = 1;
  }

  function createRenderer(board, workspace, onImpact = () => {}) {
    const ctx = board.getContext('2d');
    const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let maze;
    let field;
    let effects = [];
    let smokeBrush;
    let mapAge = 0;
    let scale = 1;

    function dimensions(state) {
      return { width: state.maze.width + PAD * 2, height: state.maze.height + PAD * 2 };
    }

    function pendingHit(tankId) {
      if (motion?.matches) return undefined;
      return effects.find(effect => effect.type === 'hit' && effect.age < 0 &&
        (tankId === undefined || effect.tank === tankId));
    }

    function draw(state, aiIndex, dt = 0, consumeEvents = true) {
      if (!ctx) return;
      const { width, height } = dimensions(state);
      const newMaze = maze !== state.maze;
      if (newMaze) {
        maze = state.maze;
        effects = [];
        mapAge = 0;
        workspace.style.setProperty('--tank-board-ratio', String(width / height));
      }
      const px = Math.max(1, Math.round((board.clientWidth || width) * Math.min(globalThis.devicePixelRatio || 1, 2)));
      const py = Math.max(1, Math.round(px * height / width));
      if (newMaze || !field || board.width !== px || board.height !== py) {
        board.width = px;
        board.height = py;
        scale = px / width;
        field = makeField(board.ownerDocument, state.maze, px, py, scale);
      }
      const reduced = motion?.matches === true;
      const roundOver = state.phase === 'between' || state.phase === 'finished';
      if (dt > 0) {
        mapAge += dt;
        effects = effects.filter(effect => {
          const waiting = effect.age < 0;
          effect.age += dt;
          if (waiting && (effect.age >= 0 || reduced)) {
            effect.age = Math.max(0, effect.age);
            onImpact();
          }
          return effect.age < effect.duration;
        });
        const arrivals = new Map();
        for (const event of consumeEvents ? state.events : []) {
          if (!Number.isFinite(event.x) || !Number.isFinite(event.y)) continue;
          if (event.type === 'laser') {
            const length = event.segments.reduce((sum, segment) => sum + segment.distance, 0);
            const travel = length > 8 ? Math.min(LASER_MAX_TRAVEL_MS, 24 + (length - 8) * .2) : 0;
            arrivals.set(event.owner, travel);
            effects.push({ ...event, length, travel, age: 0, duration: EFFECT_MS.laser });
          } else if (event.type === 'hit') {
            const delay = !reduced && event.source === 'laser' ? arrivals.get(event.owner) ?? 0 : 0;
            const impact = makeImpact(event, aiIndex, delay);
            if (!reduced && ['mine', 'bomb', 'bomb-impact'].includes(event.source)) {
              impact.shadows = blastWallShadows(maze, event);
            }
            effects.push(impact);
            if (!delay) onImpact();
          } else if (event.type === 'blast') {
            const trails = reduced ? [] : blastTrails(state, event.traceRays ?? []);
            const shadows = reduced ? [] : blastWallShadows(maze, event);
            effects.push({ ...event, age: 0, duration: EFFECT_MS.blast, trails, shadows });
          } else {
            const duration = EFFECT_MS[event.type];
            if (duration) effects.push({ ...event, age: 0, duration });
          }
        }
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(field, 0, 0);
      ctx.scale(scale, scale);
      ctx.translate(PAD, PAD);
      ctx.beginPath();
      ctx.rect(0, 0, maze.width, maze.height);
      ctx.clip();
      for (const pickup of state.pickups) drawSupply(ctx, pickup, reduced);
      // Once collected, the crate leaves the field. A ground puff marks its original center.
      if (!reduced) {
        for (const effect of effects) {
          if (effect.type === 'pickup') drawCrateDust(ctx, effect.x, effect.y, effect.age / effect.duration, 12);
        }
      }
      for (const mine of state.mines) drawMine(ctx, mine, seatColor(mine.owner, aiIndex), reduced);
      for (const tank of state.tanks) {
        if (tank.alive && tank.weapon?.kind === 'laser') {
          drawLaserGuide(ctx, engine.laserPath(state, tank.id), seatColor(tank.id, aiIndex), mapAge, reduced);
        }
      }
      for (const tank of state.tanks) {
        const color = seatColor(tank.id, aiIndex);
        const incoming = pendingHit(tank.id);
        if (tank.alive) drawTank(ctx, tank, color, reduced ? 550 : mapAge);
        else if (incoming) drawTank(ctx, { ...tank, weapon: incoming.weapon }, color, 550);
        else ellipse(ctx, tank.x, tank.y, 11, 8, '#4e482c30');
      }
      for (const mine of state.mines) drawMineRim(ctx, mine, reduced);
      for (const effect of effects) {
        if (effect.type === 'hit') {
          if (!reduced) smokeBrush ||= makeSmokeBrush(board.ownerDocument);
          drawImpact(ctx, effect, smokeBrush, reduced, maze);
        } else if (effect.type === 'laser') {
          drawLaserPulse(ctx, effect, seatColor(effect.owner, aiIndex), reduced);
        } else if (effect.type === 'blast') {
          if (!reduced) smokeBrush ||= makeSmokeBrush(board.ownerDocument);
          drawBlast(ctx, effect, smokeBrush, reduced, maze);
          if (roundOver && !reduced) drawRemainingFragments(ctx, effect);
        } else if (effect.type !== 'pickup') drawEffect(ctx, effect, reduced);
      }
      // Flying fragments stay visible in front of the expanding smoke.
      for (const shell of state.shells) drawShell(ctx, shell, reduced);
      ctx.restore();
    }

    function point(state, clientX, clientY) {
      const bounds = board.getBoundingClientRect();
      const { width, height } = dimensions(state);
      const x = (clientX - bounds.left) * width / bounds.width - PAD;
      const y = (clientY - bounds.top) * height / bounds.height - PAD;
      if (!(x > 0 && y > 0 && x < state.maze.width && y < state.maze.height)) return null;
      return { x, y };
    }

    return { draw, point, isHitPending: tankId => Boolean(pendingHit(tankId)) };
  }

  return Object.freeze({ createRenderer, HIT_ANIMATION_MS });
});
