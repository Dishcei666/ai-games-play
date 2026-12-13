'use strict';
const assert = require('node:assert/strict');
const corpus = require('../benchmarks/paired-policies-19-20261119.json');
const {replay} = require('../benchmarks/paired-policy-audit.cjs');
const AI = require('../ai.js');

(async()=>{
  assert.equal(new Set(corpus.games.map(s=>s.seed)).size,12);
  for(const source of corpus.games){
    const game=replay(source);
    assert.equal(game.gameOver,true);
    assert.equal(game.winner,source.winner);
    assert.equal(replay(source,source.probePly).gameOver,false);
  }
  let shortcuts=0;
  for(const source of corpus.games.slice(0,4)){
    const game=replay(source,8);
    const options={grid:game.grid,piece:game.turn,rule:game.rule,difficulty:'casual',maxDepth:3,useBook:false,diagnostics:true};
    const reference=await AI.createEngine().search({...options,forcingOptions:{forcedReplies:false}});
    const fast=await AI.createEngine().search(options);
    assert.equal(fast.depth,reference.depth);
    assert.equal(fast.score,reference.score);
    assert.deepEqual([fast.move.r,fast.move.c],[reference.move.r,reference.move.c]);
    assert.equal(fast.searchNodes,reference.searchNodes);
    shortcuts+=fast.forcedReplySkips;
  }
  assert(shortcuts>0);
  console.log('12 complete 19x19 sources replayed; unique-block ordering matched full ordering on both rules; '+shortcuts+' rankings skipped.');
})().catch(error=>{console.error(error);process.exitCode=1;});
