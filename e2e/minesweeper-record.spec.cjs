'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/minesweeper/js/engine.js');
const GAME_KEY='ai-collection.minesweeper.game.v1',STATS_KEY='ai-collection.minesweeper.stats.v1';
const records={wins:5,losses:3,best:{easy:12345,medium:67654,hard:null},recorded:['older-game']};
test.skip(({isMobile})=>isMobile,'本轮优先验证桌面首屏最快纪录');

for(const protocol of ['http','file'])test(`扫雷：${protocol} 最快纪录首屏可见并随实际棋局切换`,async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({key,records})=>{
    if(sessionStorage.getItem('mines-best-record-seeded'))return;
    localStorage.setItem(key,JSON.stringify(records));sessionStorage.setItem('mines-best-record-seeded','1');
  },{key:STATS_KEY,records});
  await page.goto(protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/minesweeper/index.html')).href:'/games/minesweeper/index.html');
  const card=page.locator('#bestRecordPanel'),best=page.locator('#currentBestTime'),context=page.locator('#currentBestContext'),note=page.locator('#currentBestNote');
  await expect(card).toBeVisible();await expect(best).toHaveText('00:12');await expect(context).toHaveText('简单 · 普通随机');
  const cardBounds=await card.boundingBox(),buttonBounds=await page.locator('#newGameButton').boundingBox();
  expect(cardBounds.y).toBeGreaterThan(0);expect(cardBounds.y+cardBounds.height).toBeLessThan(page.viewportSize().height);
  expect(cardBounds.y+cardBounds.height).toBeLessThanOrEqual(buttonBounds.y);
  expect(await best.evaluate(el=>Number.parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(30);
  for(const [difficulty,label,value] of [['medium','中等','01:07'],['hard','困难','—'],['easy','简单','00:12']]){
    await page.locator(`[data-difficulty="${difficulty}"]`).click();if(await page.locator('#confirmDialog').isVisible())await page.locator('#confirmNewButton').click();
    await expect(best).toHaveText(value);await expect(context).toHaveText(label+' · 普通随机');
  }
  await page.locator('[data-difficulty="medium"]').click();if(await page.locator('#confirmDialog').isVisible())await page.locator('#confirmNewButton').click();await expect(best).toHaveText('01:07');
  await page.reload();await expect(best).toHaveText('01:07');await expect(context).toHaveText('中等 · 普通随机');
  await page.screenshot({path:info.outputPath('minesweeper-best-record-'+protocol+'.png'),fullPage:true});
  await page.locator('.mines-sidebar details.setting-group > summary').click();
  await page.locator('[data-generation-mode="noguess"]').click();await page.locator('#confirmNewButton').click();await expect(best).toHaveText('—');
  await expect(context).toHaveText('中等 · 尝试无猜');await expect(note).toContainText('不计普通随机纪录');
  await expect(page.locator('#bestMedium')).toHaveText('01:07');
  await page.locator('[data-generation-mode="normal"]').click();await page.locator('#confirmNewButton').click();await expect(best).toHaveText('01:07');
  await page.locator('[data-difficulty="custom"]').click();await page.locator('#confirmNewButton').click();await expect(best).toHaveText('—');
  await expect(context).toHaveText('自定义 · 普通随机');await expect(note).toContainText('不计标准最快纪录');
  await expect(page.locator('[data-generation-mode="noguess"]')).toBeDisabled();

  // Restoring a fallback uses the actual saved board/mode, even if an old
  // pending setting names another difficulty. It cannot borrow a normal best.
  const state=E.reveal(E.createGame({rows:9,cols:9,mines:10,seed:123}),40);
  const fallback={version:1,state,meta:{id:'best-record-fallback',difficulty:'easy',elapsed:5000,paused:true,assisted:false,generationMode:'noguess',generationStatus:'fallback'},settings:{difficulty:'hard',custom:{rows:16,cols:16,mines:40},clickMode:'reveal',cellSize:36,generationMode:'noguess'}};
  await page.addInitScript(({key,raw})=>{
    if(sessionStorage.getItem('mines-fallback-record-seeded'))return;
    localStorage.setItem(key,raw);sessionStorage.setItem('mines-fallback-record-seeded','1');
  },{key:GAME_KEY,raw:JSON.stringify(fallback)});
  await page.reload();await expect(best).toHaveText('—');await expect(context).toHaveText('简单 · 尝试无猜（已回退）');
  await expect(note).toContainText('仍不计普通随机纪录');
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),STATS_KEY)).toEqual(records);
  expect(errors).toEqual([]);
});
