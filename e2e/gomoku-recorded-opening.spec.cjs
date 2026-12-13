'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/gomoku/engine.js');
const {position,counterplan,verifyImmutable}=require('../games/gomoku/benchmarks/recorded-opening-20261109.cjs');
const ROOT=path.resolve(__dirname,'..'),KEY='ai-collection.gomoku.game.v1';
test.skip(({isMobile})=>isMobile,'本轮核验桌面录屏中的实际AI防守');

for(const protocol of ['http','file'])for(const difficulty of ['standard','sharp'])test(`${protocol} ${difficulty}：录屏开局转防、每次仅一手、菜单后不多落`,async({page},info)=>{
  const game=position(9),raw=E.serializeState(game,{mode:'ai',playerSide:'black',difficulty,elapsed:0,round:2,openingIndex:2,playerTimeRemainingMs:15000});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({raw,key,forceFallback})=>{
    if(!sessionStorage.getItem('recorded-opening-seeded')){
      localStorage.setItem(key,raw);sessionStorage.setItem('recorded-opening-seeded','yes');
    }
    localStorage.setItem('ai-games-gomoku-preferences-v1',JSON.stringify({sound:false}));
    if(forceFallback)window.Worker=class{constructor(){throw Error('Test offline cooperative fallback');}};
    window.__recordedOpening={calls:0};let api;
    Object.defineProperty(window,'GomokuSearch',{configurable:true,get:()=>api,set:value=>{
      api={...value,createClient:options=>{
        const client=value.createClient(options);
        return{...client,search:async params=>{
          window.__recordedOpening.calls++;
          const result=await client.search(params);window.__recordedOpening.result=result;return result;
        }};
      }};
    }});
  },{raw,key:KEY,forceFallback:protocol==='file'});
  await page.goto(protocol==='file'?pathToFileURL(path.join(ROOT,'games/gomoku/index.html')).href:'/games/gomoku/index.html');
  await expect(page.locator('#boardThinking')).toBeVisible();
  await expect(page.locator('#boardThinkingText')).toHaveText('AI Thinking...');
  // Rapid/queued clicks while the opponent thinks cannot add human stones.
  await page.locator('#board .cell[data-row="0"][data-col="0"]').dispatchEvent('click');
  await expect(page.locator('#moveCount')).toHaveText('10',{timeout:19000});
  const probe=await page.evaluate(()=>window.__recordedOpening),decision=probe.result;
  expect(probe.calls).toBe(1);expect(decision.requestedBudgetMs).toBe(15000);
  expect(decision.totalElapsedMs).toBeLessThan(17500);
  expect(decision.opponentThreats).toBeGreaterThanOrEqual(2);
  expect(decision.refutedCandidates).toBeGreaterThan(0);
  const restored=E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),KEY)).game;
  expect(restored.history.slice(0,9)).toEqual(game.history);
  expect(restored.history.at(-1).piece).toBe(2);expect(restored.turn).toBe(1);
  expect(restored.grid.flat().filter(p=>p===1)).toHaveLength(5);
  expect(restored.grid.flat().filter(p=>p===2)).toHaveLength(5);
  expect(verifyImmutable(game,1,counterplan(game))).toBe(true);
  expect(counterplan(restored)).toBeNull();
  // Repeated lifecycle notifications must not turn a normal human turn into
  // a second AI move. Refresh must retain the actual new defense as well.
  await page.locator('#allGamesButton').click();await page.locator('.collection-close').click();
  await page.locator('#pauseBtn').click();await page.locator('#resumeBtn').click();
  await expect(page.locator('#moveCount')).toHaveText('10');
  expect(await page.evaluate(()=>window.__recordedOpening.calls)).toBe(1);
  await page.reload();await expect(page.locator('#moveCount')).toHaveText('10');
  expect(await page.evaluate(()=>window.__recordedOpening.calls)).toBe(0);
  await info.attach('recorded-opening-result.json',{body:JSON.stringify({protocol,difficulty,move:decision.move,elapsed:decision.totalElapsedMs,depth:decision.depth,opponentThreats:decision.opponentThreats,refutedCandidates:decision.refutedCandidates,forcingStages:decision.forcingStages},null,2),contentType:'application/json'});
  expect(errors).toEqual([]);
});
