const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');

class Element {
  constructor(tag, owner) {
    this.tagName = tag.toUpperCase(); this.owner = owner; this.children = []; this.attributes = {}; this.dataset = {}; this.listeners = {}; this.className = ''; this.style = { setProperty(k, v) { this[k] = v; } }; this.value = ''; this.hidden = false; this.disabled = false; this._text = '';
    this.classList = { contains: c => this.className.split(/\s+/).includes(c), add: (...cs) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...cs])].join(' '); }, remove: (...cs) => { this.className = this.className.split(/\s+/).filter(c => !cs.includes(c)).join(' '); }, toggle: (c, force) => { const on = force === undefined ? !this.classList.contains(c) : force; on ? this.classList.add(c) : this.classList.remove(c); return on; } };
  }
  set id(v) { this.setAttribute('id', v); } get id() { return this.attributes.id || ''; }
  set textContent(v) { this.clear(); this._text = String(v); } get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(html) { this.clear(); parseHTML(String(html), this, this.owner); } get innerHTML() { return this.textContent; }
  clear() { for (const c of this.children) for (const d of [c, ...c.descendants()]) if (d.id && this.owner.ids[d.id] === d) delete this.owner.ids[d.id]; this.children = []; this._text = ''; }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.owner.ids[v] = this; if (k === 'class') this.className = String(v); if (k === 'value') this.value = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  append(...items) { for (let el of items) { if (typeof el !== 'object') { const t = new Element('span', this.owner); t.textContent = el; el = t; } el.parentElement = this; this.children.push(el); } }
  appendChild(el) { this.append(el); return el; }
  after(el) { const a = this.parentElement.children; el.parentElement = this.parentElement; a.splice(a.indexOf(this) + 1, 0, el); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c => c !== this); }
  replaceChildren(...items) { this.clear(); this.append(...items); }
  descendants() { return this.children.flatMap(c => [c, ...c.descendants()]); }
  matches(selector) { if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim())); if (selector.startsWith('.')) return this.classList.contains(selector.slice(1)); if (selector.startsWith('#')) return this.id === selector.slice(1); const a = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/); return a ? Object.hasOwn(this.attributes, a[1]) && (a[2] === undefined || this.attributes[a[1]] === a[2]) : selector.toUpperCase() === this.tagName; }
  querySelectorAll(s) { return this.descendants().filter(e => e.matches(s)); } querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
  dispatchEvent(event) { this.fire(event.type, event); }
  fire(type, extra = {}) { const e = { type, target: this, preventDefault() {}, ...extra }; if (this['on' + type]) this['on' + type](e); for (const fn of this.listeners[type] || []) fn(e); }
  click() { this.fire('click'); } showModal() { this.open = true; } close() { this.open = false; this.fire('close'); } focus() { this.owner.activeElement = this; }
}
function parseHTML(html, host, document) {
  const stack = [host], voids = new Set(['META', 'LINK', 'INPUT', 'BR', 'HR', 'LINE', 'PATH', 'RECT']);
  for (const [, closing, tag, attrs] of html.matchAll(/<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi)) {
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const el = new Element(tag, document); for (const [, key, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) el.setAttribute(key, value); if (/\shidden(?:\s|$)/.test(attrs)) el.hidden = true;
    stack.at(-1).append(el); if (!voids.has(el.tagName) && !attrs.trimEnd().endsWith('/')) stack.push(el);
  }
}
function fixture(storage = new Map(), Worker) {
  let now = 100000, nextTimer = 1; const timers = new Map(), intervals = [], windowListeners = {};
  class TestDate extends Date { static now() { return now; } }
  const document = { ids: {}, hidden: false, listeners: {}, createElement(tag) { return new Element(tag, this); }, getElementById(id) { return this.ids[id] || null; }, querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }, addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }, fire(type, extra = {}) { for (const fn of this.listeners[type] || []) fn({ type, ...extra }); } };
  document.documentElement = new Element('html', document); parseHTML(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), document.documentElement, document); document.body = document.documentElement.querySelector('body');
  const context = { document, console, Date: TestDate, Math, JSON, Event: class { constructor(type) { this.type = type; } }, localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) }, setTimeout: (fn, delay) => { const id = nextTimer++; timers.set(id, { fn, at: now + delay }); return id; }, clearTimeout: id => timers.delete(id), setInterval: fn => { intervals.push(fn); return intervals.length; }, addEventListener(type, fn) { (windowListeners[type] ||= []).push(fn); } };
  context.Worker = Worker;
  context.window = context; vm.createContext(context);
  for (const file of ['config', 'board-spec', 'game-state', 'rules', 'ai', 'ai-client', 'storage', 'replay', 'renderer']) vm.runInContext(fs.readFileSync(path.join(root, 'js', file + '.js'), 'utf8'), context, { filename: file + '.js' });
  const source = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8').replace(/\}\)\(\);\s*$/, 'window.testApp={get state(){return state},start,play,undo,cellClick,render,openModal,closeModal,review,importReport};})();');
  vm.runInContext(source, context, { filename: 'app.js' });
  return { api: context.testApp, ctx: context, document, storage, el: id => document.getElementById(id), advanceWithoutTick(ms) { now += ms; }, tick(ms) { now += ms; for(let round=0;round<100;round++){const due=[...timers].filter(([,t])=>t.at<=now);if(!due.length)break;for(const[id,t]of due){timers.delete(id);t.fn();}} intervals.forEach(fn => fn()); }, fireWindow(type) { for (const fn of windowListeners[type] || []) fn({ type }); } };
}
let passed = 0; function test(name, fn) { fn(); console.log('✓ ' + name); passed++; }
const KEY = 'junqi-ai-save-v3';

test('切换模式先确认，取消保持当前棋局和时钟，确认才重开', () => {
  const f = fixture(), initial = f.api.state.seed; f.tick(1000); const mode = f.el('modeSelect'); mode.value = '明棋'; mode.fire('change');
  assert(f.el('newGameDialog').open); assert.equal(mode.value, '暗棋'); assert.equal(f.document.activeElement, f.el('cancelNewGameBtn'));
  f.tick(5000); assert.equal(f.el('timerText').textContent, '02:59'); f.el('newGameDialog').fire('cancel');
  assert(!f.el('newGameDialog').open); assert.equal(f.api.state.seed, initial); assert.equal(f.api.state.mode, '暗棋');
  f.tick(1000); assert.equal(f.el('timerText').textContent, '02:58');
  mode.value = '明棋'; mode.fire('change'); f.el('confirmNewGameBtn').click();
  assert.equal(f.api.state.mode, '明棋'); assert.notEqual(f.api.state.seed, initial); assert.equal(f.api.state.history.length, 0); assert.equal(f.api.state.moveCount, 0); assert.equal(f.api.state.logs.length, 1);
  f.api.review(); mode.value = '翻翻棋'; mode.fire('change'); f.el('confirmNewGameBtn').click(); assert.equal(f.api.state.mode, '翻翻棋'); assert.equal(f.el('reviewControls').hidden, true); assert(f.api.state.pieces.every(p => !p.revealed));
});

test('双人暗棋首手无需交接，交接不能关闭，确认后仅展示新查看方', () => {
  const f = fixture(); f.el('opponentSelect').value = 'local'; f.el('modeSelect').value = '暗棋'; f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  assert.equal(f.api.state.viewerSide, 'red'); assert(f.el('modal').classList.contains('hidden'));
  f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move')); assert.equal(f.api.state.turn, 'blue'); assert(!f.el('modal').classList.contains('hidden')); assert(f.document.body.classList.contains('handoff-hidden'));
  f.api.closeModal(); assert(!f.el('modal').classList.contains('hidden')); f.el('passTurnBtn').click(); assert.equal(f.api.state.viewerSide, 'blue'); assert(f.el('modal').classList.contains('hidden'));
  const boardText = f.el('board').textContent; assert(boardText.includes('陆战')); const hiddenCommander = f.api.state.pieces.find(p => p.side === 'red' && p.kind === 'commander');
  assert(f.ctx.JunqiRenderer.hiddenFor(f.api.state, hiddenCommander)); assert.equal(f.el('board').querySelectorAll('.cell').find(c => c.dataset.pos === hiddenCommander.position).getAttribute('aria-label'), hiddenCommander.position);
});

test('AI悔棋退回己方上一手，连续可用，双方配额不被快照恢复', () => {
  const f = fixture(); f.el('modeSelect').value = '明棋'; f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  for (let n = 0; n < 2; n++) { f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move')); f.tick(600); }
  assert.equal(f.api.state.history.length, 4); f.api.undo(); assert.equal(f.api.state.moveCount, 2); assert.equal(f.api.state.turn, 'red'); assert.equal(f.api.state.undoLeft.red, 2); f.api.undo(); assert.equal(f.api.state.moveCount, 0); assert.equal(f.api.state.undoLeft.red, 1);
  f.el('opponentSelect').value = 'local'; f.el('modeSelect').value = '暗棋'; f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move')); f.el('passTurnBtn').click(); f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'blue').find(m => m.action === 'move')); f.el('passTurnBtn').click(); f.api.undo(); assert.equal(f.api.state.undoLeft.red, 2); f.api.undo(); assert.equal(f.api.state.undoLeft.red, 2); assert.equal(f.api.state.undoLeft.blue, 2);
});

test('帮助、复盘、后台与合集菜单暂停剩余时间，关闭不补满也不超时', () => {
  const f = fixture(); f.el('opponentSelect').value = 'local'; f.el('modeSelect').value = '明棋'; f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click(); f.tick(2000); assert.equal(f.el('timerText').textContent, '02:58');
  f.el('helpBtn').click(); f.tick(240000); assert.equal(f.api.state.result, null); f.api.closeModal(); f.tick(1000); assert.equal(f.el('timerText').textContent, '02:57');
  f.api.review(); f.tick(240000); f.api.review(); f.tick(1000); assert.equal(f.el('timerText').textContent, '02:56');
  f.document.hidden = true; f.document.fire('visibilitychange'); f.tick(240000); f.document.hidden = false; f.document.fire('visibilitychange'); f.tick(1000); assert.equal(f.el('timerText').textContent, '02:55');
  f.document.fire('collection-menu-change', { detail: { open: true } }); f.tick(240000); f.document.fire('collection-menu-change', { detail: { open: false } }); f.tick(1000); assert.equal(f.el('timerText').textContent, '02:54'); assert.equal(f.api.state.result, null);
  f.fireWindow('pagehide'); const saved = JSON.parse(f.storage.get(KEY)).state; assert.equal(saved.turnElapsedMs, 6000);
  const restored = fixture(new Map(f.storage)); restored.tick(500); assert.equal(restored.el('timerText').textContent, '02:54'); assert.equal(restored.api.state.result, null);
});

test('手动暂停冻结回合和操作，刷新保留暂停，继续只扣实际游玩时间', () => {
  const f = fixture();
  f.el('modeSelect').value = '明棋';
  f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  f.tick(2000);
  const remaining = f.el('timerText').textContent;
  const move = f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move');
  f.api.state.selected = move.pieceId;
  f.el('pauseBtn').click();
  assert.equal(f.api.state.uiPaused, true);
  assert.equal(f.api.state.selected, null);
  assert.equal(f.el('pauseCover').hidden, false);
  assert.equal(f.el('pauseBtn').getAttribute('aria-pressed'), 'true');
  assert.equal(f.el('turnTitle').textContent, '棋局已暂停');
  f.api.play(move);
  f.api.cellClick(move.to);
  f.tick(240000);
  assert.equal(f.api.state.moveCount, 0);
  assert.equal(f.api.state.result, null);
  assert.equal(f.el('timerText').textContent, remaining);
  assert.equal(JSON.parse(f.storage.get(KEY)).state.turnElapsedMs, 2000);
  f.el('helpBtn').click();
  f.api.closeModal();
  assert.equal(f.api.state.uiPaused, true);
  assert.equal(f.el('pauseCover').hidden, false);
  const restored = fixture(new Map(f.storage));
  assert.equal(restored.api.state.uiPaused, true);
  assert.equal(restored.el('timerText').textContent, '02:58');
  restored.tick(240000);
  assert.equal(restored.api.state.result, null);
  assert.equal(restored.el('timerText').textContent, '02:58');
  restored.el('resumeButton').click();
  restored.tick(1000);
  assert.equal(restored.el('timerText').textContent, '02:57');
  assert.equal(restored.el('pauseCover').hidden, true);
  assert.equal(restored.el('hintBtn').disabled, false);
  restored.el('pauseBtn').click();
  restored.api.start();
  assert.equal(restored.api.state.uiPaused, false);
  assert.equal(restored.el('pauseCover').hidden, true);
  const press = extra => restored.document.fire('keydown', {
    key: 'p', repeat: false, target: restored.document.body, preventDefault() {}, ...extra
  });
  press();
  assert.equal(restored.api.state.uiPaused, true);
  press({ repeat: true, target: restored.el('resumeButton') });
  assert.equal(restored.api.state.uiPaused, true);
  press({ target: restored.el('resumeButton') });
  assert.equal(restored.api.state.uiPaused, false);
  press({ target: { closest() { return true; } } });
  assert.equal(restored.api.state.uiPaused, false);
  const bad = JSON.parse(f.storage.get(KEY));
  bad.state.uiPaused = 'true';
  assert.equal(fixture(new Map([[KEY, JSON.stringify(bad)]])).api.state.uiPaused, undefined);
});

test('手动暂停取消真实待回包任务，旧AI不能落子；继续重算且交接不能被暂停绕过', () => {
  const workers = [];
  class FakeWorker {
    constructor() { workers.push(this); }
    postMessage(data) { this.data = data; }
    terminate() { this.terminated = true; }
  }
  const f = fixture(new Map(), FakeWorker);
  f.el('modeSelect').value = '明棋';
  f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move'));
  f.tick(600);
  const worker = workers[0];
  const data = { id: worker.data.id, result: f.ctx.JunqiAI.decide(worker.data.request) };
  f.el('pauseBtn').click();
  assert.equal(worker.terminated, true);
  worker.onmessage({ data });
  f.tick(5000);
  assert.equal(f.api.state.moveCount, 1);
  f.el('resumeButton').click();
  f.tick(600);
  assert.equal(workers.length, 2);
  workers[1].onmessage({ data: { id: workers[1].data.id, result: f.ctx.JunqiAI.decide(workers[1].data.request) } });
  assert.equal(f.api.state.moveCount, 2);
  f.el('opponentSelect').value = 'local';
  f.el('modeSelect').value = '暗棋';
  f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move'));
  f.el('pauseBtn').click();
  assert.equal(f.api.state.uiPaused, false);
  assert.equal(f.el('pauseCover').hidden, true);
  assert.equal(f.el('modal').classList.contains('hidden'), false);
  assert.equal(f.api.state.viewerSide, 'red');
  f.el('passTurnBtn').click();
  assert.equal(f.api.state.viewerSide, 'blue');
  assert.equal(f.el('modal').classList.contains('hidden'), true);
});

test('下一次计时tick前点击暂停不能冻结已过期回合，正常暂停仍可保留边界预算', () => {
  const f = fixture();
  f.tick(179000);
  assert.equal(f.el('timerText').textContent, '00:01');
  f.advanceWithoutTick(1000);
  f.el('pauseBtn').click();
  assert.equal(f.api.state.result.winner, 'blue');
  assert.equal(f.api.state.result.reason, '红方超时');
  assert.notEqual(f.api.state.uiPaused, true);
  assert.equal(f.el('pauseCover').hidden, true);
  assert.equal(f.el('timerText').textContent, '00:00');
  assert(f.el('resultRestart'));
  const saved = JSON.parse(f.storage.get(KEY)).state;
  assert.equal(saved.result.winner, 'blue');
  assert.equal(saved.turnElapsedMs, 180000);

  const before = fixture();
  before.advanceWithoutTick(179999);
  before.el('pauseBtn').click();
  assert.equal(before.api.state.uiPaused, true);
  assert.equal(before.api.state.result, null);
  before.advanceWithoutTick(10000);
  before.el('resumeButton').click();
  assert.equal(before.api.state.result, null);
  assert.equal(JSON.parse(before.storage.get(KEY)).state.turnElapsedMs, 179999);
  before.tick(1);
  assert.equal(before.api.state.result.winner, 'blue');
});

test('超时仍正常结算，恢复已结束局重新显示结算', () => {
  const f = fixture(); f.tick(181000); assert.equal(f.api.state.result.winner, 'blue'); assert(!f.el('modal').classList.contains('hidden')); assert(f.el('resultRestart'));
  const restored = fixture(new Map(f.storage)); assert.equal(restored.api.state.result.winner, 'blue'); assert(restored.el('resultRestart'));
});

test('损坏存档安全回退并保留可操作页面', () => {
  const f = fixture(new Map([[KEY, '{"schemaVersion":1,"state":{"mode":"暗棋","pieces":null}}']]));
  assert.equal(f.api.state.pieces.length, 50); assert(f.el('modeSelect').onchange || f.el('modeSelect').listeners.change.length); assert.equal(f.el('board').querySelectorAll('.cell').length, 60);
});

test('导入脱敏战报为独立复盘，首末手/滑杆工作且不覆盖当前棋局和存档', () => {
  const f = fixture(); f.el('modeSelect').value = '明棋'; f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  const reportState = f.ctx.JunqiState.createState('暗棋', 'ai', 'medium', 789);
  reportState.history.push(f.ctx.JunqiState.snapshot(reportState)); reportState.moveCount = 1; reportState.round = 2;
  const before = f.api.state, saved = f.storage.get(KEY), text = f.ctx.JunqiReplay.exportText(reportState);
  f.api.importReport(text); assert.equal(f.api.state, before); assert.equal(f.el('reviewControls').hidden, false); assert.equal(f.el('reviewStep').textContent, '0 / 1');
  f.el('reviewLast').click(); assert.equal(f.el('reviewStep').textContent, '1 / 1');
  f.el('reviewRange').value = '0'; f.el('reviewRange').fire('input'); assert.equal(f.el('reviewStep').textContent, '0 / 1');
  f.el('reviewNext').click(); f.el('reviewFirst').click(); assert.equal(f.el('reviewStep').textContent, '0 / 1');
  assert(f.el('messageText').textContent.includes('退出后返回原对局')); assert.equal(f.storage.get(KEY), saved);
  f.el('clearLogBtn').click(); assert.equal(f.api.state.logs.length, 1);
  const blue = reportState.pieces.find(p => p.side === 'blue' && p.kind === 'commander');
  const cell = f.el('board').querySelectorAll('.cell').find(c => c.dataset.pos === blue.position); assert.equal(cell.getAttribute('aria-label'), blue.position); assert(cell.textContent.includes('陆战'));
  f.api.review(); assert.equal(f.api.state, before); assert.equal(f.el('reviewControls').hidden, true); assert.equal(f.api.state.mode, '明棋');
});

test('AI Worker 在菜单、后台、悔棋、新局中取消，迟到回包不能落子，恢复重新计算', () => {
  const workers = [];
  class FakeWorker { constructor() { workers.push(this); } postMessage(data) { this.data = data; } terminate() { this.terminated = true; } }
  const f = fixture(new Map(), FakeWorker); f.el('modeSelect').value = '明棋'; f.el('modeSelect').fire('change'); f.el('confirmNewGameBtn').click();
  f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move')); f.tick(600); assert.equal(workers.length, 1);
  const old = workers[0], data = { id: old.data.id, result: f.ctx.JunqiAI.decide(old.data.request) };
  f.document.fire('collection-menu-change', { detail: { open: true } }); assert(old.terminated); old.onmessage({ data }); assert.equal(f.api.state.moveCount, 1);
  f.document.fire('collection-menu-change', { detail: { open: false } }); f.tick(600); assert.equal(workers.length, 2);
  f.document.hidden = true; f.document.fire('visibilitychange'); assert(workers[1].terminated);
  f.document.hidden = false; f.document.fire('visibilitychange'); f.tick(600); assert.equal(workers.length, 3);
  f.api.undo(); assert(workers[2].terminated); assert.equal(f.api.state.moveCount, 0);
  f.api.play(f.ctx.JunqiRules.moves(f.api.state, 'red').find(m => m.action === 'move')); f.tick(600); assert.equal(workers.length, 4);
  f.el('difficultySelect').value = 'hard'; f.el('difficultySelect').fire('change');
  assert(workers[3].terminated); assert(f.el('newGameDialog').open);
  workers[3].onmessage({ data: { id: workers[3].data.id, result: f.ctx.JunqiAI.decide(workers[3].data.request) } });
  assert.equal(f.api.state.moveCount, 1); assert.equal(f.api.state.difficulty, 'medium');
  f.el('cancelNewGameBtn').click(); f.tick(600); assert.equal(workers.length, 5); assert.equal(f.api.state.moveCount, 1);
  f.el('newGameBtn').click(); f.el('confirmNewGameBtn').click(); assert(workers[4].terminated);
  workers[4].onmessage({ data: { id: workers[4].data.id, result: f.ctx.JunqiAI.decide(workers[4].data.request) } }); assert.equal(f.api.state.moveCount, 0);
});

test('铁路路径使用合法路径预览，战斗短层不泄露未知身份并尊重关闭动画', () => {
  const f=fixture(), state=f.api.state, engineer=state.pieces.find(p=>p.side==='red'&&p.kind==='engineer');
  state.pieces.forEach(p=>{p.alive=false;});engineer.alive=true;engineer.position='r07c01';state.selected=engineer.id;
  f.ctx.JunqiRenderer.render(state,{cellClick(){}});
  const move=f.ctx.JunqiRules.legalFor(state,engineer).find(m=>m.path.length>2),cell=f.el('board').querySelectorAll('.cell').find(c=>c.dataset.pos===move.to);
  cell.fire('pointerenter');const layer=f.el('board').querySelector('.path-preview');assert(layer.children.length>2);assert.match(f.el('pathPreview').textContent,/铁路路径/);
  cell.fire('pointerleave');assert.equal(layer.children.length,0);cell.fire('focus');assert(layer.children.length>2);cell.fire('blur');assert.equal(layer.children.length,0);
  const unknown=state.pieces.find(p=>p.side==='blue'&&p.kind==='commander');unknown.alive=true;unknown.position=move.to;unknown.revealed=false;unknown.label='不可出现的秘密军衔';state.settings.showCombat=true;
  f.ctx.JunqiRenderer.render(state,{cellClick(){}});const attack={...move,action:'attack'},result={attacker:engineer.id,defender:unknown.id,result:'defender'};
  f.ctx.JunqiRenderer.feedback(state,attack,result);assert(f.el('board').querySelector('.combat-feedback'));assert(!f.el('board').textContent.includes(unknown.label));
  f.tick(600);assert(!f.el('board').querySelector('.combat-feedback'));
  state.settings.animation=false;f.ctx.JunqiRenderer.feedback(state,attack,result);assert(!f.el('board').querySelector('.combat-feedback'));
});

console.log(`Junqi UI integration passed: ${passed} groups (mode switching, handoff/privacy DOM, undo quotas, pause/restore timer, terminal restore, corrupt saves).`);
