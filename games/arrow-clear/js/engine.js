(function(root,factory){'use strict';const api=factory(typeof module==='object'&&module.exports?require('./levels.js'):root.ArrowLevels);if(typeof module==='object'&&module.exports)module.exports=api;else root.ArrowEngine=api;})(typeof globalThis!=='undefined'?globalThis:this,function(L){
  'use strict';
  const VERSION=1,RULE_VERSION='arrow-ray-v1',DIRS=Object.freeze([[0,-1],[1,0],[0,1],[-1,0]].map(Object.freeze)),cache=new Map();
  const equal=(a,b)=>a[0]===b[0]&&a[1]===b[1],key=p=>p[1]+','+p[0];
  const RANDOM_MIN=1000,RANDOM_MAX=2147483647,CHALLENGE_BASE=0x100000000;
  function specOf(id){
    if(!Number.isSafeInteger(id))throw Error('关卡编号不合法');
    const challenge=id>=CHALLENGE_BASE;
    const seed=challenge?id-CHALLENGE_BASE:id;
    if(seed>=RANDOM_MIN&&seed<=RANDOM_MAX){
      return Object.freeze({id,name:challenge?'烧脑挑战':'随机迷径',cols:26,rows:38,count:220,maxLength:24,seconds:challenge?300:600,seed,random:true,challenge});
    }
    if(!L.levels[id-1])throw Error('关卡编号不合法');
    return L.levels[id-1];
  }
  function generate(spec){
    let seed=spec.seed>>>0;const random=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;};
    const inside=([x,y])=>x>=0&&y>=0&&x<spec.cols&&y<spec.rows,occupied=new Set(),paths=[];
    const ray=(p,d)=>{const cells=[];for(let q=[p[0]+d[0],p[1]+d[1]];inside(q);q=[q[0]+d[0],q[1]+d[1]])cells.push(q);return cells;};
    // Add arrows in reverse solution order. Every new head has a clear exit
    // against older arrows, so removing in reverse insertion order is a proof.
    for(let attempt=0;attempt<spec.cols*spec.rows*45&&paths.length<spec.count;attempt++){
      const head=[random(spec.cols),random(spec.rows)],direction=DIRS[random(4)],exit=ray(head,direction);
      if(occupied.has(key(head))||exit.some(p=>occupied.has(key(p))))continue;
      const neck=[head[0]-direction[0],head[1]-direction[1]];
      if(!inside(neck)||occupied.has(key(neck)))continue;
      const forbidden=new Set(exit.map(key)),walk=[head,neck],own=new Set(walk.map(key)),length=2+random(Math.max(1,spec.maxLength-1));
      while(walk.length<length){
        const last=walk.at(-1),choices=DIRS.map(([x,y])=>[last[0]+x,last[1]+y]).filter(p=>inside(p)&&!occupied.has(key(p))&&!own.has(key(p))&&!forbidden.has(key(p)));
        if(!choices.length)break;const previous=walk[walk.length-2],straight=choices.find(p=>p[0]-last[0]===last[0]-previous[0]&&p[1]-last[1]===last[1]-previous[1]);const point=spec.random&&straight&&random(100)<65?straight:choices[random(choices.length)];walk.push(point);own.add(key(point));
      }
      const cells=walk.reverse().map(p=>Object.freeze(p));cells.forEach(p=>occupied.add(key(p)));
      paths.push(Object.freeze({id:paths.length,cells:Object.freeze(cells),direction}));
    }
    let solution=null;
    if(spec.random){
      // Fill enclosed gaps only when the complete dependency graph stays acyclic.
      function order(all){const owners=new Map();for(const p of all)for(const c of p.cells)owners.set(key(c),p.id);const deps=all.map(p=>new Set(ray(p.cells.at(-1),p.direction).map(c=>owners.get(key(c))).filter(id=>id!==undefined&&id!==p.id))),result=[],done=new Set();while(result.length<all.length){const next=deps.findIndex((d,i)=>!done.has(i)&&[...d].every(id=>done.has(id)));if(next<0)return null;done.add(next);result.push(next);}return result;}
      for(let attempt=0;attempt<spec.cols*spec.rows*4;attempt++){
        const head=[random(spec.cols),random(spec.rows)],direction=DIRS[random(4)],neck=[head[0]-direction[0],head[1]-direction[1]];
        if(occupied.has(key(head))||!inside(neck)||occupied.has(key(neck)))continue;
        const forbidden=new Set(ray(head,direction).map(key)),walk=[head,neck],own=new Set(walk.map(key)),length=3+random(12);
        while(walk.length<length){const last=walk.at(-1),choices=DIRS.map(([x,y])=>[last[0]+x,last[1]+y]).filter(p=>inside(p)&&!occupied.has(key(p))&&!own.has(key(p))&&!forbidden.has(key(p)));if(!choices.length)break;const p=choices[random(choices.length)];walk.push(p);own.add(key(p));}
        const candidate=Object.freeze({id:paths.length,cells:Object.freeze(walk.reverse().map(Object.freeze)),direction});
        const proof=order([...paths,candidate]);if(!proof)continue;paths.push(candidate);candidate.cells.forEach(p=>occupied.add(key(p)));solution=proof;
      }
      solution=order(paths);if(!solution)throw Error('随机盘未通过完整清空验证');
    }
    if(paths.length<2)throw Error('关卡生成失败');
    return Object.freeze({spec,paths:Object.freeze(paths),solution:Object.freeze(solution||paths.map(p=>p.id).reverse())});
  }
  function level(id){if(!cache.has(id)){if(cache.size>=32)cache.delete(cache.keys().next().value);cache.set(id,generate(specOf(id)));}return cache.get(id);}
  function challengeMetrics(board){
    const {cols,rows}=board.spec;
    const owners=Array.from({length:rows},()=>new Int16Array(cols).fill(-1));
    for(const path of board.paths)for(const [x,y] of path.cells)owners[y][x]=path.id;
    const localDepth=[];
    let openings=0,nearby=0,chains=0;
    // The solution visits blockers first, so nearby links can build on their depth.
    for(const id of board.solution){
      const path=board.paths[id],[dx,dy]=path.direction,[x,y]=path.cells.at(-1);
      let blocker=-1,distance=1;
      for(let nx=x+dx,ny=y+dy;nx>=0&&ny>=0&&nx<cols&&ny<rows;nx+=dx,ny+=dy,distance++){
        if(owners[ny][nx]!==-1&&owners[ny][nx]!==id){blocker=owners[ny][nx];break;}
      }
      const close=blocker!==-1&&distance<=4;
      localDepth[id]=close?1+localDepth[blocker]:1;
      if(blocker===-1)openings++;
      if(close)nearby++;
      if(localDepth[id]>=3)chains++;
    }
    const total=board.paths.length;
    return {openingShare:openings/total,chains:chains/total,nearby:nearby/total};
  }
  function selectChallenge(seed,excludedLevel){
    if(!Number.isInteger(seed)||seed<RANDOM_MIN||seed>RANDOM_MAX)throw Error('随机种子不合法');
    const candidates=[];
    for(let i=0;i<6;i++){
      const id=CHALLENGE_BASE+RANDOM_MIN+(seed-RANDOM_MIN+i*104729)%(RANDOM_MAX-RANDOM_MIN+1);
      if(id!==excludedLevel)candidates.push({id,...challengeMetrics(level(id))});
    }
    candidates.sort((a,b)=>a.openingShare-b.openingShare);
    // Keep the lower-opening half, then favour local chains over simple pairs.
    const shortlist=candidates.slice(0,Math.floor(candidates.length/2));
    shortlist.sort((a,b)=>b.chains-a.chains||b.nearby-a.nearby||a.openingShare-b.openingShare);
    return shortlist[0].id;
  }
  function createGame({level:levelId=1,mode}={}){
    const spec=specOf(levelId);
    if(mode===undefined)mode=spec.challenge?'timed':'relaxed';
    if(!['relaxed','timed'].includes(mode)||spec.challenge&&mode!=='timed')throw Error('模式不合法');
    level(levelId);
    return {level:levelId,mode,status:'ready',removed:[],actions:[],hearts:3,mistakes:0,score:0,combo:0,bestCombo:0,endReason:null};
  }
  function start(game){return game.status==='ready'?{...game,status:'playing'}:game;}
  function exitCells(game,id){const board=level(game.level),path=board.paths[id];if(!path)return[];const [dx,dy]=path.direction,[x,y]=path.cells.at(-1),result=[];for(let nx=x+dx,ny=y+dy;nx>=0&&ny>=0&&nx<board.spec.cols&&ny<board.spec.rows;nx+=dx,ny+=dy)result.push([nx,ny]);return result;}
  function blockers(game,id){
    if(!Number.isInteger(id)||game.removed.includes(id)||!level(game.level).paths[id])return null;
    const occupancy=new Map();for(const p of level(game.level).paths)if(p.id!==id&&!game.removed.includes(p.id))for(const point of p.cells)occupancy.set(key(point),p.id);
    return [...new Set(exitCells(game,id).map(p=>occupancy.get(key(p))).filter(id=>id!==undefined))];
  }
  function legalMoves(game){if(game.status==='won'||game.status==='lost')return[];return level(game.level).paths.filter(p=>!game.removed.includes(p.id)&&blockers(game,p.id).length===0).map(p=>p.id);}
  function act(game,id){
    if(!['ready','playing'].includes(game.status)||game.actions.length>=10000)return null;
    const blocked=blockers(game,id);if(blocked===null)return null;
    const current=start(game),next={...current,removed:current.removed.slice(),actions:[...current.actions,id]};
    if(blocked.length){next.hearts--;next.mistakes++;next.combo=0;if(!next.hearts){next.status='lost';next.endReason='hearts';}}
    else{next.removed.push(id);next.combo++;next.bestCombo=Math.max(next.bestCombo,next.combo);next.score+=100+Math.min(20,next.combo-1)*20;if(next.removed.length===level(game.level).paths.length)next.status='won';}
    return {game:next,event:{type:blocked.length?'blocked':'clear',id,blockers:blocked,scoreGain:next.score-current.score}};
  }
  function timeout(game){return game.status==='playing'&&game.mode==='timed'?{...game,status:'lost',endReason:'timeout',combo:0}:game;}
  function replay(levelId,mode,actions,started=true){
    if(!Array.isArray(actions)||actions.length>10000)throw Error('操作记录不合法');let game=createGame({level:levelId,mode});if(started)game=start(game);
    for(const id of actions){const result=act(game,id);if(!result)throw Error('操作记录包含非法动作');game=result.game;}return game;
  }
  function undo(game){if(specOf(game.level).challenge||!game.actions.length||game.status==='won'||game.endReason==='timeout')return game;return replay(game.level,game.mode,game.actions.slice(0,-1));}
  function metadata(meta={}){
    const data={id:meta.id,elapsedMs:meta.elapsedMs,paused:meta.paused,assisted:meta.assisted,hints:meta.hints};
    if(typeof data.id!=='string'||!data.id||data.id.length>100||!Number.isSafeInteger(data.elapsedMs)||data.elapsedMs<0||data.elapsedMs>31536000000||typeof data.paused!=='boolean'||typeof data.assisted!=='boolean'||!Number.isSafeInteger(data.hints)||data.hints<0||data.hints>10000||data.hints>0&&!data.assisted)throw Error('保存的时间或设置不合法');return data;
  }
  function checked(game,meta){
    let verified=replay(game.level,game.mode,game.actions,game.status!=='ready');
    if(meta.paused&&game.status!=='playing')throw Error('结束或准备中的棋局不能暂停');
    const spec=specOf(game.level),limit=spec.seconds*1000;
    if(spec.challenge&&(meta.assisted||meta.hints))throw Error('烧脑挑战不允许使用提示或撤销');
    if(game.endReason==='timeout'){
      if(meta.elapsedMs!==limit||verified.status!=='playing')throw Error('倒计时终局不一致');verified=timeout(verified);
    }else if(game.endReason!==null) {if(game.endReason!=='hearts')throw Error('终局原因不合法');}
    if(JSON.stringify(verified)!==JSON.stringify(game))throw Error('操作记录与盘面不一致');
    if(game.mode==='timed'&&(meta.elapsedMs>limit||meta.elapsedMs===limit&&game.status!=='lost'))throw Error('关卡用时不合法');
    if(game.status==='ready'&&(meta.elapsedMs!==0||game.actions.length||meta.paused))throw Error('准备状态不一致');return verified;
  }
  function serializeState(game,meta){const data=metadata(meta);checked(game,data);return JSON.stringify({version:VERSION,ruleVersion:RULE_VERSION,levelVersion:L.VERSION,game,meta:data});}
  function deserializeState(raw){
    if(typeof raw!=='string'||raw.length>120000)throw Error('存档格式不合法');const data=JSON.parse(raw);
    if(!data||data.version!==VERSION||data.ruleVersion!==RULE_VERSION||data.levelVersion!==L.VERSION||!data.game)throw Error('存档版本不兼容');const meta=metadata(data.meta);return{game:checked(data.game,meta),meta};
  }
  return Object.freeze({VERSION,RULE_VERSION,level,specOf,selectChallenge,createGame,start,act,timeout,blockers,exitCells,legalMoves,replay,undo,serializeState,deserializeState});
});
