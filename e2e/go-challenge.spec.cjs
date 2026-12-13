'use strict';
const {test,expect}=require('@playwright/test');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {confirmNewGameIfShown}=require('./go-helpers.cjs');
test.skip(({isMobile})=>isMobile,'本轮以桌面围棋为重点');
const KEY='ai-collection.go.game.v1';
const route=protocol=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/go/index.html')).href:'/games/go/index.html';
const saved=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.go.game.v1')));
for(const protocol of ['http','file']){
  test(`围棋 ${protocol} 极难25秒、首次警告、暂停刷新与再次超时`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install();await page.goto(route(protocol));await page.locator('#level-hard').click();await confirmNewGameIfShown(page);
    await expect(page.locator('#playerClock')).toBeVisible();
    await expect(page.locator('#playerTimeLeft')).toContainText('25');
    await page.clock.runFor(25100);
    await expect(page.locator('#playerTimeoutWarning')).toBeVisible();
    expect((await saved(page)).game.phase).toBe('playing');
    await expect(page.locator('#undoBtn')).toBeDisabled();
    await page.clock.runFor(5000);await page.locator('#pauseBtn').click();
    const remaining=await page.locator('#playerTimeLeft').textContent();
    await page.clock.runFor(12000);await expect(page.locator('#playerTimeLeft')).toHaveText(remaining);
    await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();
    await expect(page.locator('#playerTimeoutWarning')).toBeVisible();
    await page.locator('#resumeBtn').click();await page.clock.runFor(21000);
    const ended=await saved(page);expect(ended.game.phase).toBe('finished');expect(ended.game.reason).toBe('timeout');expect(ended.game.winner).toBe(2);
    await expect(page.locator('#undoBtn')).toBeDisabled();
    await page.keyboard.press('u');expect((await saved(page)).game.phase).toBe('finished');
    await page.reload();expect((await saved(page)).game.reason).toBe('timeout');
    await page.locator('#resetBtn').click();await confirmNewGameIfShown(page);await expect(page.locator('#playerTimeoutWarning')).toBeHidden();
    await page.locator('#level-medium').click();await confirmNewGameIfShown(page);await expect(page.locator('#playerClock')).toBeHidden();
    await page.clock.runFor(60000);expect((await saved(page)).game.phase).toBe('playing');
    expect(errors).toEqual([]);
  });
  test(`围棋 ${protocol} 菜单规则冻结倒计时、提示不重置`,async({page})=>{
    await page.clock.install();await page.goto(route(protocol));await page.locator('#level-hard').click();await confirmNewGameIfShown(page);
    await page.clock.runFor(4000);await page.locator('#allGamesButton').click();
    const menuTime=await page.locator('#playerTimeLeft').textContent();
    await page.clock.runFor(10000);await expect(page.locator('#playerTimeLeft')).toHaveText(menuTime);
    await page.locator('.collection-close').click();
    await page.locator('#rulesBtn').click();const rulesTime=await page.locator('#playerTimeLeft').textContent();
    await page.clock.runFor(10000);await expect(page.locator('#playerTimeLeft')).toHaveText(rulesTime);
    await page.locator('#closeRulesBtn').click();
    await page.clock.runFor(1000);const seconds=await page.locator('#playerTimeLeft').textContent();expect(parseFloat(seconds)).toBeLessThan(22);
    await page.locator('#hintBtn').click();await page.clock.runFor(100);
    expect(parseFloat(await page.locator('#playerTimeLeft').textContent())).toBeLessThan(22);
    await page.locator('#mode-local').click();await confirmNewGameIfShown(page);await expect(page.locator('#playerClock')).toBeHidden();
  });
  test(`围棋 ${protocol} 单方面标死电脑棋子不能确认胜负`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(route(protocol));
    const injected=await page.evaluate(key=>{
      const raw=JSON.parse(localStorage.getItem(key)),board=Array(81).fill(0);
      [0,1,9].forEach(i=>board[i]=1);[70,71,80].forEach(i=>board[i]=2);
      let game=GoEngine.createPosition({size:9,board});game=GoEngine.pass(GoEngine.pass(game).game).game;
      raw.game=game;raw.config={mode:'ai',side:1,level:'medium',size:9};raw.dead=[];raw.recorded=false;raw.paused=false;
      return raw;
    },KEY);
    await page.addInitScript(({key,raw})=>localStorage.setItem(key,JSON.stringify(raw)),{key:KEY,raw:injected});
    await page.reload();await expect(page.locator('#scoringPanel')).toBeVisible();
    await page.locator('#board [data-index="70"]').click();await page.locator('#confirmScoreBtn').click();
    await expect(page.locator('#scoringMessage')).toContainText(/争议|继续|不能|无法|未能/);
    expect((await saved(page)).game.phase).toBe('scoring');
    await expect(page.locator('#resumePlayBtn')).toBeEnabled();
    await page.locator('#resumePlayBtn').click();expect((await saved(page)).game.phase).toBe('playing');
    expect(errors).toEqual([]);
  });
  test(`围棋 ${protocol} 双人同一提案双确认、改标作废与结果明细`,async({page},info)=>{
    await page.goto(route(protocol));await page.locator('#mode-local').click();await confirmNewGameIfShown(page);
    await page.locator('#board [data-index="20"]').click();await page.locator('#board [data-index="60"]').click();
    await page.locator('#passBtn').click();await page.locator('#passBtn').click();
    await page.locator('#confirmScoreBtn').click();
    expect((await saved(page)).game.phase).toBe('scoring');
    await page.locator('#board [data-index="60"]').click();
    const proposal=(await saved(page)).game.proposal;expect(proposal.accepted['1']).toBe(false);expect(proposal.accepted['2']).toBe(false);
    await page.locator('#board [data-index="60"]').click();
    await page.locator('#confirmScoreBtn').click();await page.locator('#confirmWhiteBtn').click();
    expect((await saved(page)).game.phase).toBe('finished');
    await expect(page.locator('#scoringPanel')).toBeVisible();
    await expect(page.locator('#blackStones')).toHaveText('1');await expect(page.locator('#whiteStones')).toHaveText('1');
    await expect(page.locator('#scoreKomi')).toHaveText(/6.5/);await expect(page.locator('#scoringActions')).toBeHidden();
    await page.reload();await expect(page.locator('#scoringPanel')).toBeVisible();
    await page.screenshot({path:info.outputPath('score-details.png')});
  });
  test(`围棋 ${protocol} 真实10秒搜索中可暂停，旧结果隔离且AI不扣玩家时间`,async({page},info)=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      let api;Object.defineProperty(window,'GoAI',{configurable:true,get:()=>api,set:value=>{
        api={...value,async chooseMove(game,options){
          const result=await value.chooseMove(game,{...options,onProgress:progress=>{window.__goRealProgress=progress;options.onProgress?.(progress);}});
          window.__goResult=result.stats;return result;
        }};
      }});
    });
    await page.goto(route(protocol));
    const injected=await page.evaluate(key=>{
      const raw=JSON.parse(localStorage.getItem(key)),board=Array(361).fill(0);
      [60,61,79,80,288,289].forEach(i=>board[i]=1);[72,73,91,92,284,285].forEach(i=>board[i]=2);
      raw.game=GoEngine.createPosition({size:19,board});raw.config={mode:'ai',side:2,level:'hard',size:19};raw.paused=false;raw.recorded=false;
      raw.playerClock={version:1,remainingMs:25000,timeouts:0};return raw;
    },KEY);
    await page.addInitScript(({key,raw})=>localStorage.setItem(key,JSON.stringify(raw)),{key:KEY,raw:injected});
    await page.reload();await expect(page.locator('#boardThinking')).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>window.__goRealProgress?.nodes||0)).toBeGreaterThan(0);
    await expect(page.locator('#boardThinking')).toBeVisible();
    await expect(page.locator('#boardThinking')).toHaveText('AI Thinking...');
    await expect(page.locator('#playerTimeLeft')).toContainText('25.0');
    await page.screenshot({path:info.outputPath('thinking.png')});
    await page.locator('#pauseBtn').click();await expect(page.locator('#pauseCover')).toBeVisible();
    const before=(await saved(page)).game.board;await page.waitForTimeout(400);
    expect((await saved(page)).game.board).toEqual(before);await expect(page.locator('#playerTimeLeft')).toContainText('25.0');
    await page.locator('#resumeBtn').click();
    await expect(page.locator('#boardThinking')).toBeHidden({timeout:14000});
    const after=await saved(page);expect(after.game.history.filter(e=>e.type==='play').length).toBe(1);
    const result=await page.evaluate(()=>window.__goResult);expect(result.budgetMs).toBe(10000);expect(result.depth).toBeGreaterThanOrEqual(1);expect(result.elapsedMs).toBeLessThan(11500);
    expect(errors).toEqual([]);
  });
}
