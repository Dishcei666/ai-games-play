'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../js/engine.js');
const KEY='ai-collection.sliding-puzzle.game.v1',STATS='ai-collection.sliding-puzzle.stats.v1';
class Element {
  constructor(tag,owner){this.tagName=tag.toUpperCase();this.owner=owner;this.children=[];this.dataset={};this.attributes={};this.listeners={};this.className='';this.style={setProperty:(k,v)=>this.style[k]=v};this.open=false;this.hidden=false;this.disabled=false;this._text='';
    const classes=()=>this.className.split(/\s+/).filter(Boolean);
    this.classList={add:(...names)=>{const set=new Set(classes());names.forEach(n=>set.add(n));this.className=[...set].join(' ');},remove:(...names)=>{const set=new Set(classes());names.forEach(n=>set.delete(n));this.className=[...set].join(' ');},toggle:(name,force)=>{const set=new Set(classes());const on=force===undefined?!set.has(name):!!force;on?set.add(name):set.delete(name);this.className=[...set].join(' ');return on;},contains:name=>classes().includes(name)};}
  set textContent(value){this._text=String(value);this.children=[];}get textContent(){return this._text+this.children.map(e=>e.textContent).join('');}
  appendChild(child){this.children.push(child);child.parentElement=this;return child;}append(...children){children.forEach(c=>this.appendChild(c));}
  setAttribute(key,value){this.attributes[key]=String(value);if(key==='id')this.owner.ids[value]=this;if(key==='class')this.className=value;if(key.startsWith('data-'))this.dataset[key.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=String(value);}
  getAttribute(key){return this.attributes[key];}addEventListener(key,fn){(this.listeners[key]||=[]).push(fn);}fire(key,extra={}){if(key==='click'&&this.disabled)return;for(const fn of this.listeners[key]||[])fn({target:this,preventDefault(){},...extra});}
  descendants(){return this.children.flatMap(e=>[e,...e.descendants()]);}
  matches(s){if(s.includes(','))return s.split(',').some(x=>this.matches(x));if(s.startsWith('.'))return this.className.split(/\s+/).includes(s.slice(1));const m=s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return m?Object.hasOwn(this.attributes,m[1])&&(m[2]===undefined||this.attributes[m[1]]===m[2]):s.toUpperCase()===this.tagName;}
  closest(s){return this.matches(s)?this:this.parentElement?this.parentElement.closest(s):null;}focus(){this.owner.activeElement=this;}showModal(){this.open=true;}close(){if(!this.open)return;this.open=false;if(this.owner.deferClose)this.owner.closeQueue.push(()=>this.fire('close'));else this.fire('close');}
}
function fixture(storage=new Map(),date='2026-10-25',deferClose=false,WorkerClass) {
  const document={ids:{},hidden:false,deferClose,closeQueue:[],listeners:{},createElement(tag){return new Element(tag,this);},getElementById(id){assert(this.ids[id],'Missing element '+id);return this.ids[id];},addEventListener(k,fn){(this.listeners[k]||=[]).push(fn);},fire(k,extra={}){for(const fn of this.listeners[k]||[])fn({preventDefault(){},...extra});},querySelectorAll(s){return this.documentElement.descendants().filter(e=>e.matches(s));},querySelector(s){return s==='dialog[open]'?this.documentElement.descendants().find(e=>e.tagName==='DIALOG'&&e.open)||null:this.querySelectorAll(s)[0]||null;}};
  document.documentElement=new Element('html',document);const stack=[document.documentElement],voids=new Set(['META','LINK','INPUT','BR','HR']);
  for(const [,closing,tag,attrs]of fs.readFileSync(path.join(__dirname,'../index.html'),'utf8').matchAll(/<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi)){if(tag.toLowerCase()==='html')continue;if(closing){if(stack.length>1)stack.pop();continue;}const el=document.createElement(tag);for(const [,key,value]of attrs.matchAll(/([\w-]+)="([^"]*)"/g))el.setAttribute(key,value);stack.at(-1).appendChild(el);if(!voids.has(el.tagName))stack.push(el);}
  let now=0,dateMs=new Date(date+'T12:00:00').getTime(),unique=0,nextTimer=0;const intervals=[],windowEvents={},timers=new Map();
  class FakeDate extends Date{constructor(...args){super(...(args.length?args:[dateMs]));}static now(){return dateMs+unique++;}}
  const context=vm.createContext({console,document,window:{SlidingPuzzleEngine:{...E,createGame:c=>E.createGame({...c,seed:c.seed===undefined?123:c.seed})},addEventListener(k,fn){windowEvents[k]=fn;}},Date:FakeDate,performance:{now:()=>now},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},setInterval:fn=>intervals.push(fn),setTimeout:(fn,delay)=>{const id=++nextTimer;timers.set(id,{fn,at:now+delay});return id;},clearTimeout:id=>timers.delete(id)});
  const source=fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.testApp={get game(){return game},get meta(){return meta},get config(){return config},get stats(){return stats},get hintValue(){return hintValue},tiles,slide,moveDirection,hint,demo,resetShuffle,startGame,requestStart,save,get solverKind(){return solverKind}};})();');
  context.window.Worker=WorkerClass;
  vm.runInContext(source,context);return{api:context.testApp,document,storage,el:id=>document.getElementById(id),button:(data,value)=>document.querySelectorAll('[data-'+data+']').find(b=>b.dataset[data]===value),tiles:()=>document.querySelectorAll('.puzzle-tile'),tick(ms){const end=now+ms;for(let guard=0;guard<10000;guard++){const ready=[...timers.entries()].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!ready)break;now=ready[1].at;timers.delete(ready[0]);ready[1].fn();}now=end;intervals.forEach(fn=>fn());},timerCount:()=>timers.size,flushClose(){while(document.closeQueue.length)document.closeQueue.shift()();},date(value){dateMs=new Date(value+'T12:00:00').getTime();},windowEvents,engine:context.window.SlidingPuzzleEngine};
}
let groups=0;function test(name,fn){fn();groups++;console.log('✓ '+name);}
const json=value=>JSON.stringify(value);
const close=(f,id)=>f.document.querySelectorAll('[data-close]').find(b=>b.dataset.close===id).fire('click');
function nearSolved(){const f=fixture();const steps=E.solution(f.api.game);assert(steps?.length);for(let i=0;i<steps.length-1;i++)f.api.slide(steps[i]);return{f,last:steps[steps.length-1]};}

test('首局 16 格 15 块、aria 坐标、未开局不计时且重置禁用',()=>{const f=fixture();
  assert.equal(f.document.querySelectorAll('.puzzle-slot').length,16);
  assert.equal(f.tiles().length,15);
  assert.equal(f.api.tiles.size,15);
  assert.match(f.tiles()[0].getAttribute('aria-label'),/\d+行\d+列/);
  assert.equal(f.el('movesValue').textContent,'0');
  assert.equal(f.el('hintButton').disabled,false);
  assert.equal(f.el('resetButton').disabled,true);
  f.tick(5000);assert.equal(f.api.meta.elapsed,0);
});

test('点击空格邻块移动计步并启动计时，非同行列块给出提示且不动',()=>{const f=fixture();
  const movable=E.availableMoves(f.api.game)[0],far=f.api.game.board.findIndex((v,i)=>v!==0&&!E.availableSlides(f.api.game).includes(i));
  f.api.slide(far);assert.equal(f.api.game.moves,0);assert.match(f.el('gameMessage').textContent,/只能移动与空格同行或同列/);
  const value=f.api.game.board[movable];
  f.api.slide(movable);
  assert.equal(f.api.game.moves,1);
  assert.equal(f.api.game.board[movable],0);
  f.tick(2000);assert.equal(f.api.meta.elapsed,2000);assert(f.api.meta.started);
});

test('方向键/WASD/HJKL 推动空格反侧方块，输入控件/菜单/对话框不受抢占',()=>{const f=fixture();
  for(const key of ['arrowup','w','k']){const before=json(f.api.game);const blank=f.api.game.board.indexOf(0);const row=Math.floor(blank/4);
    f.document.fire('keydown',{key,target:f.el('puzzleBoard'),preventDefault(){}});
    const moved=json(f.api.game)!==before;
    assert.equal(moved,row<3,'key '+key);
    if(moved)break;}
  let prevented=false;f.document.fire('keydown',{key:'ArrowLeft',target:f.el('puzzleBoard'),preventDefault(){prevented=true;}});assert(prevented);
  for(const tag of ['input','textarea','select','button','a']){const control=f.document.createElement(tag);f.document.fire('keydown',{key:'r',target:control});assert.equal(f.el('confirmDialog').open,false);}
  f.document.fire('collection-menu-change',{detail:{open:true}});const frozen=json(f.api.game);f.document.fire('keydown',{key:'t',target:f.el('puzzleBoard')});assert.equal(json(f.api.game),frozen);f.document.fire('collection-menu-change',{detail:{open:false}});
});

test('提示高亮可移动方块并标记辅助，Esc 取消高亮，复原后禁用',()=>{const f=fixture();
  f.document.fire('keydown',{key:'t',target:f.el('puzzleBoard'),preventDefault(){}});f.tick(20);
  assert(f.api.hintValue>0);assert(f.api.meta.assisted);
  const tile=f.api.tiles.get(f.api.hintValue);assert(tile.classList.contains('hint-tile'));
  assert(E.availableMoves(f.api.game).includes(f.api.game.board.indexOf(f.api.hintValue)));
  f.document.fire('keydown',{key:'escape',target:f.el('puzzleBoard'),preventDefault(){}});
  assert.equal(f.api.hintValue,0);assert(!tile.classList.contains('hint-tile'));
  assert.equal(f.el('assistedBadge').hidden,false);
});

test('沿解序列复原：胜利弹窗、最佳步数更新、记录一条并可再来一局',()=>{const {f,last}=nearSolved();
  const moves=f.api.game.moves;
  f.api.slide(last);
  assert.equal(f.api.game.status,'solved');
  assert(f.el('winDialog').open);
  assert.equal(f.el('resultMoves').textContent,String(moves+1));
  assert.equal(f.el('bestValue').textContent,String(moves+1));
  assert.equal(f.api.stats.records.length,1);
  assert.equal(f.api.stats.records[0].outcome,'solved');
  assert.equal(f.api.stats.best['free-4-standard'].moves,moves+1);
  f.el('winNewButton').fire('click');
  assert.equal(f.api.game.moves,0);
  assert.equal(f.api.game.status,'playing');
  assert.equal(f.el('winDialog').open,false);
});

test('重置本局：确认后回到初始打乱、步数清零、放弃入记录',()=>{const f=fixture();
  f.api.slide(E.availableMoves(f.api.game)[0]);f.api.slide(E.availableMoves(f.api.game)[0]);
  const initial=json(f.api.game.initial);
  f.el('resetButton').fire('click');
  assert(f.el('confirmDialog').open);
  assert.equal(f.el('confirmTitle').textContent,'重置本局？');
  close(f,'confirmDialog');
  assert.equal(f.api.game.moves,2);
  f.el('resetButton').fire('click');
  f.el('confirmNewButton').fire('click');
  assert.equal(json(f.api.game.initial),initial);
  assert.deepEqual(f.api.game.board,f.api.game.initial);
  assert.equal(f.api.game.moves,0);assert.equal(f.api.meta.elapsed,0);
  assert.equal(f.api.stats.records.length,1);assert.equal(f.api.stats.records[0].outcome,'abandoned');
});

test('空局和进行中切换尺寸都先确认、当前尺寸不重开',()=>{const f=fixture();
  f.button('size','3').fire('click');f.el('confirmNewButton').fire('click');assert.equal(f.document.querySelectorAll('.puzzle-slot').length,9);assert.equal(f.tiles().length,8);
  const id=f.api.meta.id;f.button('size','3').fire('click');f.el('confirmNewButton').fire('click');assert.equal(f.api.meta.id,id);
  f.api.slide(E.availableMoves(f.api.game)[0]);
  f.button('size','5').fire('click');
  assert(f.el('confirmDialog').open);close(f,'confirmDialog');
  assert.equal(f.api.game.size,3);
  f.button('size','5').fire('click');f.el('confirmNewButton').fire('click');
  assert.equal(f.api.game.size,5);assert.equal(f.document.querySelectorAll('.puzzle-slot').length,25);
  assert.equal(Object.hasOwn(f.api.stats.best,'free-5'),false,'未复原前不应写入最佳');
});

test('每日挑战固定种子与日期桶，同日重开同局面，旧日期可续、新局归今日',()=>{const f=fixture();
  f.button('mode','daily').fire('click');f.el('confirmNewButton').fire('click');
  assert.equal(f.api.config.date,'2026-10-25');
  assert.equal(f.api.game.seed,E.createGame({size:4,seed:'sliding-daily-v1:2026-10-25'}).seed);
  const first=json(f.api.game.initial);
  f.api.slide(E.availableMoves(f.api.game)[0]);
  f.api.save();
  const restored=fixture(new Map(f.storage));
  assert.equal(json(restored.api.game.initial),first);assert.equal(restored.api.game.moves,1);
  restored.el('newGameButton').fire('click');restored.el('confirmNewButton').fire('click');
  assert.equal(json(restored.api.game.initial),first);
  const nextDay=fixture(new Map(f.storage),'2026-10-26');
  assert.match(nextDay.el('gameMessage').textContent,/旧日期/);
  nextDay.el('newGameButton').fire('click');nextDay.el('confirmNewButton').fire('click');
  assert.equal(nextDay.api.config.date,'2026-10-26');
  assert.equal(nextDay.api.game.seed,E.createGame({size:4,seed:'sliding-daily-v1:2026-10-26'}).seed);
});

test('暂停、规则与后台停表，恢复存档不计离线时间',()=>{const f=fixture();
  f.api.slide(E.availableMoves(f.api.game)[0]);f.tick(1500);
  f.el('rulesButton').fire('click');f.tick(9000);assert.equal(f.api.meta.elapsed,1500);
  close(f,'rulesDialog');f.tick(1000);assert.equal(f.api.meta.elapsed,2500);
  f.el('pauseButton').fire('click');f.tick(6000);assert.equal(f.api.meta.elapsed,2500);
  assert.equal(f.el('pauseCover').hidden,false);
  f.api.save();
  const r=fixture(new Map(f.storage));
  assert(r.api.meta.paused);assert.equal(r.api.meta.elapsed,2500);
  r.el('resumeButton').fire('click');r.tick(1000);assert.equal(r.api.meta.elapsed,3500);
  r.document.hidden=true;r.document.fire('visibilitychange');r.tick(5000);assert.equal(r.api.meta.elapsed,3500);
});

test('坏存档与被篡改盘面拒绝，坏记录不影响当前局',()=>{const fresh=fixture();fresh.api.save();const original=JSON.parse(fresh.storage.get(KEY));
  for(const alter of [s=>s.version=99,s=>s.game.board[0]=99,s=>s.game.initial[0]=99,s=>s.meta.elapsed=-1,s=>{s.config.mode='daily';s.config.date='2026-02-31';},s=>s.game.moves=-5]){const s=structuredClone(original);alter(s);const f=fixture(new Map([[KEY,json(s)]]));assert.match(f.el('gameMessage').textContent,/完整性|无法/);assert.equal(f.api.game.moves,0);}
  const f=fixture(new Map([[STATS,'{"version":1,"best":{"free-4":{"moves":-3,"elapsed":100}},"records":[]}']]));
  assert.equal(f.api.stats.best['free-4'],undefined);
  f.api.slide(E.availableMoves(f.api.game)[0]);assert.equal(f.api.game.moves,1);
});

test('棋盘滑动手指势推动方块且小于阈值不触发',()=>{const f=fixture();const b=f.el('puzzleBoard');
  b.fire('pointerdown',{pointerId:1,clientX:100,clientY:100,pointerType:'touch'});
  b.fire('pointerup',{pointerId:1,clientX:92,clientY:100});assert.equal(f.api.game.moves,0);
  const blank=f.api.game.board.indexOf(0),row=Math.floor(blank/4),col=blank%4;
  const target=col<3?[40,100]:col>0?[160,100]:row<3?[100,40]:[100,160];
  b.fire('pointerdown',{pointerId:2,clientX:100,clientY:100,pointerType:'touch'});
  b.fire('pointerup',{pointerId:2,clientX:target[0],clientY:target[1]});
  assert.equal(f.api.game.moves,1);
  b.fire('pointerdown',{pointerId:3,clientX:100,clientY:100,pointerType:'touch'});
  f.document.fire('pointercancel',{pointerId:3});
  b.fire('pointerup',{pointerId:3,clientX:0,clientY:100});assert.equal(f.api.game.moves,1);
});

test('已归位方块带 in-place 样式，复原时棋盘带 solved 类',()=>{const {f,last}=nearSolved();
  const anyInPlace=f.tiles().some(t=>t.classList.contains('in-place'));
  assert(anyInPlace,'接近复原应有 in-place 方块');
  f.api.slide(last);
  assert(f.el('puzzleBoard').classList.contains('solved-board'));
  assert(f.tiles().every(t=>t.classList.contains('solved-tile')));
});

test('真实按钮移动后再次点击同一节点，使用当前坐标并更新空格说明',()=>{const f=fixture();
  const index=E.availableMoves(f.api.game)[0],value=f.api.game.board[index],before=json(f.api.game.board),tile=f.api.tiles.get(value);
  tile.fire('click',{detail:1});assert.equal(f.api.game.moves,1);
  assert.equal(f.api.tiles.get(value),tile,'增量渲染应保留节点');
  assert.match(f.el('blankSpec').textContent,new RegExp((Math.floor(index/4)+1)+'行'+(index%4+1)+'列'));
  tile.fire('click',{detail:1});assert.equal(f.api.game.moves,2);assert.equal(json(f.api.game.board),before);
});

test('点击同行远端块连续腾挪，按经过的每块计步',()=>{const f=fixture();const blank=f.api.game.board.indexOf(0);
  const index=E.availableSlides(f.api.game).find(i=>Math.abs(Math.floor(i/4)-Math.floor(blank/4))+Math.abs(i%4-blank%4)>1);
  const distance=Math.abs(Math.floor(index/4)-Math.floor(blank/4))+Math.abs(index%4-blank%4);
  f.api.tiles.get(f.api.game.board[index]).fire('click',{detail:1});
  assert.equal(f.api.game.moves,distance);assert.equal(f.api.game.board[index],0);assert(E.validateState(f.api.game));
});

test('普通鼠标点击不提前capture；拖动只走一次并抑制合成click',()=>{const f=fixture(),b=f.el('puzzleBoard');let captures=0;
  b.setPointerCapture=()=>captures++;
  const index=E.availableMoves(f.api.game)[0],tile=f.api.tiles.get(f.api.game.board[index]);
  b.fire('pointerdown',{pointerId:1,clientX:100,clientY:100,button:0});assert.equal(captures,0);
  b.fire('pointerup',{pointerId:1,clientX:100,clientY:100});tile.fire('click',{detail:1});assert.equal(f.api.game.moves,1);
  const blank=f.api.game.board.indexOf(0),col=blank%4;const dx=col>0?60:-60;
  b.fire('pointerdown',{pointerId:2,clientX:100,clientY:100,button:0});
  b.fire('pointermove',{pointerId:2,clientX:100+dx,clientY:100});assert.equal(captures,1);
  b.fire('pointerup',{pointerId:2,clientX:100+dx,clientY:100});assert.equal(f.api.game.moves,2);
  const movable=f.api.tiles.get(f.api.game.board[E.availableMoves(f.api.game)[0]]);movable.fire('click',{detail:1});assert.equal(f.api.game.moves,2);
  f.tick(501);movable.fire('click',{detail:1});assert(f.api.game.moves>2);
});

test('完成局换同尺寸新局/重置均清理完成外观，并保留原完成记录',()=>{const {f,last}=nearSolved();f.api.slide(last);
  const oldId=f.api.meta.id;assert(f.tiles().every(t=>t.classList.contains('solved-tile')));
  f.el('winNewButton').fire('click');assert(!f.el('puzzleBoard').classList.contains('solved-board'));
  assert(f.tiles().every(t=>!t.classList.contains('solved-tile')&&!t.classList.contains('hint-tile')));
  assert.equal(f.api.stats.records.find(r=>r.id===oldId).outcome,'solved');
  const next=nearSolved();next.f.api.slide(next.last);close(next.f,'winDialog');next.f.api.resetShuffle();
  assert(next.f.tiles().every(t=>!t.classList.contains('solved-tile')));assert.equal(next.f.api.stats.records[0].outcome,'solved');
});

test('提示是延迟有预算计算；暂停、重置后不留下高亮',()=>{const f=fixture();let observed;
  const analyze=f.engine.analyzeSolution;f.engine.analyzeSolution=(state,opts)=>{observed=opts;return analyze(state,opts);};
  f.api.hint();assert.equal(f.api.hintValue,0);assert.match(f.el('gameMessage').textContent,/正在计算/);f.tick(20);
  assert.equal(observed.timeLimitMs,250);assert.equal(observed.maxNodes,250000);assert(f.tiles().some(t=>t.classList.contains('hint-tile')));
  f.api.slide(E.availableMoves(f.api.game)[0]);f.api.hint();f.tick(20);f.el('pauseButton').fire('click');
  assert.equal(f.api.hintValue,0);assert(f.tiles().every(t=>!t.classList.contains('hint-tile')));
  f.el('resumeButton').fire('click');f.api.hint();f.tick(20);f.api.resetShuffle();assert(f.tiles().every(t=>!t.classList.contains('hint-tile')));
});

test('预算到达只报告本次未完成，不把局面误报为无解',()=>{const f=fixture();f.engine.analyzeSolution=()=>({status:'timeout',steps:null});
  f.api.hint();f.tick(20);assert.match(f.el('gameMessage').textContent,/时间或节点预算/);assert.doesNotMatch(f.el('gameMessage').textContent,/无解/);assert.equal(f.api.meta.assisted,false);
  assert.equal(f.el('hintButton').disabled,false);assert.equal(f.api.solverKind,null);
});

test('自由演示逐步合法复原，辅助完成不污染独立纪录',()=>{const f=fixture();f.button('size','3').fire('click');f.el('confirmNewButton').fire('click');
  f.el('demoButton').fire('click');f.tick(20);assert(f.api.meta.assisted);assert.equal(f.api.solverKind,'demo');
  f.tick(220*100);assert.equal(f.api.game.status,'solved');assert(E.validateState(f.api.game));
  assert.equal(f.api.stats.best['free-3'],undefined);assert.equal(f.api.stats.records[0].assisted,true);assert.equal(f.api.stats.records[0].outcome,'solved');
  assert.equal(f.el('demoButton').getAttribute('aria-pressed'),'false');
});

test('停止演示后接手不被旧计时器推进；每日模式没有演示入口',()=>{const f=fixture();f.button('size','3').fire('click');f.el('confirmNewButton').fire('click');
  f.el('demoButton').fire('click');f.tick(240);assert.equal(f.api.game.moves,1);f.el('demoButton').fire('click');const frozen=json(f.api.game);
  f.tick(10000);assert.equal(json(f.api.game),frozen);assert.equal(f.timerCount(),0);
  f.api.slide(E.availableMoves(f.api.game)[0]);assert.equal(f.api.game.moves,2);
  f.api.startGame({mode:'daily',size:4,date:'2026-10-25'});assert(f.el('demoButton').disabled);f.api.demo();f.tick(10000);assert.equal(f.api.game.moves,0);
});

test('换局/菜单/后台/规则/暂停/重置均取消求解和演示旧回调',()=>{
  for(const cancel of [f=>f.api.startGame({mode:'free',size:3,date:null}),f=>f.document.fire('collection-menu-change',{detail:{open:true}}),f=>{f.document.hidden=true;f.document.fire('visibilitychange');},f=>f.el('rulesButton').fire('click'),f=>f.el('pauseButton').fire('click'),f=>f.api.resetShuffle()]) {
    const f=fixture();f.button('size','3').fire('click');f.el('confirmNewButton').fire('click');f.api.demo();f.tick(240);cancel(f);const frozen=json(f.api.game);f.tick(5000);
    assert.equal(json(f.api.game),frozen);assert.equal(f.api.solverKind,null);assert.equal(f.timerCount(),0);assert.doesNotMatch(f.el('gameMessage').textContent,/正在计算|正在演示/);
  }
  const f=fixture();let calls=0;f.engine.analyzeSolution=()=>{calls++;throw Error('cancel should prevent');};f.api.hint();f.api.startGame({mode:'free',size:5,date:null});f.tick(50);assert.equal(calls,0);
});

test('BFCache恢复清理演示按钮和提示，不推进离线用时',()=>{const f=fixture();f.button('size','3').fire('click');f.el('confirmNewButton').fire('click');f.api.demo();f.tick(240);const moves=f.api.game.moves,elapsed=f.api.meta.elapsed;
  f.windowEvents.pagehide();f.tick(10000);f.windowEvents.pageshow();assert.equal(f.api.game.moves,moves);assert.equal(f.api.meta.elapsed,elapsed);
  assert.equal(f.el('demoButton').textContent,'演示解法');assert.equal(f.el('demoButton').getAttribute('aria-pressed'),'false');assert.equal(f.el('hintButton').disabled,false);assert.doesNotMatch(f.el('gameMessage').textContent,/正在计算|正在演示/);
});

test('独立最少步数和最快用时分别取最优，辅助提示局仅保留最近记录',()=>{const f=fixture();f.button('size','3').fire('click');f.el('confirmNewButton').fire('click');
  const initialBlank=f.api.game.board.indexOf(0);f.api.slide(E.availableMoves(f.api.game)[0]);f.api.slide(initialBlank);
  let steps=E.solution(f.api.game);for(let i=0;i<steps.length-1;i++)f.api.slide(steps[i]);f.tick(1000);f.api.slide(steps.at(-1));
  const first=f.api.stats.best['free-3-standard'].moves,firstId=f.api.meta.id;f.el('winNewButton').fire('click');
  steps=E.solution(f.api.game);for(let i=0;i<steps.length-1;i++)f.api.slide(steps[i]);f.tick(5000);f.api.slide(steps.at(-1));
  assert.equal(f.api.stats.best['free-3-standard'].moves,first-2);assert.equal(f.api.stats.best['free-3-standard'].elapsed,1000);assert.equal(f.el('fastestValue').textContent,'00:01');assert.equal(f.api.stats.records.find(r=>r.id===firstId).outcome,'solved');
  f.el('winNewButton').fire('click');f.api.hint();f.tick(20);steps=E.solution(f.api.game);for(const step of steps)f.api.slide(step);
  assert.equal(f.api.stats.best['free-3-standard'].elapsed,1000);assert(f.api.stats.records[0].assisted);
});

test('旧版最佳保留历史，只有明确独立完成的记录用于新榜单',()=>{const c={mode:'free',size:4,date:null};
  const old={version:1,best:{'free-4':{moves:1,elapsed:10}},records:[{id:'a',config:c,moves:100,elapsed:2000,assisted:false,outcome:'solved'},{id:'b',config:c,moves:3,elapsed:100,assisted:true,outcome:'solved'}]};
  const f=fixture(new Map([[STATS,json(old)]]));assert.equal(f.api.stats.version,2);assert.equal(f.api.stats.best['free-4'].moves,100);assert.equal(f.api.stats.best['free-4'].elapsed,2000);assert.equal(f.api.stats.legacyBest['free-4'].moves,1);
  f.button('difficulty','challenge').fire('click');f.el('confirmNewButton').fire('click');assert.match(f.el('recordsList').textContent,/未区分辅助/);const restored=fixture(new Map(f.storage));assert.equal(restored.api.stats.best['free-4'].moves,100);
  for(const best of [1,'text',[],null,true]){const bad=fixture(new Map([[STATS,json({version:1,best,records:[]})]]));assert.equal(Object.keys(bad.api.stats.best).length,0);bad.api.slide(E.availableMoves(bad.api.game)[0]);assert.equal(bad.api.game.moves,1);}
});

test('跨午夜确认每日新局在执行时采用当天打乱，异步close不污染新局',()=>{const f=fixture(new Map(),'2026-10-25',true);
  f.button('mode','daily').fire('click');f.el('confirmNewButton').fire('click');f.api.slide(E.availableMoves(f.api.game)[0]);f.el('newGameButton').fire('click');f.date('2026-10-26');f.el('confirmNewButton').fire('click');
  f.flushClose();assert.equal(f.api.config.date,'2026-10-26');assert.equal(f.api.game.seed,E.createGame({size:4,seed:'sliding-daily-v1:2026-10-26'}).seed);assert.equal(f.api.game.moves,0);
  f.api.slide(E.availableMoves(f.api.game)[0]);f.tick(1000);assert.equal(f.api.meta.elapsed,1000);
});

test('合法棋盘恢复时，统计损坏的提示仍在记录区可见',()=>{const old=fixture();old.api.slide(E.availableMoves(old.api.game)[0]);old.api.save();const storage=new Map(old.storage);
  storage.set(STATS,'{"version":2,"best":1,"legacyBest":{},"records":[]}');const f=fixture(storage);
  assert.equal(f.api.game.moves,1);assert.match(f.el('gameMessage').textContent,/恢复上次进度/);assert.match(f.el('recordNote').textContent,/成绩记录无法读取，已重置/);
});

test('完成旧日期挑战后裁剪每日记录仍保留当前日期桶',()=>{const best={};
  for(let day=0;day<366;day++){const date=new Date(Date.UTC(2025,0,1+day)).toISOString().slice(0,10);best['daily-'+date]={moves:100,elapsed:1000};}
  const f=fixture(new Map([[STATS,json({version:2,best,legacyBest:{},records:[]})]]),'2020-01-01');
  f.button('mode','daily').fire('click');f.el('confirmNewButton').fire('click');const steps=E.solution(f.api.game);assert(steps?.length);for(const step of steps)f.api.slide(step);
  assert.equal(f.api.game.status,'solved');assert.equal(Object.keys(f.api.stats.best).filter(k=>k.startsWith('daily-')).length,366);assert(f.api.stats.best['daily-2020-01-01']);
});

test('难度与尺寸独立、旧存档归入挑战，辅助成绩与难度分桶互不混用',()=>{
  const f=fixture();assert.equal(f.api.config.difficulty,'standard');f.button('difficulty','easy').fire('click');f.el('confirmNewButton').fire('click');assert.equal(f.api.game.shuffleSteps,12);
  f.button('size','6').fire('click');f.el('confirmNewButton').fire('click');assert.equal(f.api.config.difficulty,'easy');assert.equal(f.api.game.shuffleSteps,24);
  const same=f.api.meta.id;f.button('difficulty','easy').fire('click');assert.equal(f.api.meta.id,same);
  f.api.slide(E.availableMoves(f.api.game)[0]);f.button('difficulty','challenge').fire('click');assert(f.el('confirmDialog').open);assert.equal(f.api.config.difficulty,'easy');f.el('confirmNewButton').fire('click');assert.equal(f.api.config.difficulty,'challenge');assert.equal(f.api.game.shuffleSteps,null);
  f.api.save();const restored=fixture(new Map(f.storage));assert.equal(restored.api.config.difficulty,'challenge');assert.equal(restored.api.game.size,6);
  restored.button('mode','daily').fire('click');restored.el('confirmNewButton').fire('click');assert(restored.button('difficulty','easy').disabled);assert.equal(restored.api.game.difficulty,undefined);
});

test('Worker后台求解不调用主线程，按任务ID接收结果，取消后迟到消息不污染新局',()=>{
  const workers=[];class Worker {constructor(url){this.url=url;workers.push(this);}postMessage(data){this.task=structuredClone(data);}terminate(){this.terminated=true;}deliver(data){this.onmessage({data});}}
  const f=fixture(new Map(),'2026-10-25',false,Worker);let mainCalls=0;f.engine.analyzeSolution=()=>{mainCalls++;throw Error('main thread search');};
  f.api.hint();f.tick(20);const w=workers[0];assert.equal(w.url,'js/solver-worker.js');assert.equal(mainCalls,0);
  const result=E.analyzeSolution(w.task.game);w.deliver({id:w.task.id+1,result});assert.equal(f.api.hintValue,0);w.deliver({id:w.task.id,result});assert(w.terminated);assert(f.api.hintValue);assert(f.api.meta.assisted);
  f.api.hint();f.tick(20);const stale=workers[1];f.api.startGame({mode:'free',size:5,date:null,difficulty:'easy'});const current=json(f.api.game);assert(stale.terminated);stale.deliver({id:stale.task.id,result:E.analyzeSolution(stale.task.game)});assert.equal(json(f.api.game),current);assert.equal(f.api.hintValue,0);assert.equal(f.api.meta.assisted,false);
});

test('Worker超时可恢复操作，菜单与后台终止线程；file协议拒绝线程时使用有预算回退',()=>{
  const workers=[];class Worker{constructor(){workers.push(this);}postMessage(data){this.task=data;}terminate(){this.terminated=true;}}
  const f=fixture(new Map(),'2026-10-25',false,Worker);f.api.hint();f.tick(1220);assert(workers[0].terminated);assert.match(f.el('gameMessage').textContent,/预算/);assert.equal(f.el('hintButton').disabled,false);
  for(const cancel of [()=>f.document.fire('collection-menu-change',{detail:{open:true}}),()=>{f.document.hidden=true;f.document.fire('visibilitychange');}]){
    f.document.hidden=false;f.document.fire('collection-menu-change',{detail:{open:false}});f.api.hint();f.tick(20);const w=workers.at(-1);cancel();assert(w.terminated);assert.equal(f.api.solverKind,null);
  }
  class Denied{constructor(){throw Error('file protocol blocked');}}const fallback=fixture(new Map(),'2026-10-25',false,Denied);let options;const analyze=fallback.engine.analyzeSolution;fallback.engine.analyzeSolution=(g,o)=>{options=o;return analyze(g,o);};fallback.api.hint();fallback.tick(20);assert(fallback.api.hintValue);assert.equal(options.timeLimitMs,250);assert.equal(options.maxNodes,250000);
});

console.log('数字华容道 UI integration: '+groups+' groups passed. Node DOM/clock/storage/pointer fixtures only; no visual browser claim.');
