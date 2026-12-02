(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CheckersEngine=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const VERSION=1,RULE_VERSION='two-player-camps-v2',LEGACY_RULE_VERSION='two-player-camps-v1',MAX_MOVES=600;
  const DIRS=[[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]],nodes=[],lookup=new Map();
  for(let r=-8;r<=8;r++)for(let q=-8;q<=8;q++){
    const s=-q-r,a=[Math.abs(q),Math.abs(r),Math.abs(s)];
    if(Math.max(...a)<=8&&a.filter(v=>v>4).length<=1){const id=nodes.length,n=Object.freeze({id,q,r,s,x:400+(q+r/2)*52,y:416+r*45,camp:r>4?1:r< -4?2:0});nodes.push(n);lookup.set(q+','+r,id);}
  }
  Object.freeze(nodes);
  const camps=[0,1,2].map(side=>nodes.filter(n=>n.camp===side).map(n=>n.id));
  const home=side=>[0,1,2].includes(side)?camps[side].slice():[],goal=side=>home(3-side);
  const inside=id=>Number.isInteger(id)&&id>=0&&id<nodes.length;
  const at=(q,r)=>lookup.get(q+','+r);
  const other=side=>3-side;
  const positionKey=(board,turn)=>turn+':'+board.join('');
  function moveLimit(ruleVersion=RULE_VERSION){
    if(ruleVersion===RULE_VERSION)return MAX_MOVES;
    if(ruleVersion===LEGACY_RULE_VERSION)return 1200;
    throw Error('规则版本无效');
  }
  function createGame({first=1,ruleVersion=RULE_VERSION}={}){
    if(![1,2].includes(first))throw Error('先手无效');
    moveLimit(ruleVersion);
    const board=nodes.map(n=>n.camp),key=positionKey(board,first);
    return{version:VERSION,ruleVersion,first,board,turn:first,moves:[],repeats:{[key]:1},status:'playing',winner:null,reason:null,lastMove:null};
  }
  function campAllowed(from,to,side,ruleVersion){
    if(nodes[from].camp===other(side)&&nodes[to].camp!==other(side))return false;
    return ruleVersion!==LEGACY_RULE_VERSION||nodes[from].camp===side||nodes[to].camp!==side;
  }
  function goalResult(board,side,ruleVersion=RULE_VERSION){
    if(side!==1&&side!==2)return null;
    const target=camps[other(side)];
    let own=0;
    for(const id of target){
      if(board[id]===side)own++;
      else if(board[id]!==other(side))return null;
    }
    if(own===target.length)return 'goal';
    return own&&ruleVersion===RULE_VERSION?'anti-block':null;
  }
  function validatePath(board,side,path,ruleVersion=RULE_VERSION){
    if(!Array.isArray(board)||board.length!==121||![1,2].includes(side)||!Array.isArray(path)||path.length<2||path.length>121||!path.every(inside)||new Set(path).size!==path.length||board[path[0]]!==side)return false;
    const occupied=board.slice();occupied[path[0]]=0;let jumping=false;
    for(let k=1;k<path.length;k++){
      const from=nodes[path[k-1]],to=nodes[path[k]],dq=to.q-from.q,dr=to.r-from.r;
      if(occupied[to.id]||!campAllowed(from.id,to.id,side,ruleVersion))return false;
      if(DIRS.some(([q,r])=>q===dq&&r===dr)){if(k!==1||path.length!==2)return false;}
      else if(DIRS.some(([q,r])=>q*2===dq&&r*2===dr)){const mid=at(from.q+dq/2,from.r+dr/2);if(mid===undefined||!occupied[mid])return false;jumping=true;}
      else return false;
      if(k>1&&!jumping)return false;
    }
    return true;
  }
  function getLegalMovesFrom(board,from,side=board[from],ruleVersion=RULE_VERSION){
    if(!inside(from)||![1,2].includes(side)||board[from]!==side)return[];
    const result=[],occupied=board.slice();occupied[from]=0;
    for(const[dq,dr]of DIRS){const to=at(nodes[from].q+dq,nodes[from].r+dr);if(to!==undefined&&!occupied[to]&&campAllowed(from,to,side,ruleVersion))result.push({from,to,path:[from,to],kind:'step'});}
    const queue=[[from]],visited=new Set([from]);
    for(let i=0;i<queue.length;i++){const path=queue[i],n=nodes[path.at(-1)];for(const[dq,dr]of DIRS){const mid=at(n.q+dq,n.r+dr),to=at(n.q+2*dq,n.r+2*dr);if(mid!==undefined&&to!==undefined&&occupied[mid]&&!occupied[to]&&!visited.has(to)&&campAllowed(n.id,to,side,ruleVersion)){visited.add(to);const next=[...path,to];queue.push(next);result.push({from,to,path:next,kind:'jump'});}}}
    return result;
  }
  function legalMoves(board,side,ruleVersion=RULE_VERSION){return board.flatMap((piece,id)=>piece===side?getLegalMovesFrom(board,id,side,ruleVersion):[]);}
  function continuations(board,side,path,ruleVersion=RULE_VERSION){
    if(!Array.isArray(path)||!path.length)return[];
    const start=path[0],from=path.at(-1),occupied=board.slice();occupied[start]=0;
    if(path.length>1&&!validatePath(board,side,path,ruleVersion))return[];
    const result=[];
    if(path.length===1){for(const move of getLegalMovesFrom(board,start,side,ruleVersion))if(move.path.length===2)result.push(move);return result;}
    const a=nodes[path[0]],b=nodes[path[1]];if(Math.max(Math.abs(a.q-b.q),Math.abs(a.r-b.r),Math.abs(a.s-b.s))===1)return[];
    for(const[dq,dr]of DIRS){const n=nodes[from],mid=at(n.q+dq,n.r+dr),to=at(n.q+dq*2,n.r+dr*2);if(mid!==undefined&&to!==undefined&&occupied[mid]&&!occupied[to]&&!path.includes(to)&&campAllowed(from,to,side,ruleVersion))result.push({from:start,to,path:[...path,to],kind:'jump'});}
    return result;
  }
  function applyBoard(board,move){const next=board.slice();next[move.to]=next[move.from];next[move.from]=0;return next;}
  function play(game,move){
    const ruleVersion=game.ruleVersion??RULE_VERSION,limit=moveLimit(ruleVersion);
    if(game.status!=='playing'||game.moves.length>=limit||!move||move.from!==move.path?.[0]||move.to!==move.path?.at(-1)||!validatePath(game.board,game.turn,move.path,ruleVersion))return null;
    const board=applyBoard(game.board,move),side=game.turn,turn=other(side),record={side,from:move.from,to:move.to,path:move.path.slice()},moves=[...game.moves,record],key=positionKey(board,turn),repeats={...game.repeats,[key]:(game.repeats[key]||0)+1};
    let reason=goalResult(board,side,ruleVersion),winner=reason?side:null;
    // Returning to one's own camp can fill the last gap and give the other side a win.
    if(!reason&&ruleVersion===RULE_VERSION){reason=goalResult(board,turn,ruleVersion);if(reason)winner=turn;}
    let status=winner?'won':'playing';
    if(!winner&&(repeats[key]>=3||moves.length>=limit)){status='draw';winner=0;reason=repeats[key]>=3?'repetition':'move-limit';}
    if(status==='playing'&&!legalMoves(board,turn,ruleVersion).length){status='draw';winner=0;reason='blocked';}
    return{...game,ruleVersion,board,turn,moves,repeats,status,winner,reason,lastMove:record};
  }
  function forfeit(game,loser=game.turn){if(game.status!=='playing'||loser!==game.turn)return null;return{...game,status:'won',winner:other(loser),reason:'resign'};}
  function replay(first,moves,ruleVersion=RULE_VERSION){let game=createGame({first,ruleVersion});if(!Array.isArray(moves)||moves.length>moveLimit(ruleVersion))throw Error('棋谱长度无效');for(const move of moves){if(move.side!==game.turn)throw Error('棋谱次序无效');const next=play(game,move);if(!next)throw Error('棋谱含非法走法');game=next;}return game;}
  function undo(game,count=1){if(!Number.isInteger(count)||count<1||count>game.moves.length)return null;return replay(game.first,game.moves.slice(0,-count),game.ruleVersion);}
  function checkedMeta(meta={}){
    const result={mode:meta.mode??'ai',playerSide:meta.playerSide??1,difficulty:meta.difficulty??'medium',elapsed:meta.elapsed??0,paused:meta.paused??false,id:meta.id??'default'};
    if(!['ai','local'].includes(result.mode)||![1,2].includes(result.playerSide)||!['easy','medium','hard','master'].includes(result.difficulty)||!Number.isSafeInteger(result.elapsed)||result.elapsed<0||result.elapsed>31536000000||typeof result.paused!=='boolean'||typeof result.id!=='string'||result.id.length>100)throw Error('棋局设置无效');return result;
  }
  function serializeState(game,meta){
    const data=checkedMeta(meta),verified=replay(game.first,game.moves,game.ruleVersion);
    const expected=game.reason==='resign'?forfeit(verified,verified.turn):verified;
    if(!expected||['board','turn','status','winner','reason'].some(k=>JSON.stringify(game[k])!==JSON.stringify(expected[k])))throw Error('棋盘与棋谱不一致');
    return JSON.stringify({version:VERSION,ruleVersion:verified.ruleVersion,first:game.first,moves:game.moves,reason:game.reason,...data});
  }
  function deserializeState(text){
    if(typeof text!=='string'||text.length>700000)throw Error('存档过大');
    const data=JSON.parse(text);
    if(!data||data.version!==VERSION||![RULE_VERSION,LEGACY_RULE_VERSION].includes(data.ruleVersion))throw Error('存档版本无效');
    if(['first','moves','reason','mode','playerSide','difficulty','elapsed','paused','id'].some(k=>!Object.hasOwn(data,k)))throw Error('存档字段缺失');
    const meta=checkedMeta(data);
    let game=replay(data.first,data.moves,data.ruleVersion);
    if(data.reason==='resign')game=forfeit(game,game.turn);
    else if(data.reason!==game.reason)throw Error('终局原因无效');
    if(!game)throw Error('终局无效');
    return{game,meta};
  }
  function distance(a,b){const n=nodes[a],m=nodes[b];return Math.max(Math.abs(n.q-m.q),Math.abs(n.r-m.r),Math.abs(n.s-m.s));}
  return Object.freeze({VERSION,RULE_VERSION,LEGACY_RULE_VERSION,MAX_MOVES,moveLimit,nodes,DIRS,home,goal,goalResult,at,other,createGame,validatePath,getLegalMovesFrom,legalMoves,continuations,applyBoard,play,forfeit,replay,undo,serializeState,deserializeState,distance});
});
