'use strict';
const {test,expect}=require('@playwright/test'),path=require('node:path'),{pathToFileURL}=require('node:url'),E=require('../games/arrow-clear/js/engine.js');
test.skip(({isMobile})=>isMobile,'本轮优先桌面箭头解谜');
const KEY='ai-collection.arrow-clear.game.v1',STATS='ai-collection.arrow-clear.stats.v1';
const route=protocol=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/arrow-clear/index.html')).href:'/games/arrow-clear/index.html';
async function saved(page){return E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),KEY));}
async function choose(page,id,mouse=false){const group=page.locator(`#arrowsLayer [data-arrow="${id}"]`);if(mouse){const position=await group.evaluate((el,cell)=>{const svg=el.ownerSVGElement,pt=svg.createSVGPoint();pt.x=18+cell[0]*24;pt.y=18+cell[1]*24;const p=pt.matrixTransform(svg.getScreenCTM());return{x:p.x,y:p.y};},E.level((await saved(page)).game.level).paths[id].cells.at(-1));await page.mouse.click(position.x,position.y);}else await group.press('Enter');}
for(const protocol of ['http','file']){
  test(`箭头消消快 ${protocol}：真实点击与键盘通关、纪录、下一关和独立保存`,async({page},info)=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(route(protocol));await expect(page.locator('#arrowsLayer .arrow')).toHaveCount(E.level(1).paths.length);
    let game=(await saved(page)).game;await choose(page,E.legalMoves(game)[0],true);await expect(page.locator('#scoreValue')).toHaveText('100');
    while((game=(await saved(page)).game).status!=='won')await choose(page,E.legalMoves(game)[0]);
    await expect(page.locator('#resultDialog')).toBeVisible();await expect(page.locator('#resultTitle')).toHaveText('线结解开了');
    const record=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),STATS);expect(record.records['relaxed:1'].wins).toBe(1);expect(record.records['relaxed:1'].fastestMs).toBeGreaterThanOrEqual(0);
    await page.reload();const after=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),STATS);expect(after).toEqual(record);
    await page.locator('#levelSelect').selectOption('2');await page.locator('#confirmButton').click();await expect(page.locator('#levelCaption')).toContainText('第 2 关');
    await page.screenshot({path:info.outputPath('arrow-clear-'+protocol+'.png')});expect(errors).toEqual([]);
  });
  test(`箭头消消快 ${protocol}：受阻扣心、第三错终局、撤销、暂停和刷新`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(route(protocol));await page.locator('#levelSelect').selectOption('2');await page.locator('#confirmButton').click();
    const game=(await saved(page)).game,id=E.level(game.level).paths.find(p=>E.blockers(game,p.id).length).id;
    await choose(page,id,true);expect((await saved(page)).game.hearts).toBe(2);await expect(page.locator('#gameMessage')).toContainText('撞回');
    await page.locator('#undoButton').click();expect((await saved(page)).game.hearts).toBe(3);expect((await saved(page)).meta.assisted).toBe(true);
    await page.locator('#pauseButton').click();await expect(page.locator('#pauseCover')).toBeVisible();const snapshot=await saved(page);await page.waitForTimeout(220);expect((await saved(page)).game).toEqual(snapshot.game);
    await page.locator('#resumeButton').click();await page.locator('#allGamesButton').click();const frozen=(await saved(page)).meta.elapsedMs;await page.waitForTimeout(180);expect((await saved(page)).meta.elapsedMs).toBe(frozen);await page.locator('.collection-close').click();
    await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();await page.locator('#resumeButton').click();
    for(let i=0;i<3;i++)await choose(page,id);await expect(page.locator('#resultTitle')).toHaveText('三颗心用完了');expect((await saved(page)).game.hearts).toBe(0);
    await page.locator('[data-close="resultDialog"]').click();await page.locator('#undoButton').click();expect((await saved(page)).game.status).toBe('playing');expect((await saved(page)).game.hearts).toBe(1);expect(errors).toEqual([]);
  });
  test(`箭头消消快 ${protocol}：限时结束、设置确认与坏档恢复保留纪录`,async({page})=>{
    const raw=E.serializeState(E.start(E.createGame({mode:'timed'})),{id:'timed-real',elapsedMs:E.specOf(1).seconds*1000-600,paused:false,assisted:false,hints:0});
    await page.addInitScript(({key,raw})=>{if(!sessionStorage.getItem('arrow-time-seeded')){localStorage.setItem(key,raw);sessionStorage.setItem('arrow-time-seeded','1');}},{key:KEY,raw});
    await page.goto(route(protocol));await page.locator('#resumeButton').click();await expect(page.locator('#resultTitle')).toHaveText('这一关时间到了',{timeout:4000});
    expect((await saved(page)).game.endReason).toBe('timeout');await page.locator('#retryButton').click();await page.locator('#hintButton').click();
    await page.locator('#levelSelect').selectOption('2');await expect(page.locator('#confirmDialog')).toBeVisible();await page.locator('[data-close="confirmDialog"]').first().click();await expect(page.locator('#levelSelect')).toHaveValue('1');
    await page.locator('#newGameButton').click();await page.locator('#confirmButton').click();
    await page.evaluate(({key,stats})=>{localStorage.setItem(key,'{broken');localStorage.setItem(stats,JSON.stringify({version:1,records:{'timed:1':{wins:2,bestScore:999,fastestMs:4200}},counted:[]}));window.dispatchEvent(new Event('pagehide'));},{key:KEY,stats:STATS});
    // Seed bad storage on the next document, after the old page saves its own state.
    await page.addInitScript(({key,stats})=>{localStorage.setItem(key,'{broken');localStorage.setItem(stats,JSON.stringify({version:1,records:{'relaxed:1':{wins:2,bestScore:999,fastestMs:4200}},counted:[]}));},{key:KEY,stats:STATS});
    await page.reload();await expect(page.locator('#gameMessage')).toContainText('存档损坏');await expect(page.locator('#bestScoreValue')).toHaveText('999');expect((await saved(page)).game.status).toBe('ready');
  });
}
test('箭头消消快：真实逐段离场期间继续操作、菜单取消与减少动态',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});await page.goto(route('http'));await page.locator('#levelSelect').selectOption('0');await page.locator('#confirmButton').click();
  let game=(await saved(page)).game;await choose(page,E.legalMoves(game)[0]);await expect(page.locator('#motionLayer .clearing-arrow')).toHaveCount(1);
  game=(await saved(page)).game;await choose(page,E.legalMoves(game)[0]);expect((await saved(page)).game.removed.length).toBe(2);
  await page.locator('#allGamesButton').click();await expect(page.locator('#motionLayer .clearing-arrow')).toHaveCount(0);await page.locator('.collection-close').click();
  await page.emulateMedia({reducedMotion:'reduce'});game=(await saved(page)).game;await choose(page,E.legalMoves(game)[0]);await expect(page.locator('#motionLayer .clearing-arrow')).toHaveCount(0);
});
test('箭头消消快：烧脑挑战达到 5 分钟截止，关闭规则后正式结算',async({page})=>{
  const level=E.selectChallenge(1000);
  const raw=E.serializeState(E.start(E.createGame({level})),{id:'event-timeout',elapsedMs:299950,paused:false,assisted:false,hints:0});
  await page.addInitScript(({key,raw})=>{localStorage.setItem(key,raw);window.__arrowTestTime=0;Object.defineProperty(performance,'now',{value:()=>window.__arrowTestTime});},{key:KEY,raw});
  await page.goto(route('http'));await page.locator('#resumeButton').click();
  await page.evaluate(()=>{window.__arrowTestTime=60;document.getElementById('rulesButton').click();});
  await expect(page.locator('#rulesDialog')).toBeVisible();expect((await saved(page)).game.endReason).toBe('timeout');
  expect((await saved(page)).meta.elapsedMs).toBe(300000);
  await page.locator('[data-close="rulesDialog"]').first().click();await expect(page.locator('#resultDialog')).toBeVisible();await expect(page.locator('#resultTitle')).toHaveText('这一关时间到了');
  await page.locator('[data-close="resultDialog"]').click();await expect(page.locator('#resultDialog')).toBeHidden();
  await page.waitForTimeout(150);await expect(page.locator('#resultDialog')).toBeHidden();
});

for(const protocol of ['http','file'])test('箭头 '+protocol+'：自动进入烧脑挑战、禁用辅助、换盘与续玩',async({page},info)=>{
  if(protocol==='http')await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(route(protocol));expect(await page.locator('#levelSelect option').evaluateAll(xs=>xs.map(x=>x.value))).toEqual(['1','2','3','0']);
  await page.locator('#levelSelect').selectOption('3');await page.locator('#confirmButton').click();let game=(await saved(page)).game;
  for(const id of E.level(3).solution)await choose(page,id);
  await expect(page.locator('#modeBadge')).toHaveText('烧脑挑战');
  await expect(page.locator('#resultDialog')).toBeHidden();
  await expect(page.locator('#timeValue')).toHaveText('05:00');
  await expect(page.locator('#heartsValue')).toHaveAttribute('aria-label','剩余 3 颗心');
  await expect(page.locator('#hintButton')).toBeDisabled();
  await expect(page.locator('#undoButton')).toBeDisabled();
  await expect(page.locator('#modeChoices')).toBeHidden();
  game=(await saved(page)).game;const seed=game.level;expect(E.specOf(seed).challenge).toBe(true);
  expect(game.mode).toBe('timed');
  await page.keyboard.press('h');await page.locator('#hintButton').dispatchEvent('click');
  expect((await saved(page)).game.status).toBe('ready');
  const rayId=E.level(seed).paths.find(p=>E.exitCells(game,p.id).length>0).id;
  await page.locator('#arrowsLayer [data-arrow="'+rayId+'"]').dispatchEvent('pointerover');
  await expect(page.locator('#exitPreview .exit-ray')).toHaveCount(1);
  await page.screenshot({path:info.outputPath('random-maze.png')});
  await choose(page,E.legalMoves(game)[0]);
  await page.keyboard.press('u');await page.locator('#undoButton').dispatchEvent('click');
  await page.locator('[data-mode="relaxed"]').dispatchEvent('click');
  expect((await saved(page)).game.actions).toHaveLength(1);
  expect((await saved(page)).meta.assisted).toBe(false);
  await expect(page.locator('#confirmDialog')).toBeHidden();
  await page.waitForTimeout(1100);await page.locator('#pauseButton').click();const before=await saved(page);expect(before.meta.elapsedMs).toBeGreaterThan(500);
  await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();expect((await saved(page)).game).toEqual(before.game);expect((await saved(page)).meta.elapsedMs).toBe(before.meta.elapsedMs);
  await page.locator('#newGameButton').click();await page.locator('#confirmButton').click();expect((await saved(page)).game.level).not.toBe(seed);expect((await saved(page)).meta.elapsedMs).toBe(0);
  await expect(page.locator('#timeValue')).toHaveText('05:00');
});

test('箭头：受阻沿线前进退回，重绘保持唯一箭头，换盘清除连消反馈',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});await page.goto(route('http'));await page.locator('#levelSelect').selectOption('0');await page.locator('#confirmButton').click();
  const game=(await saved(page)).game,id=E.level(game.level).paths.find(p=>E.blockers(game,p.id).length).id;
  await choose(page,id);await expect(page.locator('#motionLayer .collision-arrow')).toHaveCount(1);await expect(page.locator('#arrowsLayer [data-arrow="'+id+'"]')).toHaveCSS('opacity','0');
  const motion=page.locator('#motionLayer .collision-arrow .arrow-line'),before=await motion.getAttribute('d');await page.waitForTimeout(100);expect(await motion.getAttribute('d')).not.toBe(before);
  await expect(page.locator('#motionLayer .collision-arrow')).toHaveCount(0);await expect(page.locator('#arrowsLayer [data-arrow="'+id+'"]')).toHaveCSS('opacity','1');expect((await saved(page)).game.hearts).toBe(2);
  await page.locator('#newGameButton').click();await page.locator('#confirmButton').click();await expect(page.locator('#comboFeedback')).toHaveText('');await expect(page.locator('#motionLayer g')).toHaveCount(0);
});
