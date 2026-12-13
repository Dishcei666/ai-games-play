'use strict';
// Deliberately independent of AI, candidates, evaluation, puzzles and LocalSolver.
// It solves only the finite objective explicitly declared in each frozen case.
const E=require('../engine.js');
const all=game=>E.legalMoves(game).concat(null);
const next=(game,move)=>(move===null?E.pass(game):E.play(game,move)).game;
const gain=(initial,game,color)=>(game.captures[color]-initial.captures[color])-(game.captures[3-color]-initial.captures[3-color]);
function meets(initial,game,goal){
  if(goal.type==='capture-horizon')return goal.targets.every(i=>game.board[i]!==initial.board[i]);
  if(goal.type==='liberties-one-ply')return goal.targets.every(i=>game.board[i]===goal.color&&E.groupAt(game.board,i,game.size).liberties.length>=goal.liberties);
  return false;
}
function captureWithin(initial,game,goal,remaining,counter){
  counter.nodes++;
  if(meets(initial,game,goal))return true;
  if(!remaining||game.phase!=='playing')return false;
  const attack=game.turn===goal.color;
  for(const move of all(game)){const verdict=captureWithin(initial,next(game,move),goal,remaining-1,counter);if(attack&&verdict)return true;if(!attack&&!verdict)return false;}
  return !attack;
}
function solve(game,goal){
  const actions=all(game),counter={nodes:0},values=[];
  if(goal.type==='capture-horizon'){
    for(const move of actions)values.push({move,value:captureWithin(game,next(game,move),goal,goal.plies-1,counter)?1:0});
  }else if(goal.type==='liberties-one-ply'){
    for(const move of actions)values.push({move,value:meets(game,next(game,move),goal)?1:0});
  }else if(goal.type==='material-two-ply'){
    for(const move of actions){const child=next(game,move);let worst=Infinity;for(const reply of child.phase==='playing'?all(child):[null]){const response=child.phase==='playing'?next(child,reply):child;counter.nodes++;worst=Math.min(worst,gain(game,response,goal.color));}values.push({move,value:worst});}
  }else if(goal.type==='area-one-ply'){
    for(const move of actions){const score=E.score(next(game,move)),sign=goal.color===1?1:-1;values.push({move,value:(score.black-score.white)*sign});counter.nodes++;}
  }else if(goal.type==='legal-ko-control'){
    for(const move of actions)values.push({move,value:move===null?0:1});
  }else throw Error('Unknown frozen objective');
  const best=Math.max(...values.map(row=>row.value));
  return{best,accepted:values.filter(row=>row.value===best).map(row=>row.move),values,nodes:counter.nodes};
}
module.exports={solve};
