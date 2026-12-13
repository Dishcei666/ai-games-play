'use strict';

const assert = require('node:assert/strict');
const { createContext } = require('./ai-fixture.cjs');
const { load, key, createFlagOracle, publicWorlds } = require('../benchmarks/flag-horizon-8102.cjs');

const context = createContext();
// The rule and node assertions must not depend on a busy test runner's clock.
// The paired benchmark separately checks real Worker and file-fallback time.
context.Date = { now: () => 0 };
const { JunqiAI: ai, JunqiRules: rules, JunqiConfig: config } = context;
const oracle = createFlagOracle(context);
const positions = new Map(load(context).positions.map(probe => [probe.id, probe]));
const winningRace = 'r06c02>r11c02';
const worker = { timeLimitMs: 900, maxDepth: 3, beliefSamples: 4, nodeLimit: 120000 };
const file = { timeLimitMs: 120, maxDepth: 2, beliefSamples: 2, nodeLimit: 3000 };

function request(id) {
  const probe = positions.get(id);
  return ai.createRequest(probe.state, probe.state.turn, false);
}

function assertLegal(id, move) {
  const { state } = positions.get(id);
  assert(rules.moves(state, state.turn).some(candidate => key(candidate) === key(move)));
}

const publicRequest = request('blue-128');
const alternatives = publicWorlds(context, publicRequest.state);
assert.equal(alternatives.length, 2);
for (const world of alternatives) {
  const audit = oracle.audit(world);
  assert.deepEqual(audit.safe, [winningRace]);
  assert.equal(audit.failures.get('r02c02>r03c02'), 'r02c01>r01c01');
  assert(audit.failures.has('r06c02>r11c01'));
  const next = { ...world, pieces: world.pieces.map(piece => ({ ...piece })), captures: { red: [], blue: [] } };
  const play = (side, fromTo) => {
    const move = rules.moves(next, side).find(candidate => key(candidate) === fromTo);
    assert(move);
    rules.apply(next, move);
  };
  play('blue', winningRace);
  play('red', 'r02c01>r01c01');
  play('blue', 'r11c02>r12c02');
  assert.equal(next.result?.winner, 'blue', 'Winning the flag race is a valid defense');
}

for (const options of [worker, { ...worker, maxDepth: 2 }, file]) {
  const input = request('blue-128'), before = JSON.stringify(input.state.pieces);
  const result = ai.decide(input, options);
  assertLegal('blue-128', result.move);
  assert.equal(key(result.move), winningRace);
  assert.equal(result.metrics.flagSafety.status, 'applied');
  assert.equal(result.metrics.flagSafety.safe, 1);
  assert.equal(result.metrics.flagSafety.forcedLosses, 56);
  assert.equal(result.metrics.beliefComplete, true);
  assert.equal(result.metrics.beliefSamples, 2);
  assert(result.metrics.nodes <= options.nodeLimit);
  assert.equal(JSON.stringify(input.state.pieces), before);
}

const tooFewNodes = ai.decide(request('blue-128'), { ...file, nodeLimit: 100 });
assertLegal('blue-128', tooFewNodes.move);
assert.equal(tooFewNodes.metrics.flagSafety.status, 'budget');
assert(tooFewNodes.metrics.nodes <= 100);

const lost = ai.decide(request('blue-130'), file);
assertLegal('blue-130', lost.move);
assert.equal(lost.metrics.flagSafety.status, 'no-filter');
assert.equal(lost.metrics.flagSafety.safe, 0);

const nearDraw = request('blue-128');
nearDraw.state.noCapturePlies = config.drawNoCapturePlies - 3;
const draw = ai.decide(nearDraw, file);
assertLegal('blue-128', draw.move);
assert.equal(draw.metrics.flagSafety, undefined, 'The normal engine must handle possible quiet-move draws');

const large = ai.decide(request('red-167'), file);
assertLegal('red-167', large.move);
assert.equal(large.metrics.beliefComplete, false);
assert.equal(large.metrics.flagSafety, undefined);

console.log('Junqi flag horizon passed: independent replay, both public worlds, winning race, Worker/fallback, forced position, quiet draw, and node-limit rollback.');
