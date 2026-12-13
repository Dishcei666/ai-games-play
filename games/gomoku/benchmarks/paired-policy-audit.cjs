'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js');
const AI = require('../ai.js');
const corpus = require('./paired-policies-19-20261119.json');
const { solveDepth } = require('./depth-oracle.cjs');

function replay(source, count = source.moves.length) {
  const history = source.moves.slice(0, count).map((index, i) => ({
    r: Math.floor(index / corpus.size), c: index % corpus.size, piece: i % 2 + 1
  }));
  return E.replay(corpus.size, history, source.rule);
}

async function measure(source, budgetMs) {
  const game = replay(source, source.probePly);
  const result = await AI.createEngine().search({
    grid: game.grid, rule: game.rule, piece: game.turn, difficulty: 'standard', diagnostics: true, budgetMs
  });
  const {r,c} = result.move;
  const next = E.play(game,r,c);
  assert(next);
  const options = {rule: game.rule, model: 'vcf', maxDepth: 4, maxNodes: 100000, timeMs: 1500};
  const counter = next.gameOver ? {status:'terminal',reason:'game-over'} : solveDepth(next.grid,next.turn,options);
  return {seed:source.seed, rule:game.rule, ply:source.probePly, piece:game.turn, budgetMs, move:[r,c],
    rank:result.rootRanks.find(m=>m.r===r&&m.c===c)?.rank ?? null,
    depth:result.depth, nodes:result.nodes, elapsed:result.elapsed, reason:result.stopReason,
    forcedReplySkips:result.forcedReplySkips, defense:result.defenseSearch, counter};
}

async function main() {
  const budgetMs = Number(process.argv[2] ?? 15000);
  if (!Number.isInteger(budgetMs) || budgetMs<1 || budgetMs>15000) throw Error('Expected a budget of 1–15000 ms');
  for (const source of corpus.games.filter(source=>source.split==='development')) {
    console.log(JSON.stringify(await measure(source,budgetMs)));
  }
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={replay,measure};
