'use strict';
const {test,expect}=require('@playwright/test'),path=require('node:path'),{pathToFileURL}=require('node:url');
const E=require('../games/snake/js/engine.js'),KEY='ai-collection.snake.game.v1',STATS='ai-collection.snake.stats.v1';
test.skip(({isMobile})=>isMobile,'本轮优先经典贪吃蛇桌面操作');
const route=protocol=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/snake/index.html')).href:'/games/snake/index.html';
const snapshot=page=>page.evaluate(key=>{const saved=JSON.parse(localStorage.getItem(key));return{...saved,game:JSON.parse(saved.game)};},KEY);
const seedSave=game=>({version:1,game:E.serializeState(game),meta:{id:'browser-seed-'+game.seed,elapsed:1000},paused:true,settings:{grid:true,animation:true}});
async function seedOnce(page,saved,token,stats){await page.addInitScript(({saved,token,stats,key,statsKey})=>{if(sessionStorage.getItem(token))return;sessionStorage.setItem(token,'1');localStorage.setItem(key,JSON.stringify(saved));if(stats)localStorage.setItem(statsKey,JSON.stringify(stats));},{saved,token,stats,key:KEY,statsKey:STATS});}
function justBeforeFood(){
  let game=E.start(E.createGame({size:16,speed:1,seed:5}));const blocked=new Set(game.snake.slice(1)),parents=new Map([[game.snake[0],null]]),queue=[game.snake[0]];
  for(let at=0;at<queue.length&&!parents.has(game.food);at++){const index=queue[at],x=index%game.size,y=Math.floor(index/game.size);for(const direction of E.DIRECTIONS){const[dx,dy]=E.DELTAS[direction],nx=x+dx,ny=y+dy,next=ny*game.size+nx;if(nx<0||nx>=game.size||ny<0||ny>=game.size||blocked.has(next)||parents.has(next))continue;parents.set(next,{index,direction});queue.push(next);}}
  if(!parents.has(game.food))throw Error('Fixture food unreachable');const directions=[];for(let at=game.food;parents.get(at);at=parents.get(at).index)directions.unshift(parents.get(at).direction);
  for(const direction of directions.slice(0,-1))game=E.step(E.queueTurn(game,direction));return E.queueTurn(game,directions.at(-1));
}
for(const protocol of ['http','file']){
  test(`贪吃蛇：${protocol} 桌面布局、真实转向、菜单与刷新暂停、尺寸确认`,async({page},info)=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(route(protocol));
    for(const viewport of [{width:1366,height:768},{width:1440,height:960}]){await page.setViewportSize(viewport);const canvas=await page.locator('#snakeBoard').boundingBox(),best=await page.locator('#bestRecordPanel').boundingBox(),button=await page.locator('#newGameButton').boundingBox();expect(canvas.width).toBeGreaterThan(500);expect(canvas.y+canvas.height).toBeLessThan(viewport.height);expect(best.y+best.height).toBeLessThan(viewport.height);expect(button.y+button.height).toBeLessThan(viewport.height);}
    await page.locator('[data-size="16"]').click();await page.locator('#confirmActionButton').click();await page.locator('[data-speed="1"]').click();await page.locator('#confirmActionButton').click();await page.locator('#startButton').click();await page.locator('#snakeBoard').press('ArrowUp');
    await expect.poll(async()=>(await snapshot(page)).game.moves).toBeGreaterThanOrEqual(2);await page.locator('#pauseButton').click();await expect(page.locator('#pauseCover')).toBeVisible();
    const paused=await snapshot(page);expect(paused.game.direction).toBe('up');expect(paused.game.snake[0]).toBeLessThan(8*16+8);
    await page.locator('#allGamesButton').click();await expect(page.locator('#collectionMenu')).toBeVisible();await page.waitForTimeout(300);expect((await snapshot(page)).game).toEqual(paused.game);await page.locator('.collection-close').click();
    await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();expect((await snapshot(page)).game).toEqual(paused.game);await page.waitForTimeout(300);expect((await snapshot(page)).meta.elapsed).toBe(paused.meta.elapsed);
    await page.locator('#resumeButton').click();await page.locator('#allGamesButton').click();const menu=await snapshot(page);await page.waitForTimeout(300);expect((await snapshot(page)).game).toEqual(menu.game);await page.locator('.collection-close').click();await page.locator('#snakeBoard').press('p');
    await page.locator('[data-size="24"]').click();await expect(page.locator('#confirmDialog')).toBeVisible();await page.locator('#cancelConfirmButton').click();expect((await snapshot(page)).game.size).toBe(16);
    await page.locator('[data-size="24"]').click();await page.locator('#confirmActionButton').click();await expect(page.locator('#readyCover')).toBeVisible();expect((await snapshot(page)).game.size).toBe(24);await page.locator('[data-speed="3"]').click();await page.locator('#confirmActionButton').click();expect((await snapshot(page)).game.speed).toBe(3);await expect(page.locator('#speedDescription')).toContainText('75 毫秒');
    await page.locator('#settingsDetails>summary').focus();await page.keyboard.press('Enter');await expect(page.locator('#settingsDetails')).toHaveAttribute('open','');await page.keyboard.press('Space');await expect(page.locator('#settingsDetails')).not.toHaveAttribute('open');await expect(page.locator('#readyCover')).toBeVisible();
    await page.screenshot({path:info.outputPath('snake-'+protocol+'-desktop.png')});expect(errors).toEqual([]);
  });
  test(`贪吃蛇：${protocol} 真吃食刷新最高分、独立桶、坏档和终局只记一次`,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));const before=justBeforeFood();await seedOnce(page,seedSave(before),'snake-food',{version:1,best:{'20-3':330},games:0,wins:0,longest:3,counted:[]});await page.goto(route(protocol));
    await expect(page.locator('#pauseCover')).toBeVisible();await page.locator('#resumeButton').click();await expect(page.locator('#scoreValue')).toHaveText('10');await page.locator('#pauseButton').click();await expect(page.locator('#bestValue')).toHaveText('10');expect((await snapshot(page)).game.snake).toHaveLength(4);
    await page.reload();await expect(page.locator('#bestValue')).toHaveText('10');await expect(page.locator('#pauseCover')).toBeVisible();
    await page.addInitScript(({key})=>{if(sessionStorage.getItem('snake-bad-save'))return;sessionStorage.setItem('snake-bad-save','1');localStorage.setItem(key,'bad-json');},{key:KEY});await page.reload();await expect(page.locator('#readyCover')).toBeVisible();await expect(page.locator('#gameMessage')).toContainText('存档损坏');await expect(page.locator('#bestValue')).toHaveText('330');
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).best['16-1'],STATS)).toBe(10);
    let nearWall=E.start(E.createGame({size:16,speed:3,seed:8}));for(let i=0;i<7;i++)nearWall=E.step(nearWall);await seedOnce(page,seedSave(nearWall),'snake-wall');await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();await page.locator('#resumeButton').click();await expect(page.locator('#resultCover')).toBeVisible();expect((await snapshot(page)).game.reason).toBe('wall');
    const completed=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).games,STATS);await page.reload();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).games,STATS)).toBe(completed);await page.locator('#resultNewButton').click();await expect(page.locator('#readyCover')).toBeHidden();expect((await snapshot(page)).game.status).toBe('playing');expect(errors).toEqual([]);
  });
}
