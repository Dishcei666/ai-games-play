'use strict';
const E=require('../js/engine.js');
const VALUE={K:100000,R:900,C:450,H:420,E:200,A:200,P:100};
function position(entries,turn='red'){
  const game=E.createGame();game.board=Array(90).fill(null);for(const[index,piece]of entries)game.board[index]=piece;game.turn=turn;return game;
}
function after(game,decision){return decision&&decision.move?E.applyMove(game,decision.move.from,decision.move.to):null;}
function forcedMate(game,attacker,plies){
  if(game.status!=='playing')return game.winner===attacker;
  if(plies<=0)return false;
  const moves=E.getLegalMoves(game.board,game.turn);
  if(!moves.length)return game.turn!==attacker;
  const test=move=>forcedMate(E.applyMove(game,move.from,move.to),attacker,plies-1);
  return game.turn===attacker?moves.some(test):moves.every(test);
}
function noMateInOne(game){if(game.status!=='playing')return game.winner!==game.turn;return !E.getLegalMoves(game.board,game.turn).some(move=>{const next=E.applyMove(game,move.from,move.to);return next.status==='ended'&&next.winner===game.turn;});}
function mirrored(entries){return entries.map(([index,piece])=>[89-index,(piece[0]==='r'?'b':'r')+piece[1]]);}
// 真实规则从初始盘演进的固定中局，保留全步历史；这些是成对诊断开局，不是专业开局库。
function seededOpening(seed,plies){
  let game=E.createGame(),rng=seed>>>0;
  for(let n=0;n<plies&&game.status==='playing';n++){
    const moves=E.getLegalMoves(game.board,game.turn);rng=(Math.imul(rng,1664525)+1013904223)>>>0;
    const move=moves[rng%moves.length];if(!move)break;game=E.applyMove(game,move.from,move.to);
  }
  return game;
}
const quick=(board,move)=>{const next=board.slice();next[move.to]=next[move.from];next[move.from]=null;return next;};
const material=(board,side)=>board.reduce((sum,p)=>sum+(p?(E.pieceSide(p)===side?1:-1)*VALUE[p[1]]:0),0);
const safetyCache=new WeakMap();
// 独立于AI的短期子力下界：枚举全部根着与全部应着，再给己方一次合法吃子回复。
// 只测“明显丢子/反吃”，不声称它能证明非强制中局的最佳着法或最终胜负。
function safetyEnvelope(game){
  if(safetyCache.has(game.board))return safetyCache.get(game.board);
  const scores=new Map();let best=-Infinity;
  for(const move of E.getLegalMoves(game.board,game.turn)){
    const board=quick(game.board,move),replies=E.getLegalMoves(board,E.opposite(game.turn));let worst=Infinity;
    if(!replies.length)worst=1000000;
    for(const reply of replies){
      const next=quick(board,reply);let value;
      if(!E.hasLegalMove(next,game.turn))value=-1000000;
      else value=material(next,game.turn)+Math.max(0,...E.getLegalCaptures(next,game.turn).map(m=>VALUE[m.captured[1]]));
      worst=Math.min(worst,value);
    }
    scores.set(move.from+':'+move.to,worst);best=Math.max(best,worst);
  }
  const result={best,scores};safetyCache.set(game.board,result);return result;
}
function safeMaterial(game,decision,tolerance=100){
  if(!after(game,decision))return false;
  const envelope=safetyEnvelope(game),score=envelope.scores.get(decision.move.from+':'+decision.move.to);
  return Number.isFinite(score)&&score>=envelope.best-tolerance;
}
const uniqueDefense=[[85,'rK'],[5,'bK'],[80,'bR'],[65,'bH'],[69,'bH'],[27,'rR'],[28,'rP']];
const fivePlyMate=[[3,'bK'],[86,'rK'],[18,'rR'],[59,'rH']];
const sevenPlyMate=[[3,'bK'],[13,'bA'],[86,'rK'],[23,'rR'],[58,'rH']];
const mateEntries=[[4,'bK'],[84,'rK'],[9,'rR'],[24,'rH'],[20,'rH']];
const materialEntries=[[4,'bK'],[85,'rK'],[49,'rP'],[54,'rR'],[45,'bR']];
const cases=[
  {id:'loose-rook-red',name:'红方吃无保护车',createGame:()=>position(materialEntries),accept:(g,d)=>!!after(g,d)&&d.move.from===54&&d.move.to===45},
  {id:'loose-rook-black',name:'黑方吃无保护车',createGame:()=>position(mirrored(materialEntries),'black'),accept:(g,d)=>!!after(g,d)&&d.move.from===35&&d.move.to===44},
  {id:'mate-one-red',name:'车马配合一步将死',createGame:()=>position(mateEntries),accept:(g,d)=>{const n=after(g,d);return !!n&&n.status==='ended'&&n.winner==='red';}},
  {id:'mate-one-black',name:'黑方车马配合一步将死',createGame:()=>position(mirrored(mateEntries),'black'),accept:(g,d)=>{const n=after(g,d);return !!n&&n.status==='ended'&&n.winner==='black';}},
  {id:'mate-two',name:'三半步强制将杀：验证全部防守分支',createGame:()=>position([[3,'bK'],[27,'rR'],[32,'rH'],[86,'rK']]),accept:(g,d)=>{const n=after(g,d);return !!n&&forcedMate(n,'red',2);}},
  {id:'poisoned-pawn',name:'不能用车贪吃被车保护的卒',createGame:()=>position([[4,'bK'],[85,'rK'],[49,'rP'],[54,'rR'],[45,'bP'],[36,'bR']]),accept:(g,d)=>!!after(g,d)&&!(d.move.from===54&&d.move.to===45)},
  {id:'save-horse',name:'退避被车攻击的无保护马',createGame:()=>position([[4,'bK'],[85,'rK'],[49,'rP'],[63,'rH'],[65,'bR']]),accept:(g,d)=>{const n=after(g,d);return !!n&&!E.getLegalMoves(n.board,n.turn).some(move=>move.captured==='rH');}},
  {id:'evade-check',name:'车将军下必须完整解将',createGame:()=>position([[4,'bK'],[85,'rK'],[49,'rP'],[67,'bR'],[81,'rR']]),accept:(g,d)=>{const n=after(g,d);return !!n&&!E.isInCheck(n.board,'red');}},
  {id:'defend-mate',name:'不能忽视对方一步将杀',createGame:()=>position([[85,'rK'],[5,'bK'],[80,'bR'],[65,'bH'],[69,'bH'],[70,'rR']]),accept:(g,d)=>{const n=after(g,d);return !!n&&(n.status==='ended'?n.winner==='red':noMateInOne(n));}},
  {id:'take-free-cannon',name:'优先捕获无保护炮而非边卒',createGame:()=>position([[4,'bK'],[85,'rK'],[49,'rP'],[54,'rR'],[45,'bC'],[55,'bP']]),accept:(g,d)=>{const n=after(g,d);return !!n&&g.board[d.move.to]==='bC';}},
  ...[['red',uniqueDefense],['black',mirrored(uniqueDefense)]].map(([side,entries])=>({id:'unique-countercheck-'+side,category:'defense',name:'唯一反先将军解除对方一步杀（全根着验证）',createGame:()=>position(entries,side),accept:(g,d)=>{const n=after(g,d);return !!n&&noMateInOne(n);}})),
  ...[['red',fivePlyMate],['black',mirrored(fivePlyMate)]].map(([side,entries])=>({id:'mate-five-plies-'+side,category:'endgame',name:'五半步车马连续将杀（枚举全部合法防守）',createGame:()=>position(entries,side),accept:(g,d)=>{const n=after(g,d);return !!n&&forcedMate(n,side,4);}})),
  ...[['red',sevenPlyMate],['black',mirrored(sevenPlyMate)]].map(([side,entries])=>({id:'mate-seven-plies-'+side,category:'endgame',searchDepth:6,name:'有士残局七半步车马连续计划（完整防守树）',createGame:()=>position(entries,side),accept:(g,d)=>{const n=after(g,d);return !!n&&forcedMate(n,side,6);}})),
  ...[[19,24],[41,36],[71,48]].map(([seed,plies])=>({id:'middlegame-safety-'+seed,category:'planning',name:plies+'半步真实演进中局：完整应手/反吃子力下界',createGame:()=>seededOpening(seed,plies),accept:safeMaterial}))
];
const openings=[
  {id:'legal-middle-19',name:'固定合法演进中盘24半步',createGame:()=>seededOpening(19,24)},
  {id:'legal-middle-41',name:'固定合法演进中盘36半步',createGame:()=>seededOpening(41,36)},
  {id:'manual-rook-horse-ending',name:'人工车马兵对车炮兵残局（非评级开局）',createGame:()=>position([[4,'bK'],[85,'rK'],[49,'rP'],[54,'rR'],[59,'rH'],[31,'bP'],[18,'bR'],[25,'bC']])}
];
module.exports={cases,openings,forcedMate,noMateInOne,position,mirrored,safetyEnvelope,seededOpening,VALUE};
