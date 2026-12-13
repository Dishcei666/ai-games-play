'use strict';
const {confirmNewGame,confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const Gomoku=require('../games/gomoku/engine.js');
const {cases:xiangqiCases}=require('../games/xiangqi/benchmarks/suite.cjs');
const {verifyMateProof}=require('../games/xiangqi/benchmarks/mate-oracle.cjs');
const {forcedMate}=require('../games/xiangqi/benchmarks/suite.cjs');
test.skip(({isMobile})=>isMobile,'当前优先桌面离线人机体验');
const ROOT=path.resolve(__dirname,'..');
let previousXiangqi=null;
try{previousXiangqi=require('node:child_process').execFileSync('git',['show','0240721:games/xiangqi/js/ai.js'],{cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true});}catch(_){/* Shallow CI history may omit this optional timing comparison. */}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function observe(page){
  await page.addInitScript(()=>{
    window.__offlineAI={started:0,longTasks:[],supported:!!window.PerformanceObserver&&PerformanceObserver.supportedEntryTypes.includes('longtask')};
    if(window.__offlineAI.supported)new PerformanceObserver(list=>{for(const entry of list.getEntries())if(entry.startTime>=window.__offlineAI.started)window.__offlineAI.longTasks.push(entry.duration);}).observe({type:'longtask',buffered:true});
  });
}
async function quietJunqiMove(page){
  const pieces=page.locator('#board .cell').filter({has:page.locator('.piece.red')});
  for(let index=0;index<await pieces.count();index++){
    await pieces.nth(index).click();const legal=page.locator('#board .legal');
    if(await legal.count()){await legal.first().click();return;}
  }
  throw Error('当前红方没有可测试的非吃子走法');
}
for(const protocol of ['file','http'])for(const game of ['gomoku','xiangqi','junqi'])test(`${protocol} ${game}：高手真实应手、菜单响应与重开隔离`,async({page},info)=>{
  test.setTimeout(45000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await observe(page);
  if(game==='gomoku'){
    const moves=[[9,9],[9,10],[10,9],[8,9],[10,10],[8,8],[9,8],[10,8],[8,10],[11,9],[7,9],[11,10]].map(([r,c],i)=>({r,c,piece:i%2+1,no:i+1}));
    const raw=Gomoku.serializeState(Gomoku.replay(19,moves),{mode:'ai',playerSide:'black',difficulty:'sharp',elapsed:0,round:1,openingIndex:0});
    await page.addInitScript(raw=>localStorage.setItem('ai-collection.gomoku.game.v1',raw),raw);
  }
  await page.goto(protocol==='file'?pathToFileURL(path.join(ROOT,'games',game,'index.html')).href:`/games/${game}/index.html`);
  if(game==='xiangqi'){
    await page.locator('[data-level="hard"]').click();await confirmNewGame(page);
  }else if(game==='junqi'){
    await page.locator('#opponentSelect').selectOption('ai');await confirmNewGameIfShown(page);
    await page.locator('[data-select="difficultySelect"] [data-value="hard"]').click();await confirmNewGame(page);
    await page.locator('[data-select="modeSelect"] [data-value="暗棋"]').click();await confirmNewGameIfShown(page);
  }
  await page.evaluate(()=>{window.__offlineAI.started=performance.now();window.__offlineAI.longTasks=[];});
  const started=Date.now();
  if(game==='gomoku'){
    await page.locator('#board [data-row="7"][data-col="8"]').click();await expect(page.locator('#moveCount')).toHaveText('14',{timeout:19000});
  }else if(game==='xiangqi'){
    await page.locator('#xiangqiBoard [data-display="54"]').click();await page.locator('#xiangqiBoard [data-display="45"]').click();await expect(page.locator('#recordCount')).toHaveText('2 手',{timeout:12000});
  }else{await quietJunqiMove(page);await expect(page.locator('#roundText')).toHaveText('第 3 手',{timeout:12000});}
  const responseMs=Date.now()-started;
  const decision=await page.locator(game==='gomoku'?'#searchStats':game==='xiangqi'?'#aiDecisionSummary':'#aiMetrics').textContent();
  if(game==='gomoku')await page.locator('#board .cell').filter({has:page.locator('.stone:not(.black):not(.white)')}).first().click();
  else if(game==='xiangqi'){await page.locator('#xiangqiBoard [data-display="45"]').click();await page.locator('#xiangqiBoard [data-display="36"]').click();}
  else await quietJunqiMove(page);
  const menuStart=Date.now();await page.locator('#allGamesButton').click();await expect(page.locator('#collectionMenu')).toBeVisible();const menuMs=Date.now()-menuStart;
  expect(menuMs,'高手思考期间菜单应及时响应').toBeLessThan(750);
  const counter=page.locator(game==='gomoku'?'#moveCount':game==='xiangqi'?'#recordCount':'#roundText'),frozen=await counter.textContent();
  await delay(300);await expect(counter).toHaveText(frozen);
  await page.locator('.collection-close').click();
  if(game==='gomoku'||game==='xiangqi'){
    await expect(page.locator(game==='gomoku'?'#undoBtn':'#undoButton')).toBeDisabled();await page.keyboard.press(game==='gomoku'?'u':'Control+z');
    // The computer may complete its real reply meanwhile; neither move can be undone.
    expect(Number.parseInt(await counter.textContent(),10)).toBeGreaterThanOrEqual(game==='gomoku'?15:3);
  }else{
    await page.locator(game==='xiangqi'?'#undoButton':'#undoBtn').click();
    await expect(counter).toHaveText(game==='xiangqi'?'2 手':'第 3 手');
  }
  await page.locator(game==='gomoku'?'#resetBtn':game==='xiangqi'?'#newGameButton':'#newGameBtn').click();
  await confirmNewGame(page);
  const reset=game==='gomoku'?'0':game==='xiangqi'?'0 手':'第 1 手';await expect(counter).toHaveText(reset);
  await delay(game==='gomoku'?15500:1800);await expect(counter).toHaveText(reset);
  const metrics=await page.evaluate(()=>({...window.__offlineAI,maxLongTaskMs:Math.max(0,...window.__offlineAI.longTasks)}));
  if(metrics.supported)expect(metrics.maxLongTaskMs,'分片或低预算兼容计算不应形成长时间界面冻结').toBeLessThan(450);
  fs.writeFileSync(info.outputPath('ai-experience.json'),JSON.stringify({protocol,game,responseMs,menuMs,...metrics,decision},null,2));
  expect(errors).toEqual([]);
});

test('file xiangqi：深思期间暂停和新局保持响应',async({page},info)=>{
  test.setTimeout(20000);await observe(page);
  // 仅旁观真实请求的生命周期，不替换搜索结果、不延迟计算来制造“正在搜索”。
  await page.addInitScript(()=>{
    const calls=window.__searchLifecycle=[];let api;
    Object.defineProperty(window,'XiangqiAI',{configurable:true,get:()=>api,set:value=>{
      api={...value,chooseMove:(game,options)=>{
        const call={pending:true,aborted:false,cancelled:false};calls.push(call);
        options.signal?.addEventListener('abort',()=>{call.aborted=true;},{once:true});
        return value.chooseMove(game,options).then(result=>{call.cancelled=!!result.cancelled;return result;}).finally(()=>{call.pending=false;});
      }};
    }});
  });
  await page.goto(pathToFileURL(path.join(ROOT,'games/xiangqi/index.html')).href);
  await page.locator('[data-level="hard"]').click();await confirmNewGame(page);await expect(page.locator('#aiStrengthNote')).toContainText('固定最高搜索强度');
  await page.evaluate(()=>{window.__offlineAI.started=performance.now();window.__offlineAI.longTasks=[];});
  await page.locator('#xiangqiBoard [data-display="54"]').click();await page.locator('#xiangqiBoard [data-display="45"]').click();
  await expect(page.locator('#turnIndicator')).toHaveClass(/thinking/);await delay(200);
  const started=Date.now();
  const pendingBeforePause=await page.evaluate(()=>{
    const active=window.__searchLifecycle.at(-1);
    if(!active?.pending||!document.getElementById('turnIndicator').classList.contains('thinking'))return false;
    // 同一浏览器任务内确认和点击，避免搜索在断言与点击之间完成造成假阳性。
    document.getElementById('pauseButton').click();return true;
  });
  expect(pendingBeforePause,'暂停前必须有真实未完成的深思请求').toBe(true);
  await expect(page.locator('#pauseCover')).toBeVisible();const pauseMs=Date.now()-started;expect(pauseMs).toBeLessThan(750);
  await expect.poll(()=>page.evaluate(()=>window.__searchLifecycle.at(-1))).toMatchObject({pending:false,aborted:true,cancelled:true});
  await page.locator('#newGameButton').click();await page.locator('#confirmActionButton').click();
  await expect(page.locator('#recordCount')).toHaveText('0 手');await delay(3900);await expect(page.locator('#recordCount')).toHaveText('0 手');
  const metrics=await page.evaluate(()=>({...window.__offlineAI,maxLongTaskMs:Math.max(0,...window.__offlineAI.longTasks)}));
  if(metrics.supported)expect(metrics.maxLongTaskMs).toBeLessThan(450);
  const lifecycle=await page.evaluate(()=>window.__searchLifecycle);
  fs.writeFileSync(info.outputPath('ai-experience.json'),JSON.stringify({protocol:'file',game:'xiangqi',kind:'deep-cancellation',pauseMs,pendingBeforePause,lifecycle,...metrics},null,2));
});

for(const protocol of ['file','http'])test(`${protocol} xiangqi：真实七半步证明和证明阶段取消`,async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));await observe(page);
  await page.goto(protocol==='file'?pathToFileURL(path.join(ROOT,'games/xiangqi/index.html')).href:'/games/xiangqi/index.html');
  const puzzle=xiangqiCases.find(item=>item.id==='mate-seven-plies-red').createGame();
  await page.evaluate(()=>{window.__offlineAI.started=performance.now();window.__offlineAI.longTasks=[];});
  const result=await page.evaluate(game=>window.XiangqiAI.chooseMove(game,{difficulty:'hard',timeLimitMs:1100}),puzzle);
  expect(result.forcedWin).toBe(true);expect(result.depth).toBe(0);expect(result.matePlies).toBe(7);
  expect(verifyMateProof(puzzle,result)).toBe(true);
  let baseline=null;
  if(protocol==='file'&&previousXiangqi){
    baseline=await page.evaluate(async({game,source})=>{
      const mod={exports:{}};new Function('module','exports','require',source)(mod,mod.exports,()=>window.XiangqiEngine);
      return mod.exports.search(game,{difficulty:'hard',timeLimitMs:1100,cooperative:true});
    },{game:puzzle,source:previousXiangqi});
    const next=require('../games/xiangqi/js/engine.js').applyMove(puzzle,baseline.move.from,baseline.move.to);
    baseline={elapsedMs:baseline.elapsedMs,depth:baseline.depth,accepted:!!next&&forcedMate(next,'red',6)};
  }
  const cancelled=await page.evaluate(async game=>{
    const controller=new AbortController(),pending=window.XiangqiAI.chooseMove(game,{difficulty:'hard',timeLimitMs:1100,signal:controller.signal});
    setTimeout(()=>controller.abort(),0);return pending;
  },puzzle);
  expect(cancelled.cancelled).toBe(true);expect(cancelled.forcedWin).not.toBe(true);
  await page.locator('#allGamesButton').click();await expect(page.locator('#collectionMenu')).toBeVisible();await page.locator('.collection-close').click();
  const metrics=await page.evaluate(()=>({...window.__offlineAI,maxLongTaskMs:Math.max(0,...window.__offlineAI.longTasks)}));
  if(metrics.supported)expect(metrics.maxLongTaskMs).toBeLessThan(450);
  fs.writeFileSync(info.outputPath('mate-proof.json'),JSON.stringify({protocol,source:result.source,elapsedMs:result.elapsedMs,nodes:result.nodes,matePlies:result.matePlies,verified:true,cancelled:!!cancelled.cancelled,baseline,...metrics},null,2));
  expect(errors).toEqual([]);
});
