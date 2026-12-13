'use strict';
const {test,expect} = require('@playwright/test');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const catalog = require('../assets/catalog.js');
const {confirmNewGameIfShown}=require('./go-helpers.cjs');
test.skip(({isMobile})=>isMobile,'本轮优先桌面离线围棋');
const route = protocol=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/go/index.html')).href:'/games/go/index.html';
const key='ai-collection.go.game.v1';
const cell=(page,index)=>page.locator(`#board [data-index="${index}"]`);
const board=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.go.game.v1')).game).then(raw=>typeof raw==='string'?JSON.parse(raw):raw);

for(const protocol of ['http','file']){
  test(`围棋 ${protocol} 双人提子、悔棋、点目与恢复`,async({page},info)=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(route(protocol));
    await page.locator('#mode-local').click();await confirmNewGameIfShown(page);
    await page.locator('#boardSizeSelect').selectOption('9');await confirmNewGameIfShown(page);
    await expect(page.locator('#board button[data-index]')).toHaveCount(81);
    for(const index of [31,40,39,0,41,2,49])await cell(page,index).click();
    await expect(cell(page,40).locator('.stone.white')).toHaveCount(0);
    await expect(cell(page,49).locator('.stone.black')).toHaveCount(1);
    const captured=await board(page);expect(captured.captures['1']).toBe(1);
    await page.locator('#undoBtn').click();
    await expect(cell(page,40).locator('.stone.white')).toHaveCount(1);
    await cell(page,49).click();
    await page.reload();
    expect((await board(page)).board).toEqual(captured.board);
    await page.locator('#passBtn').click();await page.locator('#passBtn').click();
    await expect(page.locator('#scoringPanel')).toBeVisible();
    expect((await board(page)).phase).toBe('scoring');
    await cell(page,31).click();
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).game.proposal.dead,key)).toContain(31);
    await cell(page,31).click();
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).game.proposal.dead,key)).toEqual([]);
    await page.locator('#resumePlayBtn').click();
    await expect(page.locator('#scoringPanel')).toBeHidden();
    expect((await board(page)).phase).toBe('playing');
    await page.locator('#passBtn').click();await page.locator('#passBtn').click();
    await page.locator('#confirmScoreBtn').click();
    await page.locator('#confirmWhiteBtn').click();
    expect((await board(page)).phase).toBe('finished');
    await page.reload();expect((await board(page)).phase).toBe('finished');
    await page.screenshot({path:info.outputPath('scored.png')});expect(errors).toEqual([]);
  });
  test(`围棋 ${protocol} 真实人机、暂停取消、重开隔离与菜单`,async({page},info)=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      let api;
      Object.defineProperty(window,'GoAI',{configurable:true,get:()=>api,set:value=>{
        api={...value,chooseMove(...args){
          window.__goSearchStarts=(window.__goSearchStarts||0)+1;
          const pending=value.chooseMove(...args);
          if(window.__pauseGo){window.__pauseGo=false;queueMicrotask(()=>document.getElementById('pauseBtn').click());}
          return pending;
        }};
      }});
    });
    await page.goto(route(protocol));
    await page.locator('#boardSizeSelect').selectOption('9');await confirmNewGameIfShown(page);
    await page.locator('#level-medium').click();
    await page.evaluate(()=>window.__pauseGo=true);
    await cell(page,20).click();
    await expect(page.locator('#pauseCover')).toBeVisible();
    expect(await page.evaluate(()=>window.__goSearchStarts)).toBeGreaterThan(0);
    const paused=(await board(page)).board;
    await page.waitForTimeout(500);expect((await board(page)).board).toEqual(paused);
    await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();
    await page.locator('#resumeBtn').click();
    await expect(page.locator('#board .stone.white')).toHaveCount(1,{timeout:12000});
    await expect(page.locator('#boardThinking')).toBeHidden();
    await page.locator('#undoBtn').click();
    await expect(page.locator('#board .stone.black,#board .stone.white')).toHaveCount(0);
    await cell(page,20).click();
    await page.locator('#resetBtn').click();await confirmNewGameIfShown(page);
    await page.waitForTimeout(1800);
    await expect(page.locator('#board .stone.black,#board .stone.white')).toHaveCount(0);
    await page.locator('#allGamesButton').click();
    await expect(page.locator('#collectionMenu .collection-menu-item')).toHaveCount(catalog.length);
    await page.locator('.collection-close').click();
    await page.locator('#side-white').click();await confirmNewGameIfShown(page);
    await expect(page.locator('#board .stone.black')).toHaveCount(1,{timeout:12000});
    await page.screenshot({path:info.outputPath('ai.png')});expect(errors).toEqual([]);
  });
  test(`围棋 ${protocol} 解谜答题、错误重试与进度`,async({page},info)=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(route(protocol));await page.locator('#mode-puzzle').click();await confirmNewGameIfShown(page);
    await expect(page.locator('#puzzleSelect')).toBeVisible();
    expect(await page.locator('#puzzleSelect option').count()).toBe(24);
    await cell(page,79).click();
    await expect(page.locator('#puzzleFeedback')).toContainText('尚未验证');
    await page.locator('#retryPuzzleBtn').click();await confirmNewGameIfShown(page);
    await page.locator('#hintBtn').click();
    await expect(page.locator('#puzzleHintText')).toContainText('思路提示');
    await expect(page.locator('#board .hint')).toHaveCount(0);
    await page.locator('#hintBtn').click();
    await expect(page.locator('#puzzleHintText')).toContainText('区域提示');
    await page.locator('#hintBtn').click();
    const hint=page.locator('#board .hint').first();
    await expect(hint).toBeVisible();
    await hint.locator('xpath=ancestor-or-self::button').click();
    await expect(page.locator('#puzzleFeedback')).toContainText(/正确|完成|成功|解开/);
    await page.locator('#nextPuzzleBtn').click();
    const selected=await page.locator('#puzzleSelect').inputValue();
    await page.locator('#retryPuzzleBtn').click();await confirmNewGameIfShown(page);
    await page.reload();await expect(page.locator('#mode-puzzle')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#puzzleSelect')).toHaveValue(selected);
    await page.screenshot({path:info.outputPath('puzzle.png')});expect(errors).toEqual([]);
  });
  test(`围棋 ${protocol} 提示计算时落子或停手仍能获得电脑回应`,async({page})=>{
    await page.addInitScript(()=>{
      let api;
      Object.defineProperty(window,'GoAI',{configurable:true,get:()=>api,set:value=>{
        api={...value,chooseMove(...args){
          const task=value.chooseMove(...args);
          if(window.__goActionDuringHint){
            const action=window.__goActionDuringHint;window.__goActionDuringHint=null;
            queueMicrotask(()=>document.querySelector(action).click());
          }
          return task;
        }};
      }});
    });
    await page.goto(route(protocol));
    await page.evaluate(()=>window.__goActionDuringHint='#board [data-index="20"]');
    await page.locator('#hintBtn').click();
    await expect(page.locator('#board .stone.black')).toHaveCount(1);
    await expect(page.locator('#board .stone.white')).toHaveCount(1);
    await page.locator('#resetBtn').click();await confirmNewGameIfShown(page);
    await page.evaluate(()=>window.__goActionDuringHint='#passBtn');
    await page.locator('#hintBtn').click();
    await expect(page.locator('#board .stone.white')).toHaveCount(1);
    expect((await board(page)).history[0].type).toBe('pass');
    await expect(page.locator('#boardThinking')).toBeHidden();
  });
}
test('围棋 桌面尺寸、棋盘键盘操作及导航顺序',async({page},info)=>{
  await page.setViewportSize({width:1366,height:768});
  await page.goto('/games/go/index.html');
  expect((await page.locator('#siteNav a').allTextContents()).slice(1,6)).toEqual(['围棋','五子棋','中国象棋','中国军棋','扫雷']);
  await page.locator('#mode-local').click();await confirmNewGameIfShown(page);
  for(const size of [9,13,19]){
    await page.locator('#boardSizeSelect').selectOption(String(size));await confirmNewGameIfShown(page);
    await expect(page.locator('#board button[data-index]')).toHaveCount(size*size);
    const bounds=await page.locator('#board').boundingBox();
    expect(bounds.width).toBeGreaterThan(400);expect(bounds.y+bounds.height).toBeLessThanOrEqual(768);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
    await page.screenshot({path:info.outputPath(`board-${size}.png`)});
  }
  await cell(page,0).focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
  await expect(cell(page,1).locator('.stone.black')).toHaveCount(1);
});
