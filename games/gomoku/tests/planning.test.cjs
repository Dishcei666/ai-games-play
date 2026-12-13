'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),AI=require('../ai.js');
const {cases,openings,makeGame,winningMoves,proveQuietFork,createsFork}=require('../benchmarks/suite.cjs');
const fixture=id=>cases.find(item=>item.id===id).createGame();
(async()=>{
  for(const item of cases.filter(item=>/quiet/.test(item.id))){
    const game=item.createGame(),attacker=item.category==='planning'?1:2,before=JSON.stringify(game);
    assert.equal(game.turn,1);assert(!game.gameOver);
    assert.equal(winningMoves(game.grid,1).length,0);assert.equal(winningMoves(game.grid,2).length,0);
    assert(proveQuietFork(game.grid,attacker,{r:9,c:9}),item.id+' must actually contain the independently proved quiet plan');
    assert.equal(JSON.stringify(game),before,'The full-defense oracle must not mutate a fixture');
  }
  const counter=makeGame(19,[[9,7],[9,10],[7,9],[10,9]],[[0,1],[0,2],[0,3]]);
  assert(!proveQuietFork(counter.grid,1,{r:9,c:9}),'A defender can build its own open four; enumerating only nominal blocks would give a false proof');
  const single=makeGame(19,[[9,7],[9,10]],[]);
  assert(!proveQuietFork(single.grid,1,{r:9,c:9}),'One broken three can be defended and is not a win-in-three certificate');
  const core=fixture('quiet-broken-three-plan');
  assert(!proveQuietFork(core.grid,1,{r:8,c:8}),'A plausible contiguous three is not equivalent to two independent quiet threats');
  for(let symmetry=0;symmetry<8;symmetry++){
    const transform=([r,c])=>{if(symmetry>=4)c=18-c;for(let i=0;i<symmetry%4;i++)[r,c]=[c,18-r];return[r,c];};
    const shape=[[9,7],[9,10],[7,9],[10,9]].map(transform),game=makeGame(19,shape,[]);
    const result=await AI.createEngine().search({grid:game.grid,piece:1,difficulty:'sharp',budgetMs:450,useBook:false});
    assert(result&&result.move);assert(proveQuietFork(game.grid,1,result.move)||createsFork(game,result),'Planning should work for all eight board symmetries');
    if(result.forcedLine)assert(AI.verifyForcedLine(game.grid,1,result.forcedLine));
  }
  for(const item of openings){
    const game=item.createGame();assert.equal(game.size,19);assert(!game.gameOver);assert(game.history.length>=40);
    assert.deepEqual(E.replay(19,game.history).grid,game.grid,'Paired openings must be genuine legal alternating histories');
    assert.equal(winningMoves(game.grid,1).length,0);assert.equal(winningMoves(game.grid,2).length,0);
  }
  const engine=AI.createEngine(),game=fixture('complex-19-quiet-plan'),before=JSON.stringify(game),options={grid:game.grid,piece:1,difficulty:'sharp',budgetMs:2000,maxDepth:3,useBook:false};
  const first=await engine.search({...options,useCache:false}),cached=await engine.search(options),again=await engine.search(options);
  const proved=result=>Boolean(result.forcedLine&&AI.verifyForcedLine(game.grid,1,result.forcedLine));
  assert([first,cached,again].every(proved),'Full-board threat generation must still finish this quiet proof within the existing two-second budget');
  for(const result of [first,cached,again])assert(proved(result)||result.depth>=1&&result.depth<=3,'An independently verified forcing certificate or a completed search iteration is required');
  if([first,cached,again].every(result=>!result.forcedLine)){assert.equal(first.depth,3);assert.equal(cached.depth,3);assert.equal(first.score,cached.score);assert.equal(cached.score,again.score);}
  else assert([first,cached,again].every(proved),'A tactical early return must carry a valid all-defender proof with and without the transposition table');
  for(const result of [first,cached,again])assert(proveQuietFork(game.grid,1,result.move),'Incremental speculative windows and rollback must retain the proved plan with or without cache');
  assert.equal(JSON.stringify(game),before);
  console.log('Gomoku planning passed: real quiet threats, every defender reply including counterplay, eight symmetries, legal 19x19 openings and cached/uncached rollback parity.');
})().catch(error=>{console.error(error);process.exitCode=1;});
