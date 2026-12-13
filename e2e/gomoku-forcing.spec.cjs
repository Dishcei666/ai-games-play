'use strict';
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/gomoku/engine.js'),AI=require('../games/gomoku/ai.js');
const {cases,proveRoot}=require('../games/gomoku/benchmarks/forcing-20261102.cjs');
test.skip(({isMobile})=>isMobile,'当前优先桌面递归战术与离线运行');
for(const protocol of ['file','http'])for(const difficulty of ['sharp','standard'])test(`${protocol} gomoku ${difficulty}：真实递归胜线跨线程返回并显示证明`,async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const game=cases.find(item=>item.id==='forcing-offcenter-attack').createGame();
  const raw=E.serializeState(game,{mode:'ai',playerSide:'white',difficulty,elapsed:0,round:1,openingIndex:0,playerTimeRemainingMs:15000});
  await page.addInitScript(raw=>{
    localStorage.setItem('ai-collection.gomoku.game.v1',raw);let api;
    Object.defineProperty(window,'GomokuSearch',{configurable:true,get:()=>api,set:value=>{
      api={...value,createClient:options=>{
        const client=value.createClient(options);
        return{...client,search:async params=>{const result=await client.search(params);window.__forcingDecision=result;return result;}};
      }};
    }});
  },raw);
  await page.goto(protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/gomoku/index.html')).href:'/games/gomoku/index.html');
  await expect(page.locator('#moveCount')).toHaveText(String(game.history.length+1),{timeout:19000});
  const decision=await page.evaluate(()=>window.__forcingDecision);
  expect(decision.requestedBudgetMs).toBe(15000);expect(decision.budgetMs).toBeLessThanOrEqual(15000);
  expect(decision.source).toBe('VCT');expect(decision.tacticalDepth).toBeGreaterThanOrEqual(2);
  expect(decision.forcedLine.replies.length).toBeGreaterThan(1);
  expect(AI.verifyForcedLine(game.grid,game.turn,decision.forcedLine,{rule:game.rule})).toBe(true);
  expect(proveRoot(game.grid,game.turn,decision.move,game.rule).status).toBe('proved');
  await expect(page.locator('#searchCandidate')).toContainText('VCT 连续威胁');
  await expect(page.locator('#searchStats')).toContainText(`战术证明 ${decision.tacticalDepth} 次进攻`);
  if(difficulty==='sharp'){
    await expect(page.locator('#playerClock')).toBeVisible();
    expect(await page.locator('#playerTimeLeft').textContent().then(Number.parseFloat)).toBeGreaterThan(12);
  }else{
    await expect(page.locator('#playerClock')).toBeHidden();
    await expect(page.locator('#difficultyNote')).toContainText('与极难采用相同 AI 策略');
  }
  await page.screenshot({path:info.outputPath('gomoku-vct-proof.png'),fullPage:true});
  fs.writeFileSync(info.outputPath('gomoku-vct-proof.json'),JSON.stringify({protocol,difficulty,source:decision.source,requestedBudgetMs:decision.requestedBudgetMs,budgetMs:decision.budgetMs,totalElapsedMs:decision.totalElapsedMs,tacticalDepth:decision.tacticalDepth,branches:decision.forcedLine.replies.length,nodes:decision.nodes,verified:true},null,2));
  expect(errors).toEqual([]);
});
