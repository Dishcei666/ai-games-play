'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const fs=require('node:fs');
const E=require('../games/tetris/js/engine.js'),S=require('../games/tetris/js/session.js');
test.skip(({isMobile})=>isMobile,'本轮优先桌面键盘操作');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const snapshot=page=>page.evaluate(()=>{const save=JSON.parse(localStorage.getItem('ai-collection.tetris.game.v1'));return{...save,session:JSON.parse(save.session).state};});
async function pause(page){await page.locator('#pauseButton').click();await expect(page.locator('#pauseCover')).toBeVisible();return snapshot(page);}
async function errors(page){const found=[];page.on('pageerror',error=>found.push(error.message));return found;}

for(const protocol of ['file','http'])test(`俄罗斯方块：${protocol} 十档速度、旧成绩迁移与新等级恢复`,async({page})=>{
  const found=await errors(page),legacy={version:1,classic:{1:111,5:555,10:1010},versus:{easy:{wins:2,losses:1,draws:0},medium:{wins:3,losses:4,draws:1},hard:{wins:5,losses:2,draws:0}},counted:['old-round']};
  await page.addInitScript(raw=>{
    if(!sessionStorage.getItem('legacy-speed-loaded')){localStorage.setItem('ai-collection.tetris.stats.v1',raw);sessionStorage.setItem('legacy-speed-loaded','1');}
  },JSON.stringify(legacy));
  await page.goto(protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/tetris/index.html')).href:'/games/tetris/index.html');
  expect(await page.locator('#startLevelSelect option').evaluateAll(options=>options.map(option=>option.value))).toEqual(['1','2','3','4','5','6','7','8','9','10']);
  await expect(page.locator('#startLevelSelect option[value="2"]')).toContainText('0.72 秒 / 格');
  await expect(page.locator('#startLevelSelect option[value="10"]')).toContainText('0.12 秒 / 格');
  for(const level of ['2','3','4','6','7','8','9']){
    await page.locator('#startLevelSelect').selectOption(level);await page.locator('#confirmActionButton').click();
    await expect(page.locator('#level1')).toHaveText(level);await expect(page.locator('#readyCover')).toBeVisible();
    expect((await snapshot(page)).session.games[0].startLevel).toBe(Number(level));
  }
  await page.locator('#startLevelSelect').selectOption('7');await page.locator('#confirmActionButton').click();await page.locator('#startButton').click();await page.locator('#board1').press('Space');
  const saved=await pause(page);expect(saved.session.startLevel).toBe(7);
  const scores=await page.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.tetris.stats.v1')));
  expect(Object.keys(scores.classic)).toHaveLength(10);expect(scores.classic[7]).toBeGreaterThan(0);
  for(const level of [1,5,10])expect(scores.classic[level]).toBe(legacy.classic[level]);
  expect(scores.versus).toEqual(legacy.versus);expect(scores.counted).toEqual(legacy.counted);
  await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();await expect(page.locator('#startLevelSelect')).toHaveValue('7');
  await expect(page.locator('#bestValue')).toHaveText(scores.classic[7].toLocaleString('zh-CN'));await expect(page.locator('#saveStatus')).not.toContainText('损坏');
  await page.locator('#startLevelSelect').selectOption('3');await expect(page.locator('#confirmDialog')).toBeVisible();await page.locator('#cancelConfirmButton').click();
  await expect(page.locator('#startLevelSelect')).toHaveValue('7');expect((await snapshot(page)).session.games[0].board).toEqual(saved.session.games[0].board);
  await page.locator('#startLevelSelect').selectOption('2');await page.locator('#confirmActionButton').click();
  await expect(page.locator('#readyCover')).toBeVisible();await expect(page.locator('#level1')).toHaveText('2');expect(found).toEqual([]);
});

test('俄罗斯方块：经典键盘、单次暂存、连续移动、菜单与刷新暂停恢复',async({page},info)=>{
  const found=await errors(page);await page.goto('/games/tetris/index.html');await expect(page.locator('#playerPanel2')).toBeHidden();
  await page.locator('#startButton').click();await page.locator('#board1').press('c');let saved=await pause(page);
  const held=saved.session.games[0].hold,active=saved.session.games[0].active.type;expect(held).toBeTruthy();expect(saved.session.games[0].canHold).toBe(false);
  await page.locator('#resumeButton').click();await page.locator('#board1').press('c');saved=await pause(page);
  expect(saved.session.games[0].hold).toBe(held);expect(saved.session.games[0].active.type).toBe(active);
  await page.locator('#resumeButton').click();await page.locator('#board1').focus();await page.keyboard.down('ArrowLeft');await delay(450);await page.keyboard.up('ArrowLeft');
  saved=await pause(page);expect(Math.min(...E.cells(saved.session.games[0].active).map(c=>c.x))).toBe(0);
  await page.locator('#resumeButton').click();await page.locator('#board1').press('Space');await expect(page.locator('#score1')).not.toHaveText('0');saved=await pause(page);expect(saved.session.games[0].pieces).toBe(1);
  const board=saved.session.games[0].board;await delay(400);expect((await snapshot(page)).session.games[0].board).toEqual(board);
  await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();expect((await snapshot(page)).session.games[0].board).toEqual(board);
  await page.locator('#resumeButton').click();await page.locator('#allGamesButton').click();await expect(page.locator('#collectionMenu')).toBeVisible();const menuSave=(await snapshot(page)).session;
  await delay(600);expect((await snapshot(page)).session).toEqual(menuSave);await page.locator('.collection-close').click();
  await page.locator('#board1').focus();for(let i=0;i<6;i++){await page.keyboard.press(i%2?'ArrowRight':'ArrowLeft');await page.keyboard.press('Space');}
  await expect(page.locator('#collectionMenu')).toBeHidden();
  await expect(page.locator('#board1')).toBeFocused();
  await page.screenshot({path:info.outputPath('tetris-classic.png'),fullPage:true});
  expect((await pause(page)).session.games[0].pieces).toBe(7);
  const canvas=await page.locator('#board1').evaluate(el=>({width:el.width,height:el.height,rect:{width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height}}));
  expect(canvas.width).toBeLessThanOrEqual(640);expect(canvas.height).toBeLessThanOrEqual(1280);expect(canvas.rect.height).toBeGreaterThan(500);expect(found).toEqual([]);
});

test('俄罗斯方块：同屏双盘独立键位、模式确认和新局隔离',async({page},info)=>{
  const found=await errors(page);await page.goto('/games/tetris/index.html');await page.locator('[data-mode="versus"]').click();await page.locator('#confirmActionButton').click();await page.locator('#opponentSelect').selectOption('local');await page.locator('#confirmActionButton').click();
  await expect(page.locator('#playerPanel2')).toBeVisible();await page.locator('#startButton').click();await page.locator('#board1').focus();
  await page.keyboard.press('a');await page.keyboard.press('ShiftLeft');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
  let saved=await pause(page);expect(saved.session.games.map(g=>g.pieces)).toEqual([1,1]);expect(saved.session.games[0].board).not.toEqual(saved.session.games[1].board);
  await page.locator('#resumeButton').click();await page.locator('#board1').focus();await page.keyboard.press('e');await page.keyboard.press('ShiftRight');saved=await pause(page);expect(saved.session.games.every(g=>!!g.hold&&!g.canHold)).toBe(true);
  await page.locator('#resumeButton').click();await page.locator('[data-mode="classic"]').click();await expect(page.locator('#confirmDialog')).toBeVisible();await page.locator('#cancelConfirmButton').click();await expect(page.locator('#playerPanel2')).toBeVisible();
  await page.screenshot({path:info.outputPath('tetris-versus.png'),fullPage:true});await page.locator('[data-mode="classic"]').click();await page.locator('#confirmActionButton').click();
  await expect(page.locator('#readyCover')).toBeVisible();await expect(page.locator('#playerPanel2')).toBeHidden();await delay(1100);expect((await snapshot(page)).session.games[0].pieces).toBe(0);expect(found).toEqual([]);
});

test('俄罗斯方块：电脑真实落子、设置生效与菜单冻结',async({page})=>{
  const found=await errors(page);await page.goto('/games/tetris/index.html');await page.locator('[data-mode="versus"]').click();await page.locator('#confirmActionButton').click();await page.locator('[data-ai="hard"]').click();await page.locator('#confirmActionButton').click();await page.locator('#startButton').click();
  await expect.poll(async()=>(await snapshot(page)).session.games[1].pieces).toBeGreaterThan(0);
  await page.locator('#allGamesButton').click();const frozen=(await snapshot(page)).session;await delay(900);expect((await snapshot(page)).session).toEqual(frozen);await page.locator('.collection-close').click();
  await page.locator('#ghostToggle').uncheck();await page.locator('#soundToggle').uncheck();expect((await snapshot(page)).settings).toEqual({sound:false,ghost:false});
  await page.locator('[data-ai="easy"]').click();await expect(page.locator('#confirmDialog')).toBeVisible();await page.locator('#confirmActionButton').click();await expect(page.locator('#readyCover')).toBeVisible();
  await delay(1000);expect((await snapshot(page)).session.games.map(g=>g.pieces)).toEqual([0,0]);expect((await snapshot(page)).session.difficulty).toBe('easy');expect(found).toEqual([]);
});

test('俄罗斯方块：攻防垃圾、正式终局和重复刷新不重复记战绩',async({page})=>{
  let state=S.start(S.create({mode:'versus',opponent:'local',seed:52}));
  const g=state.games[0];g.active={type:'I',rotation:1,x:3,y:3};const hole=E.cells(g.active)[0].x;
  for(let y=20;y<24;y++)g.board[y]=Array.from({length:10},(_,x)=>x===hole?0:8);
  await page.addInitScript(raw=>localStorage.setItem('ai-collection.tetris.game.v1',raw),JSON.stringify({version:1,id:'battle-public-fixture',paused:true,settings:{sound:false,ghost:true},session:S.serializeState(state)}));
  await page.goto('/games/tetris/index.html');await page.locator('#resumeButton').click();await page.locator('#board1').press('ShiftLeft');
  await expect(page.locator('#lines1')).toHaveText('4');await expect(page.locator('#incoming2')).toHaveText('4');await page.locator('#board2').press('Enter');
  const received=await pause(page);expect(received.session.pending[1].length).toBe(0);expect(received.session.games[1].board.slice(-4).every(row=>row.filter(v=>v===8).length===9)).toBe(true);
  state=S.start(S.create({mode:'versus',opponent:'ai',seed:1}));const loser=state.games[1];loser.active={type:'O',rotation:0,x:4,y:2};
  const cells=E.cells(loser.active),bottom=Math.max(...cells.map(c=>c.y));for(const c of cells)loser.board[bottom+1][c.x]=8;loser.lockMs=E.LOCK_DELAY-1;state=S.advance(state,1);expect(state.winner).toBe(0);
  // 新页面上下文中替换为规则真实结算的终局，验证统计幂等。
  const ended=JSON.stringify({version:1,id:'ended-counted-once',paused:false,settings:{sound:false,ghost:true},session:S.serializeState(state)});
  // 关闭旧页后再注入终局，避免旧页的pagehide自动保存覆盖测试存档。
  const context=page.context();await page.close();const second=await context.newPage();
  await second.addInitScript(raw=>localStorage.setItem('ai-collection.tetris.game.v1',raw),ended);
  await second.goto('/games/tetris/index.html');await expect(second.locator('#resultDialog')).toBeVisible();
  const wins=()=>second.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.tetris.stats.v1')).versus.medium.wins);expect(await wins()).toBe(1);await second.reload();expect(await wins()).toBe(1);await second.close();
});

test('俄罗斯方块：file离线实玩与坏档恢复保留正常成绩',async({page})=>{
  const found=await errors(page),url=pathToFileURL(path.resolve(__dirname,'../games/tetris/index.html')).href;await page.goto(url);
  await page.locator('#startButton').click();await page.locator('#board1').press('Space');const before=await pause(page);expect(before.session.games[0].pieces).toBe(1);
  await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();expect((await snapshot(page)).session.games[0].board).toEqual(before.session.games[0].board);
  await page.addInitScript(()=>{localStorage.setItem('ai-collection.tetris.game.v1','{"version":99}');const stats=JSON.parse(localStorage.getItem('ai-collection.tetris.stats.v1'));stats.classic[1]=12345;localStorage.setItem('ai-collection.tetris.stats.v1',JSON.stringify(stats));});
  await page.reload();await expect(page.locator('#readyCover')).toBeVisible();await expect(page.locator('#saveStatus')).toContainText('棋局存档损坏');await expect(page.locator('#bestValue')).toHaveText('12,345');expect(found).toEqual([]);
});

for(const protocol of ['file','http'])test(`俄罗斯方块：${protocol} 电脑真实暂存消行和垃圾抵消`,async({page},info)=>{
  const state=S.start(S.create({mode:'versus',opponent:'ai',difficulty:'hard',seed:52}));
  const computer=state.games[1];computer.active={type:'T',rotation:0,x:3,y:3};computer.hold='I';
  for(let y=20;y<24;y++)computer.board[y]=Array.from({length:10},(_,x)=>x===4?0:8);
  state.pending[1]=[0,3,6,9];expect(S.validate(state)).toBe(true);
  await page.addInitScript(raw=>{
    localStorage.setItem('ai-collection.tetris.game.v1',raw);
    const calls=window.__battlePlans=[];let api;
    Object.defineProperty(window,'TetrisAI',{configurable:true,get:()=>api,set:value=>{
      api={...value,plan:(game,options)=>{
        const result=value.plan(game,options);
        calls.push({optionKeys:Object.keys(options.battle||{}),opponentKeys:Object.keys(options.battle?.opponent||{}),hiddenRows:options.battle?.opponent?.board.slice(0,4),pendingCount:options.battle?.pendingCount,actions:result.actions,elapsedMs:result.elapsedMs});
        return result;
      }};
    }});
  },JSON.stringify({version:1,id:'public-counter-fixture',paused:true,settings:{sound:false,ghost:true},session:S.serializeState(state)}));
  await page.goto(protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/tetris/index.html')).href:'/games/tetris/index.html');
  await page.locator('#resumeButton').click();
  await expect.poll(()=>page.evaluate(()=>window.__battlePlans.length)).toBeGreaterThan(0);
  await page.locator('#pauseButton').click();await expect(page.locator('#pauseCover')).toBeVisible();
  const call=await page.evaluate(()=>window.__battlePlans[0]);
  expect(call.pendingCount).toBe(4);expect(call.optionKeys.sort()).toEqual(['opponent','pendingCount']);
  expect(call.opponentKeys.sort()).toEqual(['backToBack','board','combo','pendingCount']);
  expect(call.hiddenRows.flat().every(value=>value===0)).toBe(true);
  expect(call.actions.some(action=>action.type==='hold')).toBe(true);
  const saved=(await snapshot(page)).session;
  expect(saved.games[1].lines).toBeGreaterThanOrEqual(4);expect(saved.pending[1]).toEqual([]);
  // The actual session resolves the four attack rows against four queued rows.
  expect(saved.games[1].board.flat().filter(value=>value===8)).toHaveLength(0);
  expect(saved.sent[1]).toBe(0);expect(call.elapsedMs).toBeLessThan(150);
  fs.writeFileSync(info.outputPath('tetris-battle-plan.json'),JSON.stringify({protocol,...call,lines:saved.games[1].lines,pendingCount:saved.pending[1].length,sent:saved.sent[1]},null,2));
});
