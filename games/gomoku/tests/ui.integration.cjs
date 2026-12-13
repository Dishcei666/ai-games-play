const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { isEndgame } = require('../ai.js');
const GomokuEngine = require('../engine.js');
const GomokuSearch = require('../ai-client.js');

// A small DOM fixture exercises the application wiring without an installed browser.
// Pixel layout and screen-reader behavior still need real browser inspection.
class Element {
  constructor(tagName, owner) {
    this.tagName = tagName.toUpperCase(); this.owner = owner; this.children = [];
    this.dataset = {}; this.attributes = {}; this.listeners = {}; this.className = '';
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.value = ''; this.textContent = ''; this.disabled = false; this.open = false;
    this.classList = {
      add: (...names) => { this.className = [...new Set([...this.className.split(/\s+/), ...names])].filter(Boolean).join(' '); },
      remove: name => { this.className = this.className.split(/\s+/).filter(item => item !== name).join(' '); },
      toggle: (name, force) => { const on = force === undefined ? !this.className.split(/\s+/).includes(name) : force; on ? this.classList.add(name) : this.classList.remove(name); return on; }
    };
  }
  appendChild(child) { this.children.push(child); child.parentElement = this; return child; }
  get firstElementChild() { return this.children[0]; }
  set innerHTML(value) { this._html = value; this.children = []; if (/^<span class="stone">/.test(value)) { const child = new Element('span', this.owner); child.className = 'stone'; this.appendChild(child); } }
  get innerHTML() { return this._html || ''; }
  setAttribute(name, value) { this.attributes[name] = String(value); if (name === 'class') this.className = String(value); if (name === 'id') this.owner.ids[value] = this; }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  fire(name, extra = {}) { for (const listener of this.listeners[name] || []) listener({ target: this, preventDefault() {}, ...extra }); }
  matches(selector) { return selector.split(',').some(part => part.toLowerCase() === this.tagName.toLowerCase()); }
  focus() { this.owner.activeElement = this; this.fire('focus'); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 500, bottom: 500 }; }
}

function fixture(seed = {}, aiMove = { r: 7, c: 7 }, features = {}) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const document = { ids: {}, listeners: {}, addEventListener(name,fn){(this.listeners[name] ||= []).push(fn);},fire(name,event={}){for(const fn of this.listeners[name]||[])fn(event);},createElement(tag) { return new Element(tag, this); }, createElementNS(ns, tag) { return this.createElement(tag); }, getElementById(id) { assert(this.ids[id], `missing app element: ${id}`); return this.ids[id]; }, querySelector(selector) { return selector === 'dialog[open]' ? Object.values(this.ids).find(el => el.tagName === 'DIALOG' && el.open) || null : this.meta; } };
  document.documentElement = new Element('html', document);
  const stack = [document.documentElement], voids = new Set(['META', 'LINK', 'BR', 'INPUT', 'HR']);
  for (const match of html.matchAll(/<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi)) {
    const [, closing, tag, attrs] = match;
    if (tag.toLowerCase() === 'html') continue;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const el = document.createElement(tag);
    for (const attr of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) { el.setAttribute(attr[1], attr[2]); if (attr[1] === 'value') el.value = attr[2]; }
    stack.at(-1).appendChild(el);
    if (el.tagName === 'META' && el.getAttribute('name') === 'theme-color') document.meta = el;
    if (el.tagName === 'OPTION') { const select = stack.at(-1); if (!select.value || /\bselected\b/.test(attrs)) select.value = el.value; }
    if (!voids.has(el.tagName)) stack.push(el);
  }
  const storage = new Map(Object.entries(seed)), timers = [], window = {listeners:{},addEventListener(name,fn){(this.listeners[name] ||= []).push(fn);},fire(name,event={}){for(const fn of this.listeners[name]||[])fn(event);}};
  const context = vm.createContext({ document, window, console, GomokuEngine,GomokuSearch,...features,localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) }, setInterval: () => 0, clearInterval() {}, setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, NovaEngine: { createEngine: () => ({ clear() {}, search: async () => ({ move: { ...aiMove }, source: 'SEARCH', message: 'fixture', nodes: 0, cacheHits: 0, cutoffs: 0, depth: 1, targetDepth: 1, elapsed: 1 }) }), isEndgame } });
  let source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  source = source.replace(/\}\)\(\);\s*$/, 'globalThis.appFixture = { state, settings, applySettings, handleCell, undo, resetGame, toggleTheme, toggleSound, render, isEndgame, keyboard, hint, checkPlayerDeadline, persistGame, setPaused, get manualPaused(){return manualPaused;}, get cells(){return cells;} };\n})();');
  vm.runInContext(source, context, { filename: 'app.js' });
  return { document, window,api: context.appFixture, storage, flush: () => { const pending = timers.splice(0); pending.forEach(fn => fn()); } };
}

function confirmIfShown(document) {
  if (document.getElementById("newGameDialog").open) document.getElementById("confirmNewGameBtn").fire("click");
}

{
 const controls=fixture();controls.api.handleCell(7,7);
 controls.document.getElementById('difficulty-sharp').fire('click');
 assert.equal(controls.api.state.history.length,1);assert.equal(controls.api.settings.difficulty,'standard');
 assert.equal(controls.document.activeElement,controls.document.getElementById('cancelNewGameBtn'));
 controls.document.getElementById('newGameDialog').fire('cancel');
 assert.equal(controls.api.state.history.length,1);assert.equal(controls.api.settings.difficulty,'standard');
 controls.document.getElementById('difficulty-sharp').fire('click');confirmIfShown(controls.document);
 assert.equal(controls.api.settings.difficulty,'sharp');assert.equal(controls.api.state.history.length,0);
 assert.equal(controls.document.getElementById('difficulty-sharp').getAttribute('aria-pressed'),'true');
 controls.document.getElementById('modeSelect-local').fire('click');confirmIfShown(controls.document);
 assert.equal(controls.api.settings.mode,'local');assert.equal(controls.document.getElementById('difficulty-sharp').disabled,true);
 controls.api.handleCell(7,7);controls.document.getElementById('modeSelect-local').fire('click');assert.equal(controls.api.state.history.length,1);
}
const { document, api, storage } = fixture();
assert.equal(api.cells.length, 361);
assert.deepEqual(document.getElementById('boardSizeSelect').children.map(option=>option.value),['13','15','19']);
assert.equal(document.documentElement.dataset.theme, 'light');
assert.equal(document.getElementById('undoBtn').disabled, true);
document.getElementById('modeSelect').value = 'local'; api.applySettings();confirmIfShown(document);
assert.equal(document.getElementById('difficulty').disabled, true);
for (const size of [13, 15, 19]) {
  document.getElementById('boardSizeSelect').value = String(size); api.applySettings();confirmIfShown(document);
  assert.equal(api.cells.length, size * size);
  const grid = document.getElementById('board').children[0];
  assert.equal(grid.children.filter(el => el.tagName === 'CIRCLE').length, size === 19 ? 9 : 5);
  const center = Math.floor(size / 2), start = api.cells[center * size + center];
  start.fire('keydown', { key: 'ArrowRight' });
  assert.equal(document.activeElement, api.cells[center * size + center + 1]);
  assert.equal(api.cells.filter(el => el.tabIndex === 0).length, 1);
}
api.handleCell(0, 0); api.handleCell(1, 0);
assert.equal(api.state.history.length, 2); api.undo();
assert.equal(api.state.history.length, 1);
assert.equal(api.state.grid[1][0], 0);
api.resetGame(false);
for (let c = 0; c < 4; c++) { api.handleCell(0, c); api.handleCell(2, c); }
api.handleCell(0, 4);
assert.equal(api.state.gameOver, true);
assert.equal(document.getElementById('statusText').textContent, '黑子 获胜');
assert.deepEqual(JSON.parse(storage.get('yijing-gomoku-stats-v2')), { wins: 0, losses: 0, draws: 0 });
api.undo(); assert.equal(api.state.gameOver, false); assert.equal(api.state.history.length, 8);
api.toggleTheme(); assert.equal(document.documentElement.dataset.theme, 'dark');
api.toggleSound(); assert.equal(document.getElementById('soundBtn').getAttribute('aria-pressed'), 'false');
document.getElementById('rulesBtn').fire('click'); assert.equal(document.getElementById('rulesDialog').open, true);
document.getElementById('closeRulesBtn').fire('click'); assert.equal(document.getElementById('rulesDialog').open, false);
assert.deepEqual(JSON.parse(storage.get('ai-games-gomoku-preferences-v1')), { mode: 'local', playerSide: 'black', difficulty: 'standard', boardSize: 19, rule: 'freestyle', sound: false, theme: 'dark' });
console.log('Gomoku UI integration passed: DOM wiring, 3 sizes, stars, keyboard, moves, undo, local win, preferences, rules dialog.');
{
  const progress=fixture();
  progress.api.state.searchInfo={searchStage:'vcf',attackDepth:6,depth:0,targetDepth:10,nodes:321,cacheHits:7,cutoffs:0,elapsed:1400,certificateStatus:'none'};
  progress.api.render();
  assert.equal(progress.document.getElementById('boardThinkingText').textContent,'AI Thinking...');
  assert.match(progress.document.getElementById('searchStats').textContent,/普通搜索完成 0 \/ 10 层/);
  assert.match(progress.document.getElementById('searchStats').textContent,/无已验证根证书/);
  progress.api.state.searchInfo={...progress.api.state.searchInfo,forcedLine:{move:{r:7,c:7}},tacticalDepth:6};
  progress.api.render();
  assert.match(progress.document.getElementById('searchStats').textContent,/根证书验真通过/);
}

(async () => {
  // [低1] 人机模式下棋盘上只有 Nova 的开局着时，悔棋不可用，也不能无限重掷 AI 首着。
  const undoLock = fixture();
  undoLock.document.getElementById('sideSelect').value = 'white';
  undoLock.api.applySettings();confirmIfShown(undoLock.document);
  undoLock.api.state.thinking = false; // fixture 引擎的定时器从不触发
  undoLock.api.state.history.push({ r: 7, c: 7, piece: 1, no: 1 }); // 仅 Nova 的开局着
  undoLock.api.render();
  assert.equal(undoLock.document.getElementById('undoBtn').disabled, true);
  undoLock.api.undo();
  assert.equal(undoLock.api.state.history.length, 1);
  undoLock.api.state.history.push({ r: 7, c: 8, piece: 2, no: 2 }); // 玩家落下第一手
  undoLock.api.render();
  assert.equal(undoLock.document.getElementById('undoBtn').disabled, false);

  // [低2] 侧栏残局阈值必须与引擎导出的 max(12, size) 完全一致。
  const endgameApp = fixture();
  const fillTo = (app, size, empties) => { app.api.state.grid.forEach(row => row.fill(0)); let placed = size * size - empties; for (let r = 0; placed > 0 && r < size; r++) for (let c = 0; placed > 0 && c < size; c++) { app.api.state.grid[r][c] = 1; placed--; } };
  for (const size of [13, 15, 19]) {
    endgameApp.document.getElementById('boardSizeSelect').value = String(size);
    endgameApp.api.applySettings();confirmIfShown(endgameApp.document);
    for (const empties of [Math.max(12, size) + 2, Math.max(12, size) + 1, Math.max(12, size), Math.max(12, size) - 1]) {
      fillTo(endgameApp, size, empties);
      assert.equal(endgameApp.api.isEndgame(), isEndgame(empties, size), `${size}x${size} with ${empties} empties`);
    }
  }
  endgameApp.document.getElementById('boardSizeSelect').value = '15';
  endgameApp.api.applySettings();confirmIfShown(endgameApp.document);
  fillTo(endgameApp, 15, 18); // 旧的 1.4× 公式（21）会误判为残局，引擎公式不会
  assert.equal(endgameApp.api.isEndgame(), false);
  fillTo(endgameApp, 15, 12);
  assert.equal(endgameApp.api.isEndgame(), true);

  // [低3] 偏好在启动时回填下拉框，无效值回退默认。
  const restored = fixture({ 'ai-games-gomoku-preferences-v1': JSON.stringify({ mode: 'local', playerSide: 'white', difficulty: 'sharp', boardSize: 13, sound: false, theme: 'dark' }) });
  assert.equal(restored.document.getElementById('modeSelect').value, 'local');
  assert.equal(restored.document.getElementById('sideSelect').value, 'white');
  assert.equal(restored.document.getElementById('difficulty').value, 'sharp');
  assert.equal(restored.document.getElementById('boardSizeSelect').value, '13');
  assert.equal(restored.api.cells.length, 13 * 13);
  assert.equal(restored.api.settings.sound, false);
  assert.equal(restored.document.documentElement.dataset.theme, 'dark');
  assert.equal(restored.document.getElementById('sideSelect').disabled, true);
  assert.equal(restored.document.getElementById('difficulty').disabled, true);
  const fallback = fixture({ 'ai-games-gomoku-preferences-v1': JSON.stringify({ mode: 'chaos', playerSide: 'green', difficulty: 'nightmare', boardSize: 11, sound: 'loud', theme: 'neon' }) });
  assert.deepEqual({ ...fallback.api.settings }, { mode: 'ai', playerSide: 'black', difficulty: 'standard', boardSize: 19, rule: 'freestyle', sound: true, theme: 'light' });
  assert.equal(fallback.api.cells.length, 361);
  const retiredPreferences=fixture({'ai-games-gomoku-preferences-v1':JSON.stringify({boardSize:9,mode:'local',theme:'dark'})});
  assert.equal(retiredPreferences.api.cells.length,225);assert.equal(retiredPreferences.api.settings.mode,'local');assert.equal(retiredPreferences.api.settings.theme,'dark');
  retiredPreferences.document.getElementById('boardSizeSelect').value='9';retiredPreferences.api.applySettings();confirmIfShown(retiredPreferences.document);
  assert.equal(retiredPreferences.api.cells.length,225);assert.equal(retiredPreferences.document.getElementById('boardSizeSelect').value,'15');
  // A remembered AI difficulty must not disable local two-player undo.
  restored.api.handleCell(0,0);restored.api.handleCell(1,0);assert.equal(restored.document.getElementById('undoBtn').disabled,false);
  restored.api.undo();assert.equal(restored.api.state.history.length,1);
  const invalidStats = fixture({ 'yijing-gomoku-stats-v2': JSON.stringify({ wins: '5', losses: -2, draws: 3, extra: 'ignored' }) });
  assert.equal(invalidStats.document.getElementById('wins').textContent, 0);
  assert.equal(invalidStats.document.getElementById('losses').textContent, 0);
  assert.equal(invalidStats.document.getElementById('draws').textContent, 3);

  // [低4] Home/End 在行内跳转并保持 roving tabindex；焦点跟随最新一手。
  const keysApp = fixture();
  keysApp.api.cells[3 * 19 + 7].focus();
  keysApp.api.cells[3 * 19 + 7].fire('keydown', { key: 'Home' });
  assert.equal(keysApp.document.activeElement, keysApp.api.cells[3 * 19]);
  keysApp.api.cells[3 * 19].fire('keydown', { key: 'End' });
  assert.equal(keysApp.document.activeElement, keysApp.api.cells[3 * 19 + 18]);
  assert.equal(keysApp.api.cells.filter(el => el.tabIndex === 0).length, 1);
  const sharedMenu=keysApp.document.createElement('dialog');sharedMenu.setAttribute('id','collectionMenu');sharedMenu.showModal();
  const beforeMenuShortcut=keysApp.api.state.gameId;
  keysApp.api.keyboard({key:'n',target:keysApp.api.cells[0]});
  assert.equal(keysApp.api.state.gameId,beforeMenuShortcut,'game shortcuts must not reset the board behind the shared menu');
  sharedMenu.close();keysApp.api.keyboard({key:'n',target:keysApp.api.cells[0]});
  assert.equal(keysApp.document.getElementById('newGameDialog').open,true);
  confirmIfShown(keysApp.document);
  assert.equal(keysApp.api.state.gameId,beforeMenuShortcut+2,'game shortcuts resume after closing the menu');
  keysApp.api.resetGame(false); // 新对局聚焦中心（尚无最后一手）
  assert.equal(keysApp.document.activeElement, keysApp.api.cells[9 * 19 + 9]);
  const aiFollow = fixture({}, { r: 5, c: 9 });
  aiFollow.document.getElementById('sideSelect').value = 'white';
  aiFollow.api.applySettings();confirmIfShown(aiFollow.document);
  aiFollow.flush();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(aiFollow.api.state.lastMove.r, 5); // vm 领域对象与宿主原型不同，逐字段断言
  assert.equal(aiFollow.api.state.lastMove.c, 9);
  assert.equal(aiFollow.document.activeElement, aiFollow.api.cells[5 * 19 + 9]);

  // A round always starts at 1 and comprises black and white's moves, regardless of the human side.
  const turnsApp = fixture();
  const turnEl = turnsApp.document.getElementById('turnCount');
  const setMoves = n => { turnsApp.api.state.history.splice(0, turnsApp.api.state.history.length, ...Array.from({ length: n }, (_, i) => ({ r: Math.floor(i / 15), c: i % 15, piece: (i % 2) + 1, no: i + 1 }))); turnsApp.api.render(); };
  for (let n = 0; n <= 4; n++) { setMoves(n); assert.equal(turnEl.textContent, Math.floor(n / 2) + 1, `black player with ${n} moves`); }
  turnsApp.document.getElementById('sideSelect').value = 'white';
  turnsApp.api.applySettings();confirmIfShown(turnsApp.document);
  for (let n = 0; n <= 4; n++) { setMoves(n); assert.equal(turnEl.textContent, Math.ceil((n + 1) / 2), `white player with ${n} moves`); }
  turnsApp.document.getElementById('modeSelect').value = 'local';
  turnsApp.api.applySettings();confirmIfShown(turnsApp.document);
  for (let n = 0; n <= 4; n++) { setMoves(n); assert.equal(turnEl.textContent, Math.floor(n / 2) + 1, `local mode with ${n} moves`); }
  console.log('Gomoku UI regression passed: undo lockout, engine endgame threshold, preference restore with fallbacks, malformed statistics rejection, Home/End focus, focus follows Nova, rounds start at 1 for both sides.');

  const gameKey='ai-collection.gomoku.game.v1';
  const retiredGame=GomokuEngine.play(GomokuEngine.createGame(9,'renju'),4,4);
  const oldStats=JSON.stringify({wins:7,losses:3,draws:1});
  const migrated=fixture({[gameKey]:GomokuEngine.serializeState(retiredGame,{mode:'local',difficulty:'sharp'}),'yijing-gomoku-stats-v2':oldStats});
  assert.equal(migrated.api.cells.length,225);assert.equal(migrated.api.state.history.length,0);assert.equal(migrated.api.state.rule,'renju');
  assert.equal(migrated.api.settings.mode,'local');assert.equal(migrated.api.settings.difficulty,'sharp');
  assert.match(migrated.document.getElementById('toast').textContent,/9 × 9 棋盘已移除/);assert.equal(migrated.storage.get('yijing-gomoku-stats-v2'),oldStats);
  assert.equal(JSON.parse(migrated.storage.get(gameKey)).size,15);assert.equal(JSON.parse(migrated.storage.get('ai-games-gomoku-preferences-v1')).boardSize,15);
  const migratedReload=fixture(Object.fromEntries(migrated.storage));assert.equal(migratedReload.api.cells.length,225);assert.doesNotMatch(migratedReload.document.getElementById('toast').textContent,/9 × 9/);
  const savedApp=fixture();savedApp.document.getElementById('modeSelect').value='local';savedApp.document.getElementById('boardSizeSelect').value='13';savedApp.api.applySettings();confirmIfShown(savedApp.document);
  savedApp.api.state.elapsed=64;savedApp.api.handleCell(3,4);savedApp.api.handleCell(4,5);
  const continued=fixture(Object.fromEntries(savedApp.storage));
  assert.equal(continued.api.state.history.length,2);assert.equal(continued.api.state.grid[3][4],1);assert.equal(continued.api.state.grid[4][5],2);
  assert.equal(continued.api.state.turn,1);assert.equal(continued.api.state.elapsed,64);assert.equal(continued.api.cells.length,169);assert.equal(continued.api.settings.mode,'local');
  continued.api.undo();assert.equal(continued.api.state.history.length,1);assert.equal(JSON.parse(continued.storage.get(gameKey)).moves.length,1);
  const broken=JSON.parse(savedApp.storage.get(gameKey));broken.moves[1].piece=1;
  const recovered=fixture({[gameKey]:JSON.stringify(broken)});assert.equal(recovered.api.state.history.length,0);assert.equal(recovered.api.state.turn,1);

  const workers=[];
  class FakeWorker{constructor(url){assert.equal(url,'ai-worker.js');workers.push(this);}postMessage(message){this.request=message;}terminate(){this.terminated=true;}reply(r,c){this.onmessage({data:{id:this.request.id,result:{move:{r,c},source:'SEARCH',message:'worker test',nodes:12,cacheHits:1,cutoffs:0,depth:2,targetDepth:2,elapsed:5}}});}}
  const workerApp=fixture({},undefined,{Worker:FakeWorker});workerApp.api.handleCell(7,7);assert(workerApp.api.state.thinking);
  const midSearch=workerApp.storage.get(gameKey);workerApp.flush();for(let i=0;i<4;i++)await Promise.resolve();assert.equal(workers.length,1);
  const interrupted=workers[0];workerApp.document.getElementById('difficulty-casual').fire('click');
  assert.equal(workerApp.document.getElementById('newGameDialog').open,true);assert.equal(workerApp.api.settings.difficulty,'standard');assert(interrupted.terminated);assert.equal(workerApp.api.state.thinking,false);
  interrupted.reply(5,9);for(let i=0;i<4;i++)await Promise.resolve();assert.equal(workerApp.api.state.history.length,1,'confirmation ignores late AI result');
  workerApp.api.handleCell(5,8);assert.equal(workerApp.api.state.history.length,1,'paused board rejects input');
  workerApp.document.getElementById('cancelNewGameBtn').fire('click');workerApp.flush();for(let i=0;i<4;i++)await Promise.resolve();assert.equal(workers.length,2);
  workers[1].reply(5,9);for(let i=0;i<6;i++)await Promise.resolve();assert.equal(workerApp.api.state.history.length,2);assert.equal(workerApp.api.state.grid[5][9],2);
  workerApp.api.handleCell(7,8);workerApp.flush();for(let i=0;i<4;i++)await Promise.resolve();const undoWorker=workers.at(-1);assert(workerApp.api.state.thinking);
  workerApp.api.undo();assert(undoWorker.terminated);assert.equal(workerApp.api.state.history.length,2,'undo while thinking retracts human move');undoWorker.reply(5,10);for(let i=0;i<4;i++)await Promise.resolve();assert.equal(workerApp.api.state.history.length,2);
  const aiRestored=fixture({[gameKey]:midSearch},undefined,{Worker:FakeWorker});assert.equal(aiRestored.api.state.history.length,1);assert.equal(aiRestored.api.state.turn,2);assert(aiRestored.api.state.thinking,'restored AI turn starts a fresh search');
  aiRestored.document.hidden=true;aiRestored.document.fire('visibilitychange');aiRestored.flush();for(let i=0;i<4;i++)await Promise.resolve();assert.equal(aiRestored.api.state.thinking,false);assert.equal(aiRestored.api.state.history.length,1);
  aiRestored.document.hidden=false;aiRestored.document.fire('visibilitychange');aiRestored.flush();for(let i=0;i<4;i++)await Promise.resolve();const activeWorker=workers.at(-1);aiRestored.window.fire('pagehide');assert(activeWorker.terminated);activeWorker.reply(5,9);for(let i=0;i<4;i++)await Promise.resolve();assert.equal(aiRestored.api.state.history.length,1);

  let won=GomokuEngine.createGame(15);for(const [r,c] of [[0,0],[1,0],[0,1],[1,1],[0,2],[1,2],[0,3],[1,3],[0,4]])won=GomokuEngine.play(won,r,c);
  const wonStorage={[gameKey]:GomokuEngine.serializeState(won,{mode:'ai',elapsed:77}),'yijing-gomoku-stats-v2':JSON.stringify({wins:1,losses:0,draws:0})};
  const wonApp=fixture(wonStorage);assert.equal(wonApp.api.state.gameOver,true);assert.equal(wonApp.api.state.elapsed,77);assert.equal(wonApp.document.getElementById('wins').textContent,1,'restoring a win must not count again');
  wonApp.api.undo();assert.equal(wonApp.document.getElementById('wins').textContent,0);assert.equal(wonApp.api.state.history.length,8);wonApp.api.handleCell(0,4);assert.equal(wonApp.document.getElementById('wins').textContent,1);
  for(const playerSide of ['black','white']){
    const sharpWon=fixture({...wonStorage,[gameKey]:GomokuEngine.serializeState(won,{mode:'ai',difficulty:'sharp',playerSide})});
    const raw=sharpWon.storage.get(gameKey);assert.equal(sharpWon.document.getElementById('undoBtn').disabled,true);
    sharpWon.api.undo();sharpWon.window.fire('keydown',{key:'u',target:sharpWon.api.cells[0]});
    assert.equal(sharpWon.api.state.gameOver,true);assert.equal(sharpWon.api.state.history.length,9);assert.equal(sharpWon.storage.get(gameKey),raw);
    assert.equal(sharpWon.storage.get('yijing-gomoku-stats-v2'),wonStorage['yijing-gomoku-stats-v2']);
  }
  const beginner=fixture({[gameKey]:GomokuEngine.serializeState(GomokuEngine.replay(15,[{r:7,c:7,piece:1,no:1},{r:7,c:8,piece:2,no:2}]),{mode:'ai',difficulty:'casual'})});
  beginner.api.undo();assert.equal(beginner.api.state.history.length,0);
  const retiredWon=GomokuEngine.replay(9,won.history);
  const retiredResult=fixture({...wonStorage,[gameKey]:GomokuEngine.serializeState(retiredWon,{mode:'ai',difficulty:'sharp'})});
  assert.equal(retiredResult.api.cells.length,225);assert.equal(retiredResult.api.state.history.length,0);assert.equal(retiredResult.api.state.gameOver,false);
  assert.equal(retiredResult.storage.get('yijing-gomoku-stats-v2'),wonStorage['yijing-gomoku-stats-v2'],'Retiring a completed 9-board must not roll back or re-count its result');
  const forbidden=fixture();forbidden.document.getElementById('modeSelect').value='local';forbidden.document.getElementById('forbiddenToggle').checked=true;forbidden.api.applySettings();confirmIfShown(forbidden.document);
  const cross=[[7,6],[0,0],[7,8],[0,14],[6,7],[14,0],[8,7],[14,14]];
  for(const [r,c] of cross)forbidden.api.handleCell(r,c);
  forbidden.api.handleCell(7,7);assert.equal(forbidden.api.state.history.length,8);assert.equal(forbidden.api.state.turn,1);assert.match(forbidden.document.getElementById('toast').textContent,/三三/);
  forbidden.api.hint();assert(forbidden.api.state.hint);assert(GomokuEngine.isLegalMove(forbidden.api.state.grid,forbidden.api.state.hint.r,forbidden.api.state.hint.c,1,'renju'));
  forbidden.api.undo();assert.equal(forbidden.api.state.rule,'renju');const renjuRestored=fixture(Object.fromEntries(forbidden.storage));assert.equal(renjuRestored.api.state.rule,'renju');assert.equal(renjuRestored.document.getElementById('forbiddenToggle').checked,true);

  let currentTime=0;const timedWorkers=[];
  class ClockWorker extends FakeWorker{constructor(url){super(url);timedWorkers.push(this);}}
  const timed=fixture({'ai-games-gomoku-preferences-v1':JSON.stringify({difficulty:'sharp'})},undefined,{performance:{now:()=>currentTime},Worker:ClockWorker});
  assert.match(timed.document.getElementById('difficultyNote').textContent,/玩家每手最多 15 秒/);assert.match(timed.document.getElementById('difficultyNote').textContent,/AI 最多思考 15 秒/);
  assert.equal(timed.document.getElementById('playerClock').hidden,false);assert.equal(timed.api.state.playerTimeRemainingMs,15000);
  currentTime=1250;timed.api.checkPlayerDeadline();assert.equal(timed.api.state.playerTimeRemainingMs,13750);
  timed.api.hint();assert.equal(timed.api.state.playerTimeRemainingMs,13750,'hint never renews the player clock');
  timed.document.fire('collection-menu-change',{detail:{open:true}});currentTime+=90000;timed.document.fire('collection-menu-change',{detail:{open:false}});
  assert.equal(timed.api.state.playerTimeRemainingMs,13750,'pause preserves rather than resets the remaining time');
  timed.api.persistGame();const timedReload=fixture(Object.fromEntries(timed.storage),undefined,{performance:{now:()=>currentTime},Worker:ClockWorker});assert.equal(timedReload.api.state.playerTimeRemainingMs,13750,'reload preserves the saved remainder');
  timed.api.handleCell(7,7);timed.flush();for(let i=0;i<4;i++)await Promise.resolve();
  assert.equal(timed.document.getElementById('undoBtn').disabled,true);assert.match(timed.document.getElementById('undoBtn').title,/不允许悔棋/);
  const sharpWorker=timedWorkers.at(-1),sharpId=timed.api.state.gameId,sharpSave=timed.storage.get(gameKey);
  timed.api.undo();timed.document.getElementById('undoBtn').fire('click');timed.window.fire('keydown',{key:'u',target:timed.api.cells[0]});
  assert.equal(timed.api.state.history.length,1);assert.equal(timed.api.state.gameId,sharpId);assert.equal(sharpWorker.terminated,undefined);assert.equal(timed.api.state.thinking,true);assert.equal(timed.storage.get(gameKey),sharpSave);
  assert.equal(timed.api.state.turn,2);currentTime+=50000;timed.api.checkPlayerDeadline();assert.equal(timed.api.state.playerTimeRemainingMs,15000,'AI thinking never consumes the player budget');
  timedWorkers.at(-1).reply(6,6);for(let i=0;i<6;i++)await Promise.resolve();assert.equal(timed.api.state.turn,1);assert.equal(timed.api.state.playerTimeRemainingMs,15000);
  currentTime+=15001;assert.equal(timed.api.checkPlayerDeadline(),true);
  assert.equal(timed.api.state.gameOver,false);assert.equal(timed.api.state.playerTimeouts,1);assert.equal(timed.api.state.playerTimeRemainingMs,15000);assert.equal(timed.api.state.turn,1);assert.equal(timed.api.state.history.length,2);
  assert.equal(timed.document.getElementById('losses').textContent,0,'First expiry only warns, never records a loss');
  assert.equal(timed.document.getElementById('playerTimeoutWarning').hidden,false);assert.match(timed.document.getElementById('statusText').textContent,/首次超时/);
  timed.api.persistGame();const warnedReload=fixture(Object.fromEntries(timed.storage),undefined,{performance:{now:()=>currentTime},Worker:ClockWorker});
  assert.equal(warnedReload.api.state.playerTimeouts,1);assert.equal(warnedReload.api.state.playerTimeRemainingMs,15000);assert.equal(warnedReload.document.getElementById('playerTimeoutWarning').hidden,false);
  const warnedSave=timed.storage.get(gameKey);timed.api.undo();assert.equal(timed.api.state.history.length,2);assert.equal(timed.api.state.playerTimeouts,1);assert.equal(timed.api.state.playerTimeRemainingMs,15000);assert.equal(timed.storage.get(gameKey),warnedSave);
  warnedReload.api.handleCell(7,8);warnedReload.flush();for(let i=0;i<4;i++)await Promise.resolve();timedWorkers.at(-1).reply(6,7);for(let i=0;i<6;i++)await Promise.resolve();
  assert.equal(warnedReload.api.state.playerTimeouts,1,'Legal placement and the AI reply do not clear the warning');assert.equal(warnedReload.api.state.playerTimeRemainingMs,15000);
  currentTime+=15001;assert.equal(timed.api.checkPlayerDeadline(),true);assert.equal(timed.api.state.endReason,'timeout');assert.equal(timed.api.state.playerTimeouts,2);assert.equal(timed.api.state.winner,2);assert.equal(timed.document.getElementById('losses').textContent,1);
  timed.api.handleCell(7,8);assert.equal(timed.api.state.history.length,2,'expired turn cannot place a late stone');
  const expiredReload=fixture(Object.fromEntries(timed.storage),undefined,{performance:{now:()=>currentTime}});assert.equal(expiredReload.api.state.endReason,'timeout');assert.equal(expiredReload.document.getElementById('losses').textContent,1,'timeout is not counted again after refresh');
  const legacyTimeout=JSON.parse(timed.storage.get(gameKey));delete legacyTimeout.playerClockVersion;delete legacyTimeout.playerTimeouts;
  const legacyUI=fixture({...Object.fromEntries(timed.storage),[gameKey]:JSON.stringify(legacyTimeout)},undefined,{performance:{now:()=>currentTime},Worker:ClockWorker});
  assert.equal(legacyUI.api.state.gameOver,true);assert.equal(legacyUI.api.state.playerClockVersion,1);assert.equal(legacyUI.api.state.playerTimeouts,1);assert.equal(legacyUI.document.getElementById('losses').textContent,1);assert.match(legacyUI.document.getElementById('statusText').textContent,/原规则超时/);
  legacyUI.api.undo();assert.equal(legacyUI.api.state.gameOver,true);assert.equal(legacyUI.api.state.playerClockVersion,1);assert.equal(legacyUI.api.state.playerTimeouts,1);assert.equal(legacyUI.document.getElementById('losses').textContent,1);
  const expiredSave=timed.storage.get(gameKey);timed.api.undo();assert.equal(timed.api.state.gameOver,true);assert.equal(timed.api.state.history.length,2);assert.equal(timed.api.state.playerTimeRemainingMs,0);assert.equal(timed.api.state.playerTimeouts,2);assert.equal(timed.document.getElementById('losses').textContent,1);assert.equal(timed.storage.get(gameKey),expiredSave);
  timed.api.resetGame();assert.equal(timed.api.state.playerTimeouts,0,'New game renews its one warning');assert.equal(timed.document.getElementById('playerTimeoutWarning').hidden,true);
  const untimed=fixture({},undefined,{performance:{now:()=>currentTime},Worker:ClockWorker});
  assert.equal(untimed.api.settings.difficulty,'standard');assert.equal(untimed.document.getElementById('playerClock').hidden,true);assert.match(untimed.document.getElementById('difficultyNote').textContent,/与极难采用相同 AI 策略/);
  currentTime+=60000;assert.equal(untimed.api.checkPlayerDeadline(),false);assert.equal(untimed.api.state.playerTimeouts,0);assert.equal(untimed.api.state.gameOver,false);
  const blockedOrder=[19,2,54,5,6,16,58,70,46,73,49,78,51,29,74,62,42,25,75,23,72,27,20,34,12,60,43,55,53,63,80,67,7,28,31,26,30,66,79,61,45,59,9,47,44,22,41,0,8,48,18,21,65,11,13,50,10,35,38,68,64,36,71,52,24,14,37,15,33,76,77,56,39,17,69,57,1,32,4,3];
  const blockedGame=GomokuEngine.replay(9,blockedOrder.map((point,index)=>({r:Math.floor(point/9),c:point%9,piece:index%2+1,no:index+1})),'renju');
  const blockedUI=fixture({[gameKey]:GomokuEngine.serializeState(blockedGame,{mode:'local'})});
  assert.equal(blockedUI.api.cells.length,225);assert.equal(blockedUI.api.state.history.length,0);assert.equal(blockedUI.api.state.rule,'renju');assert.equal(blockedUI.api.state.turn,1);
  assert.equal(GomokuEngine.deserializeState(blockedUI.storage.get(gameKey)).game.size,15);
  console.log('Gomoku forbidden/timer UI passed: illegal click and hint, saved rule, real elapsed deadline, pause/reload remainder, AI time exclusion, timeout result, no duplicate record and sharp undo rejection.');
  let pauseTime=0;const pauseApp=fixture({},undefined,{performance:{now:()=>pauseTime}}),pauseDoc=pauseApp.document;
  pauseDoc.getElementById('difficulty').value='sharp';pauseApp.api.applySettings();confirmIfShown(pauseApp.document);pauseApp.api.hint();assert(pauseApp.api.state.hint);
  pauseTime=4250;pauseDoc.getElementById('pauseBtn').fire('click');assert(pauseApp.api.manualPaused);assert.equal(pauseApp.api.state.playerTimeRemainingMs,10750);assert.equal(pauseApp.api.state.hint,null);assert(pauseDoc.getElementById('board').inert);assert.equal(pauseDoc.activeElement,pauseDoc.getElementById('resumeBtn'));assert(pauseDoc.getElementById('hintBtn').disabled);
  pauseTime+=60000;pauseApp.api.handleCell(6,6);pauseApp.api.hint();pauseApp.api.persistGame();assert.equal(pauseApp.api.state.history.length,0);assert.equal(pauseApp.api.state.playerTimeRemainingMs,10750);assert.equal(pauseApp.api.state.playerTimeouts,0);
  pauseDoc.fire('collection-menu-change',{detail:{open:true}});pauseDoc.fire('collection-menu-change',{detail:{open:false}});pauseDoc.getElementById('rulesBtn').fire('click');pauseDoc.getElementById('closeRulesBtn').fire('click');assert(pauseApp.api.manualPaused);assert.equal(pauseDoc.getElementById('pauseCover').hidden,false);
  const pauseRestored=fixture({[gameKey]:pauseApp.storage.get(gameKey)},undefined,{performance:{now:()=>pauseTime}});assert(pauseRestored.api.manualPaused);assert.equal(pauseRestored.api.state.playerTimeRemainingMs,10750);assert.equal(pauseRestored.document.getElementById('boardThinking').hidden,true);
  pauseRestored.api.keyboard({key:'p',target:pauseRestored.document.getElementById('resumeBtn'),preventDefault(){}});assert.equal(pauseRestored.api.manualPaused,false);assert.equal(pauseRestored.document.getElementById('board').inert,false);pauseTime+=1000;pauseRestored.api.persistGame();assert.equal(pauseRestored.api.state.playerTimeRemainingMs,9750);
  pauseRestored.api.setPaused(true);pauseRestored.api.resetGame();assert.equal(pauseRestored.api.manualPaused,false);assert.equal(pauseRestored.api.state.playerTimeRemainingMs,15000);assert.equal(pauseRestored.document.getElementById('pauseCover').hidden,true);
  console.log('Gomoku manual pause passed: exact remaining time, cleared hint, input lock, focus, menu/rules isolation, refresh, P resume, countdown continuity and new-game reset.');
  console.log('Gomoku persistence/lifecycle passed: strict replay restore, mode/size/time, corrupt-save recovery, AI recalculation, active worker cancellation, stale replies, menu input lock, hidden/pagehide suspension, thinking undo and completed-game statistics.');
})().catch(error => { console.error(error); process.exitCode = 1; });
