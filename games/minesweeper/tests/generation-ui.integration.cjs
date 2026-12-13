'use strict';
const assert = require('node:assert/strict');
const { fixture } = require('./ui-fixture.cjs');
const E = require('../js/engine.js'), S = require('../js/solver.js'), G = require('../js/generation.js');
const KEY = 'ai-collection.minesweeper.game.v1';
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
function taskFixture(storage = new Map()) {
  const jobs = []; let active = null;
  const tasks = { isAbortError: e => e?.name === 'AbortError', create() { return { cancel() { if (active) { active.cancelled = true; active.reject(Object.assign(Error('cancelled'), { name: 'AbortError' })); active = null; } }, run(payload) { return new Promise((resolve, reject) => { const job = { payload, resolve: value => { active = null; resolve(value); }, reject }; jobs.push(job); active = job; }); } }; } };
  return { ...fixture(storage, S, tasks), jobs };
}
let passed = 0; async function test(name, fn) { await fn(); console.log('✓ ' + name); passed++; }
(async () => {
  await test('无猜模式首击异步生成，等待不计时，首格和旗帜保留，只有证明成功才显示无猜', async () => {
    const f = taskFixture(), el = id => f.document.getElementById(id);
    f.api.selectGeneration('noguess'); assert(el('confirmDialog').open); el('confirmNewButton').fire('click'); assert.equal(f.api.meta.generationMode, 'noguess'); assert.equal(f.api.meta.generationStatus, 'pending');
    f.api.act(0, 'flag'); f.api.act(40, 'reveal'); assert.equal(f.jobs.length, 1); assert.equal(f.api.state.status, 'ready'); assert.equal(f.api.generating, true); assert(f.api.cellButtons.every(b => b.disabled));
    f.tick(2000); assert.equal(f.api.meta.elapsed, 0); assert(!el('generationStatus').textContent.includes('已从首格验证'));
    const result = G.generate(f.jobs[0].payload.options); assert.equal(result.verified, true);
    f.jobs[0].resolve({ value: result, source: 'worker' }); await flush();
    assert.equal(f.api.generating, false); assert.equal(f.api.meta.generationStatus, 'verified'); assert.equal(f.api.state.flags[0], true); assert.equal(f.api.state.firstIndex, 40);
    assert.equal(f.api.meta.assisted, false); assert(el('generationStatus').textContent.includes('已从首格验证')); assert.equal(JSON.parse(f.storage.get(KEY)).meta.generationStatus, 'verified');
    f.tick(1000); assert.equal(f.api.meta.elapsed, 1000);
    for(let i=0;i<f.api.state.board.length;i++)if(!f.api.state.board[i]&&!f.api.state.revealed[i]){if(f.api.state.flags[i])f.api.act(i,'flag');f.api.act(i,'reveal');}
    assert.equal(f.api.state.status,'won');assert.equal(f.api.stats.wins,1);assert.equal(f.api.stats.best.easy,null);
    assert.match(el('resultBest').textContent,/不混入普通随机盘/);
  });
  await test('有限推理失败和计算报错均明确降级普通棋盘，不出现已验证标签', async () => {
    for (const failure of [false, true]) {
      const f = taskFixture(); f.api.startGame({ ...E.PRESETS.hard, difficulty: 'hard', generationMode: 'noguess' }); f.api.act(240, 'reveal');
      if (failure) f.jobs[0].reject(Error('worker unavailable'));
      else f.jobs[0].resolve({ value: { state: E.reveal(E.createGame({ ...E.PRESETS.hard, seed: 1 }), 240), verified: false, attempts: 1, reason: 'stuck' }, source: 'worker' });
      await flush(); assert.equal(f.api.meta.generationStatus, 'fallback'); assert.equal(f.api.state.status, 'playing'); assert.equal(f.api.state.firstIndex, 240);
      assert.match(f.document.getElementById('gameMessage').textContent, /回退.*普通.*不保证无猜/); assert(!f.document.getElementById('generationStatus').textContent.includes('已从首格验证'));
    }
  });
  await test('菜单、后台、新局取消生成，迟到计算不会替换棋盘，回来可以重新首击', async () => {
    for (const action of ['menu', 'hidden', 'new']) {
      const f = taskFixture(); f.api.selectGeneration('noguess'); f.document.getElementById('confirmNewButton').fire('click'); f.api.act(40, 'reveal'); const job = f.jobs[0], result = G.generate(job.payload.options);
      if (action === 'menu') f.document.fire('collection-menu-change', { detail: { open: true } });
      else if (action === 'hidden') { f.document.hidden = true; f.document.fire('visibilitychange'); }
      else f.api.startGame({ ...E.PRESETS.medium, difficulty: 'medium', generationMode: 'normal' });
      assert(job.cancelled); assert.equal(f.api.generating, false); job.resolve({ value: result, source: 'worker' }); await flush();
      assert.equal(f.api.state.status, 'ready'); assert.equal(f.api.state.board, null);
      if (action === 'menu') f.document.fire('collection-menu-change', { detail: { open: false } });
      if (action === 'hidden') { f.document.hidden = false; f.document.fire('visibilitychange'); }
      if (action !== 'new') { f.api.act(40, 'reveal'); assert.equal(f.jobs.length, 2); f.jobs[1].resolve({ value: result, source: 'fallback' }); await flush(); assert.equal(f.api.state.firstIndex, 40); }
      else assert.equal(f.api.state.rows, 16);
    }
  });
  await test('存档里的伪造已验证声明先移除，重新公开求解失败就降级', async () => {
    const initial = taskFixture(); initial.api.startGame({ ...E.PRESETS.hard, difficulty: 'hard', generationMode: 'normal' }); initial.api.act(240, 'reveal');
    const saved = JSON.parse(initial.storage.get(KEY)); saved.state = E.reveal(E.createGame({ ...E.PRESETS.hard, seed: 1 }), 240);
    saved.meta.generationMode = 'noguess'; saved.meta.generationStatus = 'verified'; saved.settings.generationMode = 'noguess';
    const f = taskFixture(new Map([[KEY, JSON.stringify(saved)]]));
    assert.equal(f.api.meta.generationStatus, 'unverified'); assert.equal(f.jobs.length, 1); assert.equal(f.jobs[0].payload.type, 'verify');
    assert(!f.document.getElementById('generationStatus').textContent.includes('已从首格验证'));
    const proof = G.verify(f.jobs[0].payload.state); assert.equal(proof.verified, false); f.jobs[0].resolve({ value: proof, source: 'worker' }); await flush();
    assert.equal(f.api.meta.generationStatus, 'fallback'); assert.match(f.document.getElementById('gameMessage').textContent, /未通过.*不保证无猜/);
    const pending=taskFixture(new Map([[KEY,JSON.stringify(saved)]]));pending.document.getElementById('rulesButton').fire('click');assert(pending.jobs[0].cancelled);
    const jobs=pending.jobs.length;pending.api.startGame({...E.PRESETS.easy,difficulty:'easy',generationMode:'normal'});await flush();assert.equal(pending.jobs.length,jobs,'closing old dialogs while replacing must not restart old verification');
  });
  await test('老存档无需无猜复验，自定义盘明确禁用无猜；活跃局切换有确认', async () => {
    const old = taskFixture(); old.api.act(40, 'reveal'); const saved = JSON.parse(old.storage.get(KEY)); delete saved.settings.generationMode; delete saved.meta.generationMode; delete saved.meta.generationStatus;
    const restored = taskFixture(new Map([[KEY, JSON.stringify(saved)]])); assert.equal(restored.api.meta.generationMode, 'normal'); assert.equal(restored.jobs.length, 0);
    restored.api.selectGeneration('noguess'); assert(restored.document.getElementById('confirmDialog').open); assert.equal(restored.api.meta.generationMode, 'normal'); restored.document.getElementById('confirmNewButton').fire('click'); assert.equal(restored.api.meta.generationMode, 'noguess'); assert.equal(restored.api.state.status, 'ready');
    restored.api.startGame({ rows: 10, cols: 10, mines: 15, difficulty: 'custom', generationMode: 'noguess' }); assert.equal(restored.api.meta.generationMode, 'normal'); restored.api.selectGeneration('noguess'); assert.equal(restored.api.meta.generationMode, 'normal');
    assert(restored.document.querySelectorAll('[data-generation-mode]').find(b => b.dataset.generationMode === 'noguess').disabled);
  });
  await test('教学提示 DOM 高亮来自公开证明：数字依据、未知约束、目标分别可辨', async () => {
    const f = taskFixture(); f.api.act(40, 'reveal'); f.api.showHint(); const h = f.api.hint; assert(h); assert(h.sources.length > 0); assert(h.constraints.includes(h.index));
    for (const index of h.sources) { assert(f.api.state.revealed[index]); assert(f.api.cellButtons[index].className.includes('hint-source')); assert.match(f.api.cellButtons[index].getAttribute('aria-label'), /推理数字依据/); }
    for (const index of h.constraints) { assert(!f.api.state.revealed[index]); assert(f.api.cellButtons[index].className.includes('hint-constraint')); }
    assert(f.api.cellButtons[h.index].className.includes('hint-target')); assert.match(f.document.getElementById('gameMessage').textContent, /金色.*蓝色.*青色/);
    f.api.applyHint(); assert.equal(f.api.hint, null); assert(f.api.cellButtons.every(b => !b.className.includes('hint-source') && !b.className.includes('hint-constraint')));
  });
  await test('BFCache返回会重新验证被pagehide取消的无猜资格，旧任务不能改状态',async()=>{
    const initial=taskFixture();initial.api.act(40,'reveal');const saved=JSON.parse(initial.storage.get(KEY));
    saved.meta.generationMode='noguess';saved.meta.generationStatus='verified';saved.settings.generationMode='noguess';
    const f=taskFixture(new Map([[KEY,JSON.stringify(saved)]]));assert.equal(f.jobs.length,1);const old=f.jobs[0];
    f.fireWindow('pagehide');assert(old.cancelled);f.fireWindow('pageshow',{persisted:true});assert.equal(f.jobs.length,2);
    old.resolve({value:{verified:true},source:'worker'});await flush();assert.equal(f.api.meta.generationStatus,'unverified');
    const proof=G.verify(f.jobs[1].payload.state);f.jobs[1].resolve({value:proof,source:'worker'});await flush();
    assert.equal(f.api.meta.generationStatus,proof.verified?'verified':'fallback');
  });
  console.log(`Minesweeper generation UI: ${passed} groups passed (async generation, cancellation, fallback, restore proof, modes, teaching highlights).`);
})().catch(error => { console.error(error); process.exitCode = 1; });
