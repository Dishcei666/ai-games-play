'use strict';

const E = require('../js/engine.js');
const {seededOpening, safetyEnvelope} = require('./suite.cjs');

// Selected by the rules-only material envelope before comparing any AI result.
// Each position has exactly one move within 100 points of the best short-term
// material floor. This measures avoidance of immediate tactical losses.
const cases = [[112, 29], [1091, 47], [1897, 56], [2819, 60]].map(([seed, plies]) => ({
  id: `material-defense-${seed}`,
  createGame: () => seededOpening(seed, plies),
  accept(game, decision) {
    if (!decision.move || !E.applyMove(game, decision.move.from, decision.move.to)) return false;
    const {best, scores} = safetyEnvelope(game);
    return scores.get(`${decision.move.from}:${decision.move.to}`) >= best - 100;
  }
}));

module.exports = {cases};
