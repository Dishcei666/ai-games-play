'use strict';
const {test,expect}=require('@playwright/test');
const {pathToFileURL}=require('node:url'),path=require('node:path');
test.skip(({isMobile})=>isMobile,'桌面点目确认回归');
for(const protocol of ['http','file'])for(const settled of [false,true]){
  test(`围棋 ${protocol} 空死子提案${settled?'已定后接受':'未定时拒绝'}`,async({page})=>{
    const route=protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/go/index.html')).href:'/games/go/index.html';
    const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(route);
    const raw=await page.evaluate(settled=>{
      const board=Array(81).fill(settled?1:0);
      if(settled){for(let r=0;r<9;r++)for(let c=5;c<9;c++)board[r*9+c]=2;for(const i of [10,28,16,34])board[i]=0;}
      else{for(const i of [0,1,9])board[i]=1;for(const i of [70,71,80])board[i]=2;}
      const game=GoEngine.pass(GoEngine.pass(GoEngine.createPosition({size:9,board})).game).game;
      return{...JSON.parse(localStorage.getItem('ai-collection.go.game.v1')),game,config:{mode:'ai',side:1,level:'medium',size:9},recorded:false,paused:false};
    },settled);
    await page.addInitScript(raw=>{if(!sessionStorage.getItem('go-settlement-loaded')){localStorage.setItem('ai-collection.go.game.v1',JSON.stringify(raw));sessionStorage.setItem('go-settlement-loaded','1');}},raw);
    await page.reload();await page.locator('#confirmScoreBtn').click();
    if(settled){await expect(page.locator('#scoringTitle')).toContainText('最终结果');await expect(page.locator('#scoreSummary')).toContainText('胜');}
    else{await expect(page.locator('#scoringMessage')).toContainText('继续行棋');await expect(page.locator('#resumePlayBtn')).toBeEnabled();}
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.go.game.v1')));
    expect(stored.game.phase).toBe(settled?'finished':'scoring');expect(stored.game.proposal.dead).toEqual([]);
    if(!settled)expect(stored.game.winner).toBeNull();
    await page.reload();await expect(page.locator('#scoringTitle')).toContainText(settled?'最终结果':'尚未结算');expect(errors).toEqual([]);
  });
}
