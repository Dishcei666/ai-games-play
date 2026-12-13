'use strict';

const assert = require('node:assert/strict');
const { createContext } = require('./ai-fixture.cjs');
const { cases, profiles, qualifyRules } = require('../benchmarks/flag-safety-qualification-20261112.cjs');
const { key } = require('../benchmarks/flag-horizon-8102.cjs');

const context = createContext();
context.Date = { now: () => 0 };
const ai = context.JunqiAI;

for (const spec of cases) {
  const { game, safe, legal } = qualifyRules(context, spec);
  for (const [profile, options] of Object.entries(profiles)) {
    const before = JSON.stringify(game), request = ai.createRequest(game, spec.turn, false);
    const { move, metrics } = ai.decide(request, options);
    const label = `${spec.id} ${profile}`;
    assert(legal.includes(key(move)), label);
    assert.equal(metrics.beliefComplete, true, label);
    assert.equal(metrics.beliefUniqueSamples, 2, label);
    assert.equal(metrics.flagSafety.status, safe.length ? 'applied' : 'no-filter', label);
    assert.equal(metrics.flagSafety.safe, safe.length, label);
    assert(metrics.nodes <= options.nodeLimit, label);
    assert.equal(metrics.publicInformationOnly, true, label);
    if (safe.length) assert(safe.includes(key(move)), label);
    assert.equal(JSON.stringify(game), before, label);
  }
}

// Hidden flag/mine swap leaves the public observation, chosen move and guard
// diagnostics unchanged even though it changes which counterattack can win.
const ambiguous = qualifyRules(context, cases.find(spec => spec.safeUnion)).game;
const swapped = structuredClone(ambiguous);
const [flag, mine] = swapped.pieces.filter(piece => piece.alive && !piece.revealed);
[flag.position, mine.position] = [mine.position, flag.position];
const request = game => ai.createRequest(game, 'red', false);
assert.equal(JSON.stringify(request(ambiguous)), JSON.stringify(request(swapped)));
assert.equal(JSON.stringify(ai.decide(request(ambiguous), profiles.fallback)), JSON.stringify(ai.decide(request(swapped), profiles.fallback)));

console.log('Junqi flag-safety qualification: independent world and reply enumeration, camp defense, railway counterattack, unavoidable and ambiguous flag losses, both play budgets, hidden swap.');
