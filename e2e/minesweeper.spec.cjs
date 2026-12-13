'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {tokens,makeSave}=require('../games/minesweeper/tests/screenshot-20261028.fixture.cjs');
const endgame=require('../games/minesweeper/tests/screenshot-20261103.fixture.cjs');
const KEY='ai-collection.minesweeper.game.v1';
test.skip(({isMobile})=>isMobile,'本轮验证桌面截图中的数字与雷布局');

const expectedText=token=>token==='M'||token==='X'?'✹':token==='F'?'⚑':token==='#'||token==='.'?'':token;
for(const protocol of ['http','file'])test(`扫雷：${protocol} 截图局面全部数字、坐标和刷新恢复一致`,async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const save=makeSave();
  await page.addInitScript(({key,raw})=>{
    // Inject once: subsequent reloads must read the application's actual autosave.
    if(!sessionStorage.getItem('mines-screenshot-loaded')){
      localStorage.setItem(key,raw);sessionStorage.setItem('mines-screenshot-loaded','1');
    }
  },{key:KEY,raw:JSON.stringify(save)});
  const url=protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/minesweeper/index.html')).href:'/games/minesweeper/index.html';
  await page.goto(url);
  const cells=page.locator('#mineBoard .mine-cell');
  const verify=async()=>{
    await expect(cells).toHaveCount(256);
    expect(await cells.allTextContents()).toEqual(tokens.flat().map(expectedText));
    await expect(page.locator('#mineCounter')).toHaveText('034');
    await expect(page.locator('#timerCounter')).toHaveText('019');
    await expect(page.locator('#boardProgress')).toHaveText('已翻开 122 / 216');
    await expect(page.locator('#mineBoard .flagged')).toHaveCount(6);
    await expect(page.locator('#mineBoard .mine')).toHaveCount(34);
    await expect(page.locator('#mineBoard .exploded')).toHaveCount(1);
    for(const [row,col,value] of [[5,6,'2'],[5,7,'1'],[5,9,'1'],[5,10,'']]){
      const cell=cells.nth((row-1)*16+col-1);
      await expect(cell).toHaveText(value);
      await expect(cell).toHaveAttribute('aria-colindex',String(col));
      await expect(cell).toHaveAttribute('aria-label',new RegExp(`^${row} 行 ${col} 列，已翻开，${value?'周围 '+value+' 颗雷':'空白'}$`));
    }
    expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).state,KEY)).toEqual(save.state);
  };
  await verify();
  const fifthRow=page.locator('#mineBoard .mine-row').nth(4);
  await expect(fifthRow).toHaveAttribute('aria-rowindex','5');
  const rects=await fifthRow.locator('.mine-cell').evaluateAll(elements=>elements.map(el=>{
    const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};
  }));
  for(let i=1;i<rects.length;i++){
    expect(Math.abs(rects[i].x-rects[i-1].x-rects[i-1].width)).toBeLessThan(0.5);
    expect(rects[i].y).toBe(rects[0].y);
  }
  await page.screenshot({path:info.outputPath('minesweeper-counts-'+protocol+'.png'),fullPage:true});
  await page.reload();await verify();expect(errors).toEqual([]);
});

test('扫雷：数字与雷冲突的存档被拒绝，原有最佳成绩保留',async({page,context})=>{
  await page.close();
  for(const [row,col,wrong] of [[5,6,3],[5,10,1]]){
    const current=await context.newPage(),save=makeSave(),errors=[];
    current.on('pageerror',error=>errors.push(error.message));
    save.state.counts[(row-1)*16+col-1]=wrong;
    await current.addInitScript(({key,raw})=>{
      localStorage.setItem(key,raw);
      localStorage.setItem('ai-collection.minesweeper.stats.v1',JSON.stringify({wins:3,losses:2,best:{easy:12345,medium:null,hard:null},recorded:[]}));
    },{key:KEY,raw:JSON.stringify(save)});
    await current.goto('/games/minesweeper/index.html');
    await expect(current.locator('#gameMessage')).toContainText('完整性检查未通过');
    await expect(current.locator('#mineBoard .mine-cell')).toHaveCount(81);
    await expect(current.locator('#mineBoard .revealed')).toHaveCount(0);
    await expect(current.locator('#bestEasy')).toHaveText('00:12');
    await expect(current.locator('#winsCount')).toHaveText('3');
    await expect(current.locator('#lossesCount')).toHaveText('2');
    expect(await current.evaluate(key=>JSON.parse(localStorage.getItem(key)).state.status,KEY)).toBe('ready');
    expect(errors).toEqual([]);await current.close();
  }
});

for(const protocol of ['http','file'])test(`扫雷：${protocol} 复刻9×9二选一残局，真实错旗和快速展开后保留结算`,async({page},info)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const save=endgame.makeEndgameSave();
  await page.addInitScript(({key,raw})=>{
    if(sessionStorage.getItem('mines-endgame-loaded'))return;
    localStorage.setItem(key,raw);
    sessionStorage.setItem('mines-endgame-loaded','1');
  },{key:KEY,raw:JSON.stringify(save)});
  const url=protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/minesweeper/index.html')).href:'/games/minesweeper/index.html';
  await page.goto(url);
  const cells=page.locator('#mineBoard .mine-cell');
  const wrong=cells.nth(endgame.wrongFlag),mine=cells.nth(endgame.explodedMine),clue=cells.nth(endgame.chordClue);
  await expect(cells).toHaveCount(81);
  await expect(page.locator('#mineCounter')).toHaveText('001');
  await expect(page.locator('#generationStatus')).toContainText('普通随机');
  await expect(wrong).toHaveAttribute('aria-label','8 行 1 列，未翻开');
  await expect(mine).toHaveAttribute('aria-label','9 行 1 列，未翻开');
  await wrong.click({button:'right'});
  await expect(wrong).toHaveText('⚑');
  await expect(page.locator('#mineCounter')).toHaveText('000');
  await expect(clue).toHaveText('1');
  await clue.hover();
  await page.mouse.down();
  await expect(clue).toHaveClass(/chord-source/);
  await expect(mine).toHaveClass(/chord-preview/);
  await expect(mine).toHaveText('');
  await page.mouse.up();
  await expect(page.locator('#resultDialog')).toBeVisible();
  await page.locator('[data-close="resultDialog"]').click();

  const verify=async()=>{
    expect(await cells.allTextContents()).toEqual(endgame.tokens.map(token=>({F:'⚑',W:'×',X:'✹',0:''})[token]??token));
    await expect(page.locator('#mineCounter')).toHaveText('000');
    await expect(page.locator('#boardProgress')).toHaveText('已翻开 70 / 71');
    await expect(page.locator('#lossesCount')).toHaveText('1');
    await expect(wrong).toHaveAttribute('aria-label','8 行 1 列，错误标旗，此处没有雷');
    await expect(wrong).toHaveClass(/wrong-flag/);
    await expect(mine).toHaveClass(/exploded/);
    const persisted=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);
    expect(persisted.state.status).toBe('lost');
    expect(persisted.state.exploded).toBe(endgame.explodedMine);
    expect(persisted.state.flags[endgame.wrongFlag]).toBe(true);
    expect(persisted.meta.generationMode).toBe('normal');
  };
  await verify();
  await page.locator('.mines-workspace').screenshot({path:info.outputPath('minesweeper-endgame-'+protocol+'.png')});
  await page.reload();
  await verify();
  await expect(page.locator('#resultDialog')).toBeHidden();
  expect(errors).toEqual([]);
});
