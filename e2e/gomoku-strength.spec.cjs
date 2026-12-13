'use strict';
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/gomoku/engine.js');
const ROOT=path.resolve(__dirname,'..');
let previous=null;
try{previous=require('node:child_process').execFileSync('git',['show','d1db8b9:games/gomoku/ai.js'],{cwd:ROOT,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']});}catch(_){/* Optional historical measurement; shallow CI still validates current play. */}
test.skip(({isMobile})=>isMobile,'本轮优先桌面高手实际搜索');
for(const protocol of ['file','http'])test(`${protocol} gomoku：高手预算内加深并完成真实应手`,async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const points=[[9,9],[9,10],[10,7],[7,10],[8,7],[11,11],[7,8],[10,10]],game=E.replay(19,points.map(([r,c],i)=>({r,c,piece:i%2+1,no:i+1})));
  const raw=E.serializeState(game,{mode:'ai',playerSide:'white',difficulty:'sharp',elapsed:0,round:1,openingIndex:0,playerTimeRemainingMs:15000});
  await page.addInitScript(raw=>{
    localStorage.setItem('ai-collection.gomoku.game.v1',raw);
    window.__strength={};let api;
    Object.defineProperty(window,'GomokuSearch',{configurable:true,get:()=>api,set:value=>{
      api={...value,createClient:options=>{
        const createWorker=options.createWorker?()=>{window.__strength.worker=true;return options.createWorker();}:undefined;
        const fallback={...options.fallback,search:params=>{window.__strength.fallback=true;return options.fallback.search(params);}};
        const client=value.createClient({...options,fallback,createWorker});
        return{...client,search:async params=>{const start=performance.now(),decision=await client.search(params);window.__strength={...window.__strength,decision,wallMs:performance.now()-start};return decision;}};
      }};
    }});
  },raw);
  await page.goto(protocol==='file'?pathToFileURL(path.join(ROOT,'games/gomoku/index.html')).href:'/games/gomoku/index.html');
  await expect(page.locator('#moveCount')).toHaveText('9',{timeout:19000});
  const metrics=await page.evaluate(()=>window.__strength),decision=metrics.decision;
  expect(decision.requestedBudgetMs).toBe(15000);expect(decision.budgetMs).toBeGreaterThanOrEqual(0);expect(decision.budgetMs).toBeLessThanOrEqual(15000);expect(decision.targetDepth).toBe(10);
  if(decision.source==='SEARCH')expect(decision.depth).toBeGreaterThanOrEqual(1);
  else expect(decision.forcedLine&&require('../games/gomoku/ai.js').verifyForcedLine(game.grid,1,decision.forcedLine,{rule:game.rule})).toBe(true);
  expect(decision.depth).toBeLessThanOrEqual(10);expect(metrics.wallMs).toBeLessThan(17500);
  expect(E.isLegalMove(game.grid,decision.move.r,decision.move.c,1,game.rule)).toBe(true);
  await expect(page.locator('#searchStats')).toContainText(`完成 ${decision.depth} / 10 层`);
  await expect(page.locator('#playerClock')).toBeVisible();
  expect(await page.locator('#playerTimeLeft').textContent().then(Number.parseFloat)).toBeGreaterThan(12);
  const comparison=previous?await page.evaluate(async({source,grid})=>{
    const module={exports:{}};
    new Function('module','require',source)(module,()=>GomokuEngine);
    const rows=[];
    for(let round=0;round<2;round++){
      const plans=[{name:'candidate-depth8',api:NovaEngine,maxDepth:8},{name:'baseline-depth8',api:module.exports,maxDepth:8},{name:'baseline-default',api:module.exports}];
      for(const plan of round%2?plans.slice().reverse():plans){
        const start=performance.now(),result=await plan.api.createEngine().search({grid,piece:1,difficulty:'sharp',budgetMs:2600,maxDepth:plan.maxDepth,useBook:false});
        rows.push({variant:plan.name,round,wallMs:performance.now()-start,depth:result.depth,score:result.score,nodes:result.nodes,move:{r:result.move.r,c:result.move.c}});
      }
    }
    return rows;
  },{source:previous,grid:game.grid}):null;
  fs.writeFileSync(info.outputPath('gomoku-strength.json'),JSON.stringify({protocol,...metrics,comparison},null,2));
  expect(errors).toEqual([]);
});
