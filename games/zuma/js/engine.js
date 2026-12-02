(function (root, factory) {
  'use strict';
  const levelSpec = typeof module === 'object' && module.exports ? require('./levels.js') : root.ZumaLevels;
  const api = factory(levelSpec);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZumaEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (levelSpec) {
  'use strict';
  const VERSION = 1, WIDTH = 960, HEIGHT = 640, BALL_RADIUS = 16, SHOT_RADIUS = 13;
  const SPACING = BALL_RADIUS * 2, STEP = 1 / 120, EPS = 1e-6, ATTRACT_SPEED = 150, SHOT_SPEED = 720, PUSH_DURATION = .16;
  const COLORS = Object.freeze(['red', 'blue', 'gold', 'green']);
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const finite = Number.isFinite;
  const integer = value => Number.isSafeInteger(value) && value >= 0 && value <= 1e8;
  const uint = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  if(!levelSpec)throw new Error('请先加载祖玛关卡配置。');
  const LEVELS = levelSpec.compileAll();
  const getLevel = id => Number.isInteger(id) && id >= 1 && id <= LEVELS.length ? LEVELS[id-1] : null;
  function pointAt(levelOrId, value) {
    const level=typeof levelOrId==='number'?getLevel(levelOrId):levelOrId;
    if(!level||!Array.isArray(level.path)||!finite(value))return null;
    const path=level.path,s=Math.max(0,Math.min(level.length,value));let low=0,high=path.length-1;
    while(high-low>1){const middle=(low+high)>>1;if(path[middle].s<s)low=middle;else high=middle;}
    const a=path[low],b=path[high],d=b.s-a.s,t=d>0?(s-a.s)/d:0,span=distance(a,b)||1;
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,tx:(b.x-a.x)/span,ty:(b.y-a.y)/span};
  }
  function seedValue(seed) {
    if(seed===undefined)return (Date.now()^Math.floor(Math.random()*0x100000000))>>>0;
    if(typeof seed==='number'&&Number.isSafeInteger(seed))return seed>>>0;
    if(typeof seed==='string'&&seed.length<=10000){let hash=2166136261;for(let i=0;i<seed.length;i++)hash=Math.imul(hash^seed.charCodeAt(i),16777619);return hash>>>0;}
    throw new RangeError('种子须为安全整数或字符串。');
  }
  // s is the ordered destination layout. These bounded offsets describe the
  // actual moving bodies; drawing, shot collision and the exit use this pose.
  function getBallPosition(state, ballOrId) {
    if(!state||!getLevel(state.level)||!Array.isArray(state.chain))return null;
    const ball=typeof ballOrId==='number'?state.chain.find(item=>item&&item.id===ballOrId):ballOrId;
    if(!ball||!finite(ball.s))return null;
    const memo=new Map(),pose=body=>{
      if(memo.has(body.id))return memo.get(body.id);
      const push=Array.isArray(state.pushes)?state.pushes.find(item=>item&&item.id===body.id):null;
      if(push&&!['ds','dx','dy','elapsed','radiusFrom'].every(key=>finite(push[key])))return null;
      const t=push?Math.max(0,Math.min(1,push.elapsed/PUSH_DURATION)):1,eased=t*t*(3-2*t),weight=1-eased;
      const s=body.s-(push?push.ds*weight:0),p=pointAt(state.level,s),startRadius=push&&finite(push.radiusFrom)?push.radiusFrom:BALL_RADIUS;
      const radius=startRadius+(BALL_RADIUS-startRadius)*eased,length=push?Math.hypot(push.dx,push.dy):0;
      let offset=length*weight;
      // Keep a side-entering ball outside its neighbours until the gap has
      // opened. Older inserted bodies are solved first, so repeated impacts
      // cannot create a recursive constraint cycle or pass through each other.
      if(push&&length>EPS){
        const nx=push.dx/length,ny=push.dy/length,index=state.chain.findIndex(item=>item.id===body.id);
        for(const neighbour of [state.chain[index-1],state.chain[index+1]]){
          if(!neighbour)continue;
          const otherPush=state.pushes.find(item=>item&&item.id===neighbour.id),otherEntering=otherPush&&Math.hypot(otherPush.dx,otherPush.dy)>EPS;
          if(otherEntering&&neighbour.id>body.id)continue;
          const q=pose(neighbour);if(!q)return null;
          const dx=q.x-p.x,dy=q.y-p.y,along=dx*nx+dy*ny,perpendicular=Math.max(0,dx*dx+dy*dy-along*along),combined=radius+q.radius;
          if(perpendicular<combined*combined)offset=Math.max(offset,along+Math.sqrt(Math.max(0,combined*combined-perpendicular)));
        }
      }
      const result={...p,x:p.x+(length?push.dx/length*offset:0),y:p.y+(length?push.dy/length*offset:0),s,radius};memo.set(body.id,result);return result;
    };
    return pose(ball);
  }
  const moving = (state,id) => state.pushes.some(push=>push.id===id);
  const atExit = state => state.chain.some(ball=>getBallPosition(state,ball).s>=getLevel(state.level).length-EPS);
  function random(state) {state.rng=(Math.imul(state.rng,1664525)+1013904223)>>>0;return state.rng/0x100000000;}
  const activeColors = state => getLevel(state.level).colors.filter(color=>state.chain.some(ball=>ball.color===color)||state.pending.some(ball=>ball.color===color));
  function pickAmmo(state) {const colors=activeColors(state);return colors.length?colors[Math.floor(random(state)*colors.length)]:getLevel(state.level).colors[0];}
  function createGame(options={}) {
    if(!object(options))throw new RangeError('请提供有效的祖玛配置。');
    const level=getLevel(options.level===undefined?1:options.level);if(!level)throw new RangeError('试玩关卡须为 1、2 或 3。');
    const seed=seedValue(options.seed),state={version:VERSION,level:level.id,seed,rng:seed,time:0,ticks:0,accumulator:0,status:'playing',chain:[],pending:[],shots:[],pushes:[],settling:[],current:level.colors[0],next:level.colors[0],score:0,maxCombo:0,combo:0,shotsFired:0,popped:0,misses:0,cooldown:0,nextId:level.totalBalls,comboLinks:[],events:[]};
    let previous=null;
    while(state.pending.length<level.totalBalls){const choices=level.colors.filter(color=>color!==previous),color=choices[Math.floor(random(state)*choices.length)],count=2+Math.floor(random(state)*3);for(let j=0;j<count&&state.pending.length<level.totalBalls;j++){const id=state.pending.length;state.pending.push({id,color});}previous=color;}
    state.chain.push({...state.pending.pop(),s:0});
    state.current=pickAmmo(state);state.next=pickAmmo(state);return state;
  }
  function validateState(state) {
    if(!object(state)||state.version!==VERSION||!getLevel(state.level)||!uint(state.seed)||!uint(state.rng)||!['playing','won','lost'].includes(state.status))return false;
    const level=getLevel(state.level);
    if(!integer(state.ticks)||!finite(state.time)||Math.abs(state.time-state.ticks*STEP)>EPS||!finite(state.accumulator)||state.accumulator<0||state.accumulator>=STEP+EPS||!finite(state.cooldown)||state.cooldown<0||state.cooldown>.181)return false;
    if(!['score','maxCombo','combo','shotsFired','popped','misses','nextId'].every(key=>integer(state[key]))||state.maxCombo<state.combo||state.nextId!==level.totalBalls+state.shotsFired)return false;
    if(!Array.isArray(state.chain)||state.chain.length>256||!Array.isArray(state.pending)||state.pending.length>level.totalBalls||!Array.isArray(state.shots)||state.shots.length>12||!Array.isArray(state.pushes)||state.pushes.length>256||!Array.isArray(state.settling)||state.settling.length>256||!Array.isArray(state.comboLinks)||state.comboLinks.length>128||!Array.isArray(state.events)||state.events.length>512)return false;
    if(!level.colors.includes(state.current)||!level.colors.includes(state.next))return false;
    const ids=new Set();let last=-SPACING;
    for(const ball of state.chain){if(!object(ball)||!integer(ball.id)||ball.id>=state.nextId||ids.has(ball.id)||!level.colors.includes(ball.color)||!finite(ball.s)||ball.s<0||ball.s>level.length+SPACING*256||ball.s-last<SPACING-EPS)return false;ids.add(ball.id);last=ball.s;}
    for(const ball of state.pending){if(!object(ball)||!integer(ball.id)||ball.id>=level.totalBalls||ids.has(ball.id)||!level.colors.includes(ball.color))return false;ids.add(ball.id);}
    for(const shot of state.shots){if(!object(shot)||!integer(shot.id)||shot.id>=state.nextId||ids.has(shot.id)||!level.colors.includes(shot.color)||!['x','y','vx','vy'].every(key=>finite(shot[key]))||Math.abs(shot.vx)>SHOT_SPEED+EPS||Math.abs(shot.vy)>SHOT_SPEED+EPS||shot.x< -64||shot.x>WIDTH+64||shot.y< -64||shot.y>HEIGHT+64)return false;ids.add(shot.id);}
    const ballIds=new Map(state.chain.map((ball,index)=>[ball.id,index]));
    const pushed=new Set();
    for(const push of state.pushes){if(!object(push)||!integer(push.id)||!ballIds.has(push.id)||pushed.has(push.id)||!['ds','dx','dy','elapsed','radiusFrom'].every(key=>finite(push[key]))||Math.abs(push.ds)>SPACING*256||Math.abs(push.dx)>WIDTH+64||Math.abs(push.dy)>HEIGHT+64||push.radiusFrom<SHOT_RADIUS||push.radiusFrom>BALL_RADIUS||push.elapsed<0||push.elapsed>=PUSH_DURATION+EPS)return false;pushed.add(push.id);}
    for(const push of state.pushes){const p=getBallPosition(state,push.id);if(!p||!finite(p.x)||!finite(p.y)||!finite(p.s)||p.s< -EPS)return false;}
    if(new Set(state.settling).size!==state.settling.length||state.settling.some(id=>!integer(id)||!ballIds.has(id)))return false;
    for(const link of state.comboLinks)if(!object(link)||!integer(link.left)||!integer(link.right)||!integer(link.multiplier)||link.multiplier<2||!ballIds.has(link.left)||ballIds.get(link.right)!==ballIds.get(link.left)+1)return false;
    if(state.chain.length+state.pending.length+state.shots.length+state.popped+state.misses!==level.totalBalls+state.shotsFired)return false;
    for(const event of state.events){if(!object(event)||!['shot','swap','insert','pop','join','won','lost','miss'].includes(event.type)||!finite(event.x)||!finite(event.y)||event.color!==undefined&&!level.colors.includes(event.color))return false;if(event.type==='pop'&&(!integer(event.count)||event.count<3||!integer(event.combo)||event.combo<1||!Array.isArray(event.positions)||event.positions.length!==event.count||!event.positions.every(point=>object(point)&&finite(point.x)&&finite(point.y)&&level.colors.includes(point.color))))return false;}
    if(state.status==='won'&&(state.chain.length||state.pending.length||state.shots.length)||state.status==='playing'&&!state.chain.length&&!state.pending.length)return false;
    if(state.status==='playing'&&atExit(state))return false;
    if(state.status==='lost'&&(!state.chain.length||!atExit(state)))return false;
    return true;
  }
  function clone(state) {return {...state,chain:state.chain.map(ball=>({...ball})),pending:state.pending.map(ball=>({...ball})),shots:state.shots.map(shot=>({...shot})),pushes:state.pushes.map(push=>({...push})),settling:state.settling.slice(),comboLinks:state.comboLinks.map(link=>({...link})),events:[]};}
  function trimLinks(state) {const positions=new Map(state.chain.map((ball,index)=>[ball.id,index]));state.comboLinks=state.comboLinks.filter(link=>positions.has(link.left)&&positions.get(link.right)===positions.get(link.left)+1);state.pushes=state.pushes.filter(push=>positions.has(push.id));state.settling=state.settling.filter(id=>positions.has(id));}
  function runBounds(chain,index) {
    let first=index,last=index;const color=chain[index].color;
    while(first>0&&chain[first-1].color===color&&chain[first].s-chain[first-1].s<=SPACING+EPS)first--;
    while(last<chain.length-1&&chain[last+1].color===color&&chain[last+1].s-chain[last].s<=SPACING+EPS)last++;
    return {first,last,count:last-first+1};
  }
  function removeRun(state, index, multiplier, immediate=false) {
    const run=runBounds(state.chain,index);if(run.count<3)return false;
    const removed=state.chain.slice(run.first,run.last+1);
    if(!immediate&&removed.some(ball=>moving(state,ball.id)))return false;
    const left=state.chain[run.first-1],right=state.chain[run.last+1],positions=removed.map(ball=>({...getBallPosition(state,ball),color:ball.color}));
    const center=positions[Math.floor(positions.length/2)];state.chain.splice(run.first,run.count);trimLinks(state);
    if(left&&right)state.comboLinks.push({left:left.id,right:right.id,multiplier:multiplier+1});
    state.popped+=run.count;state.score+=run.count*10*multiplier;state.combo=multiplier;state.maxCombo=Math.max(state.maxCombo,multiplier);
    state.events.push({type:'pop',x:center.x,y:center.y,color:removed[0].color,count:run.count,combo:multiplier,positions});return true;
  }
  function finish(state) {
    if(!state.chain.length&&!state.pending.length){state.status='won';state.misses+=state.shots.length;state.shots=[];state.pushes=[];state.settling=[];state.comboLinks=[];state.events.push({type:'won',x:getLevel(state.level).shooter.x,y:getLevel(state.level).shooter.y});}
    else if(atExit(state)){state.status='lost';const p=getLevel(state.level).exit;state.events.push({type:'lost',x:p.x,y:p.y});}
  }
  function emitPending(state) {
    if(!state.pending.length||state.chain.length&&(moving(state,state.chain[0].id)||getBallPosition(state,state.chain[0]).s<SPACING-EPS))return;
    // Carry the sub-step overshoot into a just-emitted bead. Otherwise a
    // sub-pixel gap would be misread as a player-created gap and auto-match.
    const remainder=state.chain.length?Math.max(0,state.chain[0].s-SPACING):0;
    const s=remainder<=getLevel(state.level).entrySpeed*STEP+EPS?remainder:0;
    state.chain.unshift({...state.pending.pop(),s});
  }
  function moveChain(state) {
    // An impact opens the occupied gap before ordinary gap closure resumes.
    // The whole chain still advances, so repeated shots cannot stop the clock.
    if(state.pushes.length){const delta=(state.pending.length?getLevel(state.level).entrySpeed:getLevel(state.level).speed)*STEP;for(const ball of state.chain)ball.s+=delta;return;}
    const level=getLevel(state.level),segments=[];let first=0;
    for(let i=1;i<=state.chain.length;i++)if(i===state.chain.length||state.chain[i].s-state.chain[i-1].s>SPACING+EPS){segments.push({first,last:i-1});first=i;}
    const joined=[];
    for(let i=0;i<segments.length;i++){
      const segment=segments[i];let delta=(state.pending.length?level.entrySpeed:level.speed)*STEP;
      if(i){const left=state.chain[segment.first-1],right=state.chain[segment.first],desired=left.color===right.color?-ATTRACT_SPEED*STEP:0;delta=Math.max(desired,left.s+SPACING-right.s);}
      for(let j=segment.first;j<=segment.last;j++)state.chain[j].s+=delta;
      if(i&&state.chain[segment.first].s-state.chain[segment.first-1].s<=SPACING+EPS)joined.push({left:state.chain[segment.first-1].id,right:state.chain[segment.first].id});
    }
    for(const pair of joined){const index=state.chain.findIndex(ball=>ball.id===pair.right);if(index<=0||state.chain[index-1].id!==pair.left)continue;const link=state.comboLinks.find(item=>item.left===pair.left&&item.right===pair.right);state.comboLinks=state.comboLinks.filter(item=>item!==link);const p=pointAt(state.level,state.chain[index].s);state.events.push({type:'join',x:p.x,y:p.y,color:state.chain[index].color});if(state.chain[index-1].color===state.chain[index].color)removeRun(state,index,link?link.multiplier:1);}
    trimLinks(state);
  }
  function sweptHit(x,y,dx,dy,cx,cy,radius) {
    const ox=x-cx,oy=y-cy,c=ox*ox+oy*oy-radius*radius;if(c<=0)return 0;
    const a=dx*dx+dy*dy;if(a<=EPS)return null;const b=2*(ox*dx+oy*dy),disc=b*b-4*a*c;if(disc<0)return null;
    const t=(-b-Math.sqrt(disc))/(2*a);return t>=0&&t<=1?t:null;
  }
  function insertShot(state,shot,index,x,y) {
    const before=new Map(state.chain.map(ball=>[ball.id,{s:ball.s,pose:getBallPosition(state,ball)}])),wasMoving=new Set(state.pushes.map(push=>push.id));
    const target=state.chain[index],p=getBallPosition(state,target),ahead=(x-p.x)*p.tx+(y-p.y)*p.ty>=0;
    const at=index+(ahead?1:0);let s=ahead?target.s+SPACING:Math.max(0,target.s-SPACING);
    if(at>0)s=Math.max(s,state.chain[at-1].s+SPACING);
    state.chain.splice(at,0,{id:shot.id,color:shot.color,s});
    for(let i=at+1;i<state.chain.length;i++)state.chain[i].s=Math.max(state.chain[i].s,state.chain[i-1].s+SPACING);
    for(const ball of state.chain){
      const previous=before.get(ball.id);if(previous&&Math.abs(previous.s-ball.s)<=EPS)continue;
      let pose=previous&&previous.pose;
      if(!pose){const projected=Math.max(0,p.s+(x-p.x)*p.tx+(y-p.y)*p.ty);pose={...pointAt(state.level,projected),s:projected,x,y,radius:SHOT_RADIUS};}
      const base=pointAt(state.level,pose.s),push={id:ball.id,ds:ball.s-pose.s,dx:pose.x-base.x,dy:pose.y-base.y,elapsed:0,radiusFrom:pose.radius};
      state.pushes=state.pushes.filter(item=>item.id!==ball.id);if(Math.abs(push.ds)+Math.abs(push.dx)+Math.abs(push.dy)>EPS)state.pushes.push(push);
    }
    trimLinks(state);state.events.push({type:'insert',x,y,color:shot.color});
    const bounds=runBounds(state.chain,at),oldMoving=state.chain.slice(bounds.first,bounds.last+1).some(ball=>wasMoving.has(ball.id));
    if(bounds.count>=3&&!oldMoving&&removeRun(state,at,1,true))return;
    state.combo=0;if(!state.settling.includes(shot.id))state.settling.push(shot.id);
  }
  function advancePushes(state) {
    for(const push of state.pushes)push.elapsed+=STEP;
    state.pushes=state.pushes.filter(push=>push.elapsed<PUSH_DURATION-EPS);
    for(const id of state.settling.slice()){
      const index=state.chain.findIndex(ball=>ball.id===id);if(index<0)continue;
      const run=runBounds(state.chain,index);if(state.chain.slice(run.first,run.last+1).some(ball=>moving(state,ball.id)))continue;
      state.settling=state.settling.filter(value=>value!==id);removeRun(state,index,1);
    }
    trimLinks(state);
  }
  function moveShots(state) {
    const pending=state.shots;state.shots=[];
    for(let shotIndex=0;shotIndex<pending.length;shotIndex++){
      const shot=pending[shotIndex],dx=shot.vx*STEP,dy=shot.vy*STEP;let closest=null,hitIndex=-1;
      for(let i=0;i<state.chain.length;i++){const ball=getBallPosition(state,state.chain[i]),t=sweptHit(shot.x,shot.y,dx,dy,ball.x,ball.y,ball.radius+SHOT_RADIUS);if(t!==null&&(closest===null||t<closest)){closest=t;hitIndex=i;}}
      if(hitIndex>=0){insertShot(state,shot,hitIndex,shot.x+dx*closest,shot.y+dy*closest);if(!state.chain.length&&!state.pending.length||atExit(state)){state.shots.push(...pending.slice(shotIndex+1));finish(state);return;}}
      else {shot.x+=dx;shot.y+=dy;if(shot.x< -32||shot.x>WIDTH+32||shot.y< -32||shot.y>HEIGHT+32){state.misses++;state.events.push({type:'miss',x:shot.x,y:shot.y,color:shot.color});}else state.shots.push(shot);}
    }
  }
  function advance(state,dtSeconds) {
    if(!validateState(state)||state.status!=='playing'||!finite(dtSeconds)||dtSeconds<=0||dtSeconds>.1+EPS)return state;
    const next=clone(state);next.accumulator+=dtSeconds;
    while(next.accumulator+1e-10>=STEP&&next.status==='playing'){
      next.accumulator=Math.max(0,next.accumulator-STEP);next.ticks++;next.time=next.ticks*STEP;next.cooldown=Math.max(0,next.cooldown-STEP);
      advancePushes(next);moveChain(next);emitPending(next);if(!next.chain.length&&!next.pending.length||atExit(next)){finish(next);break;}
      moveShots(next);
    }
    if(next.status!=='playing')next.accumulator=0;
    return next;
  }
  function shoot(state,angleRadians) {
    if(!validateState(state)||state.status!=='playing'||!finite(angleRadians)||state.cooldown>EPS||state.shots.length>=12||state.shotsFired>=1e8-getLevel(state.level).totalBalls)return state;
    const next=clone(state),origin=getLevel(state.level).shooter,angle=Math.atan2(Math.sin(angleRadians),Math.cos(angleRadians)),vx=Math.cos(angle),vy=Math.sin(angle);
    next.shots.push({id:next.nextId++,color:next.current,x:origin.x+vx*41,y:origin.y+vy*41,vx:vx*SHOT_SPEED,vy:vy*SHOT_SPEED});next.shotsFired++;next.current=next.next;next.next=pickAmmo(next);next.cooldown=.18;next.events.push({type:'shot',x:origin.x+vx*41,y:origin.y+vy*41,color:state.current});return next;
  }
  function swap(state) {
    if(!validateState(state)||state.status!=='playing'||state.current===state.next)return state;
    const next=clone(state);[next.current,next.next]=[next.next,next.current];const p=getLevel(state.level).shooter;next.events.push({type:'swap',x:p.x,y:p.y,color:next.current});return next;
  }
  return Object.freeze({VERSION,WIDTH,HEIGHT,BALL_RADIUS,SHOT_RADIUS,SPACING,STEP,PUSH_DURATION,COLORS,LEVELS,getLevel,pointAt,getBallPosition,createGame,advance,shoot,swap,validateState});
});
