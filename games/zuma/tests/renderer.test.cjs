'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const E=require('../js/engine.js');
const R=require('../js/renderer.js');
const clone=value=>JSON.parse(JSON.stringify(value));
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
function context() {
  let calls=0,depth=0;const commands=[];
  const gradient=()=>({addColorStop(offset,color){assert(Number.isFinite(offset)&&offset>=0&&offset<=1);assert.equal(typeof color,'string');}});
  const ctx={canvas:{},save(){depth++;},restore(){assert(depth>0,'Unbalanced restore');depth--;},get calls(){return calls;},get depth(){return depth;},commands};
  for(const name of ['beginPath','closePath','moveTo','lineTo','quadraticCurveTo','bezierCurveTo','rect','fillRect','strokeRect','fill','stroke','clip','translate','rotate','scale','setTransform','drawImage','clearRect','fillText','strokeText','setLineDash'])ctx[name]=(...args)=>{calls++;commands.push({name,args});for(const value of args.flat())if(typeof value==='number')assert(Number.isFinite(value),name+' has non-finite coordinate');};
  for(const name of ['arc','ellipse'])ctx[name]=(...args)=>{calls++;commands.push({name,args});args.forEach(value=>{if(typeof value==='number')assert(Number.isFinite(value),name+' has non-finite coordinate');});assert(args[2]>=0);if(name==='ellipse')assert(args[3]>=0);};
  ctx.createLinearGradient=(...args)=>{assert(args.every(Number.isFinite));return gradient();};
  ctx.createRadialGradient=(...args)=>{commands.push({name:'radial',args});assert(args.every(Number.isFinite));assert(args[2]>=0&&args[5]>=0);return gradient();};
  return new Proxy(ctx,{set(target,key,value){if(['globalAlpha','lineWidth','shadowBlur','shadowOffsetX','shadowOffsetY','lineDashOffset'].includes(key))assert(Number.isFinite(value),key+' must be finite');if(key==='globalAlpha')assert(value>=0&&value<=1);if(key==='shadowColor')commands.push({name:'shadowColor',args:[value]});target[key]=value;return true;}});
}
let groups=0;function test(name,fn){fn();groups++;console.log('✓ '+name);}

function insertionScene(headS=864) {
  let state=E.createGame({level:1,seed:7});
  state.pending=[];state.chain=[{id:0,color:'red',s:headS-64},{id:1,color:'gold',s:headS-32},{id:2,color:'blue',s:headS}];
  state.popped=E.getLevel(1).totalBalls-state.chain.length;state.events=[];state.shots=[];state.comboLinks=[];
  const p=E.pointAt(1,headS-64),nx=-p.ty,ny=p.tx,shotId=state.nextId++;
  state.shots=[{id:shotId,color:'blue',x:p.x+p.tx*8+nx*90,y:p.y+p.ty*8+ny*90,vx:-nx*720,vy:-ny*720}];state.shotsFired++;
  assert(E.validateState(state));
  let previous=state;
  for(let i=0;i<60;i++) {const next=E.advance(state,E.STEP);if(next.chain.length>state.chain.length)return {before:previous,impact:next,shotId};previous=next;state=next;}
  assert.fail('Expected a real non-matching collision');
}
function marbleCenters(ctx) {
  const points=[];let position=null;
  for(const call of ctx.commands) {
    if(call.name==='translate')position=call.args;
    if(call.name==='radial'&&call.args[2]>0&&Math.abs(call.args[5]-call.args[2]/.08*1.15)<1e-7)points.push(position.slice());
  }
  return points;
}
function marbleRadii(ctx) {
  return ctx.commands.filter(call=>call.name==='radial'&&call.args[2]>0&&Math.abs(call.args[5]-call.args[2]/.08*1.15)<1e-7).map(call=>call.args[2]/.08);
}
function aimEnd(state,angle,position=ball=>E.getBallPosition(state,ball)) {
  const level=E.getLevel(state.level),o=level.shooter,dx=Math.cos(angle),dy=Math.sin(angle);
  let distance=1100;
  for(const ball of state.chain){const p=position(ball),x=p.x-o.x,y=p.y-o.y,along=x*dx+y*dy,off=x*x+y*y-along*along,r=(p.radius||E.BALL_RADIUS)+E.SHOT_RADIUS;if(along>50&&off<r*r){const hit=along-Math.sqrt(Math.max(0,r*r-off));if(hit>48)distance=Math.min(distance,hit);}}
  distance=Math.min(distance,Math.abs(dx)>1e-8?(dx>0?E.WIDTH-20-o.x:o.x-20)/Math.abs(dx):1100,Math.abs(dy)>1e-8?(dy>0?E.HEIGHT-20-o.y:o.y-20)/Math.abs(dy):1100);
  return [o.x+dx*distance,o.y+dy*distance];
}

test('三种实际关卡、瞄准方向及完成失败场景均输出有限Canvas坐标',()=>{
  for(let level=1;level<=3;level++)for(const status of ['playing','won','lost']){
    const state=E.createGame({level,seed:74});state.status=status;if(status==='won'){state.chain=[];state.pending=[];}
    for(const angle of [-Math.PI,-Math.PI/2,0,Math.PI/2,NaN]){const ctx=context();assert.equal(R.draw(ctx,state,{angle,aimGuide:true,reducedMotion:status==='lost'}),true);assert(ctx.calls>300);assert.equal(ctx.depth,0);}
  }
});
test('纯渲染保持引擎输入与效果不变，未知颜色和异常效果不会污染坐标',()=>{
  const game=freeze(E.createGame({level:2,seed:23})),before=JSON.stringify(game);
  const effects=freeze([{type:'ring',x:120,y:150,life:.4,maxLife:.5,color:'unknown',size:-1},{type:'spark',x:NaN,y:10,life:1,maxLife:1},{type:'text',x:400,y:250,life:.8,maxLife:1,text:'×2 连锁',size:200}]);
  const effectsBefore=JSON.stringify(effects);assert(R.draw(context(),game,{effects}));assert.equal(JSON.stringify(game),before);assert.equal(JSON.stringify(effects),effectsBefore);
});
test('粒子由事件确定生成，连锁文本与生命周期可更新而不修改原数组',()=>{
  const events=freeze([{type:'shot',x:450,y:300,color:'blue'},{type:'pop',x:200,y:100,color:'red',count:4,combo:2},{type:'won',x:480,y:320},{type:'lost',x:400,y:400}]);
  const first=R.createEffects(events),second=R.createEffects(events);assert.deepEqual(first,second);assert(first.some(e=>e.type==='text'&&e.text.includes('×2')));
  const before=JSON.stringify(first),next=R.updateEffects(freeze(first),.05);assert.equal(JSON.stringify(first),before);assert(next.every(e=>e.life>0&&Number.isFinite(e.x)&&Number.isFinite(e.y)));
  let remaining=next;for(let step=0;step<30;step++)remaining=R.updateEffects(remaining,.1);assert.equal(remaining.length,0);
});
test('坏事件、过量效果和非法时间安全处理，粒子数有界',()=>{
  assert.deepEqual(R.createEffects(null),[]);assert.deepEqual(R.updateEffects(null,1),[]);
  const effects=R.createEffects([{type:'pop',x:Infinity,y:NaN,color:'bad',count:Infinity,combo:NaN},{type:'unknown'}]);assert(effects.length>1);assert(effects.every(e=>Number.isFinite(e.x)&&Number.isFinite(e.y)));assert(effects.every(e=>!e.text||!e.text.includes('NaN')));
  const more=Array.from({length:800},()=>({type:'spark',x:10,y:20,vx:Infinity,vy:-Infinity,life:1,maxLife:1}));const next=R.updateEffects(more,NaN);assert.equal(next.length,400);assert(next.every(e=>e.vx===0&&e.vy===0));
  const g=E.createGame({level:1,seed:1});assert(R.draw(context(),g,{effects:more}));
});

test('每个被消球原位生成爆片与局部闪光，二连锁同时标明实际加分',()=>{
  const positions=[{x:180,y:220,color:'red'},{x:212,y:220,color:'red'},{x:244,y:220,color:'red'},{x:276,y:220,color:'red'}];
  const event=freeze({type:'pop',x:244,y:220,color:'red',count:4,combo:2,positions});
  const effects=R.createEffects([event]);
  for(const p of positions){assert(effects.some(e=>e.type==='ring'&&e.x===p.x&&e.y===p.y));assert(effects.some(e=>e.type==='flash'&&e.x===p.x&&e.y===p.y));assert(effects.some(e=>e.type==='shard'&&e.x===p.x&&e.y===p.y&&e.color==='red'));}
  assert(effects.some(e=>e.type==='text'&&e.text==='+80'));assert(effects.some(e=>e.type==='text'&&e.text==='×2 连锁'));
  const once=R.createEffects([{...event,combo:1}]);assert(once.some(e=>e.type==='text'&&e.text==='+40'));assert(!once.some(e=>e.type==='text'&&e.text.includes('连锁')));
  assert(R.createEffects(Array(100).fill(event)).length<=400);
});

test('减少动画保留固定的环和计分文字，跳过爆片闪光且不漂移',()=>{
  const game=E.createGame({level:1,seed:7}),effects=R.createEffects([{type:'pop',x:280,y:420,color:'blue',count:3,combo:2,positions:[{x:280,y:420,color:'blue'}]}]);
  const first=context(),later=context();R.draw(first,game,{effects,reducedMotion:true,aimGuide:false});R.draw(later,game,{effects:R.updateEffects(effects,.1),reducedMotion:true,aimGuide:false});
  const words=c=>c.commands.filter(call=>call.name==='fillText').map(call=>call.args);
  assert.deepEqual(words(first),words(later));assert(words(first).some(args=>args[0]==='+60'));assert(words(first).some(args=>args[0]==='×2 连锁'));
  for(const c of [first,later]){assert(c.commands.some(call=>call.name==='arc'&&call.args[0]===280&&call.args[1]===420&&call.args[2]===16));assert(!c.commands.some(call=>call.name==='radial'&&call.args[0]===280&&call.args[1]===420));assert.equal(c.depth,0);}
});

test('消除光效先绘制，再覆盖存活珠面，文字仍置顶且不改珠色',()=>{
  const state=freeze(E.createGame({level:1,seed:7})),ball=state.chain[0],p=E.pointAt(state.level,ball.s),before=JSON.stringify(state),c=context();
  const effects=[{type:'flash',x:p.x,y:p.y,color:ball.color==='blue'?'red':'blue',size:16,life:.1,maxLife:.14},{type:'text',x:400,y:500,text:'+30',size:23,life:1,maxLife:1}];
  R.draw(c,state,{effects,aimGuide:false});
  const flash=c.commands.findIndex(call=>call.name==='radial'&&call.args[0]===p.x&&call.args[1]===p.y&&call.args[2]===0);
  const marble=c.commands.findIndex((call,index)=>index>flash&&call.name==='radial'&&call.args[2]===16*.08&&call.args[5]===16*1.15);
  const text=c.commands.findIndex(call=>call.name==='fillText'&&call.args[0]==='+30');assert(flash>=0&&marble>flash&&text>marble);assert.equal(JSON.stringify(state),before);
});
test('真实非消除插珠的画面跟随引擎实际位置，旧珠连续让位且新珠从碰撞处进入',()=>{
  const {before,impact,shotId}=insertionScene(),middle=E.advance(impact,.08);
  let settled=middle;for(let i=0;i<5;i++)settled=E.advance(settled,.1);
  const start=E.getBallPosition(impact,1),mid=E.getBallPosition(middle,1),end=E.getBallPosition(settled,1),goal=impact.chain.find(ball=>ball.id===1).s;
  assert(start.s<mid.s&&mid.s<end.s);assert(goal-start.s>1,'首帧不应瞬间挤到整格后的目标');
  const incoming=E.getBallPosition(impact,shotId),previousShot=before.shots.find(shot=>shot.id===shotId);
  assert(previousShot);assert(Math.hypot(incoming.x-previousShot.x,incoming.y-previousShot.y)<=Math.hypot(previousShot.vx,previousShot.vy)*E.STEP+1,'插入球从真实命中位置开始');
  for(const state of [impact,middle,settled]){
    const snapshot=JSON.stringify(state),normal=context(),reduced=context();freeze(state);R.draw(normal,state,{aimGuide:false});R.draw(reduced,state,{aimGuide:false,reducedMotion:true});
    const expected=state.chain.map(ball=>{const p=E.getBallPosition(state,ball);return[p.x,p.y];});
    assert.deepEqual(marbleCenters(normal).slice(0,state.chain.length),expected);assert.deepEqual(marbleCenters(reduced).slice(0,state.chain.length),expected);
    const expectedRadii=state.chain.map(ball=>E.getBallPosition(state,ball).radius||E.BALL_RADIUS);
    for(const output of [normal,reduced])marbleRadii(output).slice(0,state.chain.length).forEach((radius,index)=>assert(Math.abs(radius-expectedRadii[index])<1e-7));
    assert.equal(JSON.stringify(state),snapshot);assert.equal(normal.depth,0);assert.equal(reduced.depth,0);
  }
});

test('挤开期间的瞄准指示线使用实际珠心与引擎碰撞半径',()=>{
  const state=E.advance(insertionScene().impact,.08),level=E.getLevel(state.level);
  const candidates=state.chain.map(ball=>{const p=E.getBallPosition(state,ball),angle=Math.atan2(p.y-level.shooter.y,p.x-level.shooter.x);return{angle,actual:aimEnd(state,angle),goal:aimEnd(state,angle,other=>E.pointAt(level,other.s))};});
  const target=candidates.find(({actual,goal})=>Math.hypot(actual[0]-goal[0],actual[1]-goal[1])>1);
  assert(target,'测试须覆盖实际位置与目标布局不同的射线');
  const ctx=context();R.draw(ctx,freeze(state),{angle:target.angle,aimGuide:true});
  const dashed=ctx.commands.findIndex(call=>call.name==='setLineDash'&&call.args[0]?.[0]===4),line=ctx.commands.slice(dashed).find(call=>call.name==='lineTo');
  assert(dashed>=0&&line);assert(Math.hypot(line.args[0]-target.actual[0],line.args[1]-target.actual[1])<1e-7);
});

test('危险提示按实际珠头位置变化，落定与换关不保留旧挤珠画面',()=>{
  const {impact}=insertionScene(E.getLevel(1).length-225),start=context();
  R.draw(start,impact,{aimGuide:false});assert(!start.commands.some(call=>call.name==='shadowColor'&&call.args[0]==='#dc573d'));
  const middle=E.advance(impact,.08);let settled=middle;for(let i=0;i<5;i++)settled=E.advance(settled,.1);
  const end=context();R.draw(end,settled,{aimGuide:false});assert(end.commands.some(call=>call.name==='shadowColor'&&call.args[0]==='#dc573d'));
  for(const ball of settled.chain){const p=E.getBallPosition(settled,ball),goal=E.pointAt(settled.level,ball.s);assert(Math.hypot(p.x-goal.x,p.y-goal.y)<1e-7);}
  const fresh=E.createGame({level:2,seed:7});end.commands.length=0;R.draw(end,fresh,{aimGuide:false});
  const marbles=marbleCenters(end),expected=fresh.chain.map(ball=>{const p=E.getBallPosition(fresh,ball);return[p.x,p.y];});
  assert.equal(marbles.length,fresh.chain.length+2,'仅新关珠链与蛙嘴当前/备用弹，不绘制旧过渡');assert.deepEqual(marbles.slice(0,fresh.chain.length),expected);
});

test('浏览器静态层缓存一次构建，换关后重建且draw不创建动画循环',()=>{
  let layers=0;
  class OffscreenCanvas{constructor(w,h){assert.equal(w,1920);assert.equal(h,1280);layers++;this.ctx=context();}getContext(){return this.ctx;}}
  const scope={ZumaEngine:E,OffscreenCanvas};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/renderer.js'),'utf8'),scope);
  const c=context(),g=E.createGame({level:1,seed:6});scope.ZumaRenderer.draw(c,g,{});scope.ZumaRenderer.draw(c,g,{angle:1});assert.equal(layers,1);scope.ZumaRenderer.draw(c,E.createGame({level:3,seed:6}),{});assert.equal(layers,2);assert.equal(c.depth,0);
});
console.log('Zuma renderer: '+groups+' groups passed. Finite Canvas commands, engine/effect purity and lifecycle; no browser visual claim.');
