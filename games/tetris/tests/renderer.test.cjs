'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../js/engine.js'),R=require('../js/renderer.js');
const clone=value=>JSON.parse(JSON.stringify(value));
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
function canvas(){
  let depth=0,w=320,h=640,resizes=0;const calls=[],colors=[];
  const ctx={calls,colors};
  ctx.save=()=>{depth++;};ctx.restore=()=>{assert(depth>0);depth--;};
  for(const name of ['beginPath','moveTo','lineTo','quadraticCurveTo','closePath','fillRect','strokeRect','fill','stroke','setTransform','clearRect','fillText','strokeText'])ctx[name]=(...args)=>{for(const value of args)if(typeof value==='number')assert(Number.isFinite(value),name+' must receive finite coordinates');calls.push({name,args});};
  ctx.createLinearGradient=(...args)=>{assert(args.every(Number.isFinite));return{addColorStop(offset,color){assert(offset>=0&&offset<=1);assert.equal(typeof color,'string');}};};
  Object.defineProperty(ctx,'fillStyle',{set(value){colors.push(value);}});
  Object.defineProperty(ctx,'globalAlpha',{set(value){assert(Number.isFinite(value)&&value>=0&&value<=1);}});
  const output={getContext:()=>ctx,ctx,get depth(){return depth;},get resizes(){return resizes;}};
  Object.defineProperties(output,{width:{get:()=>w,set:value=>{assert(Number.isInteger(value));w=value;resizes++;}},height:{get:()=>h,set:value=>{assert(Number.isInteger(value));h=value;resizes++;}}});return output;
}
function node(doc){return{ownerDocument:doc,children:[],style:{},attributes:{},appendChild(child){this.children.push(child);return child;},setAttribute(key,value){this.attributes[key]=value;},set textContent(value){this.children=[];this.text=value;}};}
let groups=0;function test(name,fn){fn();groups++;console.log('✓ '+name);}
test('真实棋盘、活动块、影子与垃圾均只产生有限命令且不改输入',()=>{
  for(const seed of [3,9,17]){
    const game=E.createGame({seed});game.board[23][0]=8;game.active.y=8;
    const frozen=freeze(game),before=JSON.stringify(frozen),c=canvas(),renderer=R.create(c);
    assert(renderer.draw(frozen,{ghost:true,animation:false}));assert(c.ctx.calls.length>70);assert.equal(c.depth,0);assert.equal(JSON.stringify(frozen),before);assert(c.ctx.colors.includes(R.PALETTE.G.fill));
    assert(c.ctx.calls.some(call=>call.name==='fillRect'&&call.args[2]===3&&call.args[3]===3),'影子有独立落点标记');
    c.ctx.calls.length=0;renderer.draw(frozen,{ghost:false,animation:false});assert(!c.ctx.calls.some(call=>call.name==='fillRect'&&call.args[2]===3&&call.args[3]===3));
  }
});
test('同一次消行随时间淡出，不在每帧重新开始；减少动画直接清理效果',()=>{
  const game=freeze({...E.createGame({seed:4}),eventId:8,lastEvent:{id:8,kind:'lock',cleared:2,rows:[22,23]}}),c=canvas(),renderer=R.create(c);
  renderer.draw(game,{now:0});const initial=c.ctx.calls.find(call=>call.name==='fillText');assert(initial);assert.match(initial.args[0],/2 行消除/);
  c.ctx.calls.length=0;renderer.draw(game,{now:100});const later=c.ctx.calls.find(call=>call.name==='fillText');assert(later.args[2]<initial.args[2],'相同事件继续时间轴而非重置');
  c.ctx.calls.length=0;renderer.draw(game,{now:400});assert(!c.ctx.calls.some(call=>call.name==='fillText'));
  const next=freeze({...game,eventId:9,lastEvent:{id:9,kind:'lock',cleared:4,rows:[20,21,22,23]}});renderer.draw(next,{now:410});assert(c.ctx.calls.some(call=>call.name==='fillText'&&call.args[0]==='四行消除'));
  c.ctx.calls.length=0;renderer.draw(next,{now:430,animation:false});assert(!c.ctx.calls.some(call=>call.name==='fillText'));assert.equal(c.depth,0);
});
test('新局不带入旧消行效果、无效坐标被过滤，dispose后不继续绘制',()=>{
  const c=canvas(),renderer=R.create(c),game=E.createGame({seed:11});renderer.draw({...game,eventId:4,lastEvent:{cleared:2,rows:[NaN,Infinity,-10,999,23]}},{now:0});
  c.ctx.calls.length=0;renderer.draw(game,{now:30});assert(!c.ctx.calls.some(call=>call.name==='fillText'));assert.equal(renderer.draw(null),false);
  renderer.dispose();const count=c.ctx.calls.length;assert.equal(renderer.draw(game),false);assert.equal(c.ctx.calls.length,count);
});
test('高DPR以固定逻辑盘面缩放，多帧及换局不会无限放大像素尺寸',()=>{
  const scope={TetrisEngine:E,devicePixelRatio:2,performance:{now:()=>1}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/renderer.js'),'utf8'),scope);
  const c=canvas(),renderer=scope.TetrisRenderer.create(c),game=E.createGame({seed:1});for(let i=0;i<20;i++)renderer.draw(game,{animation:false});
  assert.equal(c.width,640);assert.equal(c.height,1280);assert.equal(c.resizes,2);assert(c.ctx.calls.some(call=>call.name==='setTransform'&&call.args[0]===2));
  scope.devicePixelRatio=1.3333;renderer.draw(game,{animation:false});const after=c.resizes;renderer.draw(game,{animation:false});assert.equal(c.resizes,after,'分数DPR也不能因Canvas整数截断而反复resize');
  scope.devicePixelRatio=1;renderer.draw(game,{animation:false});assert.equal(c.width,320);assert.equal(c.height,640);assert.equal(c.resizes,after+2);
});
test('七种小预览各四格，重复渲染保留节点，空暂存与异常类型安全',()=>{
  const doc={createElement:()=>node(doc)},container=node(doc);
  for(const type of E.TYPES){assert(R.preview(container,type));assert.equal(container.children.length,1);assert.equal(container.children[0].children.length,4);assert.equal(container.attributes['aria-label'],type+'形方块');const first=container.children[0];assert(R.preview(container,type));assert.equal(container.children[0],first);}
  assert(R.preview(container,null));assert.equal(container.children.length,1);assert.equal(container.children[0].text,'—');assert(R.preview(container,'<script>'));assert.equal(container.children[0].text,'—');
  assert.equal(R.preview(null,'I'),false);
});
test('桌面放大与缩小时，像素画布跟随显示宽度且不改变逻辑棋格',()=>{
  const c=canvas(),game=E.createGame({seed:7}),renderer=R.create(c);let width=379;
  c.getBoundingClientRect=()=>({width,height:width*2});
  renderer.draw(game,{animation:false});assert.equal(c.width,379);assert.equal(c.height,758);
  assert(c.ctx.calls.some(call=>call.name==='setTransform'&&call.args[0]===379/320&&call.args[3]===758/640));
  const count=c.resizes;renderer.draw(game,{animation:false});assert.equal(c.resizes,count);
  width=283;renderer.draw(game,{animation:false});assert.equal(c.width,283);assert.equal(c.height,566);assert.equal(c.resizes,count+2);
  width=0;renderer.draw(game,{animation:false});assert.equal(c.width,320);assert.equal(c.height,640,'尚无布局宽度时安全使用逻辑尺寸');
});
console.log('Tetris renderer: '+groups+' groups passed (finite canvas, frozen input, ghost/garbage, event lifecycle, stable DPR, previews and disposal).');
