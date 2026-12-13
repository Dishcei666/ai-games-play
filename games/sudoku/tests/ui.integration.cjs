const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Engine = require('../js/engine.js');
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
function fixture(storage = new Map(), features = {}) {
  const document = { ids: {}, hidden: false, listeners: {}, createElement(tag) { return new Element(tag, this); }, getElementById(id) { assert(this.ids[id], 'Missing ' + id); return this.ids[id]; }, addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }, fire(name, extra = {}) { for (const fn of this.listeners[name] || []) fn({ preventDefault() {}, ...extra }); }, querySelectorAll(selector) { return this.documentElement.descendants().filter(el => el.matches(selector)); }, querySelector(selector) { return selector === 'dialog[open]' ? this.documentElement.descendants().find(el => el.tagName === 'DIALOG' && el.open) || null : this.querySelectorAll(selector)[0]; } };
  document.documentElement = new Element('html', document);
  const stack = [document.documentElement], voids = new Set(['META','LINK','INPUT','BR','HR']);
  for (const [, closing, tag, attrs] of fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8').matchAll(/<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi)) { if (tag.toLowerCase() === 'html') continue; if (closing) { if (stack.length > 1) stack.pop(); continue; } const el = document.createElement(tag); for (const [, name, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) { el.setAttribute(name, value); if (name === 'class') el.className = value; } stack.at(-1).appendChild(el); if (!voids.has(el.tagName)) stack.push(el); }
  let now = 0; const timeouts = [], intervals = [];
  const jobs=[],windows={listeners:{},addEventListener(name,fn){(this.listeners[name]||=[]).push(fn);},fire(name,event={}){for(const fn of this.listeners[name]||[])fn(event);}};
  const tasks={create({fallback}){let active;return{cancel(){if(active){active.cancelled=true;active.failure?.(Object.assign(new Error('cancelled'),{name:'AbortError'}));active=null;}},run(payload){const job=active={payload,cancelled:false,resolve(value){this.success({value,source:'worker'});}};jobs.push(job);return{then(success,failure){job.success=success;job.failure=failure;if(!features.deferGeneration){try{success({value:fallback(payload),source:'fallback'});}catch(error){failure(error);}active=null;}}};}};}};
  const context = vm.createContext({ document, window: { SudokuEngine: Engine,CollectionTasks:tasks,addEventListener:windows.addEventListener.bind(windows) }, console, localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }, performance: { now: () => now }, setInterval: fn => intervals.push(fn), setTimeout: fn => timeouts.push(fn) });
  const source = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8').replace(/\}\)\(\);\s*$/, 'globalThis.testApp = { get state(){return state}, get settings(){return settings}, get selected(){return selected}, get stats(){return stats}, cellButtons, digitButtons, selectCell, inputNumber, erase, toggleNotes, undo, showHint, applyHint, fillCandidates, pause, persist, commit, startGame };})();');
  vm.runInContext(source, context);
  return { document, jobs,window:windows,api: context.testApp, storage, tick(ms) { now += ms; intervals[0](); }, flush() { while(timeouts.length) timeouts.shift()(); } };
}
const key = 'ai-collection.sudoku.game.v1';
const test = fixture(), { api, document, storage } = test;
assert.equal(api.cellButtons.length,81); assert.equal(api.digitButtons.length,9); assert.equal(Engine.validatePuzzle(api.state.puzzle,api.state.solution),true);
const blanks = api.state.puzzle.map((v,i) => v ? -1 : i).filter(i => i >= 0), given = api.state.puzzle.findIndex(Boolean);
api.selectCell(given); const original = api.state.values[given]; api.inputNumber(original % 9 + 1); assert.equal(api.state.values[given],original); assert.equal(api.state.history.length,0);
for (const i of blanks.slice(0,3)) { api.selectCell(i); api.inputNumber(api.state.solution[i]); }
assert.equal(api.state.history.length,3); api.undo(false); api.undo(false); assert.equal(api.state.values[blanks[1]],0); assert.equal(api.state.values[blanks[2]],0); assert.equal(api.state.history.length,1); api.undo(true); assert.equal(api.state.values[blanks[1]],api.state.solution[blanks[1]]);
api.selectCell(blanks[2]); api.toggleNotes(); api.inputNumber(2); api.inputNumber(7); assert.deepEqual(Array.from(api.state.notes[blanks[2]]),[2,7]); api.inputNumber(2); assert.deepEqual(Array.from(api.state.notes[blanks[2]]),[7]); api.erase(); assert.equal(api.state.notes[blanks[2]].length,0); api.undo(false); assert.deepEqual(Array.from(api.state.notes[blanks[2]]),[7]); api.toggleNotes(); api.inputNumber(api.state.solution[blanks[2]]); assert.equal(api.state.notes[blanks[2]].length,0);
api.fillCandidates(); const candidateIndex = blanks.find(i => !api.state.values[i]); assert.deepEqual(Array.from(api.state.notes[candidateIndex]),Engine.candidates(api.state.values,candidateIndex));
const previousHints = api.state.hints; api.showHint(); assert.equal(api.state.hints,previousHints+1); assert.equal(document.getElementById('hintPanel').hidden,false); api.showHint(); assert.equal(api.state.hints,previousHints+1); const hinted = api.selected; assert.equal(api.state.values[hinted],0); api.applyHint(); assert.equal(api.state.values[hinted],api.state.solution[hinted]); assert.equal(document.getElementById('hintPanel').hidden,true);
test.tick(2200); assert.equal(document.getElementById('timerText').textContent,'00:02'); api.pause(true); const pausedTime = api.state.elapsed, pausedValues = api.state.values.join(''); test.tick(5000); api.inputNumber(3); assert.equal(api.state.elapsed,pausedTime); assert.equal(api.state.values.join(''),pausedValues); assert.equal(document.getElementById('pauseCover').hidden,false); api.pause(false); test.tick(1000); assert.equal(api.state.elapsed,pausedTime+1000);
document.hidden=true; document.fire('visibilitychange'); const hiddenTime=api.state.elapsed; test.tick(8000); assert.equal(api.state.elapsed,hiddenTime); document.hidden=false; document.fire('visibilitychange'); test.tick(1000); assert.equal(api.state.elapsed,hiddenTime+1000);
api.persist(); const restored=fixture(new Map(storage)); assert.equal(restored.api.state.values.join(''),api.state.values.join('')); assert.equal(restored.api.state.history.length,api.state.history.length); assert.equal(restored.api.state.elapsed,api.state.elapsed); restored.api.undo(false); assert(restored.api.state.future.length>0);
const firstSelected=restored.api.selected; restored.document.fire('keydown',{key:'ArrowRight',target:restored.api.cellButtons[firstSelected]}); assert.equal(restored.api.selected,Math.floor(firstSelected/9)*9+Math.min(8,firstSelected%9+1));
for (const tag of ['summary', 'a', 'button']) {
  const control=restored.document.createElement(tag), label=restored.document.createElement('span'); control.appendChild(label);
  let prevented=false; const before=restored.document.getElementById('noteButton').getAttribute('aria-pressed');
  restored.document.fire('keydown',{key:' ',target:label,preventDefault(){prevented=true;}});
  assert.equal(prevented,false,'Space must preserve native activation on '+tag); assert.equal(restored.document.getElementById('noteButton').getAttribute('aria-pressed'),before);
}
const boardNoteBefore=restored.document.getElementById('noteButton').getAttribute('aria-pressed'); let boardSpacePrevented=false;
restored.document.fire('keydown',{key:' ',target:restored.api.cellButtons[restored.api.selected],preventDefault(){boardSpacePrevented=true;}});
assert.equal(boardSpacePrevented,true); assert.notEqual(restored.document.getElementById('noteButton').getAttribute('aria-pressed'),boardNoteBefore);
restored.document.fire('keydown',{key:'n',target:restored.api.cellButtons[restored.api.selected]}); assert.equal(restored.document.getElementById('noteButton').getAttribute('aria-pressed'),boardNoteBefore);
const auto=restored.document.getElementById('autoNotesSetting'); auto.checked=true; auto.fire('change'); assert.equal(restored.api.settings.autoNotes,true); restored.api.undo(false); assert.equal(restored.api.settings.autoNotes,false); restored.api.undo(true); assert.equal(restored.api.settings.autoNotes,true);
const startKey=restored.api.state.id; restored.document.querySelectorAll('[data-difficulty]')[2].fire('click'); assert.equal(restored.document.getElementById('newGameDialog').open,true); assert.equal(restored.api.state.id,startKey); restored.document.getElementById('confirmNewGameButton').fire('click'); restored.flush(); assert.equal(restored.api.state.difficulty,'hard'); assert.equal(Engine.countSolutions(restored.api.state.puzzle),1);
const restartPuzzle=restored.api.state.puzzle.join(''), restartBlank=restored.api.state.puzzle.findIndex(v=>!v); restored.api.selectCell(restartBlank); restored.api.inputNumber(restored.api.state.solution[restartBlank]); restored.document.getElementById('restartButton').fire('click'); restored.document.getElementById('confirmNewGameButton').fire('click'); restored.flush(); assert.equal(restored.api.state.puzzle.join(''),restartPuzzle); assert.equal(restored.api.state.values.join(''),restartPuzzle); assert.equal(restored.api.state.elapsed,0);
restored.document.getElementById('rulesButton').fire('click'); assert.equal(restored.document.getElementById('rulesDialog').open,true); restored.document.querySelectorAll('[data-close-dialog]').find(el=>el.dataset.closeDialog==='rulesDialog').fire('click'); assert.equal(restored.document.getElementById('rulesDialog').open,false); restored.document.getElementById('recordsButton').fire('click'); assert.equal(restored.document.getElementById('recordsDialog').open,true);
api.commit(() => { api.state.values=api.state.solution.slice(); api.state.notes=Array.from({length:81},()=>[]); }); assert.equal(api.state.completed,true); assert.equal(document.getElementById('completeDialog').open,true); assert.equal(api.stats.completed,1); api.persist(); const completed=fixture(storage); assert.equal(completed.api.stats.completed,1); assert.equal(completed.api.state.completed,true); completed.api.inputNumber(8); assert.equal(completed.api.stats.completed,1);
const tampered=JSON.parse(storage.get(key)); tampered.state.values[given]=0; storage.set(key,JSON.stringify(tampered)); const invalid=fixture(storage); assert.equal(invalid.api.state.values[given],invalid.api.state.puzzle[given]); assert.equal(invalid.api.state.completed,false); assert.match(invalid.document.getElementById('gameMessage').textContent,/完整性/);
const invalidJSON=new Map([[key,'{"truncated":']]); const repaired=fixture(invalidJSON); assert.match(repaired.document.getElementById('gameMessage').textContent,/完整性/); assert.equal(JSON.parse(invalidJSON.get(key)).version,1);
for (const badDifficulty of ['toString','constructor','__proto__']) {
  const badSave=JSON.parse(invalidJSON.get(key)); badSave.state.difficulty=badDifficulty;
  const badStats=JSON.parse(storage.get('ai-collection.sudoku.stats.v1'));
  badStats.recent.unshift({id:'bad-record',difficulty:badDifficulty,elapsed:1000,hints:0,date:Date.now()});
  const rejected=fixture(new Map([[key,JSON.stringify(badSave)],['ai-collection.sudoku.stats.v1',JSON.stringify(badStats)]]));
  assert.equal(rejected.api.state.difficulty,'easy'); assert.match(rejected.document.getElementById('gameMessage').textContent,/不兼容/); assert.equal(rejected.api.stats.recent.some(r=>r.id==='bad-record'),false);
}
{
  const t=fixture(); let base=t.api.state.elapsed;
  t.document.getElementById('rulesButton').fire('click'); assert.equal(t.document.getElementById('rulesDialog').open,true);
  t.tick(4000); assert.equal(t.api.state.elapsed,base,'对话框打开期间用时不应增长');
  t.document.querySelectorAll('[data-close-dialog]').find(el=>el.dataset.closeDialog==='rulesDialog').fire('click');
  t.tick(1000); assert.equal(t.api.state.elapsed,base+1000,'关闭对话框后应立即恢复结算');
  t.document.getElementById('rulesButton').fire('click');
  t.tick(2000); assert.equal(t.api.state.elapsed,base+1000,'再次打开对话框期间用时仍不应增长');
  const rulesDialog=t.document.getElementById('rulesDialog'); rulesDialog.open=false; rulesDialog.fire('close');
  t.tick(1500); assert.equal(t.api.state.elapsed,base+2500,'原生 close 事件后应立即恢复结算');
  t.document.getElementById('recordsButton').fire('click'); t.tick(3000); assert.equal(t.api.state.elapsed,base+2500,'记录对话框打开期间用时不应增长');
  t.document.getElementById('recordsDialog').close(); t.document.getElementById('recordsDialog').fire('close');
  t.document.fire('collection-menu-change',{detail:{open:true}}); const menuStart=t.api.state.elapsed;
  t.tick(4500); assert.equal(t.api.state.elapsed,menuStart,'共享游戏菜单打开时应立即停止计时');
  t.document.fire('collection-menu-change',{detail:{open:false}}); t.tick(1200);
  assert.equal(t.api.state.elapsed,menuStart+1200,'动态创建的共享菜单关闭后应恢复计时');
}
{
  const t=fixture(), cell=t.api.state.puzzle.findIndex(v=>!v), value=t.api.state.solution[cell], other=value%9+1;
  const peers=[...Array(81).keys()].filter(i=>i!==cell&&!t.api.state.puzzle[i]&&(Math.floor(i/9)===Math.floor(cell/9)||i%9===cell%9||Math.floor(i/27)===Math.floor(cell/27)&&Math.floor(i%9/3)===Math.floor(cell%9/3)));
  assert(peers.length>0,'同行同列同宫应有可用于笔记同步的空格');
  t.api.toggleNotes();
  for(const peer of peers){t.api.selectCell(peer);t.api.inputNumber(value);}
  t.api.selectCell(peers[0]); t.api.inputNumber(other);
  t.api.toggleNotes();
  assert(peers.every(peer=>t.api.state.notes[peer].includes(value)),'填写前同行同列同宫笔记应包含该数字');
  t.api.selectCell(cell); t.api.inputNumber(value);
  assert.equal(t.api.state.values[cell],value);
  assert(!peers.some(peer=>t.api.state.notes[peer].includes(value)),'填数后应从同行同列同宫笔记移除该数字');
  assert.deepEqual(Array.from(t.api.state.notes[peers[0]]),[other],'无关候选数字应保留');
  t.api.undo(false); assert(peers.every(peer=>t.api.state.notes[peer].includes(value)),'撤销应同时恢复邻格笔记');
  t.api.undo(true); assert(!peers.some(peer=>t.api.state.notes[peer].includes(value)),'重做应同时清除邻格笔记');
}
{
  const t=fixture(), technique=Engine.hint(t.api.state.puzzle,t.api.state.values).technique;
  t.api.showHint();
  assert.equal(t.document.getElementById('hintTechnique').textContent,technique,'提示技术名应直接来自引擎返回值');
}
{
  const t=fixture();
  for(const tag of ['button','a','summary']){
    const control=t.document.createElement(tag), label=t.document.createElement('span'); control.appendChild(label);
    let prevented=false; const before=t.document.getElementById('noteButton').getAttribute('aria-pressed');
    t.document.fire('keydown',{key:'n',target:label,preventDefault(){prevented=true;}});
    assert.equal(prevented,false,'n on '+tag+' must preserve native activation'); assert.equal(t.document.getElementById('noteButton').getAttribute('aria-pressed'),before);
  }
}
{
  const settingsKey='ai-collection.sudoku.settings.v1';
  const store=new Map([[settingsKey,JSON.stringify({related:false,same:true,conflict:true,autoNotes:false,difficulty:'hard'})]]);
  const t=fixture(store);
  assert.equal(t.jobs[0].payload.difficulty,'hard','无存档时生成请求应使用上次选择的难度');assert.equal(t.api.state.difficulty,Engine.analyzeLogic(t.api.state.puzzle).difficulty);
  assert.equal(t.document.querySelectorAll('[data-difficulty]')[2].getAttribute('aria-pressed'),'true');
  t.document.querySelectorAll('[data-difficulty]')[1].fire('click');
  assert.equal(JSON.parse(store.get(settingsKey)).difficulty,'hard','未确认前保留本机设置');
  t.document.getElementById('confirmNewGameButton').fire('click');t.flush();
  assert.equal(JSON.parse(store.get(settingsKey)).difficulty,'medium','难度选择应写入本机设置');
  const reloaded=fixture(new Map([[settingsKey,store.get(settingsKey)]]));
  assert.equal(reloaded.jobs[0].payload.difficulty,'medium');assert.equal(reloaded.api.state.difficulty,Engine.analyzeLogic(reloaded.api.state.puzzle).difficulty); assert.equal(reloaded.document.querySelectorAll('[data-difficulty]')[1].getAttribute('aria-pressed'),'true');
  const broken=new Map([[settingsKey,JSON.stringify({difficulty:'medium'})],[key,'{"truncated":']]);
  const t3=fixture(broken);
  assert.equal(t3.jobs[0].payload.difficulty,'medium','存档损坏时生成请求也应使用上次选择的难度');assert.equal(t3.api.state.difficulty,Engine.analyzeLogic(t3.api.state.puzzle).difficulty);
  const rel=t3.document.getElementById('relatedSetting'); rel.checked=false; rel.fire('change');
  const saved=JSON.parse(broken.get(settingsKey));
  assert.equal(saved.related,false); assert.equal(saved.difficulty,'medium','其他设置写入不应丢失难度');
  const existing=fixture(); const activeDifficulty=existing.api.state.difficulty;
  existing.document.querySelectorAll('[data-difficulty]')[2].fire('click');
  assert(existing.document.getElementById('newGameDialog').open);
  existing.document.getElementById('cancelNewGameButton').fire('click');
  const existingReload=fixture(new Map(existing.storage));
  assert.equal(existingReload.api.state.difficulty,activeDifficulty,'恢复当前题目时不应换题');
  assert.equal(existingReload.document.querySelectorAll('[data-difficulty]')[0].getAttribute('aria-pressed'),'true','取消后的刷新仍保留此前选择');
}
{
  const t=fixture(), h=Engine.hint(t.api.state.puzzle,t.api.state.values), r=Math.floor(h.index/9), c=h.index%9;
  const peers=[...Array(81).keys()].filter(i=>i!==h.index&&!t.api.state.values[i]&&(Math.floor(i/9)===r||i%9===c||Math.floor(i/27)===Math.floor(h.index/27)&&Math.floor(i%9/3)===Math.floor(c/3)));
  assert(peers.length);
  t.api.toggleNotes();for(const i of peers){t.api.selectCell(i);t.api.inputNumber(h.value);}t.api.toggleNotes();
  t.api.showHint();t.api.applyHint();assert.equal(t.api.state.values[h.index],h.value);
  assert(peers.every(i=>!t.api.state.notes[i].includes(h.value)),'采纳提示也应同步清理同行列宫的手动笔记');
}
{
  const t=fixture(),p=[...'005700090100800530700000800060090100000000005001040060003000008872001009010003600'].map(Number),v=[...'085700090100820537700000800060090100000000905001048760603000018872461359010083670'].map(Number);
  Object.assign(t.api.state,{puzzle:p,solution:Engine.solve(p),values:v,notes:Array.from({length:81},()=>[]),hints:0,hintTypes:{logic:0,answer:0,legacy:0},history:[],future:[]});
  const unchanged=JSON.stringify(t.api.state.notes);t.api.showHint();assert.equal(t.api.state.hintTypes.logic,1);assert.equal(t.api.state.hintTypes.answer,0);assert.match(t.document.getElementById('hintKind').textContent,/逻辑推理/);
  assert(t.api.cellButtons.some(cell=>cell.className.includes('hint-evidence')));assert(t.api.cellButtons.some(cell=>cell.querySelector('.note-excluded')),'advanced proof highlights excluded candidates');assert.equal(JSON.stringify(t.api.state.notes),unchanged,'teaching preview must preserve personal notes');
  const index=t.api.selected;t.api.applyHint();assert.equal(t.api.state.values[index],t.api.state.solution[index]);assert.equal(t.document.getElementById('hintPanel').hidden,true);assert.equal(t.api.state.hintTypes.logic,1);
  const difficult=[...'100007090030020008009600500005300900010080002600004000300000010040000007007000300'].map(Number),first=Engine.hint(difficult,difficult),next=difficult.slice();next[first.index]=first.value;
  Object.assign(t.api.state,{puzzle:difficult,solution:Engine.solve(difficult),values:next,notes:Array.from({length:81},()=>[]),history:[],future:[]});t.api.showHint();assert.equal(t.api.state.hintTypes.answer,1);assert.match(t.document.getElementById('hintKind').textContent,/答案辅助/);assert.match(t.document.getElementById('hintTypeCounts').textContent,/逻辑 1 · 答案辅助 1/);
  t.api.persist();const old=JSON.parse(t.storage.get(key));delete old.state.hintTypes;delete old.state.gradeVersion;old.state.hints=3;const oldRestored=fixture(new Map([[key,JSON.stringify(old)]]));
  assert.equal(oldRestored.api.state.hintTypes.legacy,3);assert.equal(oldRestored.api.state.hints,3);assert.equal(oldRestored.api.state.gradeVersion,'clues-v1');assert.match(oldRestored.document.getElementById('hintTypeCounts').textContent,/旧版未分类 3/);
}
{
  const t=fixture(new Map(),{deferGeneration:true});assert.equal(t.api.state,undefined);assert.equal(t.jobs.length,1);t.api.cellButtons[0].fire('click');t.api.showHint();t.api.inputNumber(1);t.api.undo();t.api.pause();
  const related=t.document.getElementById('relatedSetting');related.checked=false;related.fire('change');assert.equal(t.api.settings.related,false);const auto=t.document.getElementById('autoNotesSetting');auto.checked=true;auto.fire('change');assert.equal(t.api.settings.autoNotes,false,'initial loading must safely reject auto-notes before a board exists');
  const original=t.jobs[0];t.document.fire('collection-menu-change',{detail:{open:true}});assert(original.cancelled);original.resolve(Engine.generate('easy','late'));assert.equal(t.api.state,undefined,'late generation result must not replace paused board');
  t.document.fire('collection-menu-change',{detail:{open:false}});assert.equal(t.jobs.length,2);assert.equal(t.jobs[1].payload.seed,original.payload.seed,'resuming a suspended task keeps its seed');
  t.jobs[1].resolve(Engine.generate(t.jobs[1].payload.difficulty,t.jobs[1].payload.seed));assert(Engine.validatePuzzle(t.api.state.puzzle,t.api.state.solution));assert.equal(t.api.state.gradeVersion,'logic-v1');
  const stableId=t.api.state.id;
  t.api.startGame('new');const preparing=t.jobs.at(-1);
  t.document.querySelectorAll('[data-difficulty]')[2].fire('click');assert(preparing.cancelled);
  preparing.resolve(Engine.generate('hard','late-confirmation'));assert.equal(t.api.state.id,stableId);
  t.document.getElementById('cancelNewGameButton').fire('click');
  const continued=t.jobs.at(-1);assert.notEqual(continued,preparing);assert.equal(continued.payload.seed,preparing.payload.seed);
  t.api.startGame('new');const hiddenTask=t.jobs.at(-1);t.document.hidden=true;t.document.fire('visibilitychange');assert(hiddenTask.cancelled);t.tick(2000);hiddenTask.resolve(Engine.generate('hard','hidden-late'));assert.equal(t.api.state.id,stableId);
  t.document.hidden=false;t.document.fire('visibilitychange');const visibleTask=t.jobs.at(-1);visibleTask.resolve(Engine.generate(visibleTask.payload.difficulty,visibleTask.payload.seed));assert.notEqual(t.api.state.id,stableId);
  t.api.startGame('new');const replaced=t.jobs.at(-1);t.api.startGame('new');assert(replaced.cancelled);replaced.resolve(Engine.generate('hard','old-late'));const latest=t.jobs.at(-1);latest.resolve(Engine.generate(latest.payload.difficulty,latest.payload.seed));const latestId=t.api.state.id;assert(!latestId.endsWith('old-late'));
  t.api.startGame('new');const leaving=t.jobs.at(-1);t.window.fire('pagehide');assert(leaving.cancelled);leaving.resolve(Engine.generate('hard','pagehide-late'));assert.equal(t.api.state.id,latestId);t.window.fire('pageshow');assert.notEqual(t.jobs.at(-1),leaving);const resumed=t.jobs.at(-1);resumed.resolve(Engine.generate(resumed.payload.difficulty,resumed.payload.seed));
}
{
  const statsKey='ai-collection.sudoku.stats.v1',buckets=()=>Object.fromEntries(['easy','medium','hard'].map(d=>[d,{completed:d==='easy'?2:0,bestMs:d==='easy'?90000:null}]));
  const legacy={completed:2,byDifficulty:buckets(),recent:[{id:'old-record',difficulty:'easy',elapsed:90000,hints:0,date:Date.now()}]};
  const t=fixture(new Map([[statsKey,JSON.stringify(legacy)]]));assert.equal(t.api.stats.version,2);assert.equal(t.api.stats.completed,2);assert.equal(t.api.stats.legacyByDifficulty.easy.completed,2);assert.equal(t.api.stats.legacyByDifficulty.easy.bestMs,90000);assert.equal(t.api.stats.byDifficulty.easy.completed,0);assert.equal(t.api.stats.byDifficulty.easy.bestMs,null,'old density best must not enter logic-grade leaderboard');
  t.tick(4000);t.api.commit(()=>{t.api.state.values=t.api.state.solution.slice();t.api.state.notes=Array.from({length:81},()=>[]);});assert.equal(t.api.stats.completed,3);assert.equal(t.api.stats.byDifficulty.easy.completed,1);assert.equal(t.api.stats.byDifficulty.easy.bestMs,4000);assert.equal(t.api.stats.legacyByDifficulty.easy.completed,2);
  const reloaded=fixture(new Map(t.storage));assert.equal(reloaded.api.stats.byDifficulty.easy.completed,1);assert.equal(reloaded.api.stats.legacyByDifficulty.easy.completed,2);assert.equal(reloaded.api.stats.recent.find(r=>r.id==='old-record').gradeVersion,'clues-v1');
  const oldGame=JSON.parse(t.storage.get(key));delete oldGame.state.gradeVersion;delete oldGame.state.rating;oldGame.state.id='legacy-in-progress';oldGame.state.values=oldGame.state.puzzle.slice();oldGame.state.completed=false;oldGame.state.counted=false;oldGame.state.history=[];oldGame.state.future=[];oldGame.state.difficulty='hard';
  const oldProgress=fixture(new Map([[key,JSON.stringify(oldGame)],[statsKey,t.storage.get(statsKey)]]));assert.equal(oldProgress.api.state.gradeVersion,'clues-v1');assert.equal(oldProgress.api.state.difficulty,'hard');assert.match(oldProgress.document.getElementById('puzzleRating').textContent,/旧题重新分析/);assert.match(oldProgress.document.getElementById('bestTimeLabel').textContent,/旧线索/);
  oldProgress.api.commit(()=>{oldProgress.api.state.values=oldProgress.api.state.solution.slice();oldProgress.api.state.notes=Array.from({length:81},()=>[]);});assert.equal(oldProgress.api.stats.legacyByDifficulty.hard.completed,1);assert.equal(oldProgress.api.stats.byDifficulty.hard.completed,0);
  oldProgress.document.getElementById('recordsButton').fire('click');assert.match(oldProgress.document.getElementById('recordsSummary').textContent,/逻辑评级/);assert.match(oldProgress.document.getElementById('recordsSummary').textContent,/旧线索档位/);
  const forged=JSON.parse(t.storage.get(key));forged.state.difficulty='hard';forged.state.rating={difficulty:'hard',label:'fake'};const rejected=fixture(new Map([[key,JSON.stringify(forged)]]));assert.equal(rejected.api.state.difficulty,Engine.analyzeLogic(rejected.api.state.puzzle).difficulty);assert.match(rejected.document.getElementById('gameMessage').textContent,/完整性/);
}
console.log('Sudoku teaching/worker UI passed: proof colors, candidate preview, hint categories/legacy counts, cancellation/stale replies, resume seeds, full lifecycle, separate legacy vs logical leaderboards and recomputed saved grading.');
console.log('Sudoku UI regressions passed: dialog freezes timer, peer notes sync on fill, hint technique passthrough, n-key control scope, difficulty persistence.');
console.log('Sudoku UI integration passed: locked givens, multi-undo/redo, manual notes, erase, candidates, hint preview/apply, pause, visibility timer, validated restore/history, keyboard, completion counted once, tampered save rejection.');
