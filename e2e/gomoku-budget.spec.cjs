'use strict';
const {confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test'),path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/gomoku/engine.js');
const {searchPositions}=require('../games/gomoku/benchmarks/strength-20261102.cjs');
const ROOT=path.resolve(__dirname,'..'),KEY='ai-collection.gomoku.game.v1';
test.skip(({isMobile})=>isMobile,'本轮检验桌面十五秒后台/离线计算');
for(const protocol of ['http','file'])for(const rule of ['freestyle','renju'])test(`${protocol} ${rule}：十五秒真实搜索、玩家15秒独立、计算中暂停重开`,async({page},info)=>{
  test.setTimeout(60000);
  const game=searchPositions.find(item=>item.id===`quiet-19-${rule}`).createGame();
  const raw=E.serializeState(game,{mode:'ai',playerSide:'white',difficulty:'sharp',elapsed:0,round:1,openingIndex:0,playerTimeRemainingMs:15000});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({raw,key,forceFallback})=>{
    localStorage.setItem(key,raw);localStorage.setItem('ai-games-gomoku-preferences-v1',JSON.stringify({sound:false}));
    const probe=window.__budgetProbe={calls:[],workers:0,ticks:0,longTasks:[]};
    const NativeWorker=window.Worker;window.Worker=class extends NativeWorker{constructor(...args){if(forceFallback)throw Error('Regression: explicit offline Worker restriction');super(...args);probe.workers++;}};
    setInterval(()=>{if(probe.calls.some(c=>c.pending))probe.ticks++;},20);
    if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(list=>{for(const e of list.getEntries())if(probe.calls.some(c=>e.startTime>=c.started&&e.startTime<=(c.ended??Infinity)))probe.longTasks.push(e.duration);}).observe({type:'longtask',buffered:true});
    let api;Object.defineProperty(window,'GomokuSearch',{configurable:true,get:()=>api,set:value=>{
      api={...value,createClient:options=>{
        const client=value.createClient(options);return{...client,search:async params=>{
          const call={pending:true,started:performance.now(),progress:0};probe.calls.push(call);
          try{
            const result=await client.search({...params,onProgress:data=>{call.progress++;call.lastProgress=data;params.onProgress?.(data);}});
            call.result=result;call.playerLeftAtCompletion=Number.parseFloat(document.getElementById('playerTimeLeft').textContent);return result;
          }catch(error){call.aborted=error.name==='AbortError';throw error;}finally{call.pending=false;call.ended=performance.now();}
        }};
      }};
    }});
  },{raw,key:KEY,forceFallback:protocol==='file'});
  await page.goto(protocol==='file'?pathToFileURL(path.join(ROOT,'games/gomoku/index.html')).href:'/games/gomoku/index.html');
  await expect(page.locator('#difficultyNote')).toContainText('AI 最多思考 15 秒');
  await expect(page.locator('#moveCount')).toHaveText('9',{timeout:19000});
  const first=await page.evaluate(()=>window.__budgetProbe.calls[0]);
  expect(first.result.requestedBudgetMs).toBe(15000);expect(first.result.budgetMs).toBeGreaterThan(14800);expect(first.result.budgetMs).toBeLessThanOrEqual(15000);
  expect(first.playerLeftAtCompletion).toBe(15);expect(first.ended-first.started).toBeLessThan(17500);
  expect(first.progress).toBeGreaterThan(0);await expect(page.locator('#playerTimeoutWarning')).toBeHidden();
  const restored=E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),KEY)).game,last=restored.history.at(-1);
  expect(E.isLegalMove(game.grid,last.r,last.c,1,rule)).toBe(true);
  // Reload the fixture for a second real search. Normal undo removes BOTH
  // players' last placements, so it would return to a different human turn.
  const completedProbe=await page.evaluate(()=>window.__budgetProbe);
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>window.__budgetProbe.calls.length)).toBe(1);
  await expect.poll(()=>page.evaluate(()=>window.__budgetProbe.calls[0].progress)).toBeGreaterThan(0);
  // Check again just before pausing: a completed fast search cannot pass this.
  expect(await page.evaluate(()=>window.__budgetProbe.calls[0].pending)).toBe(true);
  await expect(page.locator('#boardThinking')).toBeVisible();
  const before=Date.now();await page.locator('#pauseBtn').click();await expect(page.locator('#pauseCover')).toBeVisible();expect(Date.now()-before).toBeLessThan(1500);
  await expect.poll(()=>page.evaluate(()=>window.__budgetProbe.calls[0].aborted)).toBe(true);
  await page.locator('#allGamesButton').click();await expect(page.locator('#collectionMenu')).toBeVisible();await page.locator('.collection-close').click();
  await page.locator('#sideSelect-black').click();await confirmNewGameIfShown(page);await expect(page.locator('#moveCount')).toHaveText('0');
  await page.waitForTimeout(15500);await expect(page.locator('#moveCount')).toHaveText('0');
  const probe=await page.evaluate(()=>window.__budgetProbe);expect(probe.ticks).toBeGreaterThan(5);
  expect(protocol==='http'?probe.workers>0:probe.workers===0).toBe(true);
  expect(Math.max(0,...completedProbe.longTasks,...probe.longTasks)).toBeLessThan(700);
  await info.attach('fifteen-second-search.json',{body:JSON.stringify({completed:completedProbe,cancelled:probe},null,2),contentType:'application/json'});
  expect(errors).toEqual([]);
});
