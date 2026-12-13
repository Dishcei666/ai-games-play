'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const E=require('../engine.js'),P=require('../puzzles.js'),PS=require('../puzzle-session.js'),C=require('../clock.js');

// The real session engine is used here; the small DOM only replaces browser APIs.
// Layout, pointer affordances and visual timing are covered by browser tests.
class Element {
  constructor(tag,owner){this.tagName=tag.toUpperCase();this.owner=owner;this.children=[];this.dataset={};this.attributes={};this.listeners={};this.style={setProperty(){}};this.value='';this.className='';this.textContent='';this.hidden=false;this.disabled=false;this.checked=false;this.open=false;this.classList={add:n=>this.toggle(n,true),remove:n=>this.toggle(n,false),toggle:(n,on)=>this.toggle(n,on)};}
  toggle(name,on){const all=new Set(this.className.split(/\s+/).filter(Boolean));on=on===undefined?!all.has(name):on;on?all.add(name):all.delete(name);this.className=[...all].join(' ');return on;}
  append(...items){for(const item of items)if(item.tagName==='FRAGMENT')this.append(...item.children);else{this.children.push(item);item.parentElement=this;}}
  replaceChildren(...items){this.children=[];this.append(...items);}
  get firstElementChild(){return this.children[0];}
  set innerHTML(value){this.children=[];if(value.startsWith('<span class="stone">')){const stone=new Element('span',this.owner);stone.className='stone';this.append(stone);}}
  setAttribute(name,value){this.attributes[name]=String(value);if(name==='id')this.owner.ids[value]=this;if(name==='class')this.className=String(value);if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=String(value);}
  getAttribute(name){return this.attributes[name];}
  querySelectorAll(selector){const name=selector.match(/^\[data-([\w-]+)\]$/)?.[1],key=name?.replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),out=[];for(const child of this.children){if(key&&Object.hasOwn(child.dataset,key))out.push(child);out.push(...child.querySelectorAll(selector));}return out;}
  querySelector(selector){const index=selector.match(/^\[data-index="(\d+)"\]$/)?.[1];return this.querySelectorAll('[data-index]').find(el=>el.dataset.index===index)||null;}
  addEventListener(name,fn){(this.listeners[name]||=[]).push(fn);}
  fire(name,extra={}){for(const fn of this.listeners[name]||[])fn({target:this,preventDefault(){},...extra});}
  focus(){this.owner.activeElement=this;}
  matches(selector){return selector.split(',').includes(this.tagName.toLowerCase());}
  closest(){return null;}
  showModal(){this.open=true;}
  close(){this.open=false;this.fire('close');}
}
function fixture(seed={}){
  const document={ids:{},listeners:{},hidden:false,getElementById(id){assert(this.ids[id],`Missing element ${id}`);return this.ids[id];},createElement(tag){return new Element(tag,this);},createDocumentFragment(){return this.createElement('fragment');},addEventListener(name,fn){(this.listeners[name]||=[]).push(fn);},fire(name,event={}){for(const fn of this.listeners[name]||[])fn(event);},querySelectorAll(selector){return this.root.querySelectorAll(selector);}};
  document.root=document.createElement('html');
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  for(const match of html.matchAll(/<([a-z][a-z0-9-]*)([^>]*)>/gi)){
    const el=document.createElement(match[1]);for(const attr of match[2].matchAll(/([\w-]+)="([^"]*)"/g)){el.setAttribute(attr[1],attr[2]);if(attr[1]==='value')el.value=attr[2];}document.root.append(el);
  }
  const storage=new Map(Object.entries(seed)),timers=new Map();let nextTimer=0,now=0;
  const context=vm.createContext({console,document,window:{addEventListener(){}},performance:{now:()=>now},AbortController,GoEngine:E,GoPuzzles:P,GoPuzzleSession:PS,GoClock:C,GoScoring:{inspectProposal:async()=>({accepted:false,disputed:[],reason:'test'})},GoAI:{chooseMove:async()=>{throw new Error('A puzzle must not call the global opponent AI');}},matchMedia:()=>({matches:false}),localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setInterval:()=>0,setTimeout:fn=>{timers.set(++nextTimer,fn);return nextTimer;},clearTimeout:id=>timers.delete(id)});
  let source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
  source=source.replace(/\}\)\(\);\s*$/,'globalThis.ui={change,clickPoint,showHint,undoPuzzle,togglePause,showRefutation,render,settle,get game(){return game;},get session(){return puzzleSession;},get progress(){return progress;},get puzzle(){return puzzle();},get searching(){return search;},get config(){return config;},get clock(){return playerClock;},get paused(){return paused;}};})();');
  vm.runInContext(source,context,{filename:'go/app.js'});
  return {document,storage,api:context.ui,tick(ms){now+=ms;context.ui.settle();context.ui.render();},async flush(){const pending=[...timers.values()];timers.clear();for(const fn of pending)fn();await Promise.resolve();await Promise.resolve();},read:key=>JSON.parse(storage.get(key))};
}
const GAME_KEY='ai-collection.go.game.v1',PROGRESS_KEY='ai-collection.go.progress.v2';
const seed={version:2,config:{mode:'puzzle',side:1,level:'medium',size:9},puzzleIndex:0,paused:false};

(async()=>{
  const legacy=fixture({[GAME_KEY]:JSON.stringify(seed),'ai-collection.go.progress.v1':JSON.stringify([P.list[0].id])});
  const record=legacy.api.progress.records[P.list[0].id];assert.equal(record.completed,true);assert.equal(record.bestStars,0);assert.equal(record.legacyCompleted,true);assert.match(legacy.document.getElementById('puzzleStars').textContent,/旧版已完成/);
  assert.equal(legacy.document.getElementById('puzzleSelect').children.length,24);
  await legacy.api.showHint();assert.equal(legacy.api.session.hintLevel,1);assert.equal(legacy.document.getElementById('board').querySelectorAll('[data-index]').some(el=>el.className.includes('hint-region')),false);assert.equal(legacy.document.getElementById('board').querySelectorAll('[data-index]').some(el=>el.firstElementChild.className.includes(' hint')),false);
  await legacy.api.showHint();assert.equal(legacy.api.session.hintLevel,2);assert(legacy.document.getElementById('board').querySelectorAll('[data-index]').filter(el=>el.className.includes('hint-region')).length>=2);
  await legacy.api.showHint();assert.equal(legacy.api.session.hintLevel,3);assert.equal(legacy.document.getElementById('hintBtn').disabled,true);
  const answer=PS.hint(legacy.api.puzzle,legacy.api.session,3).points[0];legacy.api.clickPoint(answer);assert.equal(legacy.api.session.phase,'solved');assert.equal(legacy.api.session.stars,1);assert.equal(legacy.read(PROGRESS_KEY).records[P.list[0].id].bestStars,1);
  const restored=fixture(Object.fromEntries(legacy.storage));assert.equal(restored.api.session.phase,'solved');assert.equal(restored.api.session.hintLevel,3);assert.equal(restored.read('ai-collection.go.stats.v2').wins,0);
  const migrated=fixture({[GAME_KEY]:JSON.stringify({...seed,puzzleId:'one-liberty',puzzleSession:JSON.stringify({version:1,puzzleId:'one-liberty',puzzleVersion:2,path:[80],errors:0,hintLevel:0})}),[PROGRESS_KEY]:JSON.stringify({version:2,records:{'one-liberty':{completed:true,legacyCompleted:false,bestStars:3,attempts:1,errors:0,maxHintLevel:0}}})});
  assert.equal(migrated.api.session.phase,'failed');assert.deepEqual(migrated.api.session.path,[80]);assert.equal(migrated.read(PROGRESS_KEY).records['one-liberty'].errors,1);assert.equal(migrated.read(PROGRESS_KEY).records['one-liberty'].bestStars,3);
  const migratedAgain=fixture(Object.fromEntries(migrated.storage));assert.equal(migratedAgain.read(PROGRESS_KEY).records['one-liberty'].errors,1,'New refutation migration must not double-count after refresh');
  assert.match(migrated.document.getElementById('puzzleProofInfo').textContent,/收录变化/);

  // Find a real multi-hand tree through its public hint/session interface.
  let multi=-1,first;
  for(let i=0;i<P.list.length;i++){const session=PS.create(E,P.list[i]),move=PS.hint(P.list[i],session,3).points[0],result=PS.attempt(E,P.list[i],session,move);if(result.ok&&result.session.phase==='opponent'){multi=i;first=move;break;}}
  assert(multi>=0,'At least one real puzzle must have an opponent reply');
  const f=fixture({[GAME_KEY]:JSON.stringify({...seed,puzzleIndex:multi})});f.api.clickPoint(first);assert.equal(f.api.session.phase,'opponent');assert(f.api.searching);const afterPlayer=f.api.session.path.length;
  f.api.togglePause();await f.flush();assert.equal(f.api.session.path.length,afterPlayer,'Paused reply must not land');f.api.togglePause();await f.flush();assert(f.api.session.path.length>afterPlayer,'Resuming executes the real opponent reply');
  f.api.undoPuzzle();assert.equal(f.api.session.path.length,0,'Undo returns to the previous player decision');
  f.api.clickPoint(first);const saved=Object.fromEntries(f.storage);f.api.change('mode','local');assert(f.document.getElementById('newGameDialog').open);f.document.getElementById('confirmNewGameBtn').fire('click');await f.flush();assert.equal(f.api.game.history.length,0,'An old puzzle reply cannot alter a confirmed new local game');
  const pending=fixture(saved);assert.equal(pending.api.session.phase,'opponent');await pending.flush();assert.notEqual(pending.api.session.phase,'opponent','A saved opponent turn resumes once');
  const select=legacy.document.getElementById('chapterSelect');select.value='tactics';select.fire('change');assert(legacy.document.getElementById('newGameDialog').open);legacy.document.getElementById('confirmNewGameBtn').fire('click');assert.equal(legacy.document.getElementById('puzzleSelect').children.length,6);
  const local=fixture();assert.equal(local.api.config.size,19);assert.equal(local.api.config.level,'medium');local.api.change('mode','local');assert(local.document.getElementById('newGameDialog').open);assert.equal(local.api.config.mode,'ai');local.document.getElementById('confirmNewGameBtn').fire('click');local.api.clickPoint(20);const oldBoard=local.api.game.board.slice();local.api.change('size',13);assert(local.document.getElementById('newGameDialog').open);assert.equal(local.api.config.size,19);assert.deepEqual(local.api.game.board,oldBoard);local.document.getElementById('cancelNewGameBtn').fire('click');assert.equal(local.api.config.size,19);assert.deepEqual(local.api.game.board,oldBoard);local.api.change('size',13);local.document.getElementById('confirmNewGameBtn').fire('click');assert.equal(local.api.config.size,13);assert.equal(local.api.game.history.length,0);
  const timed=fixture({[GAME_KEY]:JSON.stringify({...seed,config:{mode:'ai',side:1,level:'hard',size:9},game:E.createGame(),playerClock:C.serialize(C.create())})});timed.tick(1000);assert.equal(timed.api.clock.remainingMs,24000);timed.document.getElementById('resetBtn').fire('click');const remaining=timed.api.clock.remainingMs;timed.tick(10000);assert.equal(timed.api.clock.remainingMs,remaining,'Confirmation freezes the human clock');timed.document.getElementById('newGameDialog').fire('cancel');assert.equal(timed.api.clock.remainingMs,remaining);assert.equal(timed.api.config.level,'hard');timed.tick(100);assert.equal(timed.api.clock.remainingMs,remaining-100);timed.document.getElementById('resetBtn').fire('click');timed.document.getElementById('confirmNewGameBtn').fire('click');assert.equal(timed.api.clock.remainingMs,25000);
  console.log('Go puzzle UI integration passed: 24-item filtering, legacy migration, staged hints, stars, session restoration and stale reply cancellation.');
})().catch(error=>{console.error(error);process.exitCode=1;});
