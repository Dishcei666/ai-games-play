'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const STATS='ai-collection.tetris.stats.v1';
const legacy={version:1,classic:{1:12345,5:67890,10:0},versus:{easy:{wins:1,losses:2,draws:0},medium:{wins:3,losses:4,draws:1},hard:{wins:7,losses:2,draws:0}},counted:['legacy-round']};
test.skip(({isMobile})=>isMobile,'本轮优先桌面最高分可见性');

for(const protocol of ['http','file'])test(`俄罗斯方块：${protocol} 最高分首屏可见并与当前等级和模式对应`,async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({key,stats})=>{
    if(sessionStorage.getItem('tetris-record-seeded'))return;
    localStorage.setItem(key,JSON.stringify(stats));sessionStorage.setItem('tetris-record-seeded','1');
  },{key:STATS,stats:legacy});
  await page.goto(protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/tetris/index.html')).href:'/games/tetris/index.html');
  const card=page.locator('#bestRecordPanel'),best=page.locator('#bestValue'),label=page.locator('#bestLabel'),scope=page.locator('#recordScope');
  await expect(card).toBeVisible();await expect(card.locator('#bestValue')).toHaveCount(1);
  await expect(label).toContainText('最高分');await expect(best).toHaveText('12,345');await expect(scope).toContainText('起始 1 级');
  const bounds=await card.boundingBox(),button=await page.locator('#newGameButton').boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);expect(bounds.y+bounds.height).toBeLessThan(page.viewportSize().height);
  expect(bounds.y+bounds.height).toBeLessThanOrEqual(button.y);
  expect(await best.evaluate(el=>Number.parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(30);
  await page.locator('#startLevelSelect').selectOption('5');await page.locator('#confirmActionButton').click();
  await expect(best).toHaveText('67,890');await expect(scope).toContainText('起始 5 级');
  await page.reload();await expect(best).toHaveText('67,890');await expect(scope).toContainText('起始 5 级');
  await page.screenshot({path:info.outputPath('tetris-best-record-'+protocol+'.png'),fullPage:true});
  // A real hard drop immediately refreshes the high score for an empty bucket.
  await page.locator('#startLevelSelect').selectOption('2');await page.locator('#confirmActionButton').click();await expect(best).toHaveText('0');
  await page.locator('#startButton').click();await page.locator('#board1').press('Space');
  await expect(best).not.toHaveText('0');await page.locator('#pauseButton').click();
  await expect(best).toHaveText(await page.locator('#score1').textContent());
  const newBest=await best.textContent();await page.reload();await expect(best).toHaveText(newBest);
  // A win count and same-screen identity must never masquerade as a classic score.
  await page.locator('[data-mode="versus"]').click();await page.locator('#confirmActionButton').click();await expect(label).toContainText('胜场');
  await expect(best).toHaveText('3');await expect(scope).toContainText('进阶');
  await page.locator('[data-ai="hard"]').click();await page.locator('#confirmActionButton').click();await expect(best).toHaveText('7');await expect(scope).toContainText('高手');
  await page.locator('#opponentSelect').selectOption('local');await page.locator('#confirmActionButton').click();
  await expect(label).toHaveText('同屏双人');await expect(best).toHaveText('P1 / P2');
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),STATS);
  for(const level of [1,5,10])expect(saved.classic[level]).toBe(legacy.classic[level]);
  expect(saved.versus).toEqual(legacy.versus);expect(saved.counted).toEqual(legacy.counted);
  expect(errors).toEqual([]);
});
