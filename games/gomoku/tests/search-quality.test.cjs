'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../engine.js'),AI=require('../ai.js');
const DIRS=[[1,0],[0,1],[1,1],[1,-1]],WIN=100000000;

// A deliberately nonincremental oracle: inspect the original board afresh,
// without the production engine's windows, line lists or update bookkeeping.
function fullScan(board,piece){
  const n=board.length,inside=(r,c)=>r>=0&&r<n&&c>=0&&c<n;
  const shapes=[null,[0,2,12],[0,40,350],[0,300,6000],[0,25000,180000]],windows=[0,0,8,120,3000,0];
  let value=0;
  for(const[dr,dc]of DIRS)for(let r=0;r<n;r++)for(let c=0;c<n;c++){
    if(inside(r+4*dr,c+4*dc)){
      let black=0,white=0;
      for(let i=0;i<5;i++){const p=board[r+i*dr][c+i*dc];black+=Number(p===1);white+=Number(p===2);}
      if(!black||!white)value+=black?windows[black]*(piece===1?1:-1):windows[white]*(piece===2?1:-1);
    }
    const p=board[r][c];if(!p||(inside(r-dr,c-dc)&&board[r-dr][c-dc]===p))continue;
    let y=r,x=c,count=0,open=Number(inside(r-dr,c-dc)&&board[r-dr][c-dc]===0);
    while(inside(y,x)&&board[y][x]===p){count++;y+=dr;x+=dc;}
    open+=Number(inside(y,x)&&board[y][x]===0);
    value+=(p===piece?1:-1)*(count>=5?WIN:shapes[count]?.[open]||0);
  }
  return Math.max(-WIN/2,Math.min(WIN/2,value));
}
function board(size,moves){const result=Array.from({length:size},()=>Array(size).fill(0));moves.forEach(([r,c],i)=>{result[r][c]=i%2+1;});return result;}
function referenceAI(){
  // Keep the search and its move ordering equal while replacing both
  // optimizations with fresh computations. This isolates cache invalidation
  // and incremental evaluation errors from unrelated heuristic differences.
  const source=fs.readFileSync(path.join(__dirname,'../ai.js'),'utf8');
  const evaluator=/function evaluate\(\)\{[\s\S]*?\r?\n      \}\r?\n      function developmentValue/;
  const pointCache=/function pointValue\(r,c,p\) \{[\s\S]*?\r?\n      \}\r?\n      function computePointValue/;
  assert(evaluator.test(source));assert(pointCache.test(source));
  const reference=source.replace(evaluator,'function evaluate(){return fullScan(board,piece);}\n      function developmentValue')
    .replace(pointCache,'function pointValue(r,c,p){return computePointValue(r,c,p);}\n      function computePointValue');
  const context={GomokuEngine:E,performance,setTimeout,clearTimeout,fullScan};vm.createContext(context);for(const name of ['proof','threats','forcing'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../'+name+'.js'),'utf8'),context);vm.runInContext(reference,context);
  return context.NovaEngine;
}
const move=result=>result.move?{r:result.move.r,c:result.move.c}:null;
(async()=>{
  for(const size of [9,13,15,19])for(const piece of [1,2]){
    let seed=1367+size*53+piece;
    const grid=Array.from({length:size},()=>Array(size).fill(0));
    for(let i=0;i<size*2;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;const index=seed%(size*size);
      if(!grid[Math.floor(index/size)][index%size])grid[Math.floor(index/size)][index%size]=i%2+1;
    }
    const before=JSON.stringify(grid);
    const result=await AI.createEngine().search({grid,piece,difficulty:'casual',useBook:false,maxDepth:0,budgetMs:1000,diagnostics:true});
    assert.equal(result.staticScore,fullScan(grid,piece),`${size}x${size}, side ${piece}: full scan and initial incremental value`);
    assert.equal(JSON.stringify(grid),before);
  }
  const reference=referenceAI();
  const positions=[
    {size:15,rule:'freestyle',moves:[[7,7],[7,8],[8,5],[5,8],[6,5],[9,9],[5,6],[8,8]]},
    {size:19,rule:'freestyle',moves:[[9,9],[9,10],[10,7],[7,10],[8,7],[11,11],[7,8],[10,10]]},
    {size:15,rule:'renju',moves:[[7,7],[7,8],[8,5],[5,8],[6,5],[9,9],[5,6],[8,8]]},
    {size:19,rule:'renju',moves:[[0,1],[0,2],[1,0],[2,0],[9,9],[9,10],[10,7],[7,10]]},
    // A blocked three forces exploration of the fourth stone and its open
    // endpoint. The 4/5-cell boundary is also exercised after every rollback.
    {size:19,rule:'freestyle',moves:[[9,6],[9,5],[9,7],[2,2],[9,8],[3,5],[5,10],[8,11]]}
  ];
  for(const item of positions){
    const grid=board(item.size,item.moves),before=JSON.stringify(grid);
    const options={grid,piece:1,rule:item.rule,difficulty:'casual',useBook:false,maxDepth:3,budgetMs:10000,diagnostics:true};
    const actual=await AI.createEngine().search(options),expected=await reference.createEngine().search(options);
    assert.equal(actual.depth,3);assert.equal(expected.depth,3);
    assert.equal(actual.score,expected.score,`${item.size}/${item.rule}: full-scan leaf value`);
    assert.deepEqual(move(actual),move(expected),'Cached point scores must preserve the selected move');
    assert.equal(actual.searchNodes,expected.searchNodes,'Incremental updates must preserve all fixed-depth decisions');
    assert.equal(actual.staticScore,fullScan(grid,1),'Speculative moves must fully restore every evaluation line');
    const uncached=await AI.createEngine().search({...options,useCache:false});
    assert.equal(uncached.depth,3);assert.equal(uncached.score,actual.score,'Exact compact position keys preserve uncached fixed-depth minimax');
    assert.deepEqual(move(uncached),move(actual));
    assert(E.isLegalMove(grid,actual.move.r,actual.move.c,1,item.rule));
    assert.equal(JSON.stringify(grid),before,'Private speculative boards never alter the caller');
  }
  const grid=board(19,positions[1].moves),before=JSON.stringify(grid);
  let cancelled=false;setTimeout(()=>{cancelled=true;},30);
  const result=await AI.createEngine().search({grid,piece:1,difficulty:'sharp',useBook:false,cancelled:()=>cancelled});
  assert.equal(result,null);assert.equal(JSON.stringify(grid),before,'Cancellation rolls back the private search');
  console.log('Gomoku search quality passed: independent full-scan values, optimized/reference fixed-depth decisions, cached/uncached parity, 19-line keys, Renju, rollback and cancellation.');
})().catch(error=>{console.error(error);process.exitCode=1;});
