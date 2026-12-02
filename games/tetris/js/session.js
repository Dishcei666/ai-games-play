(function(root,factory){
  'use strict';
  const api=factory(typeof module==='object'&&module.exports?require('./engine.js'):root.TetrisEngine);
  if(typeof module==='object'&&module.exports)module.exports=api;else root.TetrisSession=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(E){
  'use strict';
  const VERSION=1,MAX_PENDING=40,START_LEVELS=Object.freeze(Array.from({length:10},(_,i)=>i+1));
  const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
  function create(options={}){
    const mode=options.mode==='versus'?'versus':'classic',opponent=options.opponent==='local'?'local':'ai';
    const difficulty=['easy','medium','hard'].includes(options.difficulty)?options.difficulty:'medium';
    const startLevel=START_LEVELS.includes(options.startLevel)?options.startLevel:1;
    const seed=Number.isInteger(options.seed)?options.seed>>>0:(Date.now()^Math.floor(Math.random()*0xffffffff))>>>0;
    return{version:VERSION,mode,opponent,difficulty,startLevel,seed,rngState:(seed^0xa5a5a5a5)>>>0,
      status:'ready',elapsedMs:0,winner:null,reason:null,
      games:Array.from({length:mode==='classic'?1:2},()=>E.createGame({seed,startLevel:mode==='classic'?startLevel:1})),
      pending:mode==='classic'?[[]]:[[],[]],sent:mode==='classic'?[0]:[0,0]};
  }
  function start(state){return state.status==='ready'?{...state,status:'playing'}:state;}
  function finish(state){
    if(state.mode==='classic')return state.games[0].status==='ended'?{...state,status:'ended',winner:null,reason:state.games[0].reason||'top-out'}:state;
    const lost=state.games.map(g=>g.status==='ended');
    return lost.some(Boolean)?{...state,status:'ended',winner:lost[0]&&lost[1]?null:lost[0]?1:0,reason:lost[0]&&lost[1]?'both-top-out':'top-out'}:state;
  }
  function settle(state,games,locked){
    let next={...state,games,pending:state.pending.map(q=>q.slice()),sent:state.sent.slice()};
    if(state.mode==='versus'){
      const attack=[0,0];
      for(const index of locked){
        attack[index]=Math.max(0,Math.min(20,Number(games[index].lastEvent?.attack)||0));
        const cancelled=Math.min(attack[index],next.pending[index].length);
        attack[index]-=cancelled;next.pending[index].splice(0,cancelled);
      }
      // 同一时刻的两次攻击先互相抵消，结算不偏向数组中的先手。
      const mutual=Math.min(attack[0],attack[1]);attack[0]-=mutual;attack[1]-=mutual;
      for(let index=0;index<2;index++)for(let n=0;n<attack[index];n++){
        next.rngState=(Math.imul(next.rngState,1664525)+1013904223)>>>0;
        if(next.pending[1-index].length<MAX_PENDING){next.pending[1-index].push(next.rngState%E.WIDTH);next.sent[index]=Math.min(1e9,next.sent[index]+1);}
      }
      // 垃圾只在落锁之后进入；移动/旋转不会重复处理上一枚的清行事件。
      for(const index of locked)if(next.games[index].status==='playing'&&next.pending[index].length){
        const holes=next.pending[index].splice(0,8);next.games[index]=E.addGarbage(next.games[index],holes);
      }
    }
    return finish(next);
  }
  function act(state,index,action){
    if(state.status!=='playing'||!integer(index,0,state.games.length-1)||!action)return state;
    const before=state.games[index];let after=before;
    if(action.type==='move')after=E.move(before,action.dx);
    else if(action.type==='rotate')after=E.rotate(before,action.direction);
    else if(action.type==='softDrop')after=E.softDrop(before);
    else if(action.type==='hardDrop')after=E.hardDrop(before);
    else if(action.type==='hold')after=E.hold(before);
    if(after===before)return state;
    const games=state.games.slice();games[index]=after;
    return settle(state,games,after.pieces!==before.pieces?[index]:[]);
  }
  function advance(state,ms){
    if(state.status!=='playing'||!Number.isFinite(ms)||ms<=0)return state;
    const dt=Math.min(200,ms),games=state.games.map(g=>E.advance(g,dt));
    const locked=games.flatMap((g,i)=>g.pieces!==state.games[i].pieces?[i]:[]);
    return settle({...state,elapsedMs:Math.min(1e9,state.elapsedMs+dt)},games,locked);
  }
  function validate(state){
    if(!isObject(state)||state.version!==VERSION||!['classic','versus'].includes(state.mode)||!['ai','local'].includes(state.opponent)||!['easy','medium','hard'].includes(state.difficulty)||!START_LEVELS.includes(state.startLevel))return false;
    if(!integer(state.seed,0,0xffffffff)||!integer(state.rngState,0,0xffffffff)||!['ready','playing','ended'].includes(state.status)||!Number.isFinite(state.elapsedMs)||state.elapsedMs<0||state.elapsedMs>1e9)return false;
    const count=state.mode==='classic'?1:2;
    if(!Array.isArray(state.games)||state.games.length!==count||!Array.from(state.games).every(E.validateGame)||!Array.isArray(state.pending)||state.pending.length!==count||!Array.isArray(state.sent)||state.sent.length!==count)return false;
    if(state.games.some(g=>g.startLevel!==(state.mode==='classic'?state.startLevel:1)))return false;
    if(!Array.from(state.pending).every(q=>Array.isArray(q)&&q.length<=MAX_PENDING&&Array.from(q).every(h=>integer(h,0,E.WIDTH-1)))||!Array.from(state.sent).every(n=>integer(n,0,1e9)))return false;
    if(state.mode==='classic'&&(state.pending[0].length||state.sent[0]))return false;
    if(![null,0,1].includes(state.winner)||!(state.reason===null||typeof state.reason==='string'&&state.reason.length<=80))return false;
    if(state.status==='ended'){
      const expected=finish({...state,status:'playing',winner:null,reason:null});
      if(expected.status!=='ended'||expected.winner!==state.winner)return false;
    }else if(state.games.some(g=>g.status!=='playing')||state.winner!==null||state.reason!==null)return false;
    if(state.status==='ready'&&(state.elapsedMs!==0||state.games.some(g=>g.pieces!==0)))return false;
    return true;
  }
  function serializeState(state){if(!validate(state))throw Error('对局状态无效');return JSON.stringify({version:VERSION,state});}
  function deserializeState(raw){
    if(typeof raw==='string'&&raw.length>160000)throw Error('存档过大');
    const data=typeof raw==='string'?JSON.parse(raw):raw;
    if(!isObject(data)||data.version!==VERSION||!validate(data.state))throw Error('对局存档不兼容或损坏');
    const s=data.state;
    return{version:VERSION,mode:s.mode,opponent:s.opponent,difficulty:s.difficulty,startLevel:s.startLevel,seed:s.seed,rngState:s.rngState,status:s.status,elapsedMs:s.elapsedMs,winner:s.winner,reason:s.reason,games:s.games.map(game=>E.deserializeState(game)),pending:s.pending.map(q=>q.slice()),sent:s.sent.slice()};
  }
  return Object.freeze({VERSION,START_LEVELS,create,start,act,advance,validate,serializeState,deserializeState});
});
