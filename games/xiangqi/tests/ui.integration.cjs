const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Engine = require('../js/engine.js');
const ReplayAnalysis = require('../js/replay-analysis.js');
class Element {
  constructor(tag, owner) { this.tagName = tag.toUpperCase(); this.owner = owner; this.children = []; this.dataset = {}; this.attributes = {}; this.listeners = {}; this.className = ''; this.style = {}; this.disabled = false; this.open = false; this.hidden = false; this.checked = false; this._text = ''; this.classList = { toggle: (name, on) => { this.className = this.className.split(/\s+/).filter(n => n && n !== name).concat(on ? [name] : []).join(' '); } }; }
  set textContent(value) { this._text = String(value); this.children = []; } get textContent() { return this._text + this.children.map(el => el.textContent).join(''); }
  appendChild(child) { this.children.push(child); child.parentElement = this; return child; } append(...children) { children.forEach(child => this.appendChild(child)); }
  setAttribute(name, value) { this.attributes[name] = String(value); if (name === 'id') this.owner.ids[value] = this; if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] = String(value); }
  getAttribute(name) { return this.attributes[name]; } addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  fire(name, extra = {}) { for (const listener of this.listeners[name] || []) listener({ target: this, preventDefault() {}, ...extra }); }
  descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); } querySelector(selector) { return this.descendants().find(el => el.matches(selector)) || null; }
  matches(selector) { if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim())); if (selector.startsWith('#')) return this.getAttribute('id') === selector.slice(1); if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1)); const attr = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/); return attr ? Object.hasOwn(this.attributes, attr[1]) && (attr[2] === undefined || this.attributes[attr[1]] === attr[2]) : selector.toUpperCase() === this.tagName; }
  closest(selector) { return this.matches(selector) ? this : this.parentElement ? this.parentElement.closest(selector) : null; }
  focus() { this.owner.activeElement = this; } showModal() { this.open = true; } close() { this.open = false; } set innerHTML(value) { this.textContent = value.replace(/<[^>]*>/g, ''); }
}

function fixture(storage=new Map()){
 const document={ids:{},hidden:false,listeners:{},createElement(tag){return new Element(tag,this);},getElementById(id){assert(this.ids[id],'Missing '+id);return this.ids[id];},addEventListener(name,fn){(this.listeners[name]||=[]).push(fn);},fire(name,extra={}){for(const fn of this.listeners[name]||[])fn({preventDefault(){},...extra});},querySelectorAll(selector){return this.documentElement.descendants().filter(el=>el.matches(selector));},querySelector(selector){return selector==='dialog[open]'?this.documentElement.descendants().find(el=>el.tagName==='DIALOG'&&el.open)||null:this.querySelectorAll(selector)[0];}};
 document.documentElement=new Element('html',document);const stack=[document.documentElement],voids=new Set(['META','LINK','INPUT','BR','HR']);
 for(const [,closing,tag,attrs]of fs.readFileSync(path.join(__dirname,'../index.html'),'utf8').matchAll(/<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi)){if(tag.toLowerCase()==='html')continue;if(closing){if(stack.length>1)stack.pop();continue;}const el=document.createElement(tag);for(const [,name,value]of attrs.matchAll(/([\w-]+)="([^"]*)"/g)){el.setAttribute(name,value);if(name==='class')el.className=value;}stack.at(-1).appendChild(el);if(!voids.has(el.tagName))stack.push(el);}
 let now=0;const intervals=[],requests=[],windowListeners={};
 const context=vm.createContext({document,window:{XiangqiEngine:Engine,XiangqiReplayAnalysis:ReplayAnalysis,XiangqiAI:{chooseMove(game,options){return new Promise((resolve,reject)=>requests.push({game,options,resolve,reject}));}},addEventListener(name,fn){windowListeners[name]=fn;}},console,localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)},performance:{now:()=>now},AbortController,setInterval:fn=>intervals.push(fn)});
 const source=fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.testApp={get game(){return game},get config(){return config},get pending(){return pending},get playerClock(){return playerClock},get elapsed(){return elapsed},get paused(){return paused},get replayIndex(){return replayIndex},get flipped(){return flipped},get selected(){return selected},get focused(){return focused},get thinking(){return thinking},get stats(){return stats},get replayAnalysis(){return replayAnalysis},cellButtons,selectCell,undo,setPaused,showHint,enterReplay,exitReplay,analyzeReplay,startGame,persist,askResign,settleClock};})();');
 vm.runInContext(source,context);return{document,api:context.testApp,storage,requests,elapse(ms){now+=ms;},tick(ms){now+=ms;intervals[0]();},hide(ms){document.hidden=true;document.fire('visibilitychange');now+=ms;intervals[0]();document.hidden=false;document.fire('visibilitychange');},async resolve(request= requests.at(-1),move){request.resolve({move:move||Engine.getLegalMoves(request.game.board,request.game.turn)[0],depth:2,nodes:100,elapsedMs:100});await Promise.resolve();await Promise.resolve();}};
}
const confirm=doc=>doc.getElementById("confirmActionButton").fire("click");

(async()=>{
 const t=fixture(),a=t.api,d=t.document;
 assert.equal(a.cellButtons.length,90);assert.equal(a.game.board.filter(Boolean).length,32);assert.equal(a.game.turn,'red');assert.equal(a.flipped,false);assert.equal(a.requests,undefined);
 a.selectCell(54);assert.equal(a.selected,54);assert(a.cellButtons[45].className.includes('legal'));a.selectCell(45);assert.equal(a.game.moves.length,1);assert.equal(a.game.turn,'black');assert.equal(t.requests.length,1);assert.equal(d.getElementById('resignButton').disabled,true);
 const stale=t.requests[0];a.undo();assert.equal(a.game.moves.length,0);assert.equal(stale.options.signal.aborted,true);await t.resolve(stale);assert.equal(a.game.moves.length,0,'cancelled AI may not overwrite undo');
 for(let n=0;n<2;n++){a.selectCell(n?56:54);a.selectCell(n?47:45);await t.resolve();assert.equal(a.game.moves.length,(n+1)*2);}a.undo();assert.equal(a.game.moves.length,2);a.undo();assert.equal(a.game.moves.length,0,'multi-undo chain stays available');
 a.showHint();await t.resolve();assert.equal(a.game.moves.length,0);assert(a.cellButtons.some(el=>el.className.includes('hint-to')));assert.match(d.getElementById('gameMessage').textContent,/建议/);
 t.tick(2200);assert.equal(a.elapsed.red,2200);a.setPaused(true);const before=a.elapsed.red;a.selectCell(54);t.tick(5000);assert.equal(a.game.moves.length,0);assert.equal(a.elapsed.red,before);assert.equal(d.getElementById('pauseCover').hidden,false);a.setPaused(false);t.tick(1000);assert.equal(a.elapsed.red,before+1000);t.hide(12000);assert.equal(a.elapsed.red,before+1000);
 d.querySelectorAll('[data-mode]')[1].fire('click');confirm(d);assert.equal(d.getElementById('confirmDialog').open,false);assert.equal(a.config.mode,'local');assert.equal(a.elapsed.red,0);
 a.selectCell(54);a.selectCell(45);a.selectCell(27);a.selectCell(36);assert.equal(a.game.moves.length,2);assert.equal(Engine.validateGame(a.game),true);const live=a.game.board.join(',');a.enterReplay(0);assert.equal(a.replayIndex,0);a.selectCell(56);assert.equal(a.game.board.join(','),live);assert.equal(d.getElementById('replayPanel').hidden,false);d.getElementById('replayNext').fire('click');assert.equal(a.replayIndex,1);a.exitReplay();assert.equal(a.game.board.join(','),live);a.undo();assert.equal(a.game.moves.length,1);
 a.persist();const restored=fixture(new Map(t.storage));assert.equal(restored.api.game.moves.length,1);assert.equal(restored.api.game.board.join(','),a.game.board.join(','));restored.api.undo();assert.equal(restored.api.game.moves.length,0);
 d.getElementById('flipButton').fire('click');assert.equal(a.flipped,true);let prevented=false;d.fire('keydown',{key:'ArrowRight',target:a.cellButtons[89-a.focused],preventDefault(){prevented=true;}});assert.equal(prevented,true);d.fire('keydown',{key:' ',target:d.getElementById('newGameButton'),preventDefault(){throw Error('must preserve native button Space');}});
 a.askResign();d.getElementById('confirmActionButton').fire('click');assert.equal(a.game.status,'ended');assert.equal(a.game.winner,'red');assert.equal(Engine.validateGame(a.game),true);assert.equal(d.getElementById('resultDialog').open,true);assert.match(d.getElementById('resultReason').textContent,/认输/);assert.equal(a.stats.wins,0,'local game does not affect AI stats');a.persist();const ended=fixture(new Map(t.storage));assert.equal(ended.api.game.status,'ended');assert.equal(ended.api.game.winner,'red');
 const b=fixture();b.api.askResign();b.document.getElementById('confirmActionButton').fire('click');assert.equal(b.api.stats.losses,1);b.api.persist();const counted=fixture(new Map(b.storage));assert.equal(counted.api.stats.losses,1);
 const black=fixture();black.document.querySelectorAll('[data-side]')[1].fire('click');confirm(black.document);assert.equal(black.api.config.playerSide,'black');assert.equal(black.api.flipped,true);assert.equal(black.requests.length,1);await black.resolve();assert.equal(black.api.game.moves.length,1);assert.equal(black.api.game.turn,'black');assert.equal(black.document.getElementById('bottomPlayer').textContent,'你 · 黑方');
 const switcher=fixture();switcher.api.selectCell(54);switcher.api.selectCell(45);const oldSearch=switcher.requests[0];switcher.document.querySelectorAll('[data-level]')[2].fire('click');assert(oldSearch.options.signal.aborted);assert.equal(switcher.api.config.difficulty,'medium');assert.equal(switcher.api.game.moves.length,1);switcher.document.getElementById('cancelConfirmButton').fire('click');assert.equal(switcher.api.pending.difficulty,'medium');assert.equal(switcher.requests.length,2);switcher.document.querySelectorAll('[data-level]')[2].fire('click');confirm(switcher.document);assert.equal(switcher.api.config.difficulty,'hard');assert.equal(switcher.api.game.moves.length,0);await switcher.resolve(oldSearch);assert.equal(switcher.api.game.moves.length,0);switcher.api.selectCell(54);switcher.api.selectCell(45);switcher.document.querySelectorAll('[data-level]')[2].fire('click');assert.equal(switcher.document.getElementById('confirmDialog').open,false);assert.equal(switcher.api.game.moves.length,1,'Clicking the active setting does not restart');
 const key='ai-collection.xiangqi.game.v1',bad=JSON.parse(black.storage.get(key));bad.game.board[0]=null;const rejected=fixture(new Map([[key,JSON.stringify(bad)]]));assert.equal(rejected.api.game.moves.length,0);assert.match(rejected.document.getElementById('gameMessage').textContent,/完整性/);assert.equal(Engine.validateGame(rejected.api.game),true);
 const menuCase=fixture();menuCase.api.selectCell(54);menuCase.api.selectCell(45);const menuOld=menuCase.requests[0],dynamicMenu=menuCase.document.createElement('dialog');dynamicMenu.setAttribute('id','collectionMenu');menuCase.document.documentElement.appendChild(dynamicMenu);menuCase.document.fire('collection-menu-change',{detail:{open:true}});dynamicMenu.showModal();assert.equal(menuOld.options.signal.aborted,true);assert.equal(menuCase.api.thinking,'');const menuClock=menuCase.api.elapsed.black;menuCase.tick(5000);assert.equal(menuCase.api.elapsed.black,menuClock,'global menu must pause timer');await menuCase.resolve(menuOld);assert.equal(menuCase.api.game.moves.length,1);dynamicMenu.close();menuCase.document.fire('collection-menu-change',{detail:{open:false}});assert.equal(menuCase.requests.length,2,'dynamic menu close must resume AI');await menuCase.resolve();assert.equal(menuCase.api.game.moves.length,2);assert.match(menuCase.document.getElementById('aiDecisionSummary').textContent,/深度 2.*100 节点.*0.10 秒/);
 const fallback=fixture();fallback.api.selectCell(54);fallback.api.selectCell(45);const external=fallback.document.createElement('dialog');fallback.document.documentElement.appendChild(external);external.showModal();await fallback.resolve();assert.equal(fallback.api.thinking,'','non-running result cannot leave a thinking lock');assert.equal(fallback.api.game.moves.length,1);external.close();fallback.tick(1000);assert.equal(fallback.requests.length,2,'timer recovery handles otherwise unknown dialog');await fallback.resolve();assert.equal(fallback.api.game.moves.length,2);
 const failure=fixture();failure.api.selectCell(54);failure.api.selectCell(45);failure.requests[0].reject(Error('worker unavailable'));await new Promise(resolve=>setImmediate(resolve));assert.equal(failure.api.thinking,'');assert.equal(failure.document.getElementById('hintButton').textContent,'重试 AI');for(let i=0;i<5;i++)failure.tick(1000);assert.equal(failure.requests.length,1,'AI failure must not retry forever');failure.document.getElementById('hintButton').fire('click');assert.equal(failure.requests.length,2);await failure.resolve();assert.equal(failure.api.game.moves.length,2);
 const pauseRace=fixture();pauseRace.api.selectCell(54);pauseRace.api.selectCell(45);const pausedRequest=pauseRace.requests[0];pauseRace.api.setPaused(true);await pauseRace.resolve(pausedRequest);assert.equal(pauseRace.api.game.moves.length,1);pauseRace.api.setPaused(false);assert.equal(pauseRace.requests.length,2);await pauseRace.resolve();assert.equal(pauseRace.api.game.moves.length,2);
 const replayRace=fixture();replayRace.api.selectCell(54);replayRace.api.selectCell(45);const replayRequest=replayRace.requests[0];replayRace.api.enterReplay(0);await replayRace.resolve(replayRequest);assert.equal(replayRace.api.game.moves.length,1);replayRace.api.exitReplay();await replayRace.resolve();assert.equal(replayRace.api.game.moves.length,2);
 const siteSource=fs.readFileSync(path.join(__dirname,'../../../assets/site.js'),'utf8');assert.equal((siteSource.match(/new CustomEvent\('collection-menu-change'/g)||[]).length,2,'shared navigation publishes both menu lifecycle events');
 // 回归【中5】【低14】：键盘快捷键，Escape 在 document 级取消选子（不再要求棋格焦点）。
 const kb=fixture();kb.api.selectCell(54);assert.equal(kb.api.selected,54);
 kb.document.fire('keydown',{key:'Escape',target:kb.document.getElementById('newGameButton'),preventDefault(){}});
 assert.equal(kb.api.selected,-1,'非棋格焦点时 Escape 也应取消选子');
 kb.api.selectCell(54);kb.api.selectCell(45);await kb.resolve();assert.equal(kb.api.game.moves.length,2);
 kb.document.fire('keydown',{key:'z',ctrlKey:true,target:kb.document.documentElement,preventDefault(){}});
 assert.equal(kb.api.game.moves.length,0,'Ctrl+Z 应执行悔棋');
 kb.document.fire('keydown',{key:'p',target:kb.document.documentElement,preventDefault(){}});
 assert.equal(kb.api.paused,true,'P 应切换暂停');
 kb.document.fire('keydown',{key:'p',target:kb.document.documentElement,preventDefault(){}});
 assert.equal(kb.api.paused,false,'再按 P 应继续');
 kb.document.fire('keydown',{key:'r',target:kb.document.documentElement,preventDefault(){}});
 assert.equal(kb.document.getElementById('confirmDialog').open,true,'R 应打开新对局确认');
 kb.document.getElementById('confirmActionButton').fire('click');
 assert.equal(kb.api.game.moves.length,0,'确认后开始新对局');
 assert.equal(kb.document.getElementById('boardLines').getAttribute('viewBox'),'0 0 900 1080','【低13】viewBox 扩展后列号画在 viewBox 内');
 // 回归【低8】+【中6】：aiBlocked 时可认输，且战绩按难度分桶。
 const blocked=fixture();blocked.api.selectCell(54);blocked.api.selectCell(45);blocked.requests[0].reject(Error('worker down'));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(blocked.document.getElementById('resignButton').disabled,false,'AI 出错待重试时允许认输');
 blocked.api.askResign();assert.equal(blocked.document.getElementById('confirmDialog').open,true,'aiBlocked 时认输入口可用');
 blocked.document.getElementById('confirmActionButton').fire('click');
 assert.equal(blocked.api.game.status,'ended');
 assert.equal(Engine.validateGame(blocked.api.game),true,'AI等待中玩家认输的存档必须可校验');
 assert.equal(blocked.api.stats.losses,1);assert.equal(blocked.api.stats.medium.l,1,'失利计入本局难度（进阶）分桶');
 blocked.api.persist();const blockedSaved=fixture(new Map(blocked.storage));assert.equal(blockedSaved.api.stats.medium.l,1,'分桶战绩持久化后可恢复');assert.equal(blockedSaved.api.game.status,'ended');assert.equal(blockedSaved.api.game.winner,'black');
 const openingFailure=fixture();openingFailure.document.querySelectorAll('[data-side]')[1].fire('click');confirm(openingFailure.document);openingFailure.requests[0].reject(Error('opening worker failed'));await new Promise(resolve=>setImmediate(resolve));openingFailure.api.askResign();openingFailure.document.getElementById('confirmActionButton').fire('click');
 assert.equal(openingFailure.api.game.turn,'red');assert.equal(openingFailure.api.game.resignedBy,'black');assert.equal(openingFailure.api.game.winner,'red');assert.equal(Engine.validateGame(openingFailure.api.game),true);assert.equal(fixture(new Map(openingFailure.storage)).api.game.status,'ended','执黑开局AI故障时认输也能恢复结束对局');
 // 回归【低7】：执黑时只剩 AI 开局着法，悔棋禁用且 no-op。
 const blackOpen=fixture();blackOpen.document.querySelectorAll('[data-side]')[1].fire('click');confirm(blackOpen.document);await blackOpen.resolve();
 assert.equal(blackOpen.api.game.moves.length,1);
 assert.equal(blackOpen.document.getElementById('undoButton').disabled,true,'只有 AI 开局着法时悔棋应禁用');
 blackOpen.api.undo();assert.equal(blackOpen.api.game.moves.length,1,'历史无玩家着法时悔棋 no-op');
 // 回归【中6】：旧版 {wins,losses,draws} 存档归入 total 并补齐空桶，迁移后再保存不丢。
 const legacy=fixture(new Map([['ai-collection.xiangqi.stats.v1',JSON.stringify({wins:2,losses:1,draws:0,recorded:[]})]]));
 assert.equal(legacy.api.stats.wins,2);
 assert.equal(legacy.api.stats.easy.w+legacy.api.stats.medium.w+legacy.api.stats.hard.w,0,'旧存档计数只归入 total');
 assert.equal(legacy.document.getElementById('legacyStatsNote').hidden,false);assert.match(legacy.document.getElementById('legacyStatsNote').textContent,/3 局未分难度/);
 assert.equal(legacy.document.getElementById('hardStats').textContent,'0 胜 0 负 0 和','分难度行在战绩面板展示');
 legacy.api.persist();const migrated=fixture(new Map(legacy.storage));assert.equal(migrated.api.stats.wins,2,'迁移后再保存读取仍保留 total');
 // 复盘分析：只读还原局面，同深度比较实战下一手，翻页可以复用有效缓存。
 const review=fixture();review.api.pending.mode='local';review.api.startGame();review.api.selectCell(54);review.api.selectCell(45);review.api.selectCell(27);review.api.selectCell(36);review.api.enterReplay(0);
 const liveReview=JSON.stringify(review.api.game),reviewClock=JSON.stringify(review.api.elapsed);
 review.document.getElementById('analyzeReplayButton').fire('click');assert.equal(review.api.thinking,'analysis');assert.equal(review.requests[0].game.moves.length,0);assert.equal(review.document.getElementById('analyzeReplayButton').disabled,true);
 review.requests[0].resolve({move:{from:82,to:65},score:180,depth:2,nodes:40,elapsedMs:20});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(review.requests.length,2);assert.equal(review.requests[1].options.maxDepth,2);assert.deepEqual(review.requests[1].options.rootMove,{from:54,to:45});
 review.requests[1].resolve({move:{from:54,to:45},score:-40,depth:2,nodes:30,elapsedMs:15});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(review.api.thinking,'');assert.equal(review.api.replayAnalysis.comparison.loss,220);assert.equal(review.api.replayAnalysis.nodes,70);assert.match(review.document.getElementById('replayAnalysisSummary').textContent,/红方视角 \+180/);assert.match(review.document.getElementById('replayAnalysisSummary').textContent,/同深度估计损失 220/);assert(review.api.cellButtons[65].className.includes('hint-to'));
 review.tick(5000);assert.equal(JSON.stringify(review.api.elapsed),reviewClock);assert.equal(JSON.stringify(review.api.game),liveReview);
 review.api.enterReplay(1);assert.equal(review.api.replayAnalysis,null);review.api.enterReplay(0);assert(review.api.replayAnalysis.cached);assert.match(review.document.getElementById('replayAnalysisSummary').textContent,/缓存/);assert.equal(review.requests.length,2);review.api.exitReplay();assert.equal(review.api.replayAnalysis,null);assert(!review.api.cellButtons.some(el=>el.className.includes('hint-to')));assert.equal(JSON.stringify(review.api.game),liveReview);
 for(const cancel of [f=>f.api.enterReplay(1),f=>f.api.exitReplay(),f=>f.api.startGame(),f=>f.document.fire('collection-menu-change',{detail:{open:true}}),f=>{f.document.hidden=true;f.document.fire('visibilitychange');},f=>f.document.getElementById('rulesButton').fire('click')]){
   const race=fixture();race.api.pending.mode='local';race.api.startGame();race.api.selectCell(54);race.api.selectCell(45);race.api.enterReplay(0);race.api.analyzeReplay();const old=race.requests[0];cancel(race);assert(old.options.signal.aborted);const after=JSON.stringify(race.api.game),index=race.api.replayIndex;old.resolve({move:{from:82,to:65},score:50,depth:2,nodes:20,elapsedMs:10});await new Promise(resolve=>setImmediate(resolve));assert.equal(JSON.stringify(race.api.game),after);assert.equal(race.api.replayIndex,index);assert.equal(race.api.replayAnalysis,null);assert.equal(race.api.thinking,'');assert.equal(race.requests.length,1,'取消后不可继续实战着比较');
 }
 const deepTime=fixture();assert.equal(deepTime.api.config.thinkingTime,'deep');deepTime.api.selectCell(54);deepTime.api.selectCell(45);
 assert.equal(deepTime.requests[0].options.thinkingTime,'deep');assert.equal(deepTime.api.config.difficulty,'medium');
 await deepTime.resolve();assert.equal(deepTime.api.game.moves.length,2);deepTime.api.persist();const timeRestored=fixture(new Map(deepTime.storage));assert.equal(timeRestored.api.config.thinkingTime,'deep');assert.equal(timeRestored.api.game.moves.length,2);
 const legacyStrength=JSON.parse(deepTime.storage.get('ai-collection.xiangqi.game.v1'));legacyStrength.config.thinkingTime='normal';legacyStrength.pending.thinkingTime='normal';
 assert.equal(fixture(new Map([['ai-collection.xiangqi.game.v1',JSON.stringify(legacyStrength)]])).api.config.thinkingTime,'deep');
 const easyStrength=fixture();easyStrength.document.querySelectorAll('[data-level]')[0].fire('click');confirm(easyStrength.document);assert.equal(easyStrength.api.config.thinkingTime,'normal');
 const invalidTime=JSON.parse(deepTime.storage.get('ai-collection.xiangqi.game.v1'));invalidTime.config.thinkingTime='forever';const noInvalidTime=fixture(new Map([['ai-collection.xiangqi.game.v1',JSON.stringify(invalidTime)]]));assert.equal(noInvalidTime.api.game.moves.length,0);assert.equal(noInvalidTime.api.config.thinkingTime,'deep');
 // 决策面板保留真实depth=0，但唯一步不应被误称为预算耗尽的保底建议。
 for(const forcedMove of [false,true]){
   const metrics=fixture();metrics.api.showHint();const request=metrics.requests[0];
   request.resolve({move:Engine.getLegalMoves(request.game.board,request.game.turn)[0],depth:0,nodes:1,elapsedMs:1,forcedMove});await new Promise(resolve=>setImmediate(resolve));
   const text=metrics.document.getElementById('aiDecisionSummary').textContent;assert.match(text,/深度 0/);
   assert.equal(text.includes('唯一合法应着'),forcedMove);assert.equal(text.includes('合法保底着'),!forcedMove);
 }
 const proved=fixture();proved.api.showHint();const proofRequest=proved.requests[0];
 proofRequest.resolve({move:Engine.getLegalMoves(proofRequest.game.board,proofRequest.game.turn)[0],depth:0,nodes:50,elapsedMs:100,forcedWin:true,matePlies:7});await new Promise(resolve=>setImmediate(resolve));
 const proofText=proved.document.getElementById('aiDecisionSummary').textContent;assert.match(proofText,/已证明 7 半步强制胜/);assert(!proofText.includes('合法保底着'),'a complete mate certificate is not a depth-zero fallback');
 {
 const timed=fixture(),app=timed.api,doc=timed.document;
 doc.querySelectorAll('[data-level]')[2].fire('click');confirm(doc);
 assert.equal(doc.getElementById('playerClock').hidden,false);
 timed.tick(5000);assert.equal(app.playerClock.remainingMs,10000);
 doc.querySelectorAll('[data-level]')[0].fire('click');
 timed.tick(5000);app.persist();
 assert.equal(app.playerClock.remainingMs,10000);
 assert.equal(app.config.difficulty,'hard');
 assert.equal(JSON.parse(timed.storage.get(key)).pending.difficulty,'hard');
 doc.getElementById('confirmDialog').fire('cancel');
 assert.equal(app.pending.difficulty,'hard');
 app.setPaused(true);timed.tick(50000);assert.equal(app.playerClock.remainingMs,10000);
 app.persist();const resumed=fixture(new Map(timed.storage));
 assert(resumed.api.paused);assert.equal(resumed.api.playerClock.remainingMs,10000);
 resumed.api.setPaused(false);resumed.tick(10000);
 assert.equal(resumed.api.playerClock.timeouts,1);assert.equal(resumed.api.playerClock.remainingMs,15000);
 assert.equal(resumed.api.game.status,'playing');assert.equal(resumed.document.getElementById('playerTimeoutWarning').hidden,false);
 resumed.api.selectCell(54);resumed.api.selectCell(45);
 assert.equal(resumed.api.game.moves.length,1);assert.equal(resumed.requests.length,1);
 resumed.api.undo();assert.equal(resumed.api.game.moves.length,1);
 resumed.document.fire('keydown',{key:'z',ctrlKey:true});assert.equal(resumed.api.game.moves.length,1);
 resumed.tick(50000);assert.equal(resumed.api.playerClock.remainingMs,15000);
 await resumed.resolve();assert.equal(resumed.api.game.moves.length,2);
 assert.equal(resumed.api.playerClock.timeouts,1);
 resumed.tick(14900);assert.equal(resumed.api.playerClock.remainingMs,100);
 resumed.elapse(101);resumed.api.selectCell(56);
 assert.equal(resumed.api.game.reason,'timeout');assert.equal(resumed.api.game.winner,'black');
 assert.equal(resumed.api.stats.losses,1);assert.equal(resumed.api.playerClock.timeouts,2);
 assert.equal(resumed.document.getElementById('resultDialog').open,true);
 assert.equal(resumed.document.getElementById('undoButton').disabled,true);
 resumed.api.undo();assert.equal(resumed.api.game.reason,'timeout');
 const ended=fixture(new Map(resumed.storage));assert.equal(ended.api.game.reason,'timeout');assert.equal(ended.api.stats.losses,1);ended.api.persist();assert.equal(ended.api.stats.losses,1);
 const legacy=JSON.parse(timed.storage.get(key));delete legacy.playerClock;
 const old=fixture(new Map([[key,JSON.stringify(legacy)]]));assert.equal(old.api.playerClock.remainingMs,15000);
 const invalid=JSON.parse(resumed.storage.get(key));invalid.playerClock.timeouts=1;
 assert.equal(fixture(new Map([[key,JSON.stringify(invalid)]])).api.game.reason,null);
 const blackClock=fixture();blackClock.document.querySelectorAll('[data-level]')[2].fire('click');confirm(blackClock.document);blackClock.document.querySelectorAll('[data-side]')[1].fire('click');confirm(blackClock.document);
 blackClock.tick(40000);assert.equal(blackClock.api.playerClock.remainingMs,15000);await blackClock.resolve();
 blackClock.tick(15000);assert.equal(blackClock.api.playerClock.timeouts,1);blackClock.tick(15000);
 assert.equal(blackClock.api.game.winner,'red');assert.equal(blackClock.api.game.forfeitedBy,'black');
 const hiddenClock=fixture();hiddenClock.document.querySelectorAll('[data-level]')[2].fire('click');confirm(hiddenClock.document);hiddenClock.tick(1000);hiddenClock.hide(50000);assert.equal(hiddenClock.api.playerClock.remainingMs,14000);
 hiddenClock.document.fire('collection-menu-change',{detail:{open:true}});hiddenClock.tick(50000);assert.equal(hiddenClock.api.playerClock.remainingMs,14000);hiddenClock.document.fire('collection-menu-change',{detail:{open:false}});
 hiddenClock.api.showHint();hiddenClock.tick(14000);assert.equal(hiddenClock.api.playerClock.timeouts,1);assert(hiddenClock.requests[0].options.signal.aborted);await hiddenClock.resolve();assert.equal(hiddenClock.api.game.moves.length,0);
 hiddenClock.document.querySelectorAll('[data-mode]')[1].fire('click');confirm(hiddenClock.document);assert.equal(hiddenClock.api.playerClock.timeouts,0);hiddenClock.tick(60000);assert.equal(hiddenClock.api.game.status,'playing');assert.equal(hiddenClock.document.getElementById('playerClock').hidden,true);
 const untimed=fixture();untimed.tick(60000);assert.equal(untimed.api.game.status,'playing');assert.equal(untimed.document.getElementById('playerClock').hidden,true);
 }
 console.log('Xiangqi UI integration passed: rules, save, AI lifecycle, replay analysis/comparison/cache, independent thinking time and migration, cancellation on navigation/menu/hidden/dialog/new game and unchanged live state.');
})().catch(error=>{console.error(error);process.exitCode=1;});
