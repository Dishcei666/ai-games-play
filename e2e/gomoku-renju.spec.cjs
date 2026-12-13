'use strict';
const {confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/gomoku/engine.js');
const ROOT=path.resolve(__dirname,'..'),GAME_KEY='ai-collection.gomoku.game.v1',STATS_KEY='yijing-gomoku-stats-v2';
const cross=[[7,6],[0,0],[7,8],[0,2],[6,7],[2,0],[8,7],[2,2]];
const whiteCross=[[0,0],[7,6],[0,2],[7,8],[2,0],[6,7],[2,2],[8,7],[0,4]];
test.skip(({isMobile})=>isMobile,'当前优先验证桌面离线禁手和玩家时限');

function gameFrom(sequence,rule='renju'){
  return E.replay(15,sequence.map(([r,c],index)=>({r,c,piece:index%2+1,no:index+1})),rule);
}
function saved(sequence,meta={}){
  return E.serializeState(gameFrom(sequence),{mode:'local',playerSide:'black',difficulty:'standard',elapsed:0,round:1,openingIndex:0,playerTimeRemainingMs:15000,...meta});
}
const cell=(page,r,c)=>page.locator(`#board [data-row="${r}"][data-col="${c}"]`);
const seconds=page=>page.locator('#playerTimeLeft').textContent().then(text=>Number.parseFloat(text));
async function navigate(page,protocol,raw=null,token='initial',stats=null){
  if(raw)await page.addInitScript(({raw,token,stats})=>{
    // Seed only this navigation. Refresh must exercise the application's real save.
    if(sessionStorage.getItem(token)==='seeded')return;
    localStorage.setItem('ai-collection.gomoku.game.v1',raw);
    if(stats)localStorage.setItem('yijing-gomoku-stats-v2',JSON.stringify(stats));
    sessionStorage.setItem(token,'seeded');
  },{raw,token,stats});
  await page.goto(protocol==='file'?pathToFileURL(path.join(ROOT,'games/gomoku/index.html')).href:'/games/gomoku/index.html');
}

for(const protocol of ['file','http']){
  test(`${protocol} gomoku：禁手高手真实搜索可取消且菜单保持响应`,async({page},info)=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.__renjuSearches=[];window.__renjuLongTasks=[];let api;
      if(window.PerformanceObserver&&PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(list=>{window.__renjuLongTasks.push(...list.getEntries().map(item=>item.duration));}).observe({type:'longtask'});
      Object.defineProperty(window,'GomokuSearch',{configurable:true,get:()=>api,set:value=>{
        api={...value,createClient:options=>{
          const client=value.createClient(options);
          return{...client,search:async params=>{
            const call={pending:true,rule:params.rule};window.__renjuSearches.push(call);
            try{return await client.search(params);}catch(error){call.aborted=error.name==='AbortError';throw error;}finally{call.pending=false;}
          }};
        }};
      }});
    });
    await navigate(page,protocol,saved([[7,7],[7,8],[8,5],[5,8]],{mode:'ai',playerSide:'white',difficulty:'sharp'}));
    await expect.poll(()=>page.evaluate(()=>window.__renjuSearches.at(-1)?.pending)).toBe(true);
    const started=Date.now();
    const wasPending=await page.evaluate(()=>{
      if(!window.__renjuSearches.at(-1)?.pending)return false;
      document.getElementById('allGamesButton').click();return true;
    });
    expect(wasPending).toBe(true);await expect(page.locator('#collectionMenu')).toBeVisible();
    const menuMs=Date.now()-started;expect(menuMs).toBeLessThan(750);
    await expect.poll(()=>page.evaluate(()=>window.__renjuSearches.at(-1))).toMatchObject({pending:false,aborted:true,rule:'renju'});
    await expect(page.locator('#moveCount')).toHaveText('4');
    await page.waitForTimeout(100);await page.locator('.collection-close').click();
    // Changing to the human's black side resets and cancels the resumed job.
    await expect.poll(()=>page.evaluate(()=>window.__renjuSearches.at(-1)?.pending)).toBe(true);
    const resetWhilePending=await page.evaluate(()=>{
      if(!window.__renjuSearches.at(-1)?.pending)return false;
      const select=document.getElementById('sideSelect');select.value='black';select.dispatchEvent(new Event('change',{bubbles:true}));return true;
    });
    expect(resetWhilePending).toBe(true);await confirmNewGameIfShown(page);await expect(page.locator('#moveCount')).toHaveText('0');
    await expect.poll(()=>page.evaluate(()=>window.__renjuSearches.at(-1))).toMatchObject({pending:false,aborted:true});
    await page.waitForTimeout(15500);await expect(page.locator('#moveCount')).toHaveText('0');
    const maxLongTaskMs=await page.evaluate(()=>Math.max(0,...window.__renjuLongTasks));expect(maxLongTaskMs).toBeLessThan(450);
    fs.writeFileSync(info.outputPath('renju-cancellation.json'),JSON.stringify({protocol,wasPending,resetWhilePending,menuMs,maxLongTaskMs},null,2));
    expect(errors).toEqual([]);
  });

  test(`${protocol} gomoku：禁手开关、合法提示、黑方三三与白方自由落子`,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await navigate(page,protocol);
    await expect(page.locator('#forbiddenToggle')).not.toBeChecked();
    await page.locator('#modeSelect-local').click();await confirmNewGameIfShown(page);
    await cell(page,7,7).click();await expect(page.locator('#moveCount')).toHaveText('1');
    await page.locator('#forbiddenToggle').click();await confirmNewGameIfShown(page);
    await expect(page.locator('#moveCount')).toHaveText('0');
    await expect(page.locator('#ruleSummary')).toContainText('三三');
    await page.reload();await expect(page.locator('#forbiddenToggle')).toBeChecked();
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('ai-games-gomoku-preferences-v1')).rule)).toBe('renju');
    await expect(page.locator('#playerClock')).toBeHidden();

    await navigate(page,protocol,saved(cross),'black-three');
    await expect(page.locator('#moveCount')).toHaveText('8');
    await cell(page,7,7).click();
    await expect(page.locator('#toast')).toContainText('三三');
    await expect(page.locator('#moveCount')).toHaveText('8');
    await expect(cell(page,7,7).locator('.stone')).not.toHaveClass(/black|white/);
    await page.locator('#hintBtn').click();
    const hint=page.locator('#board .cell').filter({has:page.locator('.stone.hint')});
    await expect(hint).toHaveCount(1);
    const point=await hint.evaluate(el=>({r:Number(el.dataset.row),c:Number(el.dataset.col)}));
    expect(E.isLegalMove(gameFrom(cross).grid,point.r,point.c,1,'renju')).toBe(true);
    expect(point).not.toEqual({r:7,c:7});
    await expect(page.locator('#moveCount')).toHaveText('8');

    await navigate(page,protocol,saved(whiteCross),'white-three');
    await cell(page,7,7).click();await expect(page.locator('#moveCount')).toHaveText('10');
    await expect(cell(page,7,7).locator('.stone')).toHaveClass(/white/);
    await page.locator('#undoBtn').click();await expect(page.locator('#moveCount')).toHaveText('9');
    await expect(page.locator('#forbiddenToggle')).toBeChecked();
    expect(errors).toEqual([]);
  });

  test(`${protocol} gomoku：AI 执黑也遵守禁手`,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await navigate(page,protocol,saved(cross,{mode:'ai',playerSide:'white',difficulty:'casual'}));
    await expect(page.locator('#moveCount')).toHaveText('9',{timeout:19000});
    const raw=await page.evaluate(key=>localStorage.getItem(key),GAME_KEY),restored=E.deserializeState(raw).game;
    const move=restored.history.at(-1);
    expect(move.piece).toBe(1);
    expect(E.isLegalMove(gameFrom(cross).grid,move.r,move.c,1,'renju')).toBe(true);
    expect({r:move.r,c:move.c}).not.toEqual({r:7,c:7});
    expect(restored.rule).toBe('renju');
    expect(errors).toEqual([]);
  });

  test(`${protocol} gomoku：禁手黑方只能封一处时仍报告双成五`,async({page})=>{
    const game=E.replay(19,[[6,6],[9,7],[7,6],[9,8],[10,6],[9,9],[11,6],[0,0],[8,6],[9,10]].map(([r,c],i)=>({r,c,piece:i%2+1})),'renju');
    const raw=E.serializeState(game,{mode:'ai',playerSide:'white',difficulty:'standard'});
    await navigate(page,protocol,raw);
    await expect(page.locator('#moveCount')).toHaveText('11');
    await expect(page.locator('#thinkingText')).toHaveText('对手有多个成五点，单手无法全部封堵');
    const restored=E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),GAME_KEY)).game;
    expect(restored.lastMove).toEqual({r:9,c:11});
    expect(E.play(restored,9,6).winner).toBe(2);
  });

  test(`${protocol} gomoku：高手玩家倒计时暂停、恢复和换手`,async({page},info)=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await navigate(page,protocol,saved(cross,{mode:'ai',difficulty:'sharp',playerTimeRemainingMs:6500}));
    await expect(page.locator('#playerClock')).toBeVisible();
    await expect(page.locator('#difficultyNote')).toContainText('玩家每手');
    const first=await seconds(page);expect(first).toBeGreaterThan(0);expect(first).toBeLessThanOrEqual(6.5);
    await cell(page,7,7).click();await expect(page.locator('#toast')).toContainText('三三');
    await page.locator('#hintBtn').click();
    const afterHint=await seconds(page);expect(afterHint).toBeLessThanOrEqual(first);
    await expect(page.locator('#moveCount')).toHaveText('8');
    await page.locator('#allGamesButton').click();await expect(page.locator('#collectionMenu')).toBeVisible();
    await expect(page.locator('#playerClockStatus')).toContainText('已暂停');
    const frozen=await seconds(page);await page.waitForTimeout(450);expect(await seconds(page)).toBe(frozen);
    await page.locator('.collection-close').click();
    await expect.poll(()=>seconds(page)).toBeLessThan(frozen);
    await page.reload();
    const restored=await seconds(page);expect(restored).toBeGreaterThan(0);expect(restored).toBeLessThanOrEqual(frozen);
    // A legal move starts the computer's turn without spending the next player's time.
    await page.locator('#hintBtn').click();
    const hint=page.locator('#board .cell').filter({has:page.locator('.stone.hint')});
    const switched=await hint.evaluate(el=>{el.click();return{status:document.getElementById('playerClockStatus').textContent,left:document.getElementById('playerTimeLeft').textContent};});
    expect(switched.status).toContain('AI 思考中');expect(Number.parseFloat(switched.left)).toBe(15);
    await expect(page.locator('#moveCount')).toHaveText('10',{timeout:19000});
    const nextTurn=await seconds(page);expect(nextTurn).toBeGreaterThan(13);expect(nextTurn).toBeLessThanOrEqual(15);
    await page.screenshot({path:info.outputPath('gomoku-player-clock.png'),fullPage:true});
    const budget=await page.evaluate(async()=>{
      const grid=Array.from({length:15},()=>Array(15).fill(0));
      const result=await NovaEngine.createEngine().search({grid,piece:1,difficulty:'sharp',rule:'renju'});
      return{budgetMs:result.budgetMs,elapsed:result.elapsed,source:result.source};
    });
    expect(budget.budgetMs).toBe(15000);
    expect(budget.elapsed).toBeLessThan(1500); // The opening book may return before its ceiling.
    fs.writeFileSync(info.outputPath('player-clock.json'),JSON.stringify({protocol,first,afterHint,frozen,restored,nextTurn,budget},null,2));
    expect(errors).toEqual([]);
  });

  test(`${protocol} gomoku：首次超时警告、再次超时判负、刷新后仍禁止悔棋`,async({page},info)=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const stats={wins:3,losses:4,draws:5};
    await navigate(page,protocol,saved([[7,7],[7,8]],{mode:'ai',difficulty:'sharp',playerTimeRemainingMs:800}),'timeout',stats);
    await expect(page.locator('#statusText')).toHaveText('首次超时，已警告',{timeout:4000});
    await expect(page.locator('#playerTimeoutWarning')).toBeVisible();await expect(page.locator('#losses')).toHaveText('4');
    const warned=E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),GAME_KEY));
    expect(warned.game.gameOver).toBe(false);expect(warned.meta.playerTimeouts).toBe(1);expect(warned.meta.playerTimeRemainingMs).toBeGreaterThan(13000);
    await page.screenshot({path:info.outputPath('gomoku-first-timeout-warning.png')});
    await page.locator('#allGamesButton').click();const frozen=await seconds(page);await page.waitForTimeout(300);expect(await seconds(page)).toBe(frozen);
    await page.locator('.collection-close').click();await page.reload();
    await expect(page.locator('#playerTimeoutWarning')).toBeVisible();expect(await seconds(page)).toBeLessThanOrEqual(frozen);
    expect(E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),GAME_KEY)).meta.playerTimeouts).toBe(1);
    await expect(page.locator('#statusText')).toHaveText('第二次超时，Nova 获胜',{timeout:18000});
    await expect(page.locator('#playerClockStatus')).toHaveText('第二次超时 · 本局判负');
    await expect(page.locator('#losses')).toHaveText('5');await expect(page.locator('#moveCount')).toHaveText('2');
    await cell(page,6,6).click();await expect(page.locator('#moveCount')).toHaveText('2');
    const savedGame=E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),GAME_KEY)).game;
    expect(savedGame.gameOver).toBe(true);expect(savedGame.winner).toBe(2);expect(savedGame.endReason).toBe('timeout');
    await page.reload();await expect(page.locator('#statusText')).toHaveText('第二次超时，Nova 获胜');
    await page.waitForTimeout(250);await expect(page.locator('#losses')).toHaveText('5');
    await expect(page.locator('#hintBtn')).toBeDisabled();
    await expect(page.locator('#undoBtn')).toBeDisabled();
    await page.keyboard.press('u');await page.locator('#undoBtn').dispatchEvent('click');
    await expect(page.locator('#moveCount')).toHaveText('2');await expect(page.locator('#losses')).toHaveText('5');
    await expect(page.locator('#statusText')).toHaveText('第二次超时，Nova 获胜');
    expect(E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),GAME_KEY)).meta.playerTimeouts).toBe(2);
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),STATS_KEY)).toEqual({...stats,losses:5});
    await page.locator('#modeSelect-local').click();await confirmNewGameIfShown(page);await expect(page.locator('#playerClock')).toBeHidden();
    expect(errors).toEqual([]);
  });
}
