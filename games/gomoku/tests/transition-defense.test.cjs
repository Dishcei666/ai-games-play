'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js');
const AI = require('../ai.js');
const {games} = require('../benchmarks/paired-policies-19-20261119.json');
const {replay} = require('../benchmarks/paired-policy-audit.cjs');
const {selectProbes, examine} = require('../benchmarks/transition-audit.cjs');
const {diagnose, checkEveryDefense} = require('../benchmarks/transition-lines.cjs');
const {proveRoot} = require('../benchmarks/forcing-20261102.cjs');
const {verifyImmutable} = require('../benchmarks/deep-forcing-20261103.cjs');

function fixture(seed, ply) {
  const source=games.find(g=>g.seed===seed);
  assert.equal(source.split,'development');
  return replay(source,ply);
}

async function select(game) {
  const decision=await AI.createEngine().search({grid:game.grid,piece:game.turn,rule:game.rule,
    difficulty:'standard',budgetMs:15000,maxDepth:3});
  assert(E.isLegalMove(game.grid,decision.move.r,decision.move.c,game.turn,game.rule));
  return {r:decision.move.r,c:decision.move.c};
}

(async()=>{
  for(const source of games.filter(g=>g.split==='development')){
    const probes=selectProbes(source);
    assert.equal(probes.length,3);
    assert.equal(new Set(probes.map(p=>p.ply)).size,3);
    assert(probes.every(p=>p.ply!==source.probePly));
  }
  assert.throws(()=>selectProbes(games.find(g=>g.split==='holdout')));

  // Compare actual continuations: another legal move may defend just as well.
  const seed=2026111900,ply=25,game=fixture(seed,ply),move=await select(game);
  const recorded={r:9,c:11},actual=examine(game,move),original=examine(game,recorded);
  assert.equal(actual.status,'refuted');
  assert.equal(original.status,'proved');
  const classified=diagnose({seed,probe:{ply},move,recorded,actual,original});
  assert.equal(classified.originalChange,'different-proved-root');

  // Straight extension in the ledger permits two quiet fork starters.
  // Verify each certificate against all legal defenses on the actual board.
  const quiet=fixture(2026111902,49);
  const straight=E.play(quiet,12,8);
  const alternative=await select(quiet);
  const after=E.play(quiet,alternative.r,alternative.c);
  for(const p of [{r:6,c:6},{r:6,c:11}]){
    const attack=proveRoot(straight.grid,straight.turn,p,straight.rule);
    assert.equal(attack.status,'proved');
    assert(verifyImmutable(straight,straight.turn,attack.proof,{maxNodes:1000000}));
    assert.equal(proveRoot(after.grid,after.turn,p,after.rule).status,'refuted');
  }

  // Every legal reply from these two boards loses to a verified forcing line.
  for(const [id,turns,legal] of [[2026111902,145,216],[2026111904,25,336]]){
    const audit=checkEveryDefense(fixture(id,turns));
    assert.equal(audit.allLose,true);
    assert.equal(audit.statuses.proved,legal);
  }
  console.log('24 development probes; switched counterattack, quiet cross-forks and 552 individually verified losing defenses passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
