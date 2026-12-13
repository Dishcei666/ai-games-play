'use strict';
// Reconstructed from the user's 2026-11-09 recording. These are development
// regressions, including resized copies; they are not independent holdouts.
const E=require('../engine.js');
const {verifyImmutable:verifyTree}=require('./deep-forcing-20261103.cjs');
// A 19-board quiet three-attack tree includes hundreds of thousands of actual
// defender placements, including the last fork. Keep an explicit finite bound.
const verifyImmutable=(game,attacker,proof,limits={})=>verifyTree(game,attacker,proof,{maxNodes:1000000,...limits});
const MOVES=Object.freeze([[9,9],[9,11],[9,7],[8,11],[10,8],[10,11],[11,11],[7,11],[6,11],[9,12]].map(Object.freeze));
function position(plies=9,size=19,rule='freestyle'){
  const shift=Math.floor(size/2)-9;
  return E.replay(size,MOVES.slice(0,plies).map(([r,c],i)=>({r:r+shift,c:c+shift,piece:i%2+1,no:i+1})),rule);
}
function immediateWins(game,piece){
  const out=[];
  for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++)if(!game.grid[r][c]){
    const result=E.analyzeMove(game.grid,r,c,piece,game.rule);
    if(result.legal&&result.winningCells.length)out.push({r,c});
  }
  return out;
}
// Construct the specific black counterplan without calling production AI,
// threat generation or scoring. Attack continuations are declared below;
// EVERY legal white reply is checked with immutable rule states. Failure only
// means this restricted plan was not proved, never that White is safe or wins.
function counterplan(game){
  const offset=Math.floor(game.size/2)-9,at=([r,c])=>({r:r+offset,c:c+offset});
  const followups=[[10,10],[9,8],[7,8],[9,6],[11,8],[9,10],[7,7],[12,12]].map(at);
  let nodes=0;
  function attack(state,move,left){
    if(++nodes>20000)throw Error('Recorded counterplan exceeded its proof bound');
    const next=E.play({...state,turn:1},move.r,move.c);if(!next)return null;
    if(next.gameOver)return next.winner===1?{move}:null;
    if(immediateWins(next,2).length)return null;
    const points=immediateWins(next,1);
    if(points.length>=2)return{move,winningPoints:points};
    if(left===1)return null;
    const replies=[];
    for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++){
      const reply=E.play(next,r,c);if(!reply)continue;
      if(reply.gameOver)return null;
      if(points.some(point=>E.play(reply,point.r,point.c)?.winner===1))continue;
      let child=null;
      for(const candidate of followups){child=attack(reply,candidate,left-1);if(child)break;}
      if(!child)return null;
      replies.push({reply:{r,c},child});
    }
    return{move,replies};
  }
  return attack(game,at([8,8]),3);
}
module.exports={MOVES,position,immediateWins,counterplan,verifyImmutable};
