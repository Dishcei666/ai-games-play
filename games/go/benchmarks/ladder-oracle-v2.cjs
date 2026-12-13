'use strict';
// Independent finite objective oracle. Never import the AI or its proof solver.
// Attack is restricted to the declared region; defense and pass are full-board.
const E=require('../engine.js');
const VERSION='ladder-finite-oracle-v2';
function play(game,move){const result=move===null?E.pass(game):E.play(game,move);return result.ok?result.game:null;}
function answer(game,spec){
  const initial=game.board.slice(),captures={...game.captures},target=new Set(spec.targets);
  let nodes=0,koEdges=0;const cache=new Map();
  function won(position){
    const present=i=>position.board[i]===initial[i];
    if(spec.mode==='any'?[...target].every(present):[...target].some(present))return false;
    return position.captures[spec.color]-captures[spec.color]-(position.captures[3-spec.color]-captures[3-spec.color])>=1;
  }
  function visit(position,remaining){
    nodes++;if(won(position))return 'win';
    if(!remaining||position.phase!=='playing')return 'loss';
    // Positional repetition requires an intervening capture. Before any capture
    // the finite state is therefore independent of the order that reached it.
    const quiet=position.captures[1]===captures[1]&&position.captures[2]===captures[2];
    const key=quiet?remaining+':'+position.turn+':'+position.phase+':'+position.passes+':'+position.board.join(''):null;
    if(key&&cache.has(key))return cache.get(key);
    const points=position.turn===spec.color?spec.region:Array.from({length:position.board.length},(_,i)=>i);
    let sawKo=false;
    function finish(status){if(key)cache.set(key,status);return status;}
    for(const move of points){
      if(move===null||position.board[move])continue;
      const transition=move===null?null:E.play(position,move),next=transition?.ok?transition.game:null;
      if(!next){if(transition?.code==='superko'){sawKo=true;koEdges++;}continue;}
      const result=visit(next,remaining-1);
      if(position.turn===spec.color&&result==='win')return finish('win');
      if(position.turn!==spec.color&&result!=='win')return finish(result);
    }
    const passed=play(position,null);
    if(passed){const result=visit(passed,remaining-1);if(position.turn===spec.color&&result==='win')return finish('win');if(position.turn!==spec.color&&result!=='win')return finish(result);}
    // The defender has no escape only when every legal reply and pass wins for
    // the attacker. The attacker instead needs one winning legal continuation.
    if(position.turn!==spec.color&&passed)return finish('win');
    // A banned repetition is not a legal win, but its effect is explicit rather
    // than silently converting it into a clean perpetual escape certificate.
    return finish(sawKo?'ko':'loss');
  }
  const roots=spec.rootMoves.map(move=>{const result=E.play(game,move);if(result.ok)return{move,status:visit(result.game,spec.maxPlies-1)};if(result.code==='superko')koEdges++;return{move,status:result.code==='superko'?'ko':'illegal'};});
  return{acceptedMoves:roots.filter(x=>x.status==='win').map(x=>x.move),roots,nodes,koEdges};
}
module.exports=Object.freeze({VERSION,answer});
