'use strict';
const {confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/gomoku/engine.js');
const GAME='ai-collection.gomoku.game.v1',PREF='ai-games-gomoku-preferences-v1',STATS='yijing-gomoku-stats-v2';
const route=protocol=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/gomoku/index.html')).href:'/games/gomoku/index.html';
const sequence=points=>points.map(([r,c],i)=>({r,c,piece:i%2+1,no:i+1}));
test.skip(({isMobile})=>isMobile,'本轮验证桌面五子棋尺寸与极难悔棋规则');

async function seed(page,raw){
  await page.addInitScript(({raw,GAME,PREF,STATS})=>{
    if(sessionStorage.getItem('play-options-seeded'))return;
    localStorage.setItem(GAME,raw);
    localStorage.setItem(PREF,JSON.stringify({boardSize:9,sound:false,theme:'dark'}));
    localStorage.setItem(STATS,JSON.stringify({wins:7,losses:3,draws:1}));
    sessionStorage.setItem('play-options-seeded','yes');
  },{raw,GAME,PREF,STATS});
}

for(const protocol of ['http','file']){
  test(`${protocol} gomoku：移除9路、迁移旧局并保留13/15/19路`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const old=E.replay(9,sequence([[4,4],[4,5]]),'renju');
    await seed(page,E.serializeState(old,{mode:'local',difficulty:'sharp'}));
    await page.goto(route(protocol));
    expect(await page.locator('#boardSizeSelect option').evaluateAll(options=>options.map(o=>o.value))).toEqual(['13','15','19']);
    await expect(page.locator('#boardSizeSelect')).toHaveValue('15');
    await expect(page.locator('#board .cell')).toHaveCount(225);
    await expect(page.locator('#moveCount')).toHaveText('0');
    await expect(page.locator('#toast')).toContainText('9 × 9 棋盘已移除');
    await expect(page.locator('#forbiddenToggle')).toBeChecked();
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),STATS)).toEqual({wins:7,losses:3,draws:1});
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).size,GAME)).toBe(15);
    await page.reload();await expect(page.locator('#toast')).not.toContainText('9 × 9');
    for(const size of [13,19,15]){
      await page.locator('#boardSizeSelect').selectOption(String(size));await confirmNewGameIfShown(page);
      await expect(page.locator('#board .cell')).toHaveCount(size*size);
      await page.locator('#board [data-row="0"][data-col="0"]').click();
      await page.locator('#board [data-row="1"][data-col="0"]').click();
      await expect(page.locator('#undoBtn')).toBeEnabled();await page.locator('#undoBtn').click();
      await expect(page.locator('#moveCount')).toHaveText('1');
      await page.reload();await expect(page.locator('#boardSizeSelect')).toHaveValue(String(size));
      await expect(page.locator('#moveCount')).toHaveText('1');
    }
    expect(errors).toEqual([]);
  });

  for(const playerSide of ['black','white'])test(`${protocol} gomoku：极难${playerSide}禁悔棋，进阶恢复悔棋`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const points=[[7,7],[7,8],...(playerSide==='white'?[[6,7]]:[])],count=points.length;
    await seed(page,E.serializeState(E.replay(15,sequence(points)),{mode:'ai',difficulty:'sharp',playerSide}));
    await page.goto(route(protocol));
    await expect(page.locator('#undoBtn')).toBeDisabled();
    await expect(page.locator('#difficultyNote')).toContainText('不允许悔棋');
    await page.keyboard.press('u');await page.locator('#undoBtn').dispatchEvent('click');
    await expect(page.locator('#moveCount')).toHaveText(String(count));
    const during=await page.evaluate(()=>{
      document.querySelector('#board [data-row="6"][data-col="8"]').click();
      const before=document.getElementById('moveCount').textContent;
      const thinking=!document.getElementById('boardThinking').hidden;
      document.getElementById('undoBtn').dispatchEvent(new Event('click'));
      document.querySelector('#board .cell').dispatchEvent(new KeyboardEvent('keydown',{key:'u',bubbles:true}));
      return{before,after:document.getElementById('moveCount').textContent,thinking,disabled:document.getElementById('undoBtn').disabled};
    });
    expect(during).toEqual({before:String(count+1),after:String(count+1),thinking:true,disabled:true});
    await expect(page.locator('#moveCount')).toHaveText(String(count+2),{timeout:19000});
    await page.reload();await expect(page.locator('#moveCount')).toHaveText(String(count+2));
    await expect(page.locator('#undoBtn')).toBeDisabled();await page.keyboard.press('u');
    await expect(page.locator('#moveCount')).toHaveText(String(count+2));
    await page.locator('#difficulty-standard').click();await confirmNewGameIfShown(page);
    const initial=playerSide==='white'?1:0;
    await expect(page.locator('#moveCount')).toHaveText(String(initial),{timeout:13000});
    await expect(page.locator('#playerClock')).toBeHidden();
    const undone=await page.evaluate(()=>{
      document.querySelector('#board [data-row="6"][data-col="8"]').click();
      const enabled=!document.getElementById('undoBtn').disabled;
      document.getElementById('undoBtn').click();
      return{enabled,count:document.getElementById('moveCount').textContent};
    });
    expect(undone).toEqual({enabled:true,count:String(initial)});
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),STATS)).toEqual({wins:7,losses:3,draws:1});
    expect(errors).toEqual([]);
  });
}
