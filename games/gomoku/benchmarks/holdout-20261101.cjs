'use strict';
// Frozen before this round's production AI changes. These are independent
// geometric positions, not mutations selected after inspecting engine answers.
// Legal alternating histories are built by the existing fixture constructor.
const E=require('../engine.js');
const {makeGame,winningMoves,safeMove,proveForcingMove,proveQuietFork,createsFork}=require('./suite.cjs');
const points=values=>values.map(([r,c])=>({r,c}));
const has=(list,move)=>!!move&&list.some(p=>p.r===move.r&&p.c===move.c);
const quietAttack=(game,decision)=>!!decision?.move&&(createsFork(game,decision)||proveQuietFork(game.grid,game.turn,decision.move));
function quietDefense(center){
  return(game,decision)=>{
    const next=decision?.move&&E.play(game,decision.move.r,decision.move.c);
    return !!next&&safeMove(game,decision)&&!proveQuietFork(next.grid,next.turn,center);
  };
}
function defense(id,name,black,white,answer){
  return{id,name,category:'unique-defense',knownAnswers:points([answer]),expectedMoves:points([answer]),
    createGame:()=>makeGame(19,black,white),
    validate:game=>winningMoves(game.grid,1).length===0&&JSON.stringify(winningMoves(game.grid,2))===JSON.stringify(points([answer])),
    accept:(game,decision)=>has(points([answer]),decision?.move)&&safeMove(game,decision)};
}
function forcing(id,name,black,white,answers){
  return{id,name,category:'forcing',knownAnswers:points(answers),expectedMoves:null,createGame:()=>makeGame(19,black,white),
    validate:game=>answers.every(([r,c])=>!!proveForcingMove(game.grid,1,{r,c})),
    accept:(game,decision)=>!!decision?.move&&!!proveForcingMove(game.grid,game.turn,decision.move)};
}
function quiet(id,name,shape,center,defend=false,other=[]){
  return{id,name,category:defend?'quiet-defense':'quiet-plan',knownAnswers:[{...center}],expectedMoves:null,
    createGame:()=>makeGame(19,defend?other:shape,defend?shape:other),
    validate:game=>winningMoves(game.grid,1).length===0&&winningMoves(game.grid,2).length===0&&proveQuietFork(game.grid,defend?2:1,center),
    // Defensive success means refuting this certified plan, not proving that
    // every other opponent plan at arbitrary depth has also been eliminated.
    accept:defend?quietDefense(center):quietAttack};
}
// Sound bounded counterplay oracle: an immediate win, or a reply creating two
// independent winning points while conceding no immediate counter-win, refutes
// the root move. Passing only excludes this short loss; it is not a game proof.
function avoidsProvenCounterFork(game,decision){
  const next=decision?.move&&E.play(game,decision.move.r,decision.move.c);
  if(!next)return false;
  if(next.gameOver)return next.winner===game.turn;
  const board=next.grid,attacker=next.turn;
  for(let r=0;r<board.length;r++)for(let c=0;c<board.length;c++)if(!board[r][c]){
    board[r][c]=attacker;
    let loses;
    try{loses=!!E.winningLine(board,r,c,attacker)||winningMoves(board,attacker).length>=2&&winningMoves(board,game.turn).length===0;}
    finally{board[r][c]=0;}
    if(loses)return false;
  }
  return true;
}
function counterplay(id,name,shape,white,answers,temptation){
  return{id,name,category:'counterplay',knownAnswers:points(answers),expectedMoves:null,
    createGame:()=>makeGame(19,shape,white),
    validate:game=>!avoidsProvenCounterFork(game,{move:temptation})&&answers.every(([r,c])=>avoidsProvenCounterFork(game,{move:{r,c}})),
    accept:avoidsProvenCounterFork};
}
const cases=Object.freeze([
  defense('holdout-oblique-gap-defense','偏心右上斜向断四，不能先做左下活三',[[14,3],[14,4],[14,5]],[[3,11],[4,12],[6,14],[7,15]],[5,13]),
  defense('holdout-reverse-gap-defense','左下反斜向断四，攻击诱饵不能替代唯一防点',[[3,12],[3,13],[3,14]],[[13,2],[12,3],[10,5],[9,6]],[11,4]),
  defense('holdout-low-gap-defense','靠近底边的断四，避开中心估值偏好',[[4,4],[4,5],[4,6]],[[16,10],[16,11],[16,13],[16,14]],[16,12]),
  defense('holdout-top-column-defense','右上边线四的唯一纵向应手',[[12,7],[12,8],[12,9]],[[0,17],[1,17],[2,17],[3,17]],[4,17]),
  defense('holdout-false-three-defense','被两端封住的己方三是假攻击，先防对手横向四',[[3,3],[3,4],[3,5]],[[3,2],[3,6],[12,8],[12,9],[12,11],[12,12]],[12,10]),
  forcing('holdout-diagonal-fork','右侧斜三扩成双成五，逐一核对全部防守',[[4,11],[5,12],[6,13]],[[2,2]],[[3,10],[7,14]]),
  forcing('holdout-reverse-fork','左下反斜三扩成双成五',[[11,6],[12,5],[13,4]],[[3,14]],[[10,7],[14,3]]),
  quiet('holdout-mixed-quiet-east','偏心混向断三的安静三手计划',[[5,11],[5,14],[4,13],[7,13]],{r:5,c:13}),
  quiet('holdout-mixed-quiet-west','另一翼不对称断三的安静三手计划',[[12,3],[12,6],[10,4],[13,4]],{r:12,c:4}),
  quiet('holdout-mixed-quiet-defense-east','白方偏心安静计划，先阻断其已证明续着',[[5,11],[5,14],[4,13],[7,13]],{r:5,c:13},true),
  quiet('holdout-mixed-quiet-defense-west','白方另一翼混向安静计划，避免只向中心进攻',[[12,3],[12,6],[10,4],[13,4]],{r:12,c:4},true),
  counterplay('holdout-counter-fork-east','安静进攻被远端活三反先，不能只熟交叉断三母题',[[5,11],[5,14],[4,13],[7,13]],[[14,3],[14,4],[14,5]],[[14,2],[14,6]],{r:5,c:13}),
  counterplay('holdout-counter-fork-west','左翼安静进攻诱饵，白方纵三有双成五反击',[[12,3],[12,6],[10,4],[13,4]],[[3,14],[4,14],[5,14]],[[2,14],[6,14]],{r:12,c:4})
]);
async function diagnose(AI,options={}){
  const results=[];
  for(const item of cases){
    const game=item.createGame();
    const decision=await AI.createEngine().search({grid:game.grid,piece:game.turn,difficulty:'sharp',useBook:false,budgetMs:options.budgetMs??120,diagnostics:true});
    const candidateList=decision?.candidateMoves;
    results.push({id:item.id,category:item.category,accepted:item.accept(game,decision),
      // Known answers are independently certified but may not exhaust every
      // correct alternative; do not label a false here as all correct moves missing.
      knownAnswerInCandidates:Array.isArray(candidateList)?candidateList.some(move=>has(item.knownAnswers,move)):null,
      candidates:Array.isArray(candidateList)?candidateList.map(move=>({r:move.r,c:move.c})):null,
      move:decision?.move?{r:decision.move.r,c:decision.move.c}:null,source:decision?.source??null,depth:decision?.depth??null,elapsed:decision?.elapsed??null,
      certificateVerified:decision?.forcedLine?AI.verifyForcedLine(game.grid,game.turn,decision.forcedLine):null});
  }
  return{suite:'gomoku-holdout-20261101',budgetMs:options.budgetMs??120,total:results.length,passed:results.filter(r=>r.accepted).length,results};
}
module.exports={cases,diagnose,avoidsProvenCounterFork};
