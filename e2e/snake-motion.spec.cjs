'use strict';
const {test,expect}=require('@playwright/test'),path=require('node:path'),{pathToFileURL}=require('node:url'),E=require('../games/snake/js/engine.js');
test.skip(({isMobile})=>isMobile,'本轮优先桌面贪吃蛇手感');
const KEY='ai-collection.snake.game.v1',STATS='ai-collection.snake.stats.v1';
const route=protocol=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/snake/index.html')).href:'/games/snake/index.html';
async function observeDrawing(page){await page.addInitScript(()=>{
  let renderer;window.__snakeDraws=[];
  Object.defineProperty(window,'SnakeRenderer',{configurable:true,get:()=>renderer,set:value=>{renderer={...value,drawSnake(ctx,options){const body=value.sampleBody(options.previousSnake,options.snake,options.size,options.progress);window.__snakeDraws.push({at:performance.now(),head:body[0],progress:options.progress,cell:options.snake[0]});if(window.__snakeDraws.length>300)window.__snakeDraws.shift();return value.drawSnake(ctx,options);}};}});
});}
const lastDraw=page=>page.evaluate(()=>window.__snakeDraws.at(-1));
for(const protocol of ['http','file']){
  test(`贪吃蛇平滑：${protocol} 三档、真实动画帧持续移动、暂停及菜单冻结`,async({page},info)=>{
    await page.emulateMedia({reducedMotion:'no-preference'});await observeDrawing(page);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(route(protocol));
    await expect(page.locator('[data-speed]')).toHaveCount(3);await expect(page.locator('[data-speed]')).toHaveText(['慢速','标准','快速']);
    await page.locator('[data-size="24"]').click();await page.locator('#confirmActionButton').click();await page.locator('[data-speed="1"]').click();await page.locator('#confirmActionButton').click();await page.locator('#startButton').click();await page.waitForTimeout(1150);
    const groups=await page.evaluate(()=>Object.values(Object.groupBy(window.__snakeDraws.filter(d=>d.progress>0&&d.progress<1),d=>d.cell)));
    const full=groups.find(g=>g.length>=4&&g.some(d=>d.progress<.2)&&g.some(d=>d.progress>.8));expect(full,'真实帧覆盖同一格的完整移动过程').toBeTruthy();
    expect(full.at(-1).at-full[0].at).toBeGreaterThan(140);expect(full.some(d=>d.progress>.55&&d.progress<.9)).toBe(true);
    for(let i=1;i<full.length;i++){expect(full[i].head.x).toBeGreaterThan(full[i-1].head.x);expect(full[i].head.y).toBe(full[0].head.y);}
    await page.locator('#pauseButton').click();const frozen=await lastDraw(page);await page.waitForTimeout(300);expect((await lastDraw(page)).head).toEqual(frozen.head);await page.locator('#resumeButton').click();await page.locator('#allGamesButton').click();const menu=await lastDraw(page);await page.waitForTimeout(300);expect((await lastDraw(page)).head).toEqual(menu.head);await page.locator('.collection-close').click();
    await page.screenshot({path:info.outputPath('snake-smooth-'+protocol+'.png')});expect(errors).toEqual([]);
  });
  test(`贪吃蛇兼容：${protocol} 旧170ms进度和五档成绩保留、不混新档纪录`,async({page})=>{
    const old={...E.start(E.createGame({size:20,speed:2,seed:42})),version:1},saved={version:1,game:JSON.stringify(old),meta:{id:'legacy-browser',elapsed:1000},paused:false,settings:{grid:true,animation:true}},stats={version:1,best:{'20-1':110,'20-2':220,'20-3':330,'20-4':440,'20-5':550},games:0,wins:0,longest:3,counted:[]};
    await page.addInitScript(({saved,stats})=>{if(sessionStorage.getItem('snake-v1'))return;sessionStorage.setItem('snake-v1','1');localStorage.setItem('ai-collection.snake.game.v1',JSON.stringify(saved));localStorage.setItem('ai-collection.snake.stats.v1',JSON.stringify(stats));},{saved,stats});await page.goto(route(protocol));
    await expect(page.locator('#pauseCover')).toBeVisible();await expect(page.locator('#speedDescription')).toContainText('旧局每格 170 毫秒');await expect(page.locator('#bestValue')).toHaveText('220');await page.locator('#recordDetails>summary').click();await expect(page.locator('#legacyRecords')).toContainText('440 分');
    await page.locator('#resumeButton').click();await expect(page.locator('#movesValue')).toHaveText(/[1-9]\d* 步/);await page.locator('#pauseButton').click();const legacy=await page.evaluate(key=>JSON.parse(JSON.parse(localStorage.getItem(key)).game),KEY);expect(legacy.legacySpeed).toBe(2);
    await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();await expect(page.locator('#speedDescription')).toContainText('170');await page.locator('#newGameButton').click();await page.locator('#confirmActionButton').click();await expect(page.locator('#readyCover')).toBeVisible();await expect(page.locator('#speedDescription')).toHaveText('标准 · 每格 130 毫秒');await expect(page.locator('#bestValue')).toHaveText('330');
    const current=await page.evaluate(({key,statsKey})=>({game:JSON.parse(JSON.parse(localStorage.getItem(key)).game),stats:JSON.parse(localStorage.getItem(statsKey))}),{key:KEY,statsKey:STATS});expect(current.game.version).toBe(2);expect(current.game.legacySpeed).toBeUndefined();expect(current.stats.version).toBe(2);expect(current.stats.best['20-3']).toBe(550);expect(current.stats.legacyBest['20-4']).toBe(440);
  });
  test(`贪吃蛇动态设置：${protocol} 平滑开关与系统减少动态效果实际生效`,async({page})=>{
    await page.emulateMedia({reducedMotion:'no-preference'});await observeDrawing(page);await page.goto(route(protocol));await page.locator('[data-size="24"]').click();await page.locator('#confirmActionButton').click();await page.locator('[data-speed="1"]').click();await page.locator('#confirmActionButton').click();await page.locator('#startButton').click();await page.waitForTimeout(500);expect((await page.evaluate(()=>window.__snakeDraws)).some(d=>d.progress>0&&d.progress<1)).toBe(true);
    await page.locator('#settingsDetails>summary').click();await page.locator('#animationSetting').uncheck();await page.evaluate(()=>window.__snakeDraws=[]);await page.waitForTimeout(300);expect((await page.evaluate(()=>window.__snakeDraws)).every(d=>d.progress===1)).toBe(true);
    await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#animationSetting').check();await page.evaluate(()=>window.__snakeDraws=[]);await page.waitForTimeout(300);const reduced=await page.evaluate(()=>window.__snakeDraws);expect(reduced.length).toBeGreaterThan(0);expect(reduced.every(d=>d.progress===1)).toBe(true);
  });
}
