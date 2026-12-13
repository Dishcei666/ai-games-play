'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
let groups = 0;
function test(name, fn) {fn();groups++;console.log('✓ '+name);}
const copy = value => structuredClone(value);
function freeze(value) {if(value&&typeof value==='object'){Object.freeze(value);for(const child of Object.values(value))freeze(child);}return value;}
function scenario(balls, level=1) {
  const state=E.createGame({level,seed:7});state.chain=balls.map((ball,index)=>({id:index,...ball}));state.pending=[];state.popped=E.getLevel(level).totalBalls-state.chain.length;state.shots=[];state.comboLinks=[];state.events=[];state.current=balls[0]?.color||E.getLevel(level).colors[0];state.next=state.current;
  assert(E.validateState(state));return state;
}
function projectile(state, color, x,y,vx,vy) {state=copy(state);state.shots.push({id:state.nextId++,color,x,y,vx,vy});state.shotsFired++;assert(E.validateState(state));return state;}
function simulate(state,seconds,dt=.1) {for(let t=0;t<seconds-1e-8&&state.status==='playing';t+=dt){const next=E.advance(state,Math.min(dt,seconds-t));assert(E.validateState(next),'每帧状态须有效');state=next;}return state;}

test('三关轨道均在画布内、非自交、发射器离开轨道，开局只显示入口首珠',()=>{
  assert.equal(E.LEVELS.length,3);assert(Object.isFrozen(E.LEVELS));
  const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  for(const level of E.LEVELS){assert(Object.isFrozen(level));assert(level.length>2000);assert(level.path.length>300);assert(level.totalBalls>=30);let last=-1;
    for(const p of level.path){assert(p.x>E.BALL_RADIUS&&p.x<E.WIDTH-E.BALL_RADIUS);assert(p.y>E.BALL_RADIUS&&p.y<E.HEIGHT-E.BALL_RADIUS);assert(p.s>last);last=p.s;assert(Math.hypot(p.x-level.shooter.x,p.y-level.shooter.y)>70);}
    for(let i=0;i<level.path.length-1;i++)for(let j=i+2;j<level.path.length-1;j++){const a=level.path[i],b=level.path[i+1],c=level.path[j],d=level.path[j+1];assert(!(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0),'轨道不可自交');}
    const state=E.createGame({level:level.id,seed:2});assert(E.validateState(state));assert.equal(state.chain.length,1);assert.equal(state.pending.length,level.totalBalls-1);assert.equal(state.chain[0].s,0);assert.equal(state.chain[0].id,level.totalBalls-1);assert.equal(state.status,'playing');
  }
});
test('种子复现、分组初始颜色及字段可校验；非法配置拒绝',()=>{
  for(const level of [1,2,3])for(let seed=0;seed<12;seed++){const a=E.createGame({level,seed}),b=E.createGame({level,seed}),prepared=a.pending.concat(a.chain);assert.deepEqual(a,b);assert(E.validateState(a));assert(prepared.every(ball=>E.getLevel(level).colors.includes(ball.color)));assert(prepared.some((ball,i)=>i>0&&ball.color===prepared[i-1].color));}
  assert.notDeepEqual(E.createGame({seed:1}).pending,E.createGame({seed:2}).pending);assert.deepEqual(E.createGame({seed:'庭院'}),E.createGame({seed:'庭院'}));
  for(const value of [null,[],4,'1'])assert.throws(()=>E.createGame(value),RangeError);
  for(const level of [-1,0,4,'2',null])assert.throws(()=>E.createGame({level}),RangeError);
  for(const seed of [NaN,Infinity,{},[],1.5])assert.throws(()=>E.createGame({seed}),RangeError);
});
test('轨道按弧长插值并返回单位切线；首尾越界钳制和非法参数安全',()=>{
  for(const level of E.LEVELS){assert.deepEqual(E.pointAt(level,0),E.pointAt(level.id,-100));const end=E.pointAt(level.id,level.length+10);assert.equal(end.x,level.exit.x);assert.equal(end.y,level.exit.y);const p=E.pointAt(level.id,level.length*.43);assert(Math.abs(Math.hypot(p.tx,p.ty)-1)<1e-9);assert(Number.isFinite(p.x));}
  assert.equal(E.getLevel('1'),null);assert.equal(E.getLevel(0),null);assert.equal(E.pointAt(8,1),null);assert.equal(E.pointAt(1,NaN),null);
});
test('发射从蛙口开始、发射颜色与备用推进、冷却和免费交换生效',()=>{
  const state=freeze(E.createGame({seed:3})),before=JSON.stringify(state),next=E.shoot(state,-Math.PI/2);assert.notEqual(next,state);assert.equal(next.shotsFired,1);assert.equal(next.shots[0].color,state.current);assert.equal(next.current,state.next);assert.equal(next.events[0].type,'shot');assert(next.cooldown>0);assert(E.validateState(next));assert.equal(E.shoot(next,0),next);assert.equal(JSON.stringify(state),before);
  const ready=E.advance(E.advance(next,.1),.1);assert.notEqual(E.shoot(ready,0),ready);
  const different={...state,current:'red',next:'blue'};const swapped=E.swap(different);assert.equal(swapped.current,'blue');assert.equal(swapped.next,'red');assert.equal(swapped.shotsFired,0);assert.equal(swapped.time,0);assert.equal(swapped.events[0].type,'swap');assert(E.validateState(swapped));assert.equal(E.swap({...state,current:'red',next:'red'}).current,'red');
});
test('每步限时、冷却/弹丸/链推进均不修改输入，事件仅属于本次成功动作',()=>{
  const initial=freeze(E.createGame({seed:4})),before=JSON.stringify(initial),shot=freeze(E.shoot(initial,.8)),advanced=E.advance(shot,.1);assert(E.validateState(advanced));assert.equal(advanced.ticks,12);assert.equal(advanced.time,.1);assert(advanced.chain[0].s>initial.chain[0].s);assert.equal(advanced.events.some(e=>e.type==='shot'),false);assert.equal(JSON.stringify(initial),before);assert.equal(shot.time,0);
  for(const dt of [0,-1,.2,NaN,Infinity,'0.1',null])assert.equal(E.advance(initial,dt),initial);
  for(const angle of [NaN,Infinity,'1',null,undefined])assert.equal(E.shoot(initial,angle),initial);
});
test('固定微步保证相同总时间的10Hz、50Hz及120Hz物理结果一致',()=>{
  const initial=E.shoot(E.createGame({level:2,seed:71}),-1.2),a=simulate(initial,3,.1),b=simulate(initial,3,.02),c=simulate(initial,3,E.STEP);
  const comparable=s=>{const value=copy(s);delete value.events;delete value.accumulator;return value;};assert.deepEqual(comparable(a),comparable(b));assert.deepEqual(comparable(a),comparable(c));assert(Math.abs(a.accumulator-b.accumulator)<1e-8);
});
test('沿切线两侧命中分别插到被击球前后，并保持间距及球量守恒',()=>{
  for(const ahead of [false,true]){let state=scenario([{color:'red',s:140}]);const p=E.pointAt(1,140),sign=ahead?1:-1;state=projectile(state,'blue',p.x+p.tx*96*sign,p.y+p.ty*96*sign,-p.tx*720*sign,-p.ty*720*sign);const next=simulate(state,.1);assert.equal(next.chain.length,2);assert.equal(next.chain[ahead?1:0].color,'blue');assert(next.events.some(e=>e.type==='insert'));assert(next.chain[1].s-next.chain[0].s>=E.SPACING-1e-6);assert.equal(next.shots.length,0);}
});
test('扫掠碰撞选择弹丸最早命中的球，不按数组首球抢碰撞',()=>{
  let state=scenario([{color:'red',s:120},{color:'blue',s:152}]);const p=E.pointAt(1,152);state=projectile(state,'gold',p.x+p.tx*94,p.y+p.ty*94,-p.tx*720,-p.ty*720);const next=simulate(state,.1);assert.equal(next.chain.length,3);assert.equal(next.chain[2].color,'gold');assert.equal(next.chain[0].id,0);assert.equal(next.chain[1].id,1);
});
test('插成相邻同色三珠即消除、计分，并清空关卡只结算一次',()=>{
  let state=scenario([{color:'red',s:120},{color:'red',s:152}]);const p=E.pointAt(1,120);state=projectile(state,'red',p.x-p.tx*94,p.y-p.ty*94,p.tx*720,p.ty*720);const next=simulate(state,.1);assert.equal(next.status,'won');assert.equal(next.chain.length,0);assert.equal(next.shots.length,0);assert.equal(next.score,30);assert.equal(next.maxCombo,1);assert(next.events.some(e=>e.type==='pop'&&e.count===3&&e.combo===1));assert.equal(next.events.filter(e=>e.type==='won').length,1);assert.equal(E.advance(next,.1),next);assert.equal(E.shoot(next,0),next);assert.equal(E.swap(next),next);assert(E.validateState(next));
});
test('空隙未闭合时不隔空消除，同色两段回吸接触后才匹配',()=>{
  let state=scenario([{color:'red',s:120},{color:'red',s:152},{color:'red',s:280}]);const next=E.advance(state,.1);assert.equal(next.chain.length,3);assert(next.chain[2].s<state.chain[2].s);assert.equal(next.score,0);state=simulate(next,1);assert.equal(state.status,'won');assert.equal(state.score,30);assert.equal(state.maxCombo,1);
});
test('一次发射清夹心后真实回吸，产生第二段自动连锁及倍数计分',()=>{
  let state=scenario([{color:'red',s:120},{color:'blue',s:152},{color:'blue',s:184},{color:'red',s:280},{color:'red',s:312}]);const p=E.pointAt(1,152);state=projectile(state,'blue',p.x-p.ty*94,p.y+p.tx*94,p.ty*720,-p.tx*720);let firstPop;
  for(let i=0;i<20;i++){state=E.advance(state,E.STEP);if(state.events.some(e=>e.type==='pop')){firstPop=copy(state);break;}}
  assert(firstPop,'弹丸应击中夹心蓝珠');assert.equal(firstPop.chain.length,3);assert.equal(firstPop.score,30);assert.equal(firstPop.comboLinks[0].multiplier,2);assert(firstPop.chain[1].s-firstPop.chain[0].s>E.SPACING);
  state=simulate(firstPop,2);assert.equal(state.status,'won');assert.equal(state.maxCombo,2);assert.equal(state.score,90);assert.equal(state.shotsFired,1);
});
test('不同颜色的间隙只等待尾段追上，不错误自动消除或穿透',()=>{
  let state=scenario([{color:'red',s:100},{color:'red',s:132},{color:'blue',s:180},{color:'blue',s:212}]);const head=state.chain[2].s;state=simulate(state,1);assert.equal(state.chain.length,4);assert.equal(state.score,0);assert.equal(state.chain[2].s,head);assert(state.chain[1].s>132);state=simulate(state,1);assert.equal(state.chain.length,4);for(let i=1;i<state.chain.length;i++)assert(state.chain[i].s-state.chain[i-1].s>=E.SPACING-1e-6);
});
test('珠头进入终点时失败，后续发射/交换/推进均不再改动',()=>{
  const length=E.getLevel(1).length;let state=scenario([{color:'red',s:length-.02}]);state=E.advance(state,E.STEP);assert.equal(state.status,'lost');assert.equal(state.events.filter(e=>e.type==='lost').length,1);assert(E.validateState(state));assert.equal(E.advance(state,.1),state);assert.equal(E.shoot(state,0),state);assert.equal(E.swap(state),state);
});
test('屏外弹丸被回收，未命中不计分；清空关卡回收其他飞行弹丸',()=>{
  let state=scenario([{color:'red',s:100}]);state=projectile(state,'gold',955,20,720,0);state=simulate(state,.1);assert.equal(state.shots.length,0);assert.equal(state.misses,1);assert.equal(state.score,0);
  state=scenario([{color:'red',s:120},{color:'red',s:152}]);const p=E.pointAt(1,120);state=projectile(state,'red',p.x-p.tx*94,p.y-p.ty*94,p.tx*720,p.ty*720);state=projectile(state,'blue',300,100,-720,0);state=simulate(state,.1);assert.equal(state.status,'won');assert.equal(state.shots.length,0);assert.equal(state.misses,1);assert(E.validateState(state));
});
test('消灭一种颜色后存活珠身份和已装填两弹均保持原色，新装弹再选活动颜色',()=>{
  let state=scenario([{color:'blue',s:100},{color:'red',s:132},{color:'red',s:164}]);state.current='red';state.next='red';const survivor=copy(state.chain[0]),p=E.pointAt(1,164);state=projectile(state,'red',p.x+p.tx*94,p.y+p.ty*94,-p.tx*720,-p.ty*720);const input=freeze(state);state=simulate(input,.1);
  assert.equal(state.chain.length,1);assert.equal(state.chain[0].id,survivor.id);assert.equal(state.chain[0].color,'blue');assert.equal(state.current,'red');assert.equal(state.next,'red');assert(E.validateState(state));
  const shot=E.shoot(state,-Math.PI/2);assert.equal(shot.shots.at(-1).color,'red');assert.equal(shot.current,'red');assert.equal(shot.next,'blue');assert(E.validateState(shot));
});

test('开局从入口逐颗进场，队列均出完后恢复日常速度且初始同色段不自动消除',()=>{
  for(const level of E.LEVELS){
    const initial=freeze(E.createGame({level:level.id,seed:123})),expected=initial.pending.concat(initial.chain).map(ball=>({id:ball.id,color:ball.color}));
    const wait=E.advance(initial,.1);assert.equal(wait.chain.length,1);assert.equal(wait.pending.length,initial.pending.length);assert.equal(E.advance(initial,0),initial);
    let state=initial,previousCount=state.chain.length;
    for(let t=0;t<15;t+=.1){const previous=state;state=E.advance(state,.1);assert(E.validateState(state));assert(state.chain.length>=previousCount&&state.chain.length<=previousCount+1);previousCount=state.chain.length;assert.equal(state.score,0);assert.equal(state.popped,0);if(previous.pending.length===0)assert(Math.abs(state.chain[0].s-previous.chain[0].s-level.speed*.1)<1e-5);}
    assert.equal(state.pending.length,0);assert.equal(state.chain.length,level.totalBalls);assert.deepEqual(state.chain.map(ball=>({id:ball.id,color:ball.color})),expected);assert.equal(state.status,'playing');
    for(let i=1;i<state.chain.length;i++)assert(Math.abs(state.chain[i].s-state.chain[i-1].s-E.SPACING)<1e-5,'正常出球不制造伪间隙或错误回吸');
  }
});

test('场上暂时清空仍等待未出完队列，不提前过关，并可从入口重新出球',()=>{
  let state=scenario([{color:'red',s:0},{color:'red',s:32}]);state.pending=[{id:2,color:'blue'},{id:3,color:'gold'}];state.popped-=2;
  const p=E.pointAt(1,0);state=projectile(state,'red',p.x,p.y,p.tx*720,p.ty*720);
  let cleared;
  for(let i=0;i<30;i++){state=E.advance(state,E.STEP);if(state.events.some(event=>event.type==='pop')){cleared=state;break;}}
  assert(cleared);assert.equal(cleared.chain.length,0);assert.equal(cleared.pending.length,2);assert.equal(cleared.status,'playing');assert(!cleared.events.some(event=>event.type==='won'));assert(E.validateState(cleared));
  const resumed=E.advance(cleared,E.STEP);assert.equal(resumed.status,'playing');assert.equal(resumed.pending.length,1);assert.equal(resumed.chain.length,1);assert.equal(resumed.chain[0].id,3);assert.equal(resumed.chain[0].s,0);assert(E.validateState(resumed));
});

test('新备用弹考虑尚未入场的颜色，队列身份与数量也严格纳入守恒',()=>{
  let state=scenario([{color:'blue',s:120}]);state.pending=Array.from({length:5},(_,i)=>({id:i+1,color:'gold'}));state.popped-=5;state.current='red';state.next='blue';assert(E.validateState(state));
  const seen=new Set();for(const seed of [0,100000,0xffffffff]){const shot=E.shoot({...state,rng:seed},0);seen.add(shot.next);assert(['blue','gold'].includes(shot.next));}
  assert(seen.has('gold'),'队列中的金色必须能进入新备用弹');
  const fresh=E.createGame({seed:12});
  for(const mutate of [s=>delete s.pending,s=>s.pending=null,s=>s.pending[0].id=s.chain[0].id,s=>s.pending[0].color='purple',s=>s.pending.pop(),s=>s.pending[0].id=E.getLevel(s.level).totalBalls]){const bad=copy(fresh);mutate(bad);assert.equal(E.validateState(bad),false);assert.equal(E.advance(bad,.1),bad);}
});
test('非法状态、重复身份、非法事件、重叠珠及不守恒数量被拒绝',()=>{
  const state=simulate(E.createGame({seed:8}),15);for(const value of [null,[],{},1,'state']){assert.equal(E.validateState(value),false);assert.equal(E.advance(value,.1),value);assert.equal(E.shoot(value,0),value);assert.equal(E.swap(value),value);}
  for(const change of [s=>s.version=8,s=>s.level=4,s=>s.seed=-1,s=>s.rng=2**32,s=>s.time=-1,s=>s.accumulator=.1,s=>s.cooldown=1,s=>s.current='purple',s=>s.chain[1].id=s.chain[0].id,s=>s.chain[1].s=s.chain[0].s,s=>s.chain.pop(),s=>s.shotsFired=-1,s=>s.comboLinks=[{left:999,right:1,multiplier:2}],s=>s.events=[{type:'pop',x:NaN,y:0}],s=>s.status='won',s=>s.status='lost']){const invalid=copy(state);change(invalid);assert.equal(E.validateState(invalid),false);assert.equal(E.advance(invalid,.1),invalid);}
});
test('各关十六种子合法随机流程，逐帧状态守恒，终点必有限时结算',()=>{
  for(const level of [1,2,3])for(let seed=0;seed<16;seed++){let state=E.createGame({level,seed}),frame=0;const colors=new Map(state.pending.concat(state.chain).map(ball=>[ball.id,ball.color]));
    while(state.status==='playing'&&frame<2600){if(frame%3===0)state=E.shoot(state,(frame*.19+seed*.7)%(Math.PI*2));if(frame%19===0)state=E.swap(state);state=E.advance(state,.1);assert(E.validateState(state),level+'/'+seed+'/'+frame);for(const ball of state.pending.concat(state.chain,state.shots)){if(colors.has(ball.id))assert.equal(ball.color,colors.get(ball.id),'同一颗珠的颜色不得改变');else colors.set(ball.id,ball.color);}frame++;}
    assert.notEqual(state.status,'playing','固定有限珠链须最终通关或入洞');assert(state.events.filter(e=>e.type==='won'||e.type==='lost').length<=1);
  }
});
function sideImpact(state,color,id,side=1) {
  const p=E.getBallPosition(state,id),r=p.radius+E.SHOT_RADIUS-.1;
  return projectile(state,color,p.x-p.ty*r*side,p.y+p.tx*r*side,p.ty*720*side,-p.tx*720*side);
}

test('异色插珠首帧保留碰撞位置，旧珠连续让位而非瞬跳整格',()=>{
  const initial=freeze(scenario([{color:'red',s:120},{color:'blue',s:152},{color:'gold',s:184}]));
  const shot=sideImpact(initial,'gold',1),impact=copy(shot.shots[0]),next=E.advance(freeze(shot),E.STEP);
  assert.equal(next.chain.length,4);assert(next.pushes.length>=2);assert.equal(next.score,0);
  const old=next.chain.find(ball=>ball.id===1),newBall=next.chain.find(ball=>ball.id===impact.id),first=E.getBallPosition(next,old),entering=E.getBallPosition(next,newBall);
  assert(old.s-initial.chain[1].s>31);assert(first.s-initial.chain[1].s<1,'实际旧珠不能瞬间跳整格');
  assert(Math.hypot(entering.x-impact.x,entering.y-impact.y)<.3);assert.equal(entering.radius,E.SHOT_RADIUS);
  const middle=simulate(freeze(next),.075,E.STEP),middleS=E.getBallPosition(middle,1).s;
  assert(middleS>first.s+5&&middleS<middle.chain.find(ball=>ball.id===1).s-3);
  const done=simulate(middle,.15,E.STEP);assert.equal(done.pushes.length,0);assert.equal(done.settling.length,0);
  for(const ball of done.chain){const p=E.getBallPosition(done,ball);assert(Math.abs(p.s-ball.s)<1e-9);assert.equal(p.radius,E.BALL_RADIUS);}
});

test('侧插中间帧为球体留出法向空间，不穿过旧珠，颜色保持',()=>{
  let state=E.advance(sideImpact(scenario([{color:'red',s:120},{color:'blue',s:152},{color:'gold',s:184}]),'gold',1),E.STEP);
  const identities=new Map(state.chain.map(ball=>[ball.id,ball.color]));
  for(let tick=0;tick<24;tick++){
    const poses=state.chain.map(ball=>E.getBallPosition(state,ball));
    for(let i=0;i<poses.length;i++)for(let j=i+1;j<poses.length;j++)assert(Math.hypot(poses[i].x-poses[j].x,poses[i].y-poses[j].y)>=poses[i].radius+poses[j].radius-.01,'挤开中不应穿过球体');
    state=E.advance(state,E.STEP);assert(E.validateState(state));for(const ball of state.chain)assert.equal(ball.color,identities.get(ball.id));
  }
});

test('挤开中的第二发按当前实际球心命中并从当前位姿接续',()=>{
  let state=E.advance(sideImpact(scenario([{color:'red',s:120},{color:'blue',s:152},{color:'gold',s:184}]),'gold',1),E.STEP);
  const before=E.getBallPosition(state,2),goal=state.chain.find(ball=>ball.id===2).s;assert(goal-before.s>31);
  const next=E.advance(sideImpact(state,'red',2,-1),E.STEP);assert.equal(next.chain.length,state.chain.length+1);assert.equal(next.shots.length,0);assert(next.events.some(event=>event.type==='insert'));
  const after=E.getBallPosition(next,2);assert(after.s-before.s<2,'第二发不能让旧过渡跳32像素');assert(Math.hypot(after.x-before.x,after.y-before.y)<2);
  state=simulate(next,.3,E.STEP);assert(E.validateState(state));assert.equal(state.pushes.length,0);
});

test('连续插入凑三时等待真实落定，消除一次且不滞留',()=>{
  let state=E.advance(sideImpact(scenario([{color:'red',s:120},{color:'blue',s:152},{color:'gold',s:184}]),'blue',1),E.STEP);
  state=E.advance(sideImpact(state,'blue',1,-1),E.STEP);assert.equal(state.score,0);assert(state.settling.length>=2);assert.equal(state.chain.filter(ball=>ball.color==='blue').length,3);
  let pops=0;for(let i=0;i<40;i++){state=E.advance(state,E.STEP);pops+=state.events.filter(event=>event.type==='pop').length;assert(E.validateState(state));}
  assert.equal(pops,1);assert.equal(state.score,30);assert.equal(state.chain.filter(ball=>ball.color==='blue').length,0);assert.equal(state.settling.length,0);
});

test('第二发立即消除其他段时仍连续保留既有挤开位姿',()=>{
  let state=E.advance(sideImpact(scenario([{color:'red',s:120},{color:'red',s:152},{color:'blue',s:184},{color:'gold',s:216}]),'gold',2),E.STEP);
  const before=E.getBallPosition(state,3);assert(state.pushes.length>0);
  state=E.advance(sideImpact(state,'red',1,-1),E.STEP);assert.equal(state.score,30);assert(state.events.some(event=>event.type==='pop'));
  const after=E.getBallPosition(state,3);assert(Math.hypot(after.x-before.x,after.y-before.y)<2,'消除其他段不能让原push跳位');
  assert(E.validateState(state));state=simulate(state,.3,E.STEP);assert.equal(state.pushes.length,0);
});

test('目标布局越过终点不立即失败，真实前缘挤到洞口才结算',()=>{
  const length=E.getLevel(1).length;let state=scenario([{color:'red',s:length-70},{color:'blue',s:length-38},{color:'gold',s:length-6}]);
  state=E.advance(sideImpact(state,'gold',1),E.STEP);assert.equal(state.status,'playing');assert(state.chain.at(-1).s>length);assert(E.getBallPosition(state,state.chain.at(-1)).s<length);assert(E.validateState(state));
  assert.equal(E.advance(state,0),state);let elapsed=0;
  while(state.status==='playing'&&elapsed<.3){state=E.advance(state,E.STEP);elapsed+=E.STEP;assert(E.validateState(state));}
  assert.equal(state.status,'lost');assert(elapsed>0);assert(state.chain.some(ball=>E.getBallPosition(state,ball).s>=length-1e-6));assert.equal(state.events.filter(event=>event.type==='lost').length,1);
});

test('挤开暂停无位移，不同推进频率仍得到相同完整结果',()=>{
  const initial=freeze(E.advance(sideImpact(scenario([{color:'red',s:120},{color:'blue',s:152},{color:'gold',s:184}]),'gold',1),E.STEP)),before=JSON.stringify(initial);
  assert.equal(E.advance(initial,0),initial);assert.equal(JSON.stringify(initial),before);
  const a=simulate(initial,.4,.1),b=simulate(initial,.4,.02),c=simulate(initial,.4,E.STEP);
  const comparable=state=>{const result=copy(state);delete result.events;delete result.accumulator;return result;};assert.deepEqual(comparable(a),comparable(b));assert.deepEqual(comparable(a),comparable(c));
});

test('远处连续四次挤珠不会阻住入口或让待出球跳到轨道深处',()=>{
  let state=E.createGame({level:1,seed:0}),index=0;
  const shots=[{time:7.8,angle:.4019887816523366},{time:7.983333333333333,angle:-.14840620435724958},{time:8.166666666666666,angle:-1.0273689965587864},{time:8.35,angle:-1.3541242667210838}];
  for(let tick=0;tick<1200;tick++){
    if(index<shots.length&&state.time+1e-8>=shots[index].time){state=E.shoot(state,shots[index++].angle);}
    const active=new Set(state.chain.map(ball=>ball.id)),queued=new Set(state.pending.map(ball=>ball.id));state=E.advance(state,E.STEP);assert(E.validateState(state));
    for(const ball of state.chain)if(!active.has(ball.id)&&queued.has(ball.id))assert(E.getBallPosition(state,ball).s<=E.getLevel(1).entrySpeed*E.STEP+1e-5,'入场必须从入口附近开始');
  }
  assert.equal(index,4);
});

test('过渡元数据有界、坏状态不递归崩溃，实际坐标查询不改输入',()=>{
  const state=freeze(E.advance(sideImpact(scenario([{color:'red',s:120},{color:'blue',s:152},{color:'gold',s:184}]),'gold',1),E.STEP)),before=JSON.stringify(state);
  for(const ball of state.chain){const p=E.getBallPosition(state,ball.id);assert(Number.isFinite(p.x)&&Number.isFinite(p.y));}
  assert.equal(JSON.stringify(state),before);assert.equal(E.getBallPosition(null,0),null);assert.equal(E.getBallPosition(state,999999),null);
  for(const change of [s=>delete s.pushes,s=>s.pushes.push({...s.pushes[0]}),s=>s.pushes[0].ds=Infinity,s=>s.pushes[0].radiusFrom=20,s=>s.pushes.at(-1).dx=NaN,s=>s.pushes[0].elapsed=E.PUSH_DURATION+.01,s=>s.settling=[9999],s=>s.settling=[s.chain[0].id,s.chain[0].id]]){const bad=copy(state);change(bad);assert.equal(E.validateState(bad),false);assert.equal(E.advance(bad,.1),bad);}
  const two=scenario([{color:'red',s:120},{color:'blue',s:152}]);two.pushes=two.chain.map(ball=>({id:ball.id,ds:0,dx:1,dy:1,elapsed:0,radiusFrom:16}));two.settling=[];
  assert.doesNotThrow(()=>E.validateState(two));for(const ball of two.chain){const p=E.getBallPosition(two,ball);assert(Number.isFinite(p.x)&&Number.isFinite(p.y));}
});

console.log('Zuma engine: '+groups+' groups passed, including 48 seeded real-time chain/shot regressions.');
