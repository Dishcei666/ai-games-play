'use strict';
const E=require('../engine.js');
const AI=require('../ai.js');
function winningMoves(grid,piece){
  const out=[];
  for(let r=0;r<grid.length;r++)for(let c=0;c<grid.length;c++)if(!grid[r][c]){
    grid[r][c]=piece;if(E.winningLine(grid,r,c,piece))out.push({r,c});grid[r][c]=0;
  }
  return out;
}
function makeGame(size,black,white){
  black=black.map(p=>p.slice());white=white.map(p=>p.slice());
  const occupied=new Set([...black,...white].map(([r,c])=>r*size+c));
  let cursor=0;
  while(black.length!==white.length){
    const slots=Math.ceil(size/4),r=size-1-Math.floor(cursor/slots)*3,c=cursor%slots*4;cursor++;
    if(r<0)throw Error('Fixture padding exhausted');if(c>=size||occupied.has(r*size+c))continue;
    const list=black.length<white.length?black:white;list.push([r,c]);occupied.add(r*size+c);
  }
  let game=E.createGame(size);
  for(let i=0;i<black.length;i++)for(const [r,c]of [black[i],white[i]]){game=E.play(game,r,c);if(!game||game.gameOver)throw Error('Fixture must be an ongoing legal game');}
  return game;
}
function coordinates(game,decision,points){return !!decision?.move&&points.some(([r,c])=>decision.move.r===r&&decision.move.c===c)&&game.grid[decision.move.r]?.[decision.move.c]===0;}
function safeMove(game,decision){
  const next=decision?.move&&E.play(game,decision.move.r,decision.move.c);
  return !!next&&(next.gameOver?next.winner===game.turn:winningMoves(next.grid,next.turn).length===0);
}
// An independent, unpruned forcing-four oracle used only in benchmarks/tests.
// It builds a certificate; the production verifier then checks every legal defense.
function proveForcingMove(grid,piece,move,depth=4){
  const board=grid.map(row=>row.slice());let nodes=0;
  function visit(step,left){
    if(++nodes>12000||!left||!step||!Number.isInteger(step.r)||!Number.isInteger(step.c)||board[step.r]?.[step.c]!==0)return null;
    board[step.r][step.c]=piece;
    try{
      if(E.winningLine(board,step.r,step.c,piece))return{move:{r:step.r,c:step.c}};
      if(winningMoves(board,3-piece).length)return null;
      const wins=winningMoves(board,piece);
      if(wins.length>1)return{move:{r:step.r,c:step.c},winningPoints:wins};
      if(wins.length!==1)return null;
      const reply=wins[0];board[reply.r][reply.c]=3-piece;
      try{
        for(let r=0;r<board.length;r++)for(let c=0;c<board.length;c++)if(!board[r][c]){
          const child=visit({r,c},left-1);if(child)return{move:{r:step.r,c:step.c},reply,child};
        }
      }finally{board[reply.r][reply.c]=0;}
      return null;
    }finally{board[step.r][step.c]=0;}
  }
  const proof=visit(move,depth);return proof&&AI.verifyForcedLine(grid,piece,proof)?proof:null;
}
function wonByProof(game,decision){return !!decision?.move&&!!proveForcingMove(game.grid,game.turn,decision.move);}
function tactical(id,name,size,black,white,points,extra={}){
  return{id,name,category:id.includes('defense')?'defense':'forcing',createGame:()=>makeGame(size,black,white),accept:points?(game,decision)=>coordinates(game,decision,points):wonByProof,...extra};
}
function complexDefense(){
  let game=makeGame(19,[[13,7]],[[13,8],[13,9],[13,11],[13,12]]),seed=764923;
  for(let i=0;i<42;i++){
    let selected=null;
    for(let attempt=0;attempt<1200;attempt++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;const index=seed%361,r=Math.floor(index/19),c=index%19;
      if(r===13||game.grid[r][c])continue;
      const next=E.play(game,r,c);if(!next||next.gameOver)continue;
      if(game.turn===1&&winningMoves(next.grid,1).length)continue;
      selected=next;break;
    }
    if(!selected)throw Error('Complex fixture exhausted');game=selected;
  }
  return game;
}
function complexForkDefense(){
  let game=makeGame(19,[],[[9,7],[9,8],[9,10],[7,9],[8,9],[10,9]]),placed=0;
  for(const r of [0,3,6,12,15])for(const c of [0,3,6,12,15,18]){
    if(placed>=28||game.grid[r][c])continue;
    const next=E.play(game,r,c);if(!next||next.gameOver)throw Error('Complex fork fixture must stay legal');game=next;placed++;
  }
  if(placed!==28||game.turn!==1||winningMoves(game.grid,1).length||winningMoves(game.grid,2).length)throw Error('Complex fork fixture changed');
  return game;
}
function scatteredPosition(shape,enemy=false,seed=1,plies=36){
  let game=makeGame(19,enemy?[]:shape,enemy?shape:[]);
  for(let index=0;index<plies;index++){
    let selected=null;
    for(let attempt=0;attempt<1200;attempt++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const r=seed%19,c=(seed>>>16)%19;
      if(shape.length===4?r>=5&&r<=12&&c>=5&&c<=12:r>=4&&r<=12&&c>=3&&c<=11)continue;
      const next=E.play(game,r,c);
      if(!next||next.gameOver||winningMoves(next.grid,1).length||winningMoves(next.grid,2).length)continue;
      selected=next;break;
    }
    if(!selected)throw Error('Scattered fixture exhausted');game=selected;
  }
  return game;
}
const SPLIT_FOUR=[[9,5],[9,6],[9,9],[6,8],[7,8],[10,8]];
const QUIET_THREES=[[9,7],[9,10],[7,9],[10,9]];
function createsFork(game,decision){
  const next=decision?.move&&E.play(game,decision.move.r,decision.move.c);
  return !!next&&(next.gameOver?next.winner===game.turn:winningMoves(next.grid,game.turn).length>=2&&!winningMoves(next.grid,next.turn).length);
}
// Complete bounded win-in-three oracle for a quiet root: after EVERY legal
// defender reply, one enumerated continuation must win or create two winning
// points while leaving no opponent counter-win. No candidate-width pruning or
// production shape scores/certificates are used. Failure is only "not proved
// within this motif", not proof that the move loses at arbitrary depth.
const quietCache=new Map();
function proveQuietFork(grid,piece,move){
  if(!move||grid[move.r]?.[move.c]!==0)return false;
  const key=piece+'|'+move.r+','+move.c+'|'+grid.map(row=>row.join('')).join('');
  if(quietCache.has(key))return quietCache.get(key);
  const board=grid.map(row=>row.slice()),n=board.length;board[move.r][move.c]=piece;
  if(E.winningLine(board,move.r,move.c,piece)||winningMoves(board,piece).length||winningMoves(board,3-piece).length){quietCache.set(key,false);return false;}
  const builders=[];
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(!board[r][c]){
    board[r][c]=piece;
    if(E.winningLine(board,r,c,piece)||winningMoves(board,piece).length>=2)builders.push({r,c});
    board[r][c]=0;
  }
  let proved=builders.length>0;
  for(let r=0;r<n&&proved;r++)for(let c=0;c<n&&proved;c++)if(!board[r][c]){
    board[r][c]=3-piece;
    let refuted=!!E.winningLine(board,r,c,3-piece),continuation=false;
    if(!refuted)for(const next of builders)if(!board[next.r][next.c]){
      board[next.r][next.c]=piece;
      continuation=!!E.winningLine(board,next.r,next.c,piece)||(winningMoves(board,piece).length>=2&&!winningMoves(board,3-piece).length);
      board[next.r][next.c]=0;if(continuation)break;
    }
    board[r][c]=0;if(refuted||!continuation)proved=false;
  }
  if(quietCache.size>=64)quietCache.delete(quietCache.keys().next().value);quietCache.set(key,proved);return proved;
}
function quietPlan(game,decision){return !!decision?.move&&(createsFork(game,decision)||proveQuietFork(game.grid,game.turn,decision.move));}
function stopsQuietPlan(game,decision){
  const next=decision?.move&&E.play(game,decision.move.r,decision.move.c);
  return !!next&&(next.gameOver?next.winner===game.turn:!winningMoves(next.grid,next.turn).length&&!proveQuietFork(next.grid,next.turn,{r:9,c:9}));
}
const cases=[
  tactical('closed-four-win','封闭冲四：先赢再防',15,[[7,4],[7,5],[7,6],[7,7]],[[7,3]],[[7,8]]),
  tactical('broken-four-defense','嵌入式四：唯一中间防点',15,[[9,3]],[[9,4],[9,5],[9,7],[9,8]],[[9,6]]),
  tactical('edge-four-defense','19路边线四：边界防守',19,[],[[0,0],[0,1],[0,2],[0,3]],[[0,4]]),
  tactical('open-three-force','开放三进攻：逐防守验证双成五',15,[[7,5],[7,6],[7,7]],[],null),
  tactical('vcf-two-stage','连续冲四转双威胁：验证完整强制线',15,[[7,5],[7,6],[7,7],[5,6],[6,7]],[[7,4]],null),
  tactical('vcf-diagonal-19','19路斜向连续防守：完整强制线',19,[[10,8],[10,9],[10,10],[8,9],[9,10]],[[10,7]],null),
  tactical('four-three-center-defense','四三交叉：不能漏掉中心防点',19,[],[[9,7],[9,8],[9,10],[7,9],[8,9],[10,9]],[[9,9]]),
  tactical('counter-four-safety','反先四：封住对手反先点，不虚报强制胜',9,[[4,2],[4,3],[4,4],[2,3],[3,4]],[[4,1],[1,6],[2,6],[3,6]],[[4,6]],{category:'defense',accept:(game,decision)=>coordinates(game,decision,[[4,6]])&&safeMove(game,decision)&&(!decision.forcedLine||AI.verifyForcedLine(game.grid,game.turn,decision.forcedLine))}),
  {id:'complex-19-defense',name:'19路复杂中盘：干扰子中保留唯一必防',category:'defense',createGame:complexDefense,accept:(game,decision)=>coordinates(game,decision,[[13,10]])},
  {id:'complex-19-fork-defense',name:'19路40子中盘：中心反先与复杂搜索',category:'defense',createGame:complexForkDefense,accept:(game,decision)=>coordinates(game,decision,[[9,9]])||wonByProof(game,decision)},
  {id:'split-four-cross',name:'交叉断四：两处成五点，不被连续子串低估',category:'forcing',createGame:()=>makeGame(19,SPLIT_FOUR,[]),accept:createsFork},
  {id:'complex-19-split-four',name:'19路48子中盘：干扰形中识别交叉断四',category:'forcing',createGame:()=>scatteredPosition(SPLIT_FOUR),accept:createsFork},
  {id:'quiet-broken-three-plan',name:'安静交叉断三：枚举全部防守验证三手计划',category:'planning',createGame:()=>makeGame(19,QUIET_THREES,[]),accept:quietPlan},
  {id:'complex-19-quiet-plan',name:'19路44子安静中盘：保留断三连续计划',category:'planning',createGame:()=>scatteredPosition(QUIET_THREES),accept:quietPlan},
  {id:'quiet-broken-three-defense',name:'对手安静交叉断三：破坏三手计划且不漏成五',category:'defense',createGame:()=>makeGame(19,[],QUIET_THREES),accept:stopsQuietPlan},
  {id:'complex-19-quiet-defense',name:'19路44子中盘：干扰子中阻止对手断三计划',category:'defense',createGame:()=>scatteredPosition(QUIET_THREES,true,2),accept:stopsQuietPlan}
];
const openings=[
  {id:'quiet-cross-44',name:'44子交叉断三与边翼干扰',createGame:()=>scatteredPosition(QUIET_THREES)},
  {id:'quiet-defense-44',name:'44子交叉断三防守',createGame:()=>scatteredPosition(QUIET_THREES,true,2)},
  {id:'split-middle-48',name:'48子中盘断四与反先',createGame:()=>scatteredPosition(SPLIT_FOUR)}
];
module.exports={cases,openings,makeGame,winningMoves,safeMove,proveForcingMove,proveQuietFork,createsFork};
