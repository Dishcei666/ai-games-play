'use strict';
const assert=require('node:assert/strict');
const E=require('../js/engine.js'),A=require('../js/ai.js');
const {cases, position, seededOpening}=require('../benchmarks/suite.cjs');
// 独立慢速几何参考：与优化后的目标格反查算法方向相反，保留王安全语义。
function slowCheck(board,side){
  const target=board.indexOf(side==='red'?'rK':'bK');if(target<0)return true;
  const tr=Math.floor(target/9),tc=target%9;
  for(let from=0;from<90;from++){
    const p=board[from];if(!p||p[0]===(side==='red'?'r':'b'))continue;
    const r=Math.floor(from/9),c=from%9,dr=tr-r,dc=tc-c,ar=Math.abs(dr),ac=Math.abs(dc),red=p[0]==='r';
    let between=-1;if((r===tr||c===tc)&&from!==target){between=0;const step=r===tr?Math.sign(dc):9*Math.sign(dr);for(let i=from+step;i!==target;i+=step)if(board[i])between++;}
    const palace=tc>=3&&tc<=5&&(red?tr>=7:tr<=2);
    if(p[1]==='K'&&(ar+ac===1&&palace||c===tc&&between===0))return true;
    if(p[1]==='R'&&between===0)return true;
    if(p[1]==='C'&&between===1)return true;
    if(p[1]==='A'&&ar===1&&ac===1&&palace)return true;
    if(p[1]==='E'&&ar===2&&ac===2&&(red?tr>=5:tr<=4)&&!board[(r+dr/2)*9+c+dc/2])return true;
    if(p[1]==='H'&&(ar===2&&ac===1&&!board[(r+Math.sign(dr))*9+c]||ar===1&&ac===2&&!board[r*9+c+Math.sign(dc)]))return true;
    if(p[1]==='P'&&(dc===0&&dr===(red?-1:1)||(red?r<=4:r>=5)&&dr===0&&ac===1))return true;
  }
  return false;
}
let rng=771;const next=limit=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng%limit;};
for(let seed=0;seed<120;seed++){
  const board=Array(90).fill(null);board[3+next(3)]='bK';board[84+next(3)]='rK';
  for(let n=0;n<14;n++){const index=next(90);if(!board[index])board[index]=(next(2)?'r':'b')+'RAECHP'[next(6)];}
  Object.freeze(board);
  for(const side of ['red','black']){
    assert.equal(E.isInCheck(board,side),slowCheck(board,side));
    const captureTargets=new Set(E.getLegalCaptures(board,side).map(move=>move.to));
    for(let to=0;to<90;to++)assert.equal(E.canCaptureAt(board,side,to),captureTargets.has(to));
    const legal=E.getLegalMoves(board,side);assert.deepEqual(E.getLegalCaptures(board,side),legal.filter(m=>m.captured));assert.equal(E.hasLegalMove(board,side),legal.length>0);
  }
  assert.equal(A.evaluate(board,'red'),-A.evaluate(board,'black'),'动态评估必须保持双方视角反对称');
}
(async()=>{
  for(const item of cases){const game=item.createGame(),before=JSON.stringify(game),decision=await A.search(game,{difficulty:'hard',maxDepth:item.searchDepth||4,timeLimitMs:1100,cooperative:false});assert(item.accept(game,decision),item.id+'真实战术条件未通过');assert.equal(JSON.stringify(game),before);}
  const game=E.applyMove(E.createGame(),54,45),controller=new AbortController();let timerRan=false;
  const pending=A.chooseMove(game,{difficulty:'hard',thinkingTime:'deep',timeLimitMs:3300,maxDepth:8,useWorker:false,signal:controller.signal});
  setTimeout(()=>{timerRan=true;controller.abort();},20);const result=await pending;assert(timerRan);assert(result.cancelled);assert(result.elapsedMs<600,'直接离线分片搜索应及时执行取消事件');
  const short=await A.search(game,{difficulty:'hard',maxDepth:1,timeLimitMs:20,nodeLimit:1000});assert.equal(short.source,'cooperative');assert.equal(short.requestedTimeMs,20);
  const deep=await A.search(game,{difficulty:'hard',thinkingTime:'deep',nodeLimit:1});assert.equal(deep.requestedTimeMs,10000);assert.equal(deep.maxDepth,8);assert.equal(deep.depth,0);
  const {safetyEnvelope}=require('../benchmarks/suite.cjs');
  for (const item of require('../benchmarks/search-holdout.cjs').cases) {
    const position=item.createGame(), before=JSON.stringify(position);
    assert(E.validateGame(position));
    const {best,scores}=safetyEnvelope(position);
    assert.equal([...scores.values()].filter(score=>score>=best-100).length,1);
    const options={difficulty:'hard',maxDepth:3,timeLimitMs:5000,cooperative:false,forcingSearch:false};
    const uncached=await A.search(position,{...options,geometryCache:false});
    const cached=await A.search(position,options);
    assert.equal(cached.depth,3);
    for (const key of ['move','score','depth','nodes']) assert.deepEqual(cached[key],uncached[key],`${item.id}: cache changed ${key}`);
    assert(cached.geometryCacheHits>0 && cached.evaluationCacheHits>0);
    assert(cached.geometryCacheEntries<=cached.geometryCacheLimit);
    assert.equal(JSON.stringify(position),before);
  }
  // A two-entry table forces replacement repeatedly and exposes any bug that
  // confuses a bucket match with the full key. Restricted searches use a fresh
  // table and wide root window for every candidate, so they do not share root
  // bounds, move ordering or history with the optimized root search.
  const exactOptions={difficulty:'hard',maxDepth:3,timeLimitMs:5000,cooperative:false,forcingSearch:false};
  const pressure=seededOpening(112,29), oracle=[];
  for (const move of E.getLegalMoves(pressure.board,pressure.turn)) {
    const result=await A.search(pressure,{...exactOptions,rootMove:move});
    assert.equal(result.depth,3);
    oracle.push(result);
  }
  const best=Math.max(...oracle.map(item=>item.score));
  const stable=await A.search(pressure,{...exactOptions,ttPolicy:'legacy',useRootPvs:false});
  const narrow=await A.search(pressure,{...exactOptions,useRootPvs:true});
  const twoSlot=await A.search(pressure,{...exactOptions,ttPolicy:'two-slot',ttCapacity:2});
  const exchanges=await A.search(pressure,{...exactOptions,orderExchanges:true});
  for (const result of [stable,narrow,twoSlot,exchanges]) {
    assert.equal(result.depth,3);
    assert.equal(result.score,best);
    assert(oracle.some(item=>item.score===best&&item.move.from===result.move.from&&item.move.to===result.move.to));
  }
  assert(narrow.rootPvsProbes>narrow.rootPvsResearches&&narrow.rootPvsResearches>0,'A promising null window must be re-searched');
  assert.equal(twoSlot.tableEntries,2);
  assert(twoSlot.tableReplacements>0&&twoSlot.tableWrites>twoSlot.tableEntries);
  assert.equal(twoSlot.tableCapacity,2);
  const saturated=await A.search(pressure,{...exactOptions,ttPolicy:'legacy',ttCapacity:2});
  assert.equal(saturated.tableWrites,2,'Legacy comparison must reproduce the old saturation rule');

  let repetition=E.createGame();
  for(const [from,to] of [[82,65],[1,20],[65,82],[20,1],[82,65],[1,20],[65,82]]) repetition=E.applyMove(repetition,from,to);
  let perpetual=position([[4,'bK'],[84,'rK'],[12,'rR']]);
  for(const [from,to] of [[12,13],[4,5],[13,14],[5,4],[14,13],[4,5],[13,14],[5,4]]) perpetual=E.applyMove(perpetual,from,to);
  const drawNear=position([[4,'bK'],[84,'rK'],[18,'rR'],[63,'bP']]);drawNear.halfmove=118;
  const mate=cases.find(item=>item.id==='mate-one-red').createGame();
  for (const [name,fixture] of [['repetition',repetition],['perpetual',perpetual],['no-capture',drawNear],['mate',mate]]) {
    const before=JSON.stringify(fixture);
    const ordinary=await A.search(fixture,{...exactOptions,useRootPvs:false});
    const optimized=await A.search(fixture,{...exactOptions,useRootPvs:true,ttPolicy:'two-slot',ttCapacity:2});
    assert.equal(optimized.score,ordinary.score,name);
    assert.equal(optimized.depth,ordinary.depth,name);
    assert(E.applyMove(fixture,optimized.move.from,optimized.move.to),name);
    assert.equal(JSON.stringify(fixture),before,name);
  }
  const nodeLimited=await A.search(pressure,{...exactOptions,maxDepth:8,nodeLimit:400,useRootPvs:true,ttPolicy:'two-slot',ttCapacity:8});
  assert.equal(nodeLimited.stopReason,'node-limit');
  assert.equal(nodeLimited.nodes,400);
  assert(nodeLimited.depth<8);
  console.log('Xiangqi search quality: 120 geometric differential boards, exact capture-only/has-move parity, antisymmetric pressure evaluation, '+cases.length+' real tactical/defensive/middlegame cases and cooperative deep-search cancellation passed.');
  console.log('Xiangqi root PVS and two-slot TT: separate root-score oracle, re-search, repeated saturation, repetition/perpetual-check, no-capture and mate parity passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
