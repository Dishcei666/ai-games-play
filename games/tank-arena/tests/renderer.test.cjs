'use strict';

const assert = require('node:assert/strict');
const Renderer = require('../renderer.js');

function stubSurface() {
  const operations = [];
  const context = { globalAlpha: 1 };
  const state = [];
  for (const method of [
    'arc', 'beginPath', 'clip', 'closePath', 'drawImage', 'ellipse', 'fillRect', 'lineTo',
    'moveTo', 'rect', 'rotate', 'roundRect', 'scale', 'setLineDash', 'setTransform', 'translate'
  ]) {
    context[method] = (...args) => operations.push([method, ...args]);
  }
  context.fill = () => operations.push(['fill', context.fillStyle]);
  context.stroke = () => operations.push(['stroke', context.strokeStyle, context.lineWidth]);
  const gradient = { addColorStop() {} };
  context.createLinearGradient = context.createRadialGradient = () => gradient;
  context.save = () => state.push(context.globalAlpha);
  context.restore = () => { context.globalAlpha = state.pop(); };
  return { operations, getContext: () => context };
}

function createScene(onImpact) {
  const board = stubSurface();
  board.clientWidth = 320;
  board.ownerDocument = { createElement: stubSurface };
  const workspace = { style: { setProperty() {} }, classList: { toggle() {} } };
  const renderer = Renderer.createRenderer(board, workspace, onImpact);
  const state = {
    tanks: [{ id: 1, alive: false, x: 92, y: 111, angle: 0 }],
    shells: [],
    pickups: [],
    mines: [],
    events: [{ type: 'hit', tank: 1, owner: 0, x: 92, y: 111, impactX: 89, impactY: 95 }],
    maze: { width: 234, height: 234, cell: 78, rows: 3, cols: 3, walls: [] }
  };
  function sample(dt, consume = false, ai = -1) {
    board.operations.length = 0;
    renderer.draw(state, ai, dt, consume);
    return board.operations.slice();
  }
  return { state, sample, isHitPending: renderer.isHitPending };
}

const stamps = operations => operations.filter(([method]) => method === 'drawImage').length - 1;
const fills = operations => operations.filter(([method]) => method === 'fill').map(([, style]) => style);

const { sample, state } = createScene();
const initial = sample(16, true);
assert(stamps(initial) > 5, 'First hit frame shows overlapping smoke lobes.');
assert(fills(initial).includes('#5f8d42'), 'Armor fragments retain the destroyed green tank paint.');
assert(fills(initial).includes('#fff0c9'), 'A small hit glint appears on initial contact.');

const mid = sample(660);
assert(stamps(mid) > stamps(initial), 'Later frames add smoke trails as the fragments travel.');
assert(!fills(mid).includes('#fff0c9'), 'The glint does not linger.');
assert.deepEqual(sample(0), sample(0), 'Drawing while paused does not move the particles.');

const late = sample(1840);
assert(stamps(late) > 0 && stamps(late) < stamps(mid), 'Thin residue remains after the central cloud has cleared.');
assert(!fills(late).includes('#5f8d42'), 'Debris disappears before the last smoke.');
assert.equal(stamps(sample(1550)), 0, 'The lingering effect ends even if the previous hit event is still in state.');

assert(fills(sample(16, true, 1)).includes('#575a5d'), 'AI debris uses the dark tank paint.');
state.maze = {...state.maze};
assert.equal(stamps(sample(0)), 0, 'A new maze discards the preceding round effects.');

const gear = createScene();
gear.state.events = [];
gear.state.pickups = [{kind: 'laser', x: 117, y: 117, age: 40}];
const appearing = gear.sample(16);
assert(fills(appearing).includes('#bec1ba'), 'Visible supply icon has a light metal face.');
assert(appearing.some(([method, size]) => method === 'scale' && size > .32 && size < .72), 'The crate begins small.');
gear.state.pickups[0].age = 730;
const settled = gear.sample(16);
const translations = operations => operations.filter(([method]) => method === 'translate');
assert.deepEqual(translations(appearing), translations(settled), 'Appearance never moves the icon away from the pickup coordinates.');
assert(translations(settled).some(([, x, y]) => x === 117 && y === 117), 'The crate settles at the engine position.');
assert.deepEqual(gear.sample(0), gear.sample(0), 'Resizing or redrawing a paused scene leaves the crate fixed.');

gear.state.tanks[0].alive = true;
gear.state.pickups = [];
gear.state.events = [{type: 'pickup', kind: 'laser', owner: 0, x: 117, y: 117}];
const pickupFrame = gear.sample(16, true);
assert(!fills(pickupFrame).includes('#bec1ba'), 'The engine collection frame removes the icon.');
const dustPoints = operations => operations.flatMap(([method, color], index) =>
  method === 'fill' && color === '#888b7959' ? [operations[index - 1].slice(1, 3)] : []);
const points = dustPoints(pickupFrame);
assert.equal(points.length, 4);
assert(points.every(([x, y]) => Math.hypot(x - 117, y - 117) <= 5.01), 'The dust starts around the fixed pickup spot.');
assert(pickupFrame.findIndex(([method, color]) => method === 'fill' && color === '#888b7959') <
  pickupFrame.findIndex(([method, color]) => method === 'fill' && color === '#242827'), 'Dust is drawn underneath the hull.');
gear.state.tanks[0].x = 200;
gear.state.tanks[0].y = 142;
gear.state.tanks[0].angle = Math.PI / 2;
assert.deepEqual(dustPoints(gear.sample(0)), points, 'Moving and turning the collector never pulls the pickup effect away.');
const fading = dustPoints(gear.sample(80));
assert.equal(fading.length, 4);
assert(fading.every(([x, y]) => Math.hypot(x - 117, y - 117) < 14), 'The dust spreads locally and fades.');
assert.equal(dustPoints(gear.sample(75)).length, 0);
gear.state.tanks[0].alive = false;
gear.state.maze = {...gear.state.maze, walls: [{x1: 153, y1: 0, x2: 153, y2: 234}]};
gear.state.events = [{type: 'blast', kind: 'bomb', x: 113, y: 102, traceRays: [
  {kind: 'shard', owner: 0, x: 113, y: 102, vx: 600, vy: 0}
]}];
assert(stamps(gear.sample(16, true)) >= 8, 'Bomb has several smoke lobes at the actual blast center.');
assert(stamps(gear.sample(720)) > 8, 'Smoke and fragment trails remain visible after fragments are gone.');
const soot = gear.sample(550).filter(([method]) => method === 'drawImage').slice(1);
assert.equal(soot.length, 4, 'Only the fragment trail should remain after the main cloud fades.');
assert(soot.every(([, , x, , width]) => x + width / 2 < 153), 'Trail stamps stop on the blast side of the wall.');
assert.equal(stamps(gear.sample(580)), 0);

gear.state.events = [{type: 'laser', owner: 0, x: 96, y: 111, segments: [
  {x1: 96, y1: 111, x2: 196, y2: 111, distance: 100, wallHit: true},
  {x1: 196, y1: 111, x2: 196, y2: 191, distance: 80}
]}];
assert(!gear.sample(16, true).some(([method, x]) => method === 'lineTo' && x === 196), 'First frame has not reached the corner.');
assert(gear.sample(90).some(([method, x, y]) => method === 'lineTo' && x === 196 && y > 111), 'Pulse travels through the reflected segment.');
assert(!gear.sample(126).some(([method, x]) => method === 'lineTo' && x === 196), 'The trailing laser leaves the target before the effect expires.');

let impactSounds = 0;
const laserHit = createScene(() => impactSounds++);
Object.assign(laserHit.state.events[0], {
  source: 'laser', impactX: 110, impactY: 111, weapon: {kind: 'mine', charges: 2}
});
laserHit.state.events.unshift({type: 'laser', owner: 0, x: 35, y: 39, segments: [
  {x1: 35, y1: 39, x2: 216, y2: 39, distance: 181, wallHit: true},
  {x1: 216, y1: 39, x2: 216, y2: 111, distance: 72, wallHit: true},
  {x1: 216, y1: 111, x2: 110, y2: 111, distance: 106, hitTank: 1}
]});
const fired = laserHit.sample(16, true);
assert(laserHit.isHitPending(1) && fills(fired).includes('#242827'), 'The target hull is visible while the beam travels.');
assert.equal(fills(fired).filter(color => color === '#c8b6d8').length, 2, 'The held gear survives in the frozen impact pose.');
assert.equal(stamps(fired), 0);
assert.equal(impactSounds, 0);
const midFlight = laserHit.sample(81);
assert(!midFlight.some(([method, x, y]) => method === 'lineTo' && x === 110 && y === 111));
assert(laserHit.isHitPending());
assert.deepEqual(laserHit.sample(0), midFlight, 'Pause holds both the pulse and the tank silhouette.');
const arrived = laserHit.sample(24);
assert(arrived.some(([method, x, y]) => method === 'lineTo' && x === 110 && y === 111));
assert(!laserHit.isHitPending() && !fills(arrived).includes('#242827'));
assert(stamps(arrived) > 5, 'The hull disappears and smoke starts on the arrival frame.');
assert.equal(impactSounds, 1);
laserHit.sample(30);
assert.equal(impactSounds, 1);

gear.state.tanks[0].alive = true;
gear.state.mines = [{owner: 0, x: 150, y: 150, age: 850, triggeredBy: null, release: null}];
assert(!fills(gear.sample(250)).includes('#ad5a37'), 'An armed mine is hidden until a tank presses it.');
gear.state.mines[0].triggeredBy = 1;
const pressure = gear.sample(0);
assert(fills(pressure).includes('#ad5a37'));
assert(pressure.findIndex(([method, color]) => method === 'stroke' && color === '#ffe2a6') >
  pressure.findIndex(([method, color]) => method === 'fill' && color === '#242827'), 'The pressed plate stays visible over a hull.');
gear.state.mines[0].release = 65;
const leaving = gear.sample(0);
assert(leaving.some(([method, x, y, radius]) => method === 'arc' && x === 150 && y === 150 && radius === 11));
assert(leaving.some(([method, color]) => method === 'stroke' && color === '#ffc286'));

const bombing = createScene();
bombing.state.phase = 'finished';
bombing.state.maze.walls = [{x1: 153, y1: 0, x2: 153, y2: 234}];
bombing.state.events = [{type: 'blast', kind: 'bomb', x: 113, y: 102, traceRays: [
  {kind: 'shard', owner: 0, x: 113, y: 102, vx: 600, vy: 0}
]}];
assert(fills(bombing.sample(16, true)).includes('#2d2f2b'), 'A round-ending blast still shows fragments.');
const firstScatter = bombing.sample(36);
assert(translations(firstScatter).some(([, x, y]) => Math.abs(x - 134.6) < 1e-6 && y === 102));
assert(!fills(bombing.sample(40)).includes('#2d2f2b'), 'Visual fragments stop at the wall.');

{
  function blockedAt(operations, x, y) {
    return operations.some(([method, rule], index) => {
      if (method !== 'clip' || rule !== 'evenodd') return false;
      const corners = operations.slice(index - 5, index - 1);
      const edges = corners.map(([, ax, ay], i) => {
        const [, bx, by] = corners[(i + 1) % corners.length];
        return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      });
      return edges.every(side => side >= 0) || edges.every(side => side <= 0);
    });
  }

  const smoke = createScene();
  const vertical = {x1: 153, y1: 40, x2: 153, y2: 120};
  const horizontal = {x1: 90, y1: 120, x2: 153, y2: 120};
  smoke.state.maze.walls = [vertical];
  smoke.state.events = [{type: 'blast', kind: 'bomb', x: 146, y: 113}];
  const nearWall = smoke.sample(16, true);
  assert(stamps(nearWall) > 0, 'A nearby wall still leaves smoke on the blast side.');
  assert(!blockedAt(nearWall, 141, 110));
  assert(blockedAt(nearWall, 168, 113), 'The full smoke brush cannot bleed beyond the wall face.');
  assert(!blockedAt(nearWall, 158, 152), 'An open path around the wall end stays available.');

  smoke.state.maze = {...smoke.state.maze, walls: [vertical, horizontal]};
  const corner = smoke.sample(16, true);
  assert(!blockedAt(corner, 134, 106));
  assert(blockedAt(corner, 146, 139), 'Both connected wall faces block smoke at a corner.');
  assert(blockedAt(corner, 171, 140), 'Overlapping shadows do not reopen the blocked corner.');

  smoke.state.events = [{type: 'hit', source: 'bomb-impact', tank: 1, owner: 0, x: 135, y: 104}];
  const debrisSmoke = smoke.sample(16, true);
  assert(blockedAt(debrisSmoke, 172, 103), 'Smoke from a tank destroyed by the blast respects the same wall.');
}

const before = global.matchMedia;
try {
  global.matchMedia = () => ({ matches: true });
  const reduced = createScene();
  reduced.state.events = laserHit.state.events;
  const hit = reduced.sample(16, true);
  assert(!reduced.isHitPending());
  assert.equal(stamps(hit), 0, 'Reduced motion skips moving smoke stamps.');
  assert(!fills(hit).includes('#5f8d42'), 'Reduced motion skips moving armor fragments.');
  assert(fills(hit).includes('#fff0c9'), 'Reduced motion keeps a short hit indication.');

  const quietSupply = createScene();
  quietSupply.state.events = [];
  quietSupply.state.pickups = [{kind: 'bomb', x: 100, y: 90, age: 0}];
  const first = quietSupply.sample(0);
  quietSupply.state.pickups[0].age = 300;
  assert.deepEqual(quietSupply.sample(0), first, 'The reduced-motion case is static from the start.');
  quietSupply.state.pickups = [];
  quietSupply.state.events = [{type: 'pickup', kind: 'bomb', owner: 1, x: 100, y: 90}];
  const quietPickup = quietSupply.sample(16, true);
  assert(!fills(quietPickup).includes('#bec1ba'));
  assert.equal(dustPoints(quietPickup).length, 0, 'Reduced motion removes the crate without dust.');
  quietSupply.state.events = [{type: 'blast', kind: 'bomb', x: 114, y: 104}];
  const shortBlast = quietSupply.sample(16, true);
  assert.equal(stamps(shortBlast), 0);
  assert(fills(shortBlast).includes('#fff1c4'), 'Reduced motion retains a visible blast marker.');
} finally {
  if (before === undefined) delete global.matchMedia;
  else global.matchMedia = before;
}

console.log('Tank arena renderer passed: burst, color-coded shards, lingering trails, pause, next-map cleanup, metal crate, fixed pickup anchor, wall and corner occlusion for blast smoke, moving laser, mine visibility and reduced motion.');
