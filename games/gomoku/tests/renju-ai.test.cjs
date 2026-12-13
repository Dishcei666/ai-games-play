'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../engine.js'),AI=require('../ai.js');
const grid=(black=[],white=[],size=15)=>{
  const board=Array.from({length:size},()=>Array(size).fill(0));
  for(const [r,c]of black)board[r][c]=1;
  for(const [r,c]of white)board[r][c]=2;
  return board;
};
(async()=>{
  // In freestyle the gap wins immediately; under Renju it would join six.
  const long=grid([[7,2],[7,3],[7,4],[7,6],[7,7],[10,3]],[[10,4],[10,5],[10,6],[10,7]]);
  const before=JSON.stringify(long),engine=AI.createEngine();
  const free=await engine.search({grid:long,piece:1,difficulty:'sharp',useBook:false,budgetMs:200});
  assert.deepEqual({r:free.move.r,c:free.move.c},{r:7,c:5});
  const forbidden=await engine.search({grid:long,piece:1,rule:'renju',difficulty:'sharp',useBook:false,budgetMs:400,diagnostics:true});
  assert.deepEqual({r:forbidden.move.r,c:forbidden.move.c},{r:10,c:8},'Do not greedily play an illegal overline instead of the unique legal defense');
  assert.equal(forbidden.stopReason,'immediate-defense');
  assert(forbidden.candidateMoves.every(m=>E.isLegalMove(long,m.r,m.c,1,'renju')));
  assert.equal(forbidden.rule,'renju');assert.equal(JSON.stringify(long),before);
  assert(AI.verifyForcedLine(long,1,{move:{r:7,c:5}}),'The six-in-a-row certificate is valid in freestyle');
  assert(!AI.verifyForcedLine(long,1,{move:{r:7,c:5}},{rule:'renju'}),'Certificates must reject a black overline even if its freestyle proof succeeds');

  const forcedLedger=[[6,6],[9,7],[7,6],[9,8],[10,6],[9,9],[11,6],[0,0],[8,6],[9,10]];
  const replay=(points,rule='renju')=>E.replay(19,points.map(([r,c],i)=>({r,c,piece:i%2+1})),rule);
  const twoWins=replay(forcedLedger);
  const oneForbidden=replay([...forcedLedger.slice(0,-2),[9,11],[0,1],...forcedLedger.slice(-2)]);
  for(const [game,reason,whiteWins] of [
    [twoWins,'immediate-loss',[[9,6],[9,11]]],
    [oneForbidden,'forbidden-defense',[[9,6]]]
  ]){
    for(const [r,c] of whiteWins)assert(E.analyzeMove(game.grid,r,c,2,game.rule).winningCells.length);
    assert.equal(E.analyzeMove(game.grid,9,6,1,game.rule).code,'overline');
    const result=await engine.search({grid:game.grid,piece:game.turn,rule:game.rule,budgetMs:0});
    assert.equal(result.source,'TACTIC');
    assert.equal(result.stopReason,reason);
    assert(result.score<0);
    const after=E.play(game,result.move.r,result.move.c);
    assert(after&&!after.gameOver);
    assert(whiteWins.some(([r,c])=>E.play(after,r,c)?.winner===2));
  }
  const classic=replay(forcedLedger,'freestyle');
  const exactFive=replay(forcedLedger.map((move,i)=>i===6?[11,5]:move));
  for(const game of [classic,exactFive]){
    const counterWin=await engine.search({grid:game.grid,piece:1,rule:game.rule,budgetMs:0});
    assert.equal(counterWin.stopReason,'immediate-win');
    assert.equal(E.play(game,counterWin.move.r,counterWin.move.c).winner,1);
  }

  // White may make the identical overline, and a black forbidden point is not
  // an immediate enemy win that White needs to block.
  const whiteLong=grid([],[[7,2],[7,3],[7,4],[7,6],[7,7]]);
  const whiteResult=await AI.createEngine().search({grid:whiteLong,piece:2,rule:'renju',difficulty:'sharp',budgetMs:100,useBook:false});
  assert.deepEqual({r:whiteResult.move.r,c:whiteResult.move.c},{r:7,c:5});
  assert(AI.verifyForcedLine(whiteLong,2,{move:{r:7,c:5}},{rule:'renju'}));
  const decoy=grid([[7,2],[7,3],[7,4],[7,6],[7,7]],[[11,5],[11,6],[11,7]]);
  const counter=await AI.createEngine().search({grid:decoy,piece:2,rule:'renju',difficulty:'sharp',budgetMs:700,useBook:false});
  assert.notDeepEqual({r:counter.move.r,c:counter.move.c},{r:7,c:5},'Ignore an illegal black overline as a tactical defensive emergency');
  assert(counter.forcedLine,'White can make a sound open-four forcing attack');
  assert(AI.verifyForcedLine(decoy,2,counter.forcedLine,{rule:'renju'}));

  // Along row nine the apparent second three can only extend into a long
  // line or a blocked endpoint. Black still has a valid vertical three.
  const falseThreeMoves=[[9,7],[9,5],[9,8],[14,3],[9,12],[15,5],[7,9],[15,12],[8,9],[5,13]];
  const falseThree=E.replay(19,falseThreeMoves.map(([r,c],i)=>({r,c,piece:i%2+1})),'renju');
  const afterThree=E.play(falseThree,9,9);
  assert(afterThree,'A true and a false three may be played together');
  const longLine=afterThree.grid.map(row=>row.slice());
  longLine[9][10]=1;
  assert.equal(E.analyzeMove(longLine,9,11,1,'renju').code,'overline');
  const vertical=afterThree.grid.map(row=>row.slice());
  vertical[10][9]=1;
  assert(E.analyzeMove(vertical,11,9,1,'renju').winningCells.length);

  const rankOptions={grid:falseThree.grid,piece:1,rule:'renju',useBook:false,budgetMs:0,diagnostics:true};
  const beforeRank=await AI.createEngine().search({...rankOptions,forcingOptions:{legalThreeOrdering:false}});
  const afterRank=await AI.createEngine().search(rankOptions);
  assert.deepEqual([beforeRank.move.r,beforeRank.move.c],[9,9]);
  assert.deepEqual([afterRank.move.r,afterRank.move.c],[9,9]);
  assert.equal(afterRank.move.attack,beforeRank.move.attack-6800);
  assert.equal(beforeRank.move.critical,true);
  assert.equal(afterRank.move.critical,false);
  assert.equal(afterRank.protectedCandidates,beforeRank.protectedCandidates-1);

  // A double-four is a genuine freestyle fork, but an illegal Renju root.
  const fork=grid([[7,4],[7,5],[7,6],[4,7],[5,7],[6,7]]),point={r:7,c:7};
  const forkFree=await engine.search({grid:fork,piece:1,difficulty:'sharp',budgetMs:300,useBook:false});
  assert(forkFree.forcedLine);assert(AI.verifyForcedLine(fork,1,forkFree.forcedLine));
  assert(!AI.verifyForcedLine(fork,1,{move:point},{rule:'renju'}));
  const options={grid:fork,piece:1,rule:'renju',difficulty:'casual',budgetMs:1000,maxDepth:1,useBook:false,diagnostics:true};
  const cached=await engine.search(options),uncached=await engine.search({...options,useCache:false});
  assert.equal(cached.depth,1);assert.equal(uncached.depth,1);assert.equal(cached.score,uncached.score,'Freestyle TT entries must not change a Renju search');
  assert(E.isLegalMove(fork,cached.move.r,cached.move.c,1,'renju'));
  assert(cached.candidateMoves.every(m=>E.isLegalMove(fork,m.r,m.c,1,'renju')));
  if(cached.forcedLine)assert(AI.verifyForcedLine(fork,1,cached.forcedLine,{rule:'renju'}));

  // A VM spy independently sees rule queries on future boards and black
  // opponent replies, so a root-only legality filter cannot pass this test.
  let futureQueries=0;const startCount=4;
  const spy=Object.freeze({...E,analyzeMove(board,r,c,p,rule){
    if(board.flat().filter(Boolean).length>startCount)futureQueries++;
    return E.analyzeMove(board,r,c,p,rule);
  }});
  const context={GomokuEngine:spy,performance,setTimeout,clearTimeout};vm.createContext(context);
  for(const name of ['proof','threats','forcing','ai'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../'+name+'.js'),'utf8'),context);
  const quiet=grid([[7,7],[8,5]],[[7,8],[5,8]]);
  const deeper=await context.NovaEngine.createEngine().search({grid:quiet,piece:2,rule:'renju',difficulty:'casual',budgetMs:500,maxDepth:2,useBook:false});
  assert(deeper.move);assert(futureQueries>0,'Black hypothetical continuations must invoke shared legality after root placement');
  const unmodified=JSON.stringify(quiet);let cancelled=false;
  setTimeout(()=>{cancelled=true;},5);
  const aborted=await AI.createEngine().search({grid:quiet,piece:2,rule:'renju',difficulty:'sharp',useBook:false,cancelled:()=>cancelled});
  assert.equal(aborted,null);assert.equal(JSON.stringify(quiet),unmodified);
  const opening=await AI.createEngine().search({grid:grid(),piece:1,rule:'renju',difficulty:'sharp'});
  assert.equal(opening.budgetMs,15000,'AI receives at most fifteen seconds independently of the human 15-second turn clock');
  assert.equal(opening.targetDepth,10);assert.equal(opening.source,'BOOK');
  assert(E.isLegalMove(grid(),opening.move.r,opening.move.c,1,'renju'));
  // This is a replayable position rather than a hand-painted impossible full
  // board: after 80 legal placements Black's only empty point joins eight.
  const ledger=[19,2,54,5,6,16,58,70,46,73,49,78,51,29,74,62,42,25,75,23,72,27,20,34,12,60,43,55,53,63,80,67,7,28,31,26,30,66,79,61,45,59,9,47,44,22,41,0,8,48,18,21,65,11,13,50,10,35,38,68,64,36,71,52,24,14,37,15,33,76,77,56,39,17,69,57,1,32,4,3];
  const moves=ledger.map((index,i)=>({r:Math.floor(index/9),c:index%9,piece:i%2+1}));
  const blocked=E.replay(9,moves,'renju');assert.equal(blocked.turn,1);assert(!blocked.gameOver);
  const noMove=await AI.createEngine().search({grid:blocked.grid,piece:1,rule:'renju',difficulty:'sharp',budgetMs:200});
  assert.equal(noMove.source,'NO_LEGAL_MOVE');assert.equal(noMove.move,null,'Root must ask the game engine to pass, not invent a placement or draw');
  const almost=E.replay(9,moves.slice(0,-1),'renju');
  const endgame=await AI.createEngine().search({grid:almost.grid,piece:2,rule:'renju',difficulty:'sharp',budgetMs:1000,useBook:false});
  assert.equal(endgame.score,0,'A black forced pass followed by White filling the last cell is a draw, not a mate');
  assert.equal(endgame.solved,true);assert.equal(endgame.depth,2,'Pass does not spend the last placement needed by an exhaustive result');
  console.log('Gomoku Renju AI passed: legal candidates and future replies, black/white long lines, unique defense, false enemy threats, rule-separated cache, rule-aware forcing certificates, cancellation and independent fifteen-second sharp budget.');
})().catch(error=>{console.error(error);process.exitCode=1;});
