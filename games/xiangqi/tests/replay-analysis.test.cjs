'use strict';
const assert=require('node:assert/strict');
const E=require('../js/engine.js'),A=require('../js/ai.js'),R=require('../js/replay-analysis.js');
const apply=(g,from,to)=>{const next=E.applyMove(g,from,to);assert(next);return next;};
const result=(move,score=100,depth=2)=>({move,score,depth,nodes:20,elapsedMs:10});
async function main(){
  let game=apply(E.createGame(),54,45);game=apply(game,27,36);const original=JSON.stringify(game);
  for(let index=0;index<=game.moves.length;index++){const state=R.positionAt(game,index);assert(E.validateGame(state));assert.equal(state.moves.length,index);assert.equal(state.turn,index%2?'black':'red');}
  for(const index of [-1,3,0.5,null])assert.equal(R.positionAt(game,index),null);assert.equal(R.positionAt(null,0),null);
  const calls=[],best={from:82,to:65},actual={from:54,to:45};
  const analyzer=R.create(async(state,options)=>{calls.push({state,options});return result(options.rootMove||best,options.rootMove?-150:100);},2);
  const analysis=await analyzer.analyze(game,0,{difficulty:'medium'});assert.equal(calls.length,2);assert.equal(calls[1].options.maxDepth,2);assert.deepEqual(calls[1].options.rootMove,actual);
  assert.equal(analysis.redScore,100);assert.equal(analysis.comparison.loss,250);assert(analysis.comparison.comparable);assert.equal(analysis.nodes,40);assert.equal(analysis.elapsedMs,20);assert.equal(JSON.stringify(game),original);
  assert.equal((await analyzer.analyze(game,0,{difficulty:'medium'})).cached,true);assert.equal(calls.length,2);
  assert.equal(analyzer.peek(game,0,'hard'),null);await analyzer.analyze(game,0,{difficulty:'hard'});assert.equal(calls.length,4);assert.equal(analyzer.size,2);
  const blackPosition=R.positionAt(game,1),blackMove=E.getLegalMoves(blackPosition.board,'black')[0],blackAnalyzer=R.create(async()=>result(blackMove,70));const black=await blackAnalyzer.analyze(game,1);assert.equal(black.redScore,-70);
  const shallow=R.create(async(_,options)=>result(options.rootMove||best,20,options.rootMove?1:2));const different=await shallow.analyze(game,0);assert.equal(different.comparison.comparable,false);assert.equal(different.comparison.loss,null);assert.equal(shallow.size,0,'未完成可比分析时仍允许下次重新计算');
  let zeroCalls=0;const zero=R.create(async()=>{zeroCalls++;return result(best,50,0);});const incomplete=await zero.analyze(game,0);assert.equal(incomplete.comparison.loss,null);assert.equal(zero.size,0);await zero.analyze(game,0);assert.equal(zeroCalls,2);
  const matched=R.create(async()=>result(actual,12));assert.equal((await matched.analyze(game,0)).comparison.loss,0);
  const controller=new AbortController();let release;const slow=R.create(()=>new Promise(resolve=>{release=resolve;}));const pending=slow.analyze(game,0,{signal:controller.signal});controller.abort();release(result(best));assert.equal((await pending).cancelled,true);assert.equal(slow.size,0);
  const beforeComparison=new AbortController();const cancelled=R.create(async(_,options)=>{if(options.rootMove)beforeComparison.abort();return result(options.rootMove||best);});assert.equal((await cancelled.analyze(game,0,{signal:beforeComparison.signal})).cancelled,true);assert.equal(cancelled.size,0);
  assert.notEqual(R.positionKey(E.createGame(),'medium'),R.positionKey({...E.createGame(),halfmove:2},'medium'),'无吃子上下文不可共用缓存');
  const sameBoardDifferentHistory={...game,history:game.history.slice().reverse()};assert.notEqual(R.positionKey(game,'medium'),R.positionKey(sameBoardDifferentHistory,'medium'));
  const other=apply(E.createGame(),56,47);assert.equal(analyzer.peek(other,0,'medium'),null,'相同初始盘面但实战下一着不同，比较结果不可共用');
  const resigned={...game,status:'ended',winner:'black',reason:'resignation',resignedBy:'red'};assert(E.validateGame(resigned));assert.equal(R.positionAt(resigned,2).status,'playing');
  analyzer.clear();assert.equal(analyzer.size,0);
  // 使用真实搜索验证指定根着法在主线程兼容路径中保持合法，并达到与比较基线相同深度。
  const state=E.createGame(),move=E.getLegalMoves(state.board,state.turn)[0];const restricted=await A.chooseMove(state,{difficulty:'easy',maxDepth:1,timeLimitMs:500,nodeLimit:20000,rootMove:move,useWorker:false});assert.deepEqual(restricted.move,{from:move.from,to:move.to});assert.equal(restricted.depth,1);
  const invalid=await A.chooseMove(state,{rootMove:{from:0,to:89},useWorker:false});assert.equal(invalid.error,true);assert.equal(invalid.move,null);
  console.log('象棋复盘分析：历史还原、合法建议、同深度比较、红方视角、LRU/规则上下文缓存、取消和真实受限根搜索通过。');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
