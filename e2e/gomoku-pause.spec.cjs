'use strict';
const {confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/gomoku/engine.js');
const ROOT=path.resolve(__dirname,'..'),GAME_KEY='ai-collection.gomoku.game.v1';
const cross=[[7,6],[0,0],[7,8],[0,2],[6,7],[2,0],[8,7],[2,2]];
const middle=[[9,9],[9,10],[10,7],[7,10],[8,7],[11,11],[7,8],[10,10]];
const route=protocol=>protocol==='file'?pathToFileURL(path.join(ROOT,'games/gomoku/index.html')).href:'/games/gomoku/index.html';
const cell=(page,r,c)=>page.locator(`#board .cell[data-row="${r}"][data-col="${c}"]`);
const seconds=page=>page.locator('#playerTimeLeft').textContent().then(Number.parseFloat);
const stored=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),GAME_KEY);
const moves=(points,size=15,rule='freestyle')=>E.replay(size,points.map(([r,c],i)=>({r,c,piece:i%2+1,no:i+1})),rule);
const saved=(game,meta={})=>E.serializeState(game,{mode:'ai',playerSide:'black',difficulty:'sharp',elapsed:0,round:1,openingIndex:0,playerTimeRemainingMs:15000,...meta});

test.skip(({isMobile})=>isMobile,'本轮优先桌面五子棋暂停、真实AI取消与离线游玩');

async function navigate(page,protocol,raw){
  if(raw)await page.addInitScript(({raw,key})=>{
    // Refresh must read the real save made by the page, not reseed the fixture.
    if(sessionStorage.getItem('gomoku-pause-seeded'))return;
    localStorage.setItem(key,raw);localStorage.setItem('ai-games-gomoku-preferences-v1',JSON.stringify({sound:false}));
    sessionStorage.setItem('gomoku-pause-seeded','yes');
  },{raw,key:GAME_KEY});
  await page.goto(route(protocol));
}

async function expectPaused(page){
  await expect(page.locator('#pauseCover')).toBeVisible();
  await expect(page.locator('#pauseBtn')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.board-wrap')).toHaveClass(/is-paused/);
  expect(await page.locator('#board').evaluate(el=>el.inert)).toBe(true);
  expect(await page.locator('.board-wrap').evaluate(el=>getComputedStyle(el).filter)).toMatch(/blur\(/);
  await expect(page.locator('#hintBtn')).toBeDisabled();
  await expect(page.locator('#boardThinking')).toBeHidden();
}

for(const protocol of ['http','file']){
  test(`${protocol} gomoku：手动暂停冻结15秒挑战、输入与菜单，刷新保留并可真实恢复`,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.clock.install({time:new Date('2026-11-03T10:00:00+08:00')});
    await navigate(page,protocol,saved(moves([[7,7],[7,8]]),{elapsed:61,playerTimeRemainingMs:6500}));
    await expect(page.locator('#moveCount')).toHaveText('2');
    await expect(page.locator('#boardThinking')).toBeHidden();
    await page.locator('#pauseBtn').click();await expectPaused(page);
    await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
    const left=await seconds(page),timer=await page.locator('#timerText').textContent(),firstSave=await stored(page);
    expect(left).toBeGreaterThan(0);expect(left).toBeLessThanOrEqual(6.5);expect(firstSave.paused).toBe(true);

    const box=await cell(page,6,6).boundingBox();expect(box).not.toBeNull();
    await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
    // Inert prevents real focus. The handler must also reject synthetic events
    // that can arrive from an accessibility tool or a queued old interaction.
    await cell(page,6,6).dispatchEvent('click');
    await cell(page,6,6).dispatchEvent('keydown',{key:'Enter'});
    await page.evaluate(()=>document.activeElement?.blur());
    await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');await page.keyboard.press('Space');await page.keyboard.press('h');
    await page.clock.runFor(16000);
    await expect(page.locator('#moveCount')).toHaveText('2');await expect(page.locator('#board .stone.hint')).toHaveCount(0);
    expect(await seconds(page)).toBe(left);await expect(page.locator('#timerText')).toHaveText(timer);
    await expect(page.locator('#playerTimeoutWarning')).toBeHidden();

    await page.locator('#allGamesButton').click();await expect(page.locator('#collectionMenu')).toBeVisible();
    await page.locator('.collection-close').click();await expectPaused(page);
    await page.locator('#rulesBtn').click();await expect(page.locator('#rulesDialog')).toBeVisible();
    await page.locator('#closeRulesBtn').click();await expectPaused(page);
    await page.clock.runFor(1200);expect(await seconds(page)).toBe(left);await expect(page.locator('#timerText')).toHaveText(timer);

    const pausedSave=await stored(page);expect(pausedSave.paused).toBe(true);
    expect(pausedSave.playerTimeRemainingMs).toBe(firstSave.playerTimeRemainingMs);
    await page.reload();await expectPaused(page);expect(await seconds(page)).toBe(left);
    await page.clock.runFor(16000);expect(await seconds(page)).toBe(left);await expect(page.locator('#timerText')).toHaveText(timer);
    expect((await stored(page)).paused).toBe(true);

    await page.locator('#resumeBtn').click();await expect(page.locator('#pauseCover')).toBeHidden();
    expect(await page.locator('#board').evaluate(el=>el.inert)).toBe(false);
    await page.clock.runFor(1200);expect(await seconds(page)).toBeLessThan(left);
    await expect(page.locator('#timerText')).not.toHaveText(timer);await expect(page.locator('#moveCount')).toHaveText('2');
    await page.keyboard.press('p');await expectPaused(page);
    await page.locator('#resetBtn').click();await confirmNewGameIfShown(page);await expect(page.locator('#pauseCover')).toBeHidden();
    await expect(page.locator('#pauseBtn')).toHaveAttribute('aria-pressed','false');await expect(page.locator('#moveCount')).toHaveText('0');
    expect((await stored(page)).paused).toBe(false);expect(await seconds(page)).toBe(15);
    expect(errors).toEqual([]);
  });

  test(`${protocol} gomoku：真实AI进度回调中暂停，取消旧搜索且恢复后仅落一枚合法棋子`,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.setViewportSize({width:1366,height:768});
    await page.addInitScript(()=>{
      window.__pauseSearch={armed:true,calls:[]};let api;
      Object.defineProperty(window,'GomokuSearch',{configurable:true,get:()=>api,set:value=>{
        api={...value,createClient:options=>{
          const client=value.createClient(options);
          return{...client,search:async params=>{
            const probe=window.__pauseSearch,notice=document.getElementById('boardThinking');
            const visible=()=>!notice.hidden&&notice.getBoundingClientRect().height>0;
            const call={pending:true,progress:0,visibleAtStart:visible(),textAtStart:notice.textContent};probe.calls.push(call);
            try{return await client.search({...params,onProgress:info=>{
              call.progress++;params.onProgress?.(info);
              if(!probe.armed)return;
              // This is an actual engine/Worker progress callback, before its
              // promise settles. Pause and observe cancellation in this task.
              probe.armed=false;call.pendingAtPause=call.pending;call.noticeAtPause=notice.textContent;
              const rect=notice.getBoundingClientRect();call.visibleAtPause=visible();call.withinViewport=rect.top>=0&&rect.bottom<=innerHeight;
              call.boardTop=document.getElementById('board').getBoundingClientRect().top;call.aboveBoard=rect.bottom<call.boardTop;
              call.movesAtPause=document.getElementById('moveCount').textContent;
              document.getElementById('pauseBtn').click();
              call.pausedSynchronously=!document.getElementById('pauseCover').hidden;
            }});}catch(error){call.aborted=error.name==='AbortError';throw error;}finally{call.pending=false;}
          }};
        }};
      }});
    });
    const game=moves(middle,19);
    await navigate(page,protocol,saved(game,{playerSide:'white'}));
    await expect.poll(()=>page.evaluate(()=>window.__pauseSearch.calls[0]?.pausedSynchronously),{timeout:8000}).toBe(true);
    await expectPaused(page);
    const first=await page.evaluate(()=>window.__pauseSearch.calls[0]);
    expect(first.pendingAtPause).toBe(true);expect(first.progress).toBeGreaterThan(0);expect(first.visibleAtPause).toBe(true);expect(first.withinViewport).toBe(true);expect(first.aboveBoard).toBe(true);
    expect(first.noticeAtPause).toContain('AI Thinking...');expect(first.movesAtPause).toBe('8');
    await expect.poll(()=>page.evaluate(()=>window.__pauseSearch.calls[0])).toMatchObject({pending:false,aborted:true});
    await page.waitForTimeout(5500);await expect(page.locator('#moveCount')).toHaveText('8');
    expect(E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),GAME_KEY)).game.history).toHaveLength(8);

    await page.locator('#resumeBtn').click();await expect(page.locator('#pauseCover')).toBeHidden();
    await expect.poll(()=>page.evaluate(()=>window.__pauseSearch.calls.length)).toBe(2);
    const resumed=await page.evaluate(()=>window.__pauseSearch.calls[1]);expect(resumed.visibleAtStart).toBe(true);expect(resumed.textAtStart).toContain('AI Thinking...');
    await expect(page.locator('#moveCount')).toHaveText('9',{timeout:19000});await expect(page.locator('#boardThinking')).toBeHidden();
    expect(Math.abs((await page.locator('#board').boundingBox()).y-first.boardTop),'顶部提示隐藏时棋盘不移位').toBeLessThanOrEqual(1);
    const restored=E.deserializeState(await page.evaluate(key=>localStorage.getItem(key),GAME_KEY)).game,last=restored.history.at(-1);
    expect(last.piece).toBe(1);expect(E.isLegalMove(game.grid,last.r,last.c,1,game.rule)).toBe(true);
    await page.waitForTimeout(150);await expect(page.locator('#moveCount')).toHaveText('9');
    expect(errors).toEqual([]);
  });

  test(`${protocol} gomoku：三档标签、即时合法提示不代落，暂停清提示且不冒充AI回合`,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const game=moves(cross,15,'renju');await navigate(page,protocol,saved(game,{difficulty:'standard'}));
    expect(await page.locator('#difficulty option').allTextContents()).toEqual(['入门','进阶','极难']);
    expect(await page.locator('#difficulty option').evaluateAll(options=>options.map(option=>option.value))).toEqual(['casual','standard','sharp']);
    await expect(page.locator('#boardThinking')).toBeHidden();await page.locator('#hintBtn').click();
    const hint=page.locator('#board .cell').filter({has:page.locator('.stone.hint')});await expect(hint).toHaveCount(1);
    const point=await hint.evaluate(el=>({r:Number(el.dataset.row),c:Number(el.dataset.col)}));
    expect(E.isLegalMove(game.grid,point.r,point.c,1,'renju')).toBe(true);expect(point).not.toEqual({r:7,c:7});
    await expect(page.locator('#moveCount')).toHaveText('8');await expect(page.locator('#toast')).toContainText('即时参考');
    await expect(page.locator('#toast')).toContainText('不保证最优');
    const notice=await page.locator('#boardThinking').evaluate(el=>({visible:!el.hidden&&el.getBoundingClientRect().height>0,text:el.textContent}));
    if(notice.visible)expect(notice.text).not.toContain('AI Thinking...');
    await page.locator('#pauseBtn').click();await expectPaused(page);await expect(page.locator('#board .stone.hint')).toHaveCount(0);
    await page.locator('#resumeBtn').click();await expect(page.locator('#pauseCover')).toBeHidden();
    await expect(page.locator('#board .stone.hint')).toHaveCount(0);await expect(page.locator('#moveCount')).toHaveText('8');
    await page.locator('#rulesBtn').click();await expect(page.locator('#rulesDialog')).toContainText('不保证最优');
    await page.locator('#closeRulesBtn').click();await expect(page.locator('#boardThinking')).toBeHidden();
    expect(errors).toEqual([]);
  });
}
