'use strict';

const assert = require('node:assert/strict');
const AI = require('../ai.js');
const E = require('../engine.js');
const {replay} = require('./paired-policy-audit.cjs');
const {examine} = require('./transition-audit.cjs');
const {examineCrosses} = require('./transition-lines.cjs');
const {games} = require('./midgame-sources-19-20261202.json');

async function main() {
  const [split = 'development', rawBudget = '15000'] = process.argv.slice(2);
  if (!['development', 'holdout'].includes(split)) throw Error('Expected development or holdout');
  const budgetMs = Number(rawBudget);
  if (!Number.isInteger(budgetMs) || budgetMs < 1 || budgetMs > 15000) throw Error('Expected 1–15000 ms');

  for (const source of games) {
    const final = replay(source);
    assert(final.gameOver && final.winner === source.winner, 'Invalid completed source game ' + source.seed);
  }
  for (const source of games.filter(game => game.split === split)) {
    const game = replay(source, source.ply);
    const decision = await AI.createEngine().search({
      grid: game.grid, piece: game.turn, rule: game.rule, difficulty: 'standard', budgetMs, diagnostics: true
    });
    const {r, c} = decision.move;
    const next = E.play(game, r, c);
    assert(next, 'Illegal AI move for seed ' + source.seed);
    const counter = examine(game, decision.move);
    const crosses = examineCrosses(next);
    const proofs = decision.forcingStages.filter(stage => stage.verification).map(stage => ({
      stage: stage.stage, ...stage.verification, elapsedMs: Math.round(stage.verificationMs * 100) / 100
    }));
    console.log(JSON.stringify({
      seed: source.seed, split, rule: source.rule, ply: source.ply, probe: source.probe, piece: game.turn,
      budgetMs, move: [r, c], depth: decision.depth, nodes: decision.nodes, elapsed: decision.elapsed,
      stopReason: decision.stopReason, counter, crosses, proofs
    }));
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
