(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.TetrisEngine=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const VERSION=1,WIDTH=10,HEIGHT=24,HIDDEN=4,LOCK_DELAY=500,MAX_RESETS=15,MAX_VALUE=1e9;
  const TYPES=Object.freeze(['I','O','T','S','Z','J','L']);
  const BASE={I:[[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]],O:[[1,1],[1,1]],T:[[0,1,0],[1,1,1],[0,0,0]],S:[[0,1,1],[1,1,0],[0,0,0]],Z:[[1,1,0],[0,1,1],[0,0,0]],J:[[1,0,0],[1,1,1],[0,0,0]],L:[[0,0,1],[1,1,1],[0,0,0]]};
  const SHAPES={};
  for(const type of TYPES){let matrix=BASE[type];SHAPES[type]=[];for(let turn=0;turn<4;turn++){const points=[];for(let y=0;y<matrix.length;y++)for(let x=0;x<matrix.length;x++)if(matrix[y][x])points.push(Object.freeze({x,y}));SHAPES[type].push(Object.freeze(points));matrix=matrix[0].map((_,x)=>matrix.map(row=>row[x]).reverse());}Object.freeze(SHAPES[type]);}Object.freeze(SHAPES);
  const int=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const interval=level=>Math.max(65,Math.round(900*Math.pow(.8,level-1)));
  const add=(a,b)=>Math.min(MAX_VALUE,a+b);
  function cells(active){return active&&TYPES.includes(active.type)&&int(active.rotation,0,3)&&Number.isInteger(active.x)&&Number.isInteger(active.y)?SHAPES[active.type][active.rotation].map(p=>({x:p.x+active.x,y:p.y+active.y})):[];}
  function fits(board,active){const points=cells(active);return points.length===4&&points.every(p=>p.x>=0&&p.x<WIDTH&&p.y>=0&&p.y<HEIGHT&&!board[p.y][p.x]);}
  function grounded(game){return!!game.active&&!fits(game.board,{...game.active,y:game.active.y+1});}
  function nextRandom(game){game.rngState=(Math.imul(game.rngState,1664525)+1013904223)>>>0;return game.rngState/4294967296;}
  function take(game){if(!game.bag.length){game.bag=TYPES.slice();for(let i=game.bag.length-1;i>0;i--){const j=Math.floor(nextRandom(game)*(i+1));[game.bag[i],game.bag[j]]=[game.bag[j],game.bag[i]];}}return game.bag.pop();}
  function spawn(type){return{type,rotation:0,x:type==='O'?4:3,y:HIDDEN-1};}
  function copy(game){return{...game,active:game.active?{...game.active}:null,next:game.next.slice(),bag:game.bag.slice()};}
  function enter(game,type){game.active=spawn(type);game.gravityMs=0;game.lockMs=0;game.lockResets=0;if(!fits(game.board,game.active)){game.status='ended';game.reason='spawn-blocked';game.active=null;}return game;}
  function createGame(options={}){
    if(!object(options))throw Error('方块配置无效');
    const startLevel=options.startLevel===undefined?1:options.startLevel;
    const seed=options.seed===undefined?1:options.seed;
    if(!int(startLevel,1,20)||!int(seed,0,0xffffffff))throw Error('方块配置无效');
    const game={version:VERSION,board:Array.from({length:HEIGHT},()=>Array(WIDTH).fill(0)),active:null,next:[],bag:[],hold:null,canHold:true,rngState:seed>>>0,score:0,lines:0,level:startLevel,startLevel,pieces:0,combo:-1,backToBack:false,status:'playing',reason:null,gravityMs:0,lockMs:0,lockResets:0,eventId:0,lastEvent:null};
    const first=take(game);while(game.next.length<5)game.next.push(take(game));return enter(game,first);
  }
  function activeMove(game,active,reset){
    if(!fits(game.board,active))return game;
    const next={...game,active};
    if(reset&&grounded(game)&&game.lockResets<MAX_RESETS){next.lockMs=0;next.lockResets++;}
    if(!grounded(next))next.lockMs=0;
    return next;
  }
  function move(game,dx){if(!game||game.status!=='playing'||!game.active||![-1,1].includes(dx))return game;return activeMove(game,{...game.active,x:game.active.x+dx},true);}
  function rotate(game,direction=1){
    if(!game||game.status!=='playing'||!game.active||![-1,1].includes(direction)||game.active.type==='O')return game;
    const rotation=(game.active.rotation+direction+4)%4;
    // A compact documented wall/floor kick scheme, not official SRS.
    const kicks=game.active.type==='I'?[[0,0],[-1,0],[1,0],[-2,0],[2,0],[0,-1],[0,-2]]:[[0,0],[-1,0],[1,0],[0,-1],[-2,0],[2,0],[0,-2]];
    for(const[dx,dy]of kicks){const active={...game.active,rotation,x:game.active.x+dx,y:game.active.y+dy};if(fits(game.board,active))return activeMove(game,active,true);}
    return game;
  }
  function softDrop(game){
    if(!game||game.status!=='playing'||!game.active)return game;
    const next=activeMove(game,{...game.active,y:game.active.y+1},false);return next===game?game:{...next,score:add(next.score,1),gravityMs:0,lockMs:0};
  }
  function ghost(game){if(!game||game.status!=='playing'||!game.active)return null;let active={...game.active};while(fits(game.board,{...active,y:active.y+1}))active.y++;return active;}
  function lock(game,dropDistance=0){
    const next=copy(game),points=cells(next.active),top=points.some(p=>p.y<HIDDEN);next.board=game.board.map(row=>row.slice());
    for(const p of points)next.board[p.y][p.x]=TYPES.indexOf(next.active.type)+1;
    const rows=[];for(let y=0;y<HEIGHT;y++)if(next.board[y].every(Boolean))rows.push(y);
    next.board=next.board.filter((_,y)=>!rows.includes(y));while(next.board.length<HEIGHT)next.board.unshift(Array(WIDTH).fill(0));
    const cleared=rows.length,wasB2B=next.backToBack;next.combo=cleared?add(next.combo,1):-1;
    const base=[0,100,300,500,800][cleared]||0;
    const pointsWon=Math.min(MAX_VALUE,Math.round(base*game.level*(cleared===4&&wasB2B?1.5:1))+(cleared?Math.max(0,next.combo)*50*game.level:0));
    next.score=add(next.score,pointsWon);next.lines=add(next.lines,cleared);next.level=Math.min(20,next.startLevel+Math.floor(next.lines/10));next.pieces=add(next.pieces,1);
    if(cleared)next.backToBack=cleared===4;
    const attack=cleared?Math.min(12,[0,0,1,2,4][cleared]+(cleared===4&&wasB2B?1:0)+Math.floor(Math.max(0,next.combo)/2)):0;
    next.eventId=add(next.eventId,1);next.lastEvent={id:next.eventId,kind:'lock',cleared,attack,rows,dropDistance,score:pointsWon};next.canHold=true;
    if(top){next.active=null;next.status='ended';next.reason='lock-out';next.gravityMs=0;next.lockMs=0;next.lockResets=0;return next;}
    const type=next.next.shift();next.next.push(take(next));return enter(next,type);
  }
  function hardDrop(game){if(!game||game.status!=='playing'||!game.active)return game;const active=ghost(game),distance=active.y-game.active.y;return lock({...game,active,score:add(game.score,distance*2)},distance);}
  function hold(game){
    if(!game||game.status!=='playing'||!game.active||!game.canHold)return game;
    const next=copy(game),previous=next.hold;next.hold=next.active.type;
    const type=previous||next.next.shift();if(!previous)next.next.push(take(next));enter(next,type);next.canHold=false;return next;
  }
  function advance(game,ms){
    if(!game||game.status!=='playing'||!game.active||!Number.isFinite(ms)||ms<=0)return game;
    let next=copy(game),remaining=Math.min(60000,ms),iterations=0;
    while(remaining>1e-7&&next.status==='playing'&&++iterations<5000){
      const onGround=grounded(next),gravity=interval(next.level),toFall=Math.max(0,gravity-next.gravityMs),toLock=onGround?Math.max(0,LOCK_DELAY-next.lockMs):Infinity;
      const slice=Math.min(remaining,toFall,toLock);next.gravityMs+=slice;if(onGround)next.lockMs+=slice;else next.lockMs=0;remaining-=slice;
      if(onGround&&next.lockMs>=LOCK_DELAY-1e-7){next=lock(next);continue;}
      if(next.gravityMs>=gravity-1e-7){next.gravityMs=0;const active={...next.active,y:next.active.y+1};if(fits(next.board,active)){next.active=active;next.lockMs=0;}continue;}
      if(slice===0)break;
    }
    return next;
  }
  function addGarbage(game,holes){
    if(!game||game.status!=='playing'||!Array.isArray(holes)||holes.length===0||holes.length>40||!Array.from(holes).every(h=>int(h,0,WIDTH-1)))return game;
    const next=copy(game);next.board=game.board.map(row=>row.slice());let overflow=false;
    for(const hole of holes){if(next.board.shift().some(Boolean))overflow=true;next.board.push(Array.from({length:WIDTH},(_,x)=>x===hole?0:8));}
    if(overflow||!fits(next.board,next.active)){next.status='ended';next.reason='garbage-overflow';next.active=null;next.gravityMs=0;next.lockMs=0;next.lockResets=0;}
    return next;
  }
  function validateGame(game){
    if(!object(game)||game.version!==VERSION||!Array.isArray(game.board)||game.board.length!==HEIGHT||!Array.from(game.board).every(row=>Array.isArray(row)&&row.length===WIDTH&&Array.from(row).every(v=>int(v,0,8))))return false;
    if(!Array.isArray(game.next)||game.next.length!==5||!Array.from(game.next).every(t=>TYPES.includes(t))||!Array.isArray(game.bag)||game.bag.length>7||!Array.from(game.bag).every(t=>TYPES.includes(t))||new Set(game.bag).size!==game.bag.length)return false;
    if(!(game.hold===null||TYPES.includes(game.hold))||typeof game.canHold!=='boolean'||!int(game.rngState,0,0xffffffff)||!int(game.startLevel,1,20)||!int(game.lines,0,MAX_VALUE)||!int(game.level,1,20)||game.level!==Math.min(20,game.startLevel+Math.floor(game.lines/10)))return false;
    if(!['score','pieces','eventId'].every(k=>int(game[k],0,MAX_VALUE))||game.eventId!==game.pieces||game.lines>game.pieces*4||!int(game.combo,-1,MAX_VALUE)||typeof game.backToBack!=='boolean'||!Number.isFinite(game.gravityMs)||game.gravityMs<0||game.gravityMs>=interval(game.level)+1e-7||!Number.isFinite(game.lockMs)||game.lockMs<0||game.lockMs>LOCK_DELAY||!int(game.lockResets,0,MAX_RESETS))return false;
    if(!['playing','ended'].includes(game.status)||!(game.reason===null||['spawn-blocked','lock-out','garbage-overflow'].includes(game.reason)))return false;
    if(game.status==='playing'){if(game.reason!==null||!object(game.active)||!fits(game.board,game.active)||!int(game.active.x,-4,WIDTH)||!int(game.active.y,0,HEIGHT-1))return false;}
    else if(game.active!==null||game.reason===null)return false;
    if(game.lastEvent!==null){const e=game.lastEvent;if(!object(e)||e.id!==game.eventId||e.kind!=='lock'||!int(e.cleared,0,4)||!int(e.attack,0,12)||!Array.isArray(e.rows)||e.rows.length!==e.cleared||new Set(e.rows).size!==e.rows.length||!Array.from(e.rows).every(r=>int(r,0,HEIGHT-1))||!int(e.dropDistance,0,HEIGHT)||!int(e.score,0,MAX_VALUE))return false;}
    else if(game.eventId!==0)return false;
    return true;
  }
  function serializeState(game){if(!validateGame(game))throw Error('方块状态无效');return JSON.stringify({version:VERSION,game});}
  function deserializeState(raw){
    if(typeof raw==='string'&&raw.length>32000)throw Error('方块存档过大');const value=typeof raw==='string'?JSON.parse(raw):raw;
    const game=object(value)&&Object.hasOwn(value,'game')?(value.version===VERSION?value.game:null):value;
    if(!validateGame(game))throw Error('方块存档不兼容或损坏');
    // Whitelist engine fields: never preserve arbitrary input properties.
    return{version:VERSION,board:game.board.map(row=>row.slice()),active:game.active?{type:game.active.type,rotation:game.active.rotation,x:game.active.x,y:game.active.y}:null,next:game.next.slice(),bag:game.bag.slice(),hold:game.hold,canHold:game.canHold,rngState:game.rngState,score:game.score,lines:game.lines,level:game.level,startLevel:game.startLevel,pieces:game.pieces,combo:game.combo,backToBack:game.backToBack,status:game.status,reason:game.reason,gravityMs:game.gravityMs,lockMs:game.lockMs,lockResets:game.lockResets,eventId:game.eventId,lastEvent:game.lastEvent?{id:game.lastEvent.id,kind:game.lastEvent.kind,cleared:game.lastEvent.cleared,attack:game.lastEvent.attack,rows:game.lastEvent.rows.slice(),dropDistance:game.lastEvent.dropDistance,score:game.lastEvent.score}:null};
  }
  return Object.freeze({VERSION,WIDTH,HEIGHT,HIDDEN,TYPES,LOCK_DELAY,MAX_RESETS,createGame,cells,move,rotate,softDrop,hardDrop,hold,advance,ghost,addGarbage,serializeState,deserializeState,validateGame,dropInterval:interval});
});
