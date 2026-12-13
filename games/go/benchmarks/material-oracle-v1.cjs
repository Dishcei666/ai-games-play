'use strict';
// Independent finite capture/material oracle. Never import AI or runtime proofs.
// The answer is limited to declared roots, attack region, defense and horizon.
const E=require('../engine.js');
const VERSION='material-finite-oracle-v1';
function answer(game,spec){
  if(!game||game.phase!=='playing'||spec?.type!=='capture'||![1,2].includes(spec.color)||spec.color!==game.turn)throw Error('Material oracle requires an active attacker');
  const size=game.size,initial=game.board.slice(),initialCaptures={...game.captures},targets=[...new Set(spec.targets||[])].sort((a,b)=>a-b),target=new Set(targets);
  if(!targets.length||targets.some(i=>!Number.isInteger(i)||i<0||i>=size*size||initial[i]!==3-spec.color))throw Error('Invalid material target');
  const group=E.groupAt(initial,targets[0],size);if(targets.length!==group.stones.length||targets.some(i=>!group.stones.includes(i)))throw Error('Material target must be one complete initial chain');
  const minNetGain=spec.minNetGain===undefined?1:spec.minNetGain,region=[...new Set(spec.region||[])].sort((a,b)=>a-b),rootMoves=[...new Set(spec.rootMoves||[])],maxPlies=spec.maxPlies;
  if(!Number.isInteger(minNetGain)||minNetGain<1||!Number.isInteger(maxPlies)||maxPlies<1||maxPlies>12||!region.length||!rootMoves.length||rootMoves.some(i=>!region.includes(i)))throw Error('Invalid finite material scope');
  let nodes=0,koEdges=0;const cache=new Map();
  function play(position,move){const result=move===null?E.pass(position):E.play(position,move);return result.ok?result.game:null;}
  function visit(position,remaining,capturedTargets){
    nodes++;
    const removed=new Set(capturedTargets),captured=spec.mode==='any'?targets.some(i=>removed.has(i)||position.board[i]!==3-spec.color):targets.every(i=>removed.has(i)||position.board[i]!==3-spec.color);
    const net=position.captures[spec.color]-initialCaptures[spec.color]-(position.captures[3-spec.color]-initialCaptures[3-spec.color]);
    if(captured&&net>=minNetGain)return 'win';
    if(!remaining||position.phase!=='playing')return 'loss';
    // Once a capture occurs, positional repetition depends on the path. Do not
    // reuse a quiet-state answer across different full superko histories.
    const quiet=position.captures[1]===initialCaptures[1]&&position.captures[2]===initialCaptures[2];
    const key=quiet?remaining+':'+position.turn+':'+position.phase+':'+position.passes+':'+position.board.join(''):null;
    if(key&&cache.has(key))return cache.get(key);
    const points=position.turn===spec.color?region:Array.from({length:size*size},(_,i)=>i);let sawKo=false;
    const finish=status=>{if(key)cache.set(key,status);return status;};
    for(const move of points){
      if(!Number.isInteger(move)||position.board[move])continue;
      const transition=E.play(position,move),next=transition.ok?transition.game:null;
      if(!next){if(transition.code==='superko'){sawKo=true;koEdges++;}continue;}
      const nextRemoved=new Set(removed);for(const i of targets)if(next.board[i]!==initial[i])nextRemoved.add(i);
      const result=visit(next,remaining-1,[...nextRemoved]);
      if(position.turn===spec.color&&result==='win')return finish('win');
      if(position.turn!==spec.color&&result!=='win')return finish(result);
    }
    const passed=play(position,null);
    if(passed){const result=visit(passed,remaining-1,capturedTargets);if(position.turn===spec.color&&result==='win')return finish('win');if(position.turn!==spec.color&&result!=='win')return finish(result);}
    if(position.turn!==spec.color&&passed)return finish('win');
    return finish(sawKo?'ko':'loss');
  }
  const roots=rootMoves.map(move=>{const result=E.play(game,move);if(result.ok){const removed=targets.filter(i=>result.game.board[i]!==initial[i]);return{move,status:visit(result.game,maxPlies-1,removed)};}if(result.code==='superko')koEdges++;return{move,status:result.code==='superko'?'ko':'illegal'};});
  return{version:VERSION,acceptedMoves:roots.filter(x=>x.status==='win').map(x=>x.move),roots,nodes,koEdges,minNetGain};
}
module.exports=Object.freeze({VERSION,answer});
