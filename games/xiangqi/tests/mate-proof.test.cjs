'use strict';
const assert=require('node:assert/strict');
const E=require('../js/engine.js'),A=require('../js/ai.js');
const {cases}=require('../benchmarks/suite.cjs');
const holdout=require('../benchmarks/holdout.cjs');
const {cases:terminalPriority}=require('../benchmarks/terminal-priority.cjs');
const {verifyMateProof}=require('../benchmarks/mate-oracle.cjs');
const clone=value=>JSON.parse(JSON.stringify(value));
(async()=>{
  let checked=0;
  for(const side of ['red','black']){
    const puzzle=cases.find(item=>item.id==='mate-seven-plies-'+side).createGame(),before=JSON.stringify(puzzle);
    const result=await A.search(puzzle,{difficulty:'hard',timeLimitMs:1100,cooperative:false});
    assert.equal(JSON.stringify(puzzle),before);assert.equal(result.forcedWin,true);assert.equal(result.matePlies,7);assert.equal(result.depth,0,'proof plies are not ordinary completed search depth');
    assert.equal(verifyMateProof(puzzle,result),true,'all legal defences and actual rule terminals must validate');checked++;
    const fake=clone(result);fake.matePlies=5;assert.equal(verifyMateProof(puzzle,fake),false);
    const broken=clone(result);broken.mateProof.tree.edges[0].from=0;assert.equal(verifyMateProof(puzzle,broken),false);
    const missing=clone(result);let defender;
    (function find(node){if(defender)return;if(node.side!==side&&node.edges?.length>1){defender=node;return;}for(const edge of node.edges||[])find(edge.next);})(missing.mateProof.tree);
    assert(defender,'fixture contains a genuine defender choice');defender.edges.pop();assert.equal(verifyMateProof(puzzle,missing),false,'a missing legal defence invalidates a proof');
    const ordinary=await A.search(puzzle,{difficulty:'hard',timeLimitMs:30,forcingSearch:false,cooperative:false});assert(!ordinary.forcedWin,'proof subsystem can be disabled for diagnosis');
    const restricted=await A.search(puzzle,{difficulty:'hard',timeLimitMs:60,rootMove:result.move,cooperative:false});assert(!restricted.forcedWin,'restricted replay comparison is still the ordinary search');
    const nearlyDrawn={...clone(puzzle),halfmove:119};
    const boundary=await A.search(nearlyDrawn,{difficulty:'hard',timeLimitMs:200,cooperative:false});assert(!boundary.forcedWin,'quiet forcing lines must obey the actual 120-ply no-capture rule');
  }
  for(const item of holdout.cases){
    const game=item.createGame();assert(E.validateGame(game),item.id+' physically valid');
    const result=await A.search(game,{difficulty:'hard',timeLimitMs:1100,cooperative:false});
    assert(item.accept(game,result),item.id+' actual mate oracle');
    if(result.forcedWin)assert(verifyMateProof(game,result),item.id+' complete certificate');checked++;
  }
  for(const item of terminalPriority){
    const game=item.createGame(), before=JSON.stringify(game);
    assert(E.validateGame(game),item.id+' physically valid');
    const wins=E.getLegalMoves(game.board,game.turn).filter(move=>{
      const next=E.applyMove(game,move.from,move.to);
      return next.status==='ended'&&next.winner===game.turn;
    });
    assert.deepEqual(wins.map(({from,to})=>({from,to})),[item.move]);
    assert.equal(E.applyMove(game,item.move.from,item.move.to).reason,'stalemate');
    const result=await A.search(game,{difficulty:'hard',cooperative:false});
    assert.deepEqual(result.move,item.move,item.id+' should end the game immediately');
    assert.equal(result.matePlies,1);
    assert.equal(result.depth,0);
    assert(verifyMateProof(game,result),item.id+' valid one-move certificate');
    assert.equal(JSON.stringify(game),before);
  }
  const terminal=terminalPriority[0].createGame();
  const ordinary=await A.search(terminal,{difficulty:'hard',forcingSearch:false,maxDepth:1,cooperative:false});
  assert.deepEqual(ordinary.move,terminalPriority[0].move);
  assert.equal(ordinary.depth,1,'ordinary comparisons still complete the requested search');
  assert(!ordinary.forcedWin);
  // Enter quiescence without the root's history-based terminal fast path.
  const {board,turn}=terminal;
  const quiet=await A.search({board,turn},{
    difficulty:'hard',rootMove:terminalPriority[0].move,maxDepth:1,cooperative:false,forcingSearch:false
  });
  assert.equal(quiet.depth,1);
  assert.equal(quiet.nodes,1);
  assert.equal(quiet.score,ordinary.score,'A quiet leaf without legal moves still loses');
  const controller=new AbortController(),pending=A.search(cases.find(item=>item.id==='mate-seven-plies-red').createGame(),{difficulty:'hard',signal:controller.signal,timeLimitMs:1100});
  setTimeout(()=>controller.abort(),0);const stopped=await pending;assert(stopped.cancelled);assert(!stopped.forcedWin,'incomplete or cancelled proof is never published');
  console.log('Xiangqi mate proof: '+checked+' core/holdout cases, all-defence rule certificates, forged/missing-edge rejection, no-capture boundary, restricted search and cooperative cancellation passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
