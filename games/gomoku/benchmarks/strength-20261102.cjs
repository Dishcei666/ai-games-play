'use strict';
// Independent endgame corpus. Generation uses only rule legality and fixed seeds;
// neither production AI moves nor its evaluation participate in selection.
const E=require('../engine.js');
const inside=(n,r,c)=>r>=0&&r<n&&c>=0&&c<n;
const DIRECTIONS=[[1,0],[0,1],[1,1],[1,-1]];
const clone=value=>JSON.parse(JSON.stringify(value));
function random(seed){let value=seed>>>0;return()=>{value=(Math.imul(value,1664525)+1013904223)>>>0;return value;};}
function shuffle(list,next){for(let i=list.length-1;i>0;i--){const j=next()%(i+1);[list[i],list[j]]=[list[j],list[i]];}return list;}
function hasFive(board,r,c,p){
  return DIRECTIONS.some(([dr,dc])=>{let count=1;for(const sign of [-1,1])for(let y=r+dr*sign,x=c+dc*sign;inside(board.length,y,x)&&board[y][x]===p;y+=dr*sign,x+=dc*sign)count++;return count>=5;});
}
function createTexture({size,seed,rule='freestyle',holes=9,swaps=120}){
  const next=random(seed),board=Array.from({length:size},(_,r)=>Array.from({length:size},(_,c)=>(r+2*c)%4<2?1:2));
  const center=Math.floor(size/2),radius=Math.min(5,center-1);
  const pool=[];for(let r=center-radius;r<=center+radius;r++)for(let c=center-radius;c<=center+radius;c++)pool.push(r*size+c);
  for(let i=0;i<swaps;i++){
    const first=pool[next()%pool.length],second=pool[next()%pool.length],r=Math.floor(first/size),c=first%size,y=Math.floor(second/size),x=second%size;
    if(board[r][c]===board[y][x])continue;
    [board[r][c],board[y][x]]=[board[y][x],board[r][c]];
    if(hasFive(board,r,c,board[r][c])||hasFive(board,y,x,board[y][x]))[board[r][c],board[y][x]]=[board[y][x],board[r][c]];
  }
  const needed=[0,Math.ceil(holes/2),Math.floor(holes/2)],removed=[];
  for(const index of shuffle(pool.slice(),next)){
    const r=Math.floor(index/size),c=index%size,p=board[r][c];if(!needed[p])continue;
    removed.push(index);needed[p]--;board[r][c]=0;if(!needed[1]&&!needed[2])break;
  }
  if(removed.length!==holes)throw Error('Not enough endgame holes');
  const lists=[null,[],[]];for(let r=0;r<size;r++)for(let c=0;c<size;c++)if(board[r][c])lists[board[r][c]].push({r,c});
  shuffle(lists[1],next);shuffle(lists[2],next);
  let game=E.createGame(size,rule);
  while(lists[1].length||lists[2].length){
    const list=lists[game.turn];let selected=-1;
    for(let i=0;i<list.length;i++)if(E.isLegalMove(game.grid,list[i].r,list[i].c,game.turn,rule)){selected=i;break;}
    if(selected<0)throw Error('Texture cannot be replayed with legal alternating moves');
    const [move]=list.splice(selected,1);game=E.play(game,move.r,move.c);
    if(!game||game.gameOver)throw Error('Texture has an early win');
  }
  return game;
}
const solvedCache=new Map();
function solveExact(game){
  if(game.gameOver||game.grid.flat().filter(p=>p===0).length>10)throw Error('Exact oracle requires an ongoing endgame with <=10 empty cells');
  const fingerprint=`${game.rule}|${game.turn}|${game.grid.map(row=>row.join('')).join('')}`;
  if(solvedCache.has(fingerprint))return clone(solvedCache.get(fingerprint));
  const board=game.grid.map(row=>row.slice()),points=[];
  for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++)if(!board[r][c])points.push({r,c});
  const memo=new Map();let nodes=0;
  function value(turn,left){
    nodes++;
    if(!left)return 0;
    const key=turn+'|'+points.map(({r,c})=>board[r][c]).join('');
    if(memo.has(key))return memo.get(key);
    let best=-2,legalCount=0;
    for(const {r,c}of points)if(!board[r][c]){
      const analysis=E.analyzeMove(board,r,c,turn,game.rule);if(!analysis.legal)continue;legalCount++;
      board[r][c]=turn;
      let score;
      try{score=analysis.winningCells.length?1:-value(3-turn,left-1);}finally{board[r][c]=0;}
      best=Math.max(best,score);if(best===1)break;
    }
    if(!legalCount){if(game.rule!=='renju'||turn!==1)throw Error('Unexpected no-move position');best=-value(2,left);}
    memo.set(key,best);return best;
  }
  const scores=[];
  for(const {r,c}of points){
    const analysis=E.analyzeMove(board,r,c,game.turn,game.rule);if(!analysis.legal)continue;
    board[r][c]=game.turn;let score;
    try{score=analysis.winningCells.length?1:-value(3-game.turn,points.length-1);}finally{board[r][c]=0;}
    scores.push({r,c,score});
  }
  const bestScore=scores.length?Math.max(...scores.map(item=>item.score)):-value(2,points.length);
  const answer={score:bestScore,scores,optimalMoves:scores.filter(item=>item.score===bestScore).map(({r,c})=>({r,c})),nodes,states:memo.size};
  if(solvedCache.size>=32)solvedCache.delete(solvedCache.keys().next().value);solvedCache.set(fingerprint,answer);return clone(answer);
}
function immediateWins(game,piece=game.turn){
  const points=[];for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++)if(!game.grid[r][c]){
    const result=E.analyzeMove(game.grid,r,c,piece,game.rule);if(result.legal&&result.winningCells.length)points.push({r,c});
  }return points;
}
// Parameters are frozen before any candidate AI results are inspected. Each
// seed is the first at/after 2026110201 with: a legal alternating history, no
// immediate win for either side and a strict subset of WDL-optimal root moves.
// This filters by the rules and exhaustive oracle only, never AI performance.
const SPECS=Object.freeze([
  {id:'strength-free-15-black',name:'15路安静残局：黑方九空位全应对',size:15,seed:2026110282,rule:'freestyle',holes:9},
  {id:'strength-free-19-white',name:'19路安静残局：白方八空位全应对',size:19,seed:2026110551,rule:'freestyle',holes:8},
  {id:'strength-renju-15-black',name:'15路禁手残局：黑方合法规划',size:15,seed:2026110282,rule:'renju',holes:9},
  {id:'strength-renju-19-white',name:'19路禁手残局：白方利用黑方限制',size:19,seed:2026110323,rule:'renju',holes:8},
  {id:'strength-free-19-black',name:'19路非强制残局：黑方全应对',size:19,seed:2026110265,rule:'freestyle',holes:9},
  {id:'strength-renju-15-white',name:'15路禁手残局：白方全应对',size:15,seed:2026110407,rule:'renju',holes:8}
]);
const cases=Object.freeze(SPECS.map(spec=>({
  id:spec.id,name:spec.name,category:'exact-endgame',createGame:()=>createTexture(spec),
  get expectedMoves(){return solveExact(createTexture(spec)).optimalMoves;},
  validate:game=>!game.gameOver&&E.replay(game.size,game.history,game.rule).grid.every((row,r)=>row.every((p,c)=>p===game.grid[r][c])),
  accept:(game,decision)=>!!decision?.move&&solveExact(game).optimalMoves.some(move=>move.r===decision.move.r&&move.c===decision.move.c)
})));
// Quiet midgame samples have no asserted optimal answer. They measure completed
// work and same-budget paired play; the exact endgames above measure correctness.
const searchPositions=Object.freeze([15,19].flatMap(size=>['freestyle','renju'].map(rule=>({
  id:`quiet-${size}-${rule}`,name:`${size}路${rule==='renju'?'禁手':'自由'}安静中盘`,
  createGame(){
    const center=Math.floor(size/2),offsets=[[0,0],[0,1],[1,-2],[-2,1],[-1,-2],[2,2],[-2,-1],[1,1]];
    let game=E.createGame(size,rule);
    for(const [r,c]of offsets){game=E.play(game,center+r,center+c);if(!game||game.gameOver)throw Error('Invalid quiet benchmark history');}
    return game;
  }
}))));
const openings=searchPositions;
module.exports={cases,openings,searchPositions,SPECS,createTexture,solveExact,immediateWins};
