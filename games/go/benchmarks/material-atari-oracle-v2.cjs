'use strict';
// Independent exhaustive continuous-atari material oracle. Rules are the only import.
// There is no time/node cutoff: ko boundaries stay explicit and are never wins.
const E=require('../engine.js');
const VERSION='material-atari-oracle-v2',DEPTHS=Object.freeze([3,5,7,9]);
function answer(game,spec){
  if(!game||game.phase!=='playing'||spec?.type!=='capture'||![1,2].includes(spec.color)||spec.color!==game.turn)throw Error('Material atari oracle requires an active attacker');
  const size=game.size,initial=game.board.slice(),initialCaptures={...game.captures},defender=3-spec.color;
  const targets=[...new Set(spec.targets||[])].sort((a,b)=>a-b),targetSet=new Set(targets),minNetGain=spec.minNetGain===undefined?targets.length:spec.minNetGain;
  if(!targets.length||targets.some(i=>!Number.isInteger(i)||i<0||i>=size*size||initial[i]!==defender))throw Error('Invalid material target');
  const initialGroup=E.groupAt(initial,targets[0],size);
  if(initialGroup.stones.length!==targets.length||targets.some(i=>!initialGroup.stones.includes(i))||initialGroup.liberties.length!==2)throw Error('Material target must be one complete two-liberty initial chain');
  const region=[...new Set(spec.region||[])].sort((a,b)=>a-b),rootMoves=[...new Set(spec.rootMoves||[])];
  if(!Number.isInteger(minNetGain)||minNetGain<1||!region.length||!rootMoves.length||region.some(i=>!Number.isInteger(i)||i<0||i>=size*size)||rootMoves.some(i=>!region.includes(i)))throw Error('Invalid material atari scope');
  const regionSet=new Set(region);
  function removedAfter(removed,position){const next=new Set(removed);for(const i of targets)if(position.board[i]!==initial[i])next.add(i);return next;}
  function activeTargets(position,removed){return targets.filter(i=>!removed.has(i)&&position.board[i]===defender);}
  function targetLiberties(position,removed){
    const liberties=new Set();for(const i of activeTargets(position,removed))for(const point of E.groupAt(position.board,i,size).liberties)if(regionSet.has(point))liberties.add(point);
    return[...liberties].sort((a,b)=>a-b);
  }
  function continuesAttack(before,transition,removed){
    if(transition.captured.some(i=>targetSet.has(i)&&!removed.has(i)))return true;
    const nextRemoved=removedAfter(removed,transition.game);
    return activeTargets(transition.game,nextRemoved).some(i=>E.groupAt(transition.game.board,i,size).liberties.length===1);
  }
  function solveRoot(move,plies){
    let nodes=0,koEdges=0;const cache=new Map();
    const initialTransition=E.play(game,move),rootLiberties=targetLiberties(game,new Set());
    function finish(status,net=null,ownCaptured=null,winningLeaves=0){return{status,worstNet:net,maxDefenderCaptures:ownCaptured,winningLeaves};}
    function mergeWinning(children){
      const wins=children.filter(x=>x.status==='win');
      return finish('win',Math.min(...wins.map(x=>x.worstNet)),Math.max(...wins.map(x=>x.maxDefenderCaptures)),wins.reduce((sum,x)=>sum+x.winningLeaves,0));
    }
    function visit(position,remaining,removed){
      nodes++;
      const net=position.captures[spec.color]-initialCaptures[spec.color]-(position.captures[defender]-initialCaptures[defender]),ownCaptured=position.captures[defender]-initialCaptures[defender];
      if(removed.size===targets.length)return net>=minNetGain?finish('win',net,ownCaptured,1):finish('loss');
      if(!remaining||position.phase!=='playing')return finish('loss');
      // Captures make future superko legality path-dependent. Quiet transpositions
      // cannot recreate an earlier board because every play only adds a stone.
      const quiet=position.captures[1]===initialCaptures[1]&&position.captures[2]===initialCaptures[2];
      const key=quiet?remaining+':'+position.turn+':'+position.phase+':'+position.passes+':'+position.board.join('')+':'+[...removed].join(','):null;
      if(key&&cache.has(key))return cache.get(key);
      const attacker=position.turn===spec.color,children=[];let sawKo=false;
      function done(result){if(key)cache.set(key,result);return result;}
      if(attacker){
        for(const candidate of targetLiberties(position,removed)){
          const transition=E.play(position,candidate);
          if(!transition.ok){if(transition.code==='superko'){sawKo=true;koEdges++;}continue;}
          if(!continuesAttack(position,transition,removed))continue;
          const child=visit(transition.game,remaining-1,removedAfter(removed,transition.game));children.push(child);
          if(child.status==='win')return done(child);
        }
        return done(finish(sawKo||children.some(x=>x.status==='ko')?'ko':'loss'));
      }
      let sawPass=false;
      for(let candidate=0;candidate<=size*size;candidate++){
        const transition=candidate===size*size?E.pass(position):position.board[candidate]?null:E.play(position,candidate);
        if(candidate<size*size&&!position.board[candidate]&&!transition.ok){if(transition.code==='superko'){sawKo=true;koEdges++;}continue;}
        if(!transition)continue;
        if(candidate===size*size)sawPass=true;
        const child=visit(transition.game,remaining-1,removedAfter(removed,transition.game));children.push(child);
        if(child.status==='loss')return done(child);
      }
      if(children.length&&children.every(x=>x.status==='win')&&!sawKo)return done(mergeWinning(children));
      if(sawKo||children.some(x=>x.status==='ko'))return done(finish('ko'));
      // Pass is always a legal defense while playing; keep this guard explicit
      // rather than converting an empty/missing defense into a forced win.
      return done(finish(sawPass&&children.length?'win':'loss'));
    }
    let result;
    if(!initialTransition.ok){if(initialTransition.code==='superko')koEdges++;result=finish(initialTransition.code==='superko'?'ko':'illegal');}
    else if(!rootLiberties.includes(move)||!continuesAttack(game,initialTransition,new Set()))result=finish('policy');
    else result=visit(initialTransition.game,plies-1,removedAfter(new Set(),initialTransition.game));
    return{plies,status:result.status,nodes,koEdges,worstNet:result.worstNet,maxDefenderCaptures:result.maxDefenderCaptures,winningLeaves:result.winningLeaves,exhaustive:true};
  }
  const roots=rootMoves.map(move=>{
    const depths=DEPTHS.map(plies=>solveRoot(move,plies)),winning=depths.find(x=>x.status==='win'),last=depths.at(-1);
    return{move,shortestDepth:winning?.plies??null,status:last.status,illegalCode:last.status==='illegal'?E.play(game,move).code??'illegal':null,depths};
  });
  return{
    version:VERSION,attackPolicy:'target-current-liberties-capture-or-atari-v2',defenseScope:'full-board-and-pass',depths:DEPTHS.slice(),minNetGain,
    acceptedMoves:roots.filter(x=>x.shortestDepth!==null).map(x=>x.move),
    rejectedMoves:roots.filter(x=>x.shortestDepth===null&&['loss','policy'].includes(x.status)).map(x=>x.move),
    unknownMoves:roots.filter(x=>x.status==='ko').map(x=>x.move),illegalMoves:roots.filter(x=>x.status==='illegal').map(x=>x.move),roots,
    nodes:roots.reduce((sum,root)=>sum+root.depths.reduce((n,x)=>n+x.nodes,0),0),koEdges:roots.reduce((sum,root)=>sum+root.depths.reduce((n,x)=>n+x.koEdges,0),0),nodeLimit:null,truncated:false
  };
}
module.exports=Object.freeze({VERSION,DEPTHS,answer});
