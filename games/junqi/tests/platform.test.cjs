const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..', 'js');
function setup(Worker) {
  const timers = new Map(); let timer = 0;
  const ctx = { console, Date, Math, JSON, Worker, setTimeout(fn) { timers.set(++timer, fn); return timer; }, clearTimeout(id) { timers.delete(id); } };
  ctx.window = ctx; vm.createContext(ctx);
  for (const name of ['config', 'board-spec', 'game-state', 'rules', 'ai', 'ai-client', 'replay']) vm.runInContext(fs.readFileSync(path.join(root, name + '.js'), 'utf8'), ctx, { filename: name + '.js' });
  return { ctx, timers };
}
let passed = 0;
function test(name, fn) { fn(); console.log('✓ ' + name); passed++; }
const { ctx } = setup();
const S = ctx.JunqiState, R = ctx.JunqiRules, Replay = ctx.JunqiReplay;
function advance(s) {
  const m = R.moves(s, s.turn).find(x => x.action === 'move');
  s.history.push(S.snapshot(s)); const result = R.apply(s, m);
  Replay.record(s, { action: m.action, from: m.from, to: m.to, result: result.result, reason: result.reason });
  s.lastMove = { from: m.from, to: m.to }; s.moveCount++; s.round++; s.turn = s.turn === 'red' ? 'blue' : 'red';
}
test('v2 战报包含逐手公开局面，事件单存，保持每帧信息边界', () => {
  const s = S.createState('暗棋', 'ai', 'medium', 123); advance(s); advance(s);
  const data = JSON.parse(Replay.exportText(s)), report = Replay.importText(JSON.stringify(data));
  assert.equal(data.version, 2); assert.equal(data.frames.length, 3); assert(data.frames.every(f => f.replay.length === 0));
  assert.equal(report.frames.length, 3); assert.equal(report.frames[0].moveCount, 0); assert.equal(report.frames[2].moveCount, 2);
  assert.equal(report.frames[0].logs.length, 0); assert.equal(report.frames[2].logs.length, 2);
  for (const frame of report.frames) for (const p of frame.pieces.filter(p => p.side === 'blue' && !p.revealed)) { assert.equal(p.kind, 'unknown'); assert.equal(p.rank, 0); assert.match(p.id, /^report-/); }
  assert(!JSON.stringify(data).includes('rngState')); assert(!JSON.stringify(data).includes('blue-commander'));
});
test('后来公开的军衔不倒灌到之前的回放帧', () => {
  const s = S.createState('暗棋', 'ai', 'medium', 321), p = s.pieces.find(p => p.side === 'blue' && p.kind === 'commander');
  s.history.push(S.snapshot(s)); p.revealed = true; s.moveCount = 1;
  const report = Replay.importText(Replay.exportText(s));
  assert.equal(report.frames[0].pieces.find(q => q.position === p.position).kind, 'unknown');
  assert.equal(report.frames[1].pieces.find(q => q.position === p.position).kind, 'commander');
});
test('双人暗棋历史统一固定当前查看方，翻翻棋未翻子不含阵营身份', () => {
  const s = S.createState('暗棋', 'local', 'medium', 543); advance(s); s.viewerSide = 'blue';
  const report = Replay.importText(Replay.exportText(s));
  assert(report.frames.every(f => f.viewerSide === 'blue' && f.humanSide === 'blue'));
  assert(report.frames.every(f => f.pieces.filter(p => p.side === 'red').every(p => p.kind === 'unknown')));
  const flip = Replay.importText(Replay.exportText(S.createState('翻翻棋', 'ai', 'medium', 11)));
  assert(flip.frames[0].pieces.every(p => p.side === 'unassigned' && p.kind === 'unknown'));
});
test('导入对隐藏子强制脱敏并去除私有属性、恶意标签、事件详细理由', () => {
  const s = S.createState('暗棋', 'ai', 'medium', 34); advance(s);
  const data = JSON.parse(Replay.exportText(s));
  data.seed = 99; data.history = ['secret'];
  for (const frame of data.frames) {
    frame.rngState = 999; frame.logs = ['地雷反击'];
    const hidden = frame.pieces.find(p => p.side === 'blue' && !p.revealed);
    Object.assign(hidden, { kind: 'commander', label: '<img onerror=alert(1)>', rank: 10, id: 'blue-commander-0', flipColor: 'red' });
  }
  data.events[0].reason = '地雷反击'; data.events[0].pieceId = 'blue-commander-0';
  const text = JSON.stringify(Replay.importText(JSON.stringify(data)));
  for (const secret of ['secret', 'rngState', '地雷反击', '<img', 'blue-commander-0', 'flipColor']) assert(!text.includes(secret), secret);
});
test('损坏坐标、重复位置、非法事件、版本、帧数、输入体积均拒绝', () => {
  const original = JSON.parse(Replay.exportText(S.createState('暗棋')));
  const variants = [
    d => d.frames[0].pieces[0].position = 'r99c99',
    d => d.frames[0].pieces[0].position = d.frames[0].pieces[1].position,
    d => d.frames[0].pieces.pop(),
    d => d.frames[0].turn = 'green',
    d => d.events = [{ action: 'attack', from: 'r06c01', to: 'r06c02', result: 'illegal', turn: 'red', ply: 0 }],
    d => d.ruleVersion = '999', d => d.version = 99, d => d.frames = []
  ];
  for (const edit of variants) { const data = structuredClone(original); edit(data); assert.throws(() => Replay.importText(JSON.stringify(data))); }
  assert.throws(() => Replay.importText(' '.repeat(12000001)));
});
test('旧版战报仅导入实际具有的最终公开局面', () => {
  const s = S.createState('明棋', 'ai', 'medium', 76); advance(s);
  const data = JSON.parse(Replay.exportText(s)); data.version = 1; delete data.frames;
  const report = Replay.importText(JSON.stringify(data));
  assert.equal(report.legacy, true); assert.equal(report.frames.length, 1); assert.equal(report.frames[0].moveCount, 1);
});
test('Worker 输入构造不读取隐藏军衔、不传私有身份或历史', () => {
  const s = S.createState('暗棋', 'ai', 'medium', 78);
  for (const p of s.pieces.filter(p => p.side === 'red')) for (const key of ['kind', 'rank', 'label']) Object.defineProperty(p, key, { enumerable: true, get() { throw Error('secret getter'); } });
  const request = ctx.JunqiAI.createRequest(s, 'blue', false), text = JSON.stringify(request);
  assert(!text.includes('red-commander')); assert(!text.includes('seed')); assert.equal(request.state.history.length, 0);
  const result = ctx.JunqiAI.decide(request); assert(result.move); assert.equal(result.metrics.publicInformationOnly, true);
});
test('Worker 实际入口加载规则并通过协议返回合法步及指标', () => {
  const result = [], worker = { console, Date, Math, JSON, postMessage: d => result.push(d) };
  worker.self = worker; vm.createContext(worker);
  worker.importScripts = (...names) => { for (const n of names) vm.runInContext(fs.readFileSync(path.join(root, n), 'utf8'), worker, { filename: n }); };
  vm.runInContext(fs.readFileSync(path.join(root, 'ai-worker.js'), 'utf8'), worker);
  const s = S.createState('暗棋', 'ai', 'medium', 20), request = ctx.JunqiAI.createRequest(s, 'blue', false);
  worker.onmessage({ data: { id: 7, request } });
  assert.equal(result[0].id, 7); assert(result[0].result.metrics.nodes > 0);
  assert(R.moves(s, 'blue').some(m => m.pieceId === result[0].result.move.pieceId && m.to === result[0].result.move.to));
});
test('Worker 被取消后迟到回包忽略，新任务不受旧回包影响', () => {
  const workers = [];
  class FakeWorker { constructor() { workers.push(this); } postMessage(d) { this.sent = d; } terminate() { this.terminated = true; } }
  const { ctx: c } = setup(FakeWorker), client = c.JunqiAITasks.create(), received = [];
  const request = c.JunqiAI.createRequest(c.JunqiState.createState('明棋'), 'red', false);
  client.run(request, d => received.push(d)); const old = workers[0]; client.cancel();
  old.onmessage({ data: { id: old.sent.id, result: { move: {} } } }); assert.equal(received.length, 0); assert(old.terminated);
  client.run(request, d => received.push(d)); const current = workers[1];
  current.onmessage({ data: { id: old.sent.id, result: {} } }); assert.equal(received.length, 0);
  current.onmessage({ data: { id: current.sent.id, result: c.JunqiAI.decide(request) } });
  assert.equal(received.length, 1); assert.equal(received[0].source, 'worker'); assert(current.terminated);
});
test('Worker 构造失败、脚本失败或超时均回退，取消不触发回退', () => {
  for (const scenario of ['construct', 'error', 'timeout', 'cancel']) {
    const workers = [];
    class FakeWorker { constructor() { if (scenario === 'construct') throw Error('file protocol'); workers.push(this); } postMessage(d) { this.sent = d; } terminate() { this.terminated = true; } }
    const { ctx: c, timers } = setup(FakeWorker), client = c.JunqiAITasks.create(), received = [];
    client.run(c.JunqiAI.createRequest(c.JunqiState.createState('明棋'), 'red', false), d => received.push(d));
    if (scenario === 'error') workers[0].onerror();
    if (scenario === 'timeout') for (const fn of [...timers.values()]) fn();
    if (scenario === 'cancel') { client.cancel(); workers[0].onerror(); assert.equal(received.length, 0); continue; }
    assert.equal(received.length, 0, '兼容计算先排队，允许在开始前取消');
    for(let round=0;round<4&&timers.size;round++)for(const [id,fn] of [...timers]){timers.delete(id);fn();}
    assert.equal(received.length, 1); assert.equal(received[0].source, 'fallback'); assert(received[0].move); assert.equal(timers.size, 0);
  }
});
test('兼容计算在宏任务开始前仍可取消，且使用明确的120ms较低预算',()=>{
  const {ctx:c,timers}=setup(),client=c.JunqiAITasks.create(),received=[];
  const request=c.JunqiAI.createRequest(c.JunqiState.createState('明棋','ai','hard'),'red',false);
  let computations=0,limits;
  c.JunqiAI.decide=(r,options)=>{computations++;limits=options;return{move:{from:'r07c01',to:'r06c01'},metrics:{depth:1,deadlineMs:options.timeLimitMs}};};
  client.run(request,value=>received.push(value));const queued=[...timers.values()][0];assert.equal(computations,0);
  client.cancel();queued();assert.equal(computations,0);assert.equal(received.length,0);
  client.run(request,value=>received.push(value));for(const[id,fn]of[...timers]){timers.delete(id);fn();}
  assert.equal(computations,1);assert.equal(limits.timeLimitMs,120);assert.equal(limits.maxDepth,2);assert.equal(received[0].metrics.deadlineMs,120);assert.equal(received[0].source,'fallback');
});
console.log(`Junqi platform passed: ${passed} groups (public report import/frames, worker privacy/protocol/cancellation/fallback).`);
