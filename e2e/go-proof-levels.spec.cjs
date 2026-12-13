'use strict';
const {confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const {pathToFileURL}=require('node:url'),path=require('node:path'),P=require('../games/go/puzzles.js');
test.skip(({isMobile})=>isMobile,'本轮验证桌面解谜范围与兼容');
const route=p=>p==='file'?pathToFileURL(path.resolve(__dirname,'../games/go/index.html')).href:'/games/go/index.html';
for(const protocol of ['http','file']){
  test(`围棋 ${protocol} 三类证明范围和参考首着可见`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(route(protocol));await page.locator('#mode-puzzle').click();await confirmNewGameIfShown(page);
    await expect(page.locator('#puzzleProofInfo')).toContainText('收录变化');
    await page.locator('#puzzleSelect').selectOption(String(P.list.findIndex(p=>p.id==='snapback')));await confirmNewGameIfShown(page);await expect(page.locator('#puzzleProofInfo')).toContainText('防方全盘');await expect(page.locator('#puzzleProofInfo')).toContainText('未宣称唯一解');
    await page.locator('#puzzleSelect').selectOption(String(P.list.findIndex(p=>p.id==='two-eyes')));await confirmNewGameIfShown(page);await expect(page.locator('#puzzleProofInfo')).toContainText('全盘全防守');
    expect(errors).toEqual([]);
  });
  test(`围棋 ${protocol} 旧未知变化获得反驳后保留原步与最好星级`,async({page})=>{
    await page.addInitScript(()=>{
      if(sessionStorage.getItem('go-proof-migration'))return;sessionStorage.setItem('go-proof-migration','1');
      localStorage.setItem('ai-collection.go.game.v1',JSON.stringify({version:2,config:{mode:'puzzle',side:1,level:'medium',size:9},puzzleId:'one-liberty',puzzleIndex:0,puzzleSession:JSON.stringify({version:1,puzzleId:'one-liberty',puzzleVersion:2,path:[80],errors:0,hintLevel:0}),paused:false}));
      localStorage.setItem('ai-collection.go.progress.v2',JSON.stringify({version:2,records:{'one-liberty':{completed:true,legacyCompleted:false,bestStars:3,attempts:1,errors:0,maxHintLevel:0}}}));
    });
    await page.goto(route(protocol));await expect(page.locator('#puzzleVariationInfo')).toContainText('已走 1 手');await expect(page.locator('#showRefutationBtn')).toBeVisible();await expect(page.locator('#puzzleStars')).toContainText('最好 ★★★');await expect(page.locator('#puzzleStars')).toContainText('本次错误 1');
    await page.reload();await expect(page.locator('#puzzleStars')).toContainText('本次错误 1');
    const record=await page.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.go.progress.v2')).records['one-liberty']);expect(record.errors).toBe(1);expect(record.bestStars).toBe(3);
  });
}
