'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const R=require('../js/renderer.js');
const cell=(x,y,size=10)=>y*size+x;
const length=points=>points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-points[i].x,p.y-points[i].y),0);
const near=(a,b,message)=>assert(Math.abs(a-b)<1e-9,message||`${a} != ${b}`);
const tests=[],test=(name,fn)=>tests.push([name,fn]);
function continuous(points){for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];assert(a.x===b.x||a.y===b.y,'body must follow an axis, not a diagonal shortcut');assert(a.x!==b.x||a.y!==b.y,'consecutive duplicate route points');}}
function context(){
  const calls=[],state={};let saved;
  const ctx=new Proxy({}, {
    get(_,key){if(key==='calls')return calls;if(key==='state')return state;return(...args)=>{calls.push({method:key,args,state:{...state}});if(key==='save')saved={...state};if(key==='restore'){for(const k of Object.keys(state))delete state[k];Object.assign(state,saved);}};},
    set(_,key,value){state[key]=value;return true;}
  });return ctx;
}
test('直行各帧长度恒定，头尾按同一速度前进，输入不变',()=>{
  const old=[cell(4,4),cell(3,4),cell(2,4)],next=[cell(5,4),cell(4,4),cell(3,4)],copy=JSON.stringify([old,next]);
  for(const t of[0,.1,.25,.5,.9,1]){const points=R.sampleBody(old,next,10,t);continuous(points);near(points[0].x,4.5+t);near(points.at(-1).x,2.5+t);near(length(points),2);assert(points.every(p=>p.y===4.5));}
  assert.equal(JSON.stringify([old,next]),copy);
});
test('转角沿旧蛇折线推进，保留拐点且不会斜切或缩短身体',()=>{
  const old=[cell(4,4),cell(4,5),cell(3,5),cell(3,6)],next=[cell(5,4),cell(4,4),cell(4,5),cell(3,5)];
  for(const t of[.05,.25,.5,.75,.95]){const points=R.sampleBody(old,next,10,t);continuous(points);near(length(points),3);assert(points.some(p=>p.x===4.5&&p.y===4.5),'head turn remains on its grid corner');assert(points.some(p=>p.x===4.5&&p.y===5.5),'inner turn remains on its grid corner');assert.deepEqual(points.at(-1),{x:3.5,y:6.5-t});}
});
test('吃食增长只延伸头部，整条旧蛇与尾巴保持在轨迹上',()=>{
  const old=[cell(4,4),cell(4,5),cell(3,5)],next=[cell(5,4),...old];
  for(const t of[0,.25,.5,.75,1]){const points=R.sampleBody(old,next,10,t);continuous(points);assert.deepEqual(points.at(-1),{x:3.5,y:5.5});near(length(points),2+t);}
});
test('连续两次转弯在步边界位置与整条路径连续',()=>{
  const frames=[[cell(4,4),cell(3,4),cell(2,4)],[cell(4,3),cell(4,4),cell(3,4)],[cell(5,3),cell(4,3),cell(4,4)]];
  assert.deepEqual(R.sampleBody(frames[0],frames[1],10,1),R.sampleBody(frames[1],frames[2],10,0));
  const before=R.sampleBody(frames[0],frames[1],10,.99999),after=R.sampleBody(frames[1],frames[2],10,.00001);
  near(length(before),2);near(length(after),2);assert(Math.hypot(before[0].x-after[0].x,before[0].y-after[0].y)<.00003);assert(Math.hypot(before.at(-1).x-after.at(-1).x,before.at(-1).y-after.at(-1).y)<.00003);
});
test('旧尾格腾空合法入头时仍跟随轴向旧路径，不跨过邻近蛇身',()=>{
  const old=[cell(4,4),cell(3,4),cell(3,5),cell(4,5)],next=[cell(4,5),cell(4,4),cell(3,4),cell(3,5)];
  for(const t of[.1,.5,.9]){const points=R.sampleBody(old,next,10,t);continuous(points);near(length(points),3);assert.deepEqual(points[0],{x:4.5,y:4.5+t});assert.deepEqual(points.at(-1),{x:4.5-t,y:5.5});}
});
test('恢复、新盘、无旧帧与动画终点直接返回当前格中心',()=>{
  const current=[cell(7,4),cell(6,4),cell(5,4)],expected=[{x:7.5,y:4.5},{x:6.5,y:4.5},{x:5.5,y:4.5}];
  for(const prior of[null,undefined,[],[cell(4,4),cell(3,4),cell(2,4)]])assert.deepEqual(R.sampleBody(prior,current,10,.5),expected);
  assert.deepEqual(R.sampleBody(current,current,10,.5),expected);assert.deepEqual(R.sampleBody(null,current,10,1),expected);assert.deepEqual(R.sampleBody(null,current,10,NaN),expected);assert.deepEqual(R.sampleBody(null,[],10,.5),[]);
});
test('连续圆管使用圆端帽与圆转角，宽度留在格内，独立头部与朝向眼睛清楚',()=>{
  const snake=[cell(4,4),cell(4,5),cell(3,5)],ctx=context();ctx.fillStyle='before';R.drawSnake(ctx,{snake,size:10,unit:30,direction:'up'});
  assert.equal(ctx.calls[0].method,'save');assert.equal(ctx.calls.at(-1).method,'restore');assert.equal(ctx.state.fillStyle,'before');
  const strokes=ctx.calls.filter(call=>call.method==='stroke');assert.equal(strokes.length,3);assert(strokes.every(call=>call.state.lineCap==='round'&&call.state.lineJoin==='round'));assert(strokes.every(call=>call.state.lineWidth<=30*.82));
  assert.equal(ctx.calls.filter(call=>call.method==='fillRect').length,0,'snake should not be separate square segments');
  const heads=ctx.calls.filter(call=>call.method==='ellipse');assert(heads.length>=2);assert(heads.every(call=>Math.max(call.args[2],call.args[3])<=30*.41));
  const eyes=ctx.calls.filter(call=>call.method==='arc'&&Math.abs(call.args[2]-30*.085)<1e-9);assert.equal(eyes.length,2);assert(eyes.every(call=>call.args[1]<4.5*30),'eyes face upward');near(eyes[0].args[1],eyes[1].args[1]);assert.notEqual(eyes[0].args[0],eyes[1].args[0]);
  const segments=[];let previous;
  for(const call of ctx.calls){if(call.method==='moveTo')previous=call.args;if(call.method==='lineTo'){segments.push([previous,call.args]);previous=call.args;}}
  assert(segments.length>=6);assert(segments.every(([a,b])=>a[0]===b[0]||a[1]===b[1]),'drawn centreline follows the sampled axial track');
});
test('插值绘制头尾跟随采样，碰撞状态在所有方向仍保持圆润轮廓',()=>{
  const previousSnake=[cell(4,4),cell(4,5),cell(3,5)],snake=[cell(5,4),cell(4,4),cell(4,5)];
  for(const direction of['up','right','down','left']){const ctx=context();R.drawSnake(ctx,{snake,previousSnake,size:10,unit:20,progress:.5,direction,lost:true});const head=ctx.calls.find(call=>call.method==='ellipse');near(head.args[0],5*20);near(head.args[1],4.5*20);assert(ctx.calls.filter(call=>call.method==='arc').length>=2);assert(ctx.calls.filter(call=>call.method==='stroke').length>=5);assert(ctx.calls.every(call=>call.args.every(value=>typeof value!=='number'||Number.isFinite(value))));}
});
test('无效或空棋盘不绘制，浏览器UMD可直接加载且API与Node一致',()=>{
  const ctx=context();R.drawSnake(ctx,{snake:[],size:10,unit:20});R.drawSnake(ctx,{snake:[42],size:10,unit:0});assert.equal(ctx.calls.length,0);
  const browser=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/renderer.js'),'utf8'),browser);assert.equal(typeof browser.SnakeRenderer.drawSnake,'function');assert.equal(typeof browser.SnakeRenderer.sampleBody,'function');assert(Object.isFrozen(browser.SnakeRenderer));
});
let failed=0;for(const[name,fn]of tests){try{fn();console.log('✓ '+name);}catch(error){failed++;console.error('FAIL '+name);console.error(error);}}console.log(`Snake renderer: ${tests.length-failed}/${tests.length} groups passed. Pure geometry and recording Canvas fixtures; no browser claim.`);if(failed)process.exitCode=1;
