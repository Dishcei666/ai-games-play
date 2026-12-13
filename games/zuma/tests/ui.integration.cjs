'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../js/engine.js');
const SETTINGS='ai-collection.zuma.settings.v1',RECORDS='ai-collection.zuma.records.v1';
class Element {
  constructor(tag,owner){this.tagName=tag.toUpperCase();this.owner=owner;this.children=[];this.dataset={};this.attributes={};this.listeners={};this.className='';this.style={};this.open=false;this.hidden=false;this.disabled=false;this.checked=false;this.width=960;this.height=640;this._text='';
    const classes=()=>this.className.split(/\s+/).filter(Boolean);this.classList={add:(...names)=>{const s=new Set(classes());names.forEach(n=>s.add(n));this.className=[...s].join(' ');},remove:(...names)=>{const s=new Set(classes());names.forEach(n=>s.delete(n));this.className=[...s].join(' ');},toggle:(name,force)=>{const s=new Set(classes()),on=force===undefined?!s.has(name):!!force;on?s.add(name):s.delete(name);this.className=[...s].join(' ');return on;},contains:name=>classes().includes(name)};
  }
  set textContent(value){this._text=String(value);this.children=[];}get textContent(){return this._text+this.children.map(e=>e.textContent).join('');}
  appendChild(child){this.children.push(child);child.parentElement=this;return child;}append(...nodes){nodes.forEach(n=>this.appendChild(n));}
  setAttribute(key,value){this.attributes[key]=String(value);if(key==='id')this.owner.ids[value]=this;if(key==='class')this.className=value;if(key==='width'||key==='height')this[key]=Number(value);if(key.startsWith('data-'))this.dataset[key.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=String(value);}
  getAttribute(key){return this.attributes[key];}addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);}
  fire(type,extra={}){if(type==='click'&&this.disabled)return;for(const fn of this.listeners[type]||[])fn({target:this,preventDefault(){},...extra});}
  descendants(){return this.children.flatMap(e=>[e,...e.descendants()]);}matches(selector){if(selector.includes(','))return selector.split(',').some(s=>this.matches(s));if(selector.startsWith('.'))return this.className.split(/\s+/).includes(selector.slice(1));const m=selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return m?Object.hasOwn(this.attributes,m[1])&&(m[2]===undefined||m[2]===this.attributes[m[1]]):this.tagName===selector.toUpperCase();}
  closest(selector){return this.matches(selector)?this:this.parentElement?this.parentElement.closest(selector):null;}querySelector(selector){return this.descendants().find(e=>e.matches(selector))||null;}
  focus(){this.owner.activeElement=this;}showModal(){this.open=true;}close(){if(!this.open)return;this.open=false;if(this.owner.deferClose)this.owner.closeQueue.push(()=>this.fire('close'));else this.fire('close');}
  getBoundingClientRect(){return this.owner.rect;}getContext(){return this.owner.ctx;}setPointerCapture(id){this.owner.captures.push(id);}releasePointerCapture(id){this.owner.releases.push(id);}
}
function fixture(storage=new Map(),options={}) {
  const draws=[],effects=[],advances=[],shots=[],writes=[],audioEvents=[],raf=new Map(),windowEvents={},mediaEvents={};let now=0,nextFrame=0;
  const document={ids:{},hidden:false,deferClose:!!options.deferClose,closeQueue:[],captures:[],releases:[],rect:{left:30,top:20,width:480,height:320},ctx:{setTransform(...args){document.transform=args;}},listeners:{},createElement(tag){return new Element(tag,this);},getElementById(id){assert(this.ids[id],'Missing '+id);return this.ids[id];},addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);},fire(type,extra={}){for(const fn of this.listeners[type]||[])fn({preventDefault(){},...extra});},querySelectorAll(selector){return this.documentElement.descendants().filter(e=>e.matches(selector));},querySelector(selector){return selector==='dialog[open]'?this.documentElement.descendants().find(e=>e.tagName==='DIALOG'&&e.open)||null:this.querySelectorAll(selector)[0]||null;}};
  document.documentElement=new Element('html',document);const stack=[document.documentElement],voids=new Set(['META','LINK','INPUT','BR','HR']);
  for(const [,closing,tag,attrs]of fs.readFileSync(path.join(__dirname,'../index.html'),'utf8').matchAll(/<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi)){if(tag.toLowerCase()==='html')continue;if(closing){if(stack.length>1)stack.pop();continue;}const el=document.createElement(tag);for(const [,key,value]of attrs.matchAll(/([\w-]+)="([^"]*)"/g))el.setAttribute(key,value);stack.at(-1).appendChild(el);if(tag.toLowerCase()==='body')document.body=el;if(!voids.has(el.tagName))stack.push(el);}
  const engine={...E,createGame:opts=>E.createGame({...opts,seed:opts.seed===undefined?123:opts.seed}),advance:(g,dt)=>{advances.push(dt);return E.advance(g,dt);},shoot:(g,angle)=>{shots.push(angle);return E.shoot(g,angle);}};
  const renderer={draw(ctx,g,opts){assert(ctx);draws.push({game:g,opts});},createEffects(events){effects.push(...events);return events.flatMap(e=>e.type==='pop'?[{type:'ring',life:.5},{type:'spark',life:.6},{type:'text',life:1}]:[{type:'spark',life:.3}]);},updateEffects(value,dt){return value.map(e=>({...e,life:e.life-dt})).filter(e=>e.life>0);}};
  class Audio {constructor(){if(options.audioFailure)throw Error('unavailable');audioEvents.push('init');this.currentTime=0;this.destination={};this.state='running';}createOscillator(){return{type:'sine',frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},start(){audioEvents.push('tone');},stop(){}};}createGain(){return{gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}}
  const window={ZumaEngine:engine,ZumaRenderer:renderer,devicePixelRatio:options.dpr||2,AudioContext:Audio,matchMedia(){return{matches:!!options.reducedMotion,addEventListener(type,fn){mediaEvents[type]=fn;}};},requestAnimationFrame(fn){const id=++nextFrame;raf.set(id,fn);return id;},cancelAnimationFrame(id){raf.delete(id);},addEventListener(type,fn){windowEvents[type]=fn;}};
  const context=vm.createContext({console,window,document,localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>{if(options.saveFailure)throw Error('denied');storage.set(key,value);writes.push({key,value});}}});
  const source=fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.testApp={get game(){return game},get settings(){return settings},get records(){return records},get started(){return started},get paused(){return paused},get angle(){return angle},get pointer(){return pointer},get effects(){return effects},get frameId(){return frameId},apply,begin,fire,swap,setPaused,prepareLevel,requestLevel,draw,save,resizeCanvas};})();');
  vm.runInContext(source,context);
  return{api:context.testApp,document,window,windowEvents,mediaEvents,engine,renderer,draws,effects,advances,shots,writes,audioEvents,storage,raf,el:id=>document.getElementById(id),level:id=>document.querySelectorAll('[data-level]').find(b=>Number(b.dataset.level)===id),step(ms=1000/60){now+=ms;const callbacks=[...raf.values()];raf.clear();callbacks.forEach(fn=>fn(now));},tick(ms){for(let left=ms;left>0;left-=1000/60)this.step(Math.min(left,1000/60));},flushClose(){while(document.closeQueue.length)document.closeQueue.shift()();},point(x,y){return{clientX:document.rect.left+x*document.rect.width/960,clientY:document.rect.top+y*document.rect.height/640};},key(key,target=document.getElementById('gameCanvas'),extra={}){document.fire('keydown',{key,target,...extra});}};
}
let groups=0;function test(name,fn){fn();groups++;console.log('✓ '+name);}
const json=value=>JSON.stringify(value);
const close=(f,id)=>f.document.querySelectorAll('[data-close]').find(b=>b.dataset.close===id).fire('click');

test('初始三关可选、场地等比DPR，未点击开始不推进、不创建音频',()=>{const f=fixture();
  assert.equal(f.document.querySelectorAll('[data-level]').length,3);assert.equal(f.api.game.level,1);assert.equal(f.el('gameCanvas').width,960);assert.equal(f.el('gameCanvas').height,640);assert.deepEqual(f.document.transform,[1,0,0,1,0,0]);assert.equal(f.raf.size,0);assert.equal(f.audioEvents.length,0);assert.equal(f.el('readyCover').hidden,false);f.tick(5000);assert.equal(f.api.game.time,0);
});
test('开始后仅一个RAF循环，帧差限制与引擎时间一致，不逐帧写存储',()=>{const f=fixture();f.el('startButton').fire('click');assert(f.api.started);assert.equal(f.raf.size,1);assert.equal(f.audioEvents[0],'init');
  f.tick(1000);assert.equal(f.raf.size,1);assert(f.api.game.time>.9&&f.api.game.time<1.01);assert.equal(f.writes.length,0);assert.equal(f.el('elapsedValue').textContent,'00:00');f.step(5000);assert(f.advances.at(-1)<=.1);assert(f.api.game.time<1.2);
});
test('鼠标坐标按CSS尺寸映射世界，不混入DPR，按下松手只发一弹',()=>{const f=fixture();f.api.begin();const canvas=f.el('gameCanvas'),frog=E.getLevel(1).shooter,target={x:frog.x+150,y:frog.y-200},p=f.point(target.x,target.y);
  canvas.fire('pointerdown',{pointerId:1,pointerType:'mouse',button:0,...p});canvas.fire('pointerup',{pointerId:1,pointerType:'mouse',button:0,...p});canvas.fire('click',{detail:1,...p});assert.equal(f.api.game.shotsFired,1);assert.equal(f.shots.length,1);assert(Math.abs(f.shots[0]-Math.atan2(-200,150))<1e-9);assert.deepEqual(f.document.captures,[1]);assert.deepEqual(f.document.releases,[1]);
});
test('触屏拖动更新瞄准、松手发射；取消/移回石蛙/场地外均不发射',()=>{const f=fixture();f.api.begin();const c=f.el('gameCanvas'),frog=E.getLevel(1).shooter,p=f.point(frog.x+200,frog.y-100);
  c.fire('pointerdown',{pointerId:1,pointerType:'touch',...p});c.fire('pointermove',{pointerId:1,pointerType:'touch',...f.point(frog.x-100,frog.y-100)});c.fire('pointerup',{pointerId:1,pointerType:'touch',...f.point(frog.x-100,frog.y-100)});assert.equal(f.api.game.shotsFired,1);
  f.tick(250);for(const cancel of ['pointercancel','lostpointercapture']){c.fire('pointerdown',{pointerId:2,pointerType:'touch',...p});c.fire(cancel,{pointerId:2});c.fire('pointerup',{pointerId:2,pointerType:'touch',...p});}assert.equal(f.api.game.shotsFired,1);
  c.fire('pointerdown',{pointerId:3,pointerType:'touch',...p});c.fire('pointerup',{pointerId:3,pointerType:'touch',...f.point(frog.x,frog.y)});c.fire('pointerdown',{pointerId:4,pointerType:'touch',...p});c.fire('pointerup',{pointerId:4,pointerType:'touch',...f.point(1000,100)});assert.equal(f.api.game.shotsFired,1);
});
test('触屏长按contextmenu不换弹或取消瞄准，鼠标右键仍只换一次',()=>{const f=fixture();f.api.begin();const c=f.el('gameCanvas'),p=f.point(850,100),original=f.engine.swap;let swaps=0;f.engine.swap=(...args)=>{swaps++;return original(...args);};
  c.fire('pointerdown',{pointerId:1,pointerType:'touch',...p});const selected=f.api.pointer,before=json(f.api.game);c.fire('contextmenu');assert.equal(swaps,0);assert.equal(f.api.pointer,selected);assert.equal(json(f.api.game),before);
  c.fire('pointerup',{pointerId:1,pointerType:'touch',...p});assert.equal(f.api.game.shotsFired,1);c.fire('contextmenu',{pointerType:'touch'});c.fire('contextmenu',{sourceCapabilities:{firesTouchEvents:true}});assert.equal(swaps,0);
  c.fire('contextmenu',{pointerType:'mouse',sourceCapabilities:{firesTouchEvents:false}});assert.equal(swaps,1);assert.equal(f.api.game.shotsFired,1);
});
test('射击冷却无效返回不重复消费旧事件或播放音效',()=>{const f=fixture();f.api.begin();f.api.fire();const shots=f.api.game.shotsFired,effects=f.effects.length,tones=f.audioEvents.filter(e=>e==='tone').length;f.api.fire();assert.equal(f.api.game.shotsFired,shots);assert.equal(f.effects.length,effects);assert.equal(f.audioEvents.filter(e=>e==='tone').length,tones);
});
test('暂停、菜单、帮助、后台、失焦与BFCache都停推进且恢复不补离线',()=>{const f=fixture();f.api.begin();f.tick(500);f.api.setPaused(true);const before=f.api.game.time;f.tick(10000);assert.equal(f.api.game.time,before);assert.equal(f.raf.size,0);f.el('resumeButton').fire('click');f.step(10000);assert.equal(f.api.game.time,before);f.step();assert(f.api.game.time>before);
  for(const [stop,resume]of [[()=>f.document.fire('collection-menu-change',{detail:{open:true}}),()=>f.document.fire('collection-menu-change',{detail:{open:false}})],[()=>f.el('rulesButton').fire('click'),()=>close(f,'rulesDialog')],[()=>{f.document.hidden=true;f.document.fire('visibilitychange');},()=>{f.document.hidden=false;f.document.fire('visibilitychange');}],[()=>f.windowEvents.pagehide(),()=>f.windowEvents.pageshow()],[()=>f.windowEvents.blur(),()=>f.windowEvents.focus()]]){stop();const time=f.api.game.time;f.tick(20000);assert.equal(f.api.game.time,time);assert.equal(f.raf.size,0);resume();assert.equal(f.raf.size,1);f.step(20000);assert.equal(f.api.game.time,time);f.step();assert(f.api.game.time>time);}
});
test('菜单/暂停/隐藏/尺寸变化会取消悬停指针，不遗留一发',()=>{for(const cancel of [f=>f.api.setPaused(true),f=>f.document.fire('collection-menu-change',{detail:{open:true}}),f=>{f.document.hidden=true;f.document.fire('visibilitychange');},f=>f.windowEvents.resize(),f=>f.key('Escape')]){const f=fixture();f.api.begin();const c=f.el('gameCanvas'),p=f.point(850,100);c.fire('pointerdown',{pointerId:1,pointerType:'touch',...p});cancel(f);c.fire('pointerup',{pointerId:1,pointerType:'touch',...p});assert.equal(f.api.game.shotsFired,0);assert.equal(f.api.pointer,null);}}
);
test('空格/右键/按钮免费换球，键盘旋转和回车发射可用',()=>{const f=fixture();f.api.begin();const initial=f.api.angle;f.key('ArrowRight');assert(f.api.angle>initial);f.key('ArrowLeft');assert(Math.abs(f.api.angle-initial)<1e-9);const before=f.api.game;f.key(' ');assert.equal(f.api.game.current,before.next);assert.equal(f.api.game.next,before.current);f.el('gameCanvas').fire('contextmenu');assert.equal(f.api.game.current,before.current);f.el('swapButton').fire('click');assert.equal(f.api.game.current,before.next);assert.equal(f.api.game.shotsFired,0);f.key('Enter');assert.equal(f.api.game.shotsFired,1);
});
test('快捷键尊重输入控件、导航、按钮与系统组合键',()=>{const f=fixture();f.api.begin();const before=json(f.api.game);for(const tag of ['input','textarea','select','a','button'])for(const key of ['Enter',' ','r','p'])f.key(key,f.document.createElement(tag));f.key('Enter',f.el('gameCanvas'),{ctrlKey:true});f.key('Enter',f.el('gameCanvas'),{altKey:true});assert.equal(json(f.api.game),before);assert.equal(f.el('confirmDialog').open,false);assert.equal(f.api.paused,false);
});
test('P暂停将焦点移至继续按钮后，再按P可恢复而不抢普通按钮',()=>{const f=fixture();f.api.begin();f.key('p');assert(f.api.paused);assert.equal(f.document.activeElement,f.el('resumeButton'));f.key('p',f.document.activeElement);assert.equal(f.api.paused,false);assert.equal(f.document.activeElement,f.el('gameCanvas'));assert.equal(f.raf.size,1);f.api.setPaused(true);f.key('p',f.el('retryButton'));assert(f.api.paused);f.key('p',f.el('pauseButton'));assert.equal(f.api.paused,false);
});
test('空局及进行中切换关卡都先确认，取消保留原局',()=>{const f=fixture();f.level(3).fire('click');assert(f.el('confirmDialog').open);assert.equal(f.api.game.level,1);f.el('confirmButton').fire('click');assert.equal(f.api.game.level,3);assert.equal(f.api.started,false);f.api.begin();f.tick(500);f.level(2).fire('click');assert(f.el('confirmDialog').open);assert.equal(f.raf.size,0);close(f,'confirmDialog');assert.equal(f.api.game.level,3);assert.equal(f.raf.size,1);f.level(2).fire('click');f.el('confirmButton').fire('click');assert.equal(f.api.game.level,2);assert.equal(f.api.started,false);assert.equal(f.raf.size,0);assert.equal(f.el('readyCover').hidden,false);
});
test('重试使用相同种子，旧RAF回调及延迟close不能推进新局',()=>{const f=fixture(new Map(),{deferClose:true});f.api.begin();f.tick(400);const seed=f.api.game.seed,stale=[...f.raf.values()][0];f.el('retryButton').fire('click');f.el('confirmButton').fire('click');f.flushClose();assert.equal(f.api.game.seed,seed);assert.equal(f.api.game.time,0);f.api.begin();const current=f.api.game,queued=f.api.frameId;stale(999999);assert.equal(f.api.game,current);assert.equal(f.api.frameId,queued);assert.equal(f.raf.size,1);f.step();assert.equal(f.api.game.time,0);
});
test('完成结算保存最高分/连锁/通关，重复绘制不重复写，下一关真实可玩',()=>{const f=fixture();f.api.begin();const won={...f.api.game,status:'won',chain:[],pending:[],score:650,maxCombo:3,time:12,events:[{type:'won'}]};f.api.apply(won);assert.equal(f.raf.size,0);assert.equal(f.el('resultCover').hidden,false);assert.equal(f.api.records.levels[1].bestScore,650);assert.equal(f.api.records.levels[1].maxCombo,3);assert(f.api.records.levels[1].cleared);const writes=f.writes.length;f.api.apply(won);f.api.draw();assert.equal(f.writes.length,writes);f.el('nextButton').fire('click');assert.equal(f.api.game.level,2);assert(f.api.started);assert.equal(f.raf.size,1);const restored=fixture(new Map(f.storage));assert.equal(restored.api.game.level,2);assert.equal(restored.api.started,false);assert.equal(restored.api.records.levels[1].bestScore,650);
});
test('第三关完成无虚假后续或全通关文案；失败仅保留最佳而不标通关',()=>{const f=fixture();f.api.prepareLevel(3);f.api.begin();f.api.apply({...f.api.game,status:'won',chain:[],pending:[],score:100,maxCombo:2,events:[{type:'won'}]});assert.equal(f.el('nextButton').hidden,true);assert.match(f.el('resultTitle').textContent,/第三关/);assert.doesNotMatch(f.el('resultDescription').textContent,/三关试玩已完成/);assert.match(f.el('resultDescription').textContent,/前两关/);f.el('resultRetryButton').fire('click');f.api.begin();f.api.apply({...f.api.game,status:'lost',score:80,maxCombo:1,events:[{type:'lost'}]});assert.equal(f.api.records.levels[3].bestScore,100);assert.equal(f.el('nextButton').hidden,true);
  const loss=fixture();loss.api.begin();loss.api.apply({...loss.api.game,status:'lost',score:40,maxCombo:1,events:[{type:'lost'}]});assert.equal(loss.api.records.levels[1].bestScore,40);assert.equal(loss.api.records.levels[1].cleared,false);
});
test('只有三个通关标记都已保存才显示三关试玩全部完成',()=>{const f=fixture();for(const id of [3,1,2]){f.api.prepareLevel(id);f.api.begin();f.api.apply({...f.api.game,status:'won',chain:[],pending:[],score:100,maxCombo:1,events:[{type:'won'}]});if(id!==2)assert.doesNotMatch(f.el('resultDescription').textContent,/三关试玩已完成/);}assert.match(f.el('resultTitle').textContent,/三关走过/);assert.match(f.el('resultDescription').textContent,/三关试玩已完成/);
});
test('声音与指示线开关实际生效，音频不可用不阻止射击',()=>{const f=fixture();f.el('soundSetting').checked=false;f.el('soundSetting').fire('change');f.api.begin();f.api.fire();assert.equal(f.audioEvents.length,0);f.el('aimSetting').checked=false;f.el('aimSetting').fire('change');assert.equal(f.draws.at(-1).opts.aimGuide,false);const r=fixture(new Map(f.storage));assert.equal(r.api.settings.sound,false);assert.equal(r.api.settings.aimGuide,false);
  const failed=fixture(new Map(),{audioFailure:true});failed.api.begin();failed.api.fire();assert.equal(failed.api.game.shotsFired,1);assert.match(failed.el('storageNotice').textContent,/音频暂不可用/);
});
test('坏记录与坏设置独立提示，不接受primitive或丢失正常另一项',()=>{for(const value of ['false','null','1','[]','{"version":99}','{"version":1,"levels":1}']){const f=fixture(new Map([[RECORDS,value],[SETTINGS,JSON.stringify({version:1,sound:false,aimGuide:true,lastLevel:3})]]));assert.equal(f.api.game.level,3);assert.equal(f.api.settings.sound,false);assert.match(f.el('storageNotice').textContent,/最佳记录无法读取/);f.api.begin();f.api.fire();assert.equal(f.api.game.shotsFired,1);}
  const f=fixture(new Map([[SETTINGS,'false']]));assert.match(f.el('storageNotice').textContent,/设置无法读取/);const denied=fixture(new Map(),{saveFailure:true});denied.api.begin();denied.api.save();assert.match(denied.el('storageNotice').textContent,/未允许保存/);
});
test('减少动画传给真实renderer合同，resize重设画布不改变物理状态',()=>{const f=fixture(new Map(),{reducedMotion:true,dpr:3});assert.equal(f.draws.at(-1).opts.reducedMotion,true);f.api.begin();f.api.fire();assert.equal(f.api.effects.length,0);f.api.apply({...f.api.game,events:[{type:'pop',x:100,y:100,color:'red',count:3,combo:1,positions:[]}]});assert.deepEqual(Array.from(f.api.effects,e=>e.type),['ring','text']);const game=f.api.game;f.document.rect={left:0,top:0,width:600,height:400};f.windowEvents.resize();assert.equal(f.el('gameCanvas').width,1800);assert.equal(f.el('gameCanvas').height,1200);assert.equal(f.api.game,game);f.mediaEvents.change({matches:false});assert.equal(f.draws.at(-1).opts.reducedMotion,false);
});


test('开局逐颗进入，剩余数量包含待出球，未开始和暂停时入口静止',()=>{const f=fixture();
  const total=E.getLevel(1).totalBalls;assert.equal(f.api.game.chain.length,1);assert.equal(f.api.game.pending.length,total-1);assert.match(f.el('remainingValue').textContent,new RegExp('剩余 '+total+' 颗'));assert.match(f.el('remainingValue').textContent,new RegExp('待出 '+(total-1)));
  const initial=json(f.api.game);f.tick(3000);assert.equal(json(f.api.game),initial);f.api.begin();f.tick(2000);assert(f.api.game.chain.length>1&&f.api.game.chain.length<total);assert(f.api.game.pending.length>0&&f.api.game.pending.length<total-1);
  f.api.setPaused(true);const paused=json(f.api.game);f.tick(3000);assert.equal(json(f.api.game),paused);
});

test('轨道暂时清空但还有待出球时不弹过关，下一帧继续进场',()=>{const f=fixture();f.api.begin();
  const state={...f.api.game,chain:[],popped:1,events:[]};assert(E.validateState(state));f.api.apply(state);assert.equal(f.el('resultCover').hidden,true);assert.equal(f.api.records.levels[1].cleared,false);assert.match(f.el('remainingValue').textContent,/待出/);
  f.step();f.tick(500);assert.equal(f.api.game.status,'playing');assert(f.api.game.chain.length>0);assert.equal(f.el('resultCover').hidden,true);
});

test('真实消除事件后当前弹与备用弹显示仍为已装填颜色',()=>{const f=fixture();f.api.begin();let state=E.createGame({level:1,seed:7});
  state.pending=[];state.chain=[{id:0,color:'red',s:120},{id:1,color:'red',s:152},{id:2,color:'blue',s:224}];state.popped=27;state.current='red';state.next='red';const p=E.pointAt(1,120);state.shots=[{id:state.nextId++,color:'red',x:p.x,y:p.y,vx:0,vy:0}];state.shotsFired++;assert(E.validateState(state));
  f.api.apply(state);const after=E.advance(state,E.STEP);assert(after.events.some(e=>e.type==='pop'));f.api.apply(after);assert.equal(f.api.game.current,'red');assert.equal(f.api.game.next,'red');assert.match(f.el('currentBall').getAttribute('aria-label'),/红色/);assert.match(f.el('nextBall').getAttribute('aria-label'),/红色/);
});



function pushingScene(){let state=E.createGame({level:1,seed:7});state.pending=[];state.chain=[{id:0,color:'red',s:300},{id:1,color:'blue',s:332},{id:2,color:'gold',s:364}];state.popped=27;const p=E.pointAt(1,332);state.shots=[{id:state.nextId++,color:'gold',x:p.x-p.ty*90,y:p.y+p.tx*90,vx:p.ty*720,vy:-p.tx*720}];state.shotsFired++;assert(E.validateState(state));
  for(let i=0;i<40;i++){state=E.advance(state,E.STEP);if(state.events.some(e=>e.type==='insert')){assert(state.pushes.length>0);return state;}}throw Error('需要实际的非消除命中');
}

test('挤珠中暂停保留实际位置，恢复后连续落定，画布接收同一状态',()=>{const f=fixture();f.api.begin();const hit=pushingScene();f.api.apply(hit);const ball=hit.chain.find(b=>b.id<3&&Math.abs(b.s-E.getBallPosition(hit,b).s)>.01);assert(ball,'至少一颗原有珠要连续让位');const offset=Math.abs(ball.s-E.getBallPosition(hit,ball).s);
  f.tick(50);const mid=f.api.game,current=mid.chain.find(b=>b.id===ball.id),midOffset=Math.abs(current.s-E.getBallPosition(mid,current).s);assert(midOffset>0&&midOffset<offset);assert.equal(f.draws.at(-1).game,mid);
  f.api.setPaused(true);const paused=json(f.api.game);f.tick(5000);assert.equal(json(f.api.game),paused);f.api.setPaused(false);f.step(5000);assert.equal(json(f.api.game),paused);f.tick(500);assert.equal(f.api.game.pushes.length,0);assert.equal(f.api.game.score,0);assert(E.validateState(f.api.game));
});

test('挤珠未结束时重试，不保留旧位移或让过期回调推动新局',()=>{const f=fixture();f.api.begin();f.api.apply(pushingScene());const stale=[...f.raf.values()][0];f.api.prepareLevel(1,true);assert.equal(f.api.game.pushes.length,0);assert.equal(f.api.game.settling.length,0);assert.equal(f.api.game.score,0);f.api.begin();const fresh=f.api.game,frame=f.api.frameId;stale(999999);assert.equal(f.api.game,fresh);assert.equal(f.api.frameId,frame);assert.equal(f.raf.size,1);
});

console.log('Zuma UI integration: '+groups+' groups passed. Node DOM/Canvas/RAF/pointer/audio/storage fixtures only; no browser claim.');
