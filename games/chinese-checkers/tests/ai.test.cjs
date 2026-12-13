'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),E=require('../js/engine.js'),AI=require('../js/ai.js');
function fixedClockAI(){
  const source=fs.readFileSync(path.join(__dirname,'../js/ai.js'),'utf8'),module={exports:{}};
  vm.compileFunction(source,['module','exports','require','performance','setTimeout','globalThis'],{filename:'checkers-ai-fixed-clock.js'})(module,module.exports,id=>{assert.equal(id,'./engine.js');return E;},{now:()=>0},resolve=>{resolve();return 0;},{});
  return module.exports;
}
(async()=>{
  const game=E.createGame(),before=JSON.stringify(game),rows=[];
  for(const difficulty of['easy','medium','hard','master']){const progress=[],result=await AI.search({game,difficulty,onProgress:r=>progress.push(r)});assert(result);assert(E.validatePath(game.board,game.turn,result.move.path));assert.equal(JSON.stringify(game),before);assert.equal(result.targetDepth,AI.LEVELS[difficulty].depth);assert.equal(result.budgetMs,AI.LEVELS[difficulty].ms);assert(result.elapsedMs<AI.LEVELS[difficulty].ms+200);rows.push({difficulty,depth:result.depth,nodes:result.nodes,elapsed:result.elapsedMs});}
  const quick=await AI.search({game,difficulty:'hard',budgetMs:0});assert.equal(quick.depth,0);assert(E.validatePath(game.board,1,quick.move.path));
  await assert.rejects(()=>AI.search({game,difficulty:'hard',cancelled:()=>true}),{name:'AbortError'});
  let cancel=false;const running=AI.search({game,difficulty:'hard',budgetMs:1000,maxDepth:5,cancelled:()=>cancel});setTimeout(()=>{cancel=true;},0);await assert.rejects(()=>running,{name:'AbortError'});
  const placed=E.goal(1),board=new Array(121).fill(0);for(const p of placed)board[p]=1;assert.equal(AI.assignment(board,1),0);assert(AI.assignment(game.board,1)>0);
  {
    const board=new Array(121).fill(0),target=E.at(2,-5),from=E.at(2,-4),camp=E.goal(1);
    for(const hole of camp)board[hole]=1;
    board[camp[0]]=2;board[target]=0;board[from]=1;board[E.at(0,0)]=1;
    for(const hole of E.home(1).slice(0,9))board[hole]=2;
    const position={...game,board};
    const fallback=await fixedClockAI().search({game:position,difficulty:'easy',budgetMs:0});
    assert.equal(E.play(position,fallback.move).reason,'anti-block','Zero-budget candidate ordering preserves a proven win');
    const winner=await fixedClockAI().search({game:position,difficulty:'master'});
    assert.equal(winner.depth,1);assert(winner.score>99000);assert.equal(E.play(position,winner.move).winner,1);
    const legacy={...position,ruleVersion:E.LEGACY_RULE_VERSION};
    const oldSearch=await fixedClockAI().search({game:legacy,difficulty:'easy'});
    assert(Math.abs(oldSearch.score)<99000,'Legacy search must not count a mixed goal camp as a win');
    assert(E.validatePath(legacy.board,legacy.turn,oldSearch.move.path,legacy.ruleVersion));
  }
  {
    const board=new Array(121).fill(0),camp=E.goal(1),target=E.at(2,-5),from=E.at(2,-4);
    for(const hole of camp)board[hole]=2;
    board[camp[0]]=1;board[target]=0;board[from]=2;board[E.at(0,0)]=2;
    for(const hole of E.home(1).slice(0,9))board[hole]=1;
    const position={...E.createGame({first:2}),board};
    assert.equal(E.play(position,{from,to:target,path:[from,target]}).winner,1);
    for(const budgetMs of [0,80]){
      const safe=await fixedClockAI().search({game:position,difficulty:'easy',budgetMs});
      const played=E.play(position,safe.move);
      assert(played);assert.notEqual(played.winner,1,'AI should avoid returning a marble that gives the opponent an immediate win');
    }
  }
  let current=game;for(let i=0;i<22&&current.status==='playing';i++){const result=await AI.search({game:current,difficulty:i%2?'medium':'hard',budgetMs:35});assert(result);assert(E.validatePath(current.board,current.turn,result.move.path));current=E.play(current,result.move);assert(current);}
  // Compare complete fixed-depth trees under a deterministic clock. The
  // uncached search remains an independent alpha-beta reference: transposition
  // upper/lower bounds must never be reused as exact position values.
  let fixture=game,cacheSavings=0;
  for(let sample=0;sample<4;sample++){
    for(const flip of[false,true]){
      const board=flip?new Array(121).fill(0):fixture.board.slice();if(flip)for(const n of E.nodes)board[E.at(-n.q,-n.r)]=fixture.board[n.id]?E.other(fixture.board[n.id]):0;
      const position={...fixture,board,turn:flip?E.other(fixture.turn):fixture.turn},beforePosition=JSON.stringify(position),results=[];
      for(const useCache of[true,false])results.push(await fixedClockAI().search({game:position,difficulty:'hard',maxDepth:4,useCache}));
      assert.equal(results[0].depth,4);assert.equal(results[1].depth,4,'Both comparisons must complete the requested depth');
      assert.equal(results[0].score,results[1].score,'Cache must preserve the uncached minimax score');assert.deepEqual(results[0].move,results[1].move,'Cache must preserve the uncached chosen path');assert.equal(JSON.stringify(position),beforePosition);
      assert(E.validatePath(position.board,position.turn,results[0].move.path));assert(results[0].nodes<=results[1].nodes);cacheSavings+=results[1].nodes-results[0].nodes;
    }
    for(let ply=0;ply<4;ply++){const moves=E.legalMoves(fixture.board,fixture.turn);fixture=E.play(fixture,moves[(sample*13+ply*7)%moves.length]);}
  }
  assert(cacheSavings>0,'At least one reference position must exercise a real cache hit');
  console.log('Chinese checkers AI passed: four policies, versioned anti-block outcomes, legal play, budgets and cancellation, and eight depth-four cached/uncached comparisons.',rows);
})().catch(error=>{console.error(error);process.exitCode=1;});
