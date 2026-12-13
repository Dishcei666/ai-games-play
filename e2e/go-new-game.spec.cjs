'use strict';
const {test,expect}=require('@playwright/test');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const P=require('../games/go/puzzles.js');
const KEY='ai-collection.go.game.v1';
const route=p=>p==='file'?pathToFileURL(path.resolve(__dirname,'../games/go/index.html')).href:'/games/go/index.html';
const cell=(page,i)=>page.locator(`#board [data-index="${i}"]`);
const saved=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
test.skip(({isMobile})=>isMobile,'本轮验证桌面新局确认');
for(const protocol of ['http','file']){
  test(`围棋 ${protocol} 重开和设置先确认，取消保留棋局`,async({page})=>{
    await page.goto(route(protocol));await page.locator('#resetBtn').click();await expect(page.locator('#newGameDialog')).toBeVisible();await expect(page.locator('#cancelNewGameBtn')).toBeFocused();await page.locator('#cancelNewGameBtn').click();
    await page.locator('#mode-local').click();await page.locator('#confirmNewGameBtn').click();await cell(page,20).click();const original=await saved(page);
    await page.locator('#boardSizeSelect').selectOption('13');await expect(page.locator('#newGameDialog')).toBeVisible();await expect(page.locator('#newGameDescription')).toContainText('13路');expect((await saved(page)).config.size).toBe(19);expect((await saved(page)).game.board).toEqual(original.game.board);
    await page.keyboard.press('Escape');await expect(page.locator('#newGameDialog')).toBeHidden();expect((await saved(page)).game).toEqual(original.game);await expect(page.locator('#boardSizeSelect')).toHaveValue('19');
    await page.locator('#mode-ai').click();await expect(page.locator('#newGameDialog')).toBeVisible();await page.locator('#cancelNewGameBtn').click();await expect(page.locator('#mode-local')).toHaveAttribute('aria-pressed','true');
    await page.locator('#boardSizeSelect').selectOption('13');await page.locator('#confirmNewGameBtn').click();await expect(page.locator('#board button[data-index]')).toHaveCount(169);expect((await saved(page)).game.history).toEqual([]);
  });
  test(`围棋 ${protocol} 确认框冻结25秒时钟，解谜切题可取消`,async({page})=>{
    await page.clock.install();await page.goto(route(protocol));await page.locator('#level-hard').click();await page.locator('#confirmNewGameBtn').click();await page.clock.runFor(4000);
    await page.locator('#resetBtn').click();const remaining=await page.locator('#playerTimeLeft').textContent();const clock=(await saved(page)).playerClock;
    await page.clock.runFor(30000);await expect(page.locator('#playerTimeLeft')).toHaveText(remaining);expect((await saved(page)).playerClock).toEqual(clock);await expect(page.locator('#playerTimeoutWarning')).toBeHidden();
    await page.locator('#cancelNewGameBtn').click();await page.clock.runFor(1100);expect((await saved(page)).playerClock.remainingMs).toBeLessThan(clock.remainingMs);
    await page.locator('#mode-puzzle').click();await page.locator('#confirmNewGameBtn').click();
    await page.locator('#puzzleSelect').selectOption(String(P.list.findIndex(p=>p.id==='snapback')));await page.locator('#confirmNewGameBtn').click();await cell(page,10).click();await page.clock.runFor(500);await expect(cell(page,11).locator('.stone.white')).toHaveCount(1);
    const current=await saved(page);await page.locator('#nextPuzzleBtn').click();await expect(page.locator('#newGameDialog')).toBeVisible();await page.locator('#cancelNewGameBtn').click();expect((await saved(page)).puzzleSession).toBe(current.puzzleSession);
    await page.locator('#retryPuzzleBtn').click();await page.locator('#confirmNewGameBtn').click();await expect(page.locator('#puzzleVariationInfo')).toContainText('已走 0 手');
  });
  test(`围棋 ${protocol} AI思考中询问新局，取消重新思考并隔离旧结果`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{let api;Object.defineProperty(window,'GoAI',{configurable:true,get:()=>api,set:value=>{api={...value,chooseMove(...args){window.__starts=(window.__starts||0)+1;args[1]?.signal?.addEventListener('abort',()=>window.__aborts=(window.__aborts||0)+1,{once:true});if(window.__resetDuringAI){window.__resetDuringAI=false;queueMicrotask(()=>document.querySelector('#resetBtn').click());}return value.chooseMove(...args);}};}});});
    await page.goto(route(protocol));await page.evaluate(()=>window.__resetDuringAI=true);await cell(page,20).click();await expect(page.locator('#newGameDialog')).toBeVisible();await expect(page.locator('#board .stone.white')).toHaveCount(0);await page.waitForTimeout(200);expect(await page.evaluate(()=>window.__aborts)).toBeGreaterThan(0);
    await page.locator('#cancelNewGameBtn').click();await expect(page.locator('#board .stone.white')).toHaveCount(1,{timeout:12000});expect(await page.evaluate(()=>window.__starts)).toBeGreaterThanOrEqual(2);expect((await saved(page)).game.history.filter(e=>e.type==='play')).toHaveLength(2);
    await page.locator('#resetBtn').click();await page.locator('#confirmNewGameBtn').click();await page.evaluate(()=>window.__resetDuringAI=true);await cell(page,20).click();await expect(page.locator('#newGameDialog')).toBeVisible();await page.locator('#confirmNewGameBtn').click();await page.waitForTimeout(300);await expect(page.locator('#board .stone.black,#board .stone.white')).toHaveCount(0);expect(errors).toEqual([]);
  });
}
